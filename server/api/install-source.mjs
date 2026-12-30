// Yükleme kaynağı (owners, 30 Dec 2026: "reklamlardan gelip yükleyenlerin harcamasını gösteren bir sistem";
// docs/YUKLEME_KAYNAGI.md): where a new Android account's install came from, and what those people spent.
//
//   POST /api/me/install-source { referrer }           → { saved }   (the app, once, right after a sign-up)
//   GET  /api/admin/ads/sources?from=&to=              (admin; the panel's Reklam ödemeleri)
//     → { asOf, since, sources: [{ source, ...sums }], details: [{ source, name, campaign, ...sums }] }
//     sums = { signups, buyers, tl, tl7, ready7, tl30, ready30 }; the days are Turkey's, of the sign-up.
//
// - The app sends what Google Play passed with the install; install-source-rules.mjs reads the source out of it and the
//   rest is dropped. Nothing goes to an ad network. The first answer stays; an account older than WINDOW gets none.
// - Whoever has no row is said to be so: 'iphone' (Apple gives no such thing) or 'unknown' (an older app version, a
//   website sign-up, Google Play gave nothing). They are never counted as an ad's.
// - Who counts, and what money is, are ad-cohort.mjs's: people of the app (PERSON) on a phone with no older account;
//   coins bought in a store, on the website or from a Coins Bank, by price, before the stores' share; refunds out.
// - tl: until now. tl7 / tl30: in the first 7 / 30 days after the sign-up; ready7 / ready30: how many have had that long.
// - The source is the phone's word, so it decides nothing but these figures: no reward, price or right reads it.
import { HttpError, auth, db, limit, readJson } from './core.mjs';
import { MAX_REFERRER, sourceOf } from './install-source-rules.mjs';
import { SALE_VALUES } from './jeton.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { treatSale } from './treat-sales.mjs';
import { PERSON } from './user-summary.mjs';

const WINDOW = "interval '48 hours'";
const LIMIT_MS = 20_000;
const MAX_DAYS = 2 * 366;
/** At most this many lines apart by campaign and name; the sources' own sums are always whole. */
const MAX_DETAILS = 100;
const START = (d) => `((${d})::timestamp AT TIME ZONE 'Europe/Istanbul')`;

/** $1 test accounts' app IDs, $2 first day, $3 last day (dates). */
const REPORT = `
  WITH p AS MATERIALIZED (
    SELECT u.id, u.created_at AS born, s.name, s.campaign,
           CASE WHEN coalesce(s.source, 'unknown') <> 'unknown' THEN s.source
                WHEN (SELECT r.platform FROM device_accounts a JOIN device_registry r ON r.id = a.device_id WHERE a.user_id = u.id ORDER BY a.first_seen_at LIMIT 1) = 'ios' THEN 'iphone'
                ELSE 'unknown' END AS source
      FROM users u LEFT JOIN user_install_source s ON s.user_id = u.id
     WHERE u.created_at >= ${START('$2::date')} AND u.created_at < ${START('$3::date + 1')} AND ${PERSON}
       AND NOT EXISTS (SELECT 1 FROM device_accounts a JOIN device_accounts o ON o.device_id = a.device_id AND o.user_id <> a.user_id JOIN users ou ON ou.id = o.user_id
                        WHERE a.user_id = u.id AND ou.created_at < u.created_at)),
  sale AS MATERIALIZED (
    SELECT p.id, c.id AS transfer, c.created_at AS at FROM p JOIN coin_transfers c ON c.to_user = p.id
     WHERE ((c.kind = 'bank_sale' AND NOT ${treatSale('c')}) OR (c.kind = 'admin_load' AND c.value_tl > 0))
       AND NOT EXISTS (SELECT 1 FROM coin_transfers r WHERE r.reverses = c.id)),
  worth AS (${SALE_VALUES.replace('$1::bigint[]', 'ARRAY(SELECT transfer FROM sale)')}),
  paid AS (
    SELECT p.id, b.created_at AS at, coalesce(b.price_tl, 0) AS tl FROM p JOIN purchases b ON b.user_id = p.id
     WHERE b.status = 'credited' AND b.platform <> 'test' AND NOT b.sandbox
    UNION ALL
    SELECT s.id, s.at, coalesce(o.kurus, 0) / 100 FROM sale s LEFT JOIN worth o ON o.id = s.transfer),
  k AS (
    SELECT p.id, p.source, p.name, p.campaign, p.born <= now() - interval '7 days' AS ready7, p.born <= now() - interval '30 days' AS ready30,
           count(m.id) AS buys, coalesce(sum(m.tl), 0) AS tl,
           coalesce(sum(m.tl) FILTER (WHERE m.at < p.born + interval '7 days'), 0) AS tl7,
           coalesce(sum(m.tl) FILTER (WHERE m.at < p.born + interval '30 days'), 0) AS tl30
      FROM p LEFT JOIN paid m ON m.id = p.id GROUP BY p.id, p.source, p.name, p.campaign, p.born)
  SELECT grouping(name) = 1 AS whole, source, name, campaign, count(*)::int AS signups, count(*) FILTER (WHERE buys > 0)::int AS buyers,
         round(sum(tl), 2)::float8 AS tl, round(sum(tl7), 2)::float8 AS tl7, count(*) FILTER (WHERE ready7)::int AS ready7,
         round(sum(tl30), 2)::float8 AS tl30, count(*) FILTER (WHERE ready30)::int AS ready30
    FROM k GROUP BY GROUPING SETS ((source), (source, name, campaign))
   ORDER BY signups DESC, source, name NULLS FIRST, campaign NULLS FIRST`;

async function reportOf(from, to) {
  const c = await db.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await c.query(`SET LOCAL statement_timeout = ${LIMIT_MS}`);
    const { rows } = await c.query(REPORT, [testIdsOf(live().testIds) ?? [], from, to]);
    // The first day anybody's source was written: before it nobody could be told apart.
    const first = (await c.query("SELECT to_char(min(created_at) AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS day, now() AS now FROM user_install_source")).rows[0];
    await c.query('COMMIT');
    const sums = ({ signups, buyers, tl, tl7, ready7, tl30, ready30 }) => ({ signups, buyers, tl, tl7, ready7, tl30, ready30 });
    return {
      asOf: first.now,
      since: first.day,
      sources: rows.filter((r) => r.whole).map((r) => ({ source: r.source, ...sums(r) })),
      details: rows.filter((r) => !r.whole && (r.name || r.campaign)).slice(0, MAX_DETAILS).map((r) => ({ source: r.source, name: r.name, campaign: r.campaign, ...sums(r) })),
    };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    if (e?.code === '57014') throw new HttpError(503, 'Hesap şu an çok uzun sürdü; daha kısa bir aralık seçin');
    throw e;
  } finally {
    c.release();
  }
}

/** 'YYYY-MM-DD' that is a real day, as its time; NaN otherwise. */
const dayAt = (s) => {
  const at = /^\d{4}-\d\d-\d\d$/.test(s) ? Date.parse(`${s}T00:00:00Z`) : NaN;
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === s ? at : NaN;
};

export const installSourceRoutes = {
  async 'POST /api/me/install-source'(req) {
    const me = await auth(req);
    limit(`install-source:${me.id}`, 10);
    const { referrer } = await readJson(req);
    if (typeof referrer !== 'string' || referrer.length > MAX_REFERRER) throw new HttpError(400, 'Geçersiz yükleme kaynağı');
    const s = sourceOf(referrer);
    const r = await db.query(
      `INSERT INTO user_install_source (user_id, source, name, campaign)
       SELECT id, $2, $3, $4 FROM users WHERE id = $1 AND deleted_at IS NULL AND created_at > now() - ${WINDOW}
       ON CONFLICT (user_id) DO NOTHING`,
      [me.id, s.source, s.name, s.campaign],
    );
    return { saved: r.rowCount > 0 };
  },

  async 'GET /api/admin/ads/sources'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const [from, to] = [url.searchParams.get('from') ?? '', url.searchParams.get('to') ?? ''];
    const days = (dayAt(to) - dayAt(from)) / 864e5;
    if (!(days >= 0 && days <= MAX_DAYS)) throw new HttpError(400, 'Geçersiz tarih aralığı');
    return reportOf(from, to);
  },
};
