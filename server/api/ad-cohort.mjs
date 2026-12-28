// Reklamın kazandırdıkları, for the finance panel's Reklam ödemeleri (owners, 28 Dec 2026; docs/REKLAM_ODEMELERI.md): how
// many new people of an ad's audience signed up while it ran, and how many of them entered a room, came back the next
// day and bought coins, next to the same days of an earlier week without the ad.
//
//   GET /api/admin/ads/cohort?targets=[…]&windows=…&weeks=N   (admin; the panel)
//     targets  JSON, at most 20: { gender?: "Erkek" | "Kadın", ages?: [[25, 34], …], countries?: ["TR"], platform?: "android" | "ios" }
//     windows  "<target>.<YYYY-MM-DD>.<from>.<to>", comma apart, times in epoch seconds: when the ad was shown that day
//     weeks    how many whole weeks back the comparison lies (the same weekdays and hours)
//   → { asOf, weeks, comparable, days: [{ day, ad: counts, base: counts }] }
//     counts = { signups, room, ready, returned, buyers, tl }
//
// Read only and counts alone: nobody's name or ID. Nobody carries which ad they came from, so nobody is said to have come
// from one: the panel shows what is above the earlier week as an estimate. Nothing here goes to an ad platform.
//
// - Who counts: people of the app (user-summary.mjs PERSON) who came without an invite, on a phone with no older account.
//   Somebody whose phone kind or country isn't known stays in: only a known other one is left out. A deleted account is
//   in neither side.
// - The earlier week is looked at as it stood `weeks` ago (`cut`), so both sides had the same time to come back and buy.
// - room: in a room within 24 hours. returned: in a room or with any coin or diamond row on the next day (Turkey's), of
//   those whose next day is over (ready). buyers and tl: coins bought in a store, on the website or from a Coins Bank, by
//   price, before the stores' share; refunded and taken back ones are out.
import { HttpError, auth, db } from './core.mjs';
import { askedCohort } from './ad-cohort-rules.mjs';
import { SALE_VALUES } from './jeton.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { treatSale } from './treat-sales.mjs';
import { PERSON } from './user-summary.mjs';

const LIMIT_MS = 20_000;
const DAY = (x) => `(${x} AT TIME ZONE 'Europe/Istanbul')::date`;
const START = (d) => `((${d})::timestamp AT TIME ZONE 'Europe/Istanbul')`;

/** $1 test accounts' app IDs, $2 targets (jsonb), $3 windows (jsonb), $4 weeks. */
const COHORT = `
  WITH t AS (SELECT * FROM jsonb_to_recordset($2::jsonb) AS t(i int, gender text, ages jsonb, countries jsonb, platform text)),
  w AS (SELECT w.target, w.day, to_timestamp(w."from") AS a, to_timestamp(w."to") AS b FROM jsonb_to_recordset($3::jsonb) AS w(target int, day text, "from" float8, "to" float8)),
  x AS (SELECT false AS base, target, day, a, b, now() AS cut FROM w
        UNION ALL
        SELECT true, target, day, a - s.back, least(b, now()) - s.back, now() - s.back FROM w, (SELECT make_interval(hours => 168 * $4::int) AS back) s),
  p AS MATERIALIZED (
    SELECT DISTINCT x.base, x.day, x.cut, u.id, u.created_at AS born, ${DAY('u.created_at')} AS d
      FROM x JOIN t ON t.i = x.target JOIN users u ON u.created_at >= x.a AND u.created_at < x.b
     WHERE ${PERSON}
       AND (t.gender IS NULL OR u.gender = t.gender)
       AND (t.ages IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(t.ages) g WHERE extract(year FROM age(u.created_at, u.birth_date)) BETWEEN (g->>0)::int AND (g->>1)::int))
       AND (t.countries IS NULL OR NOT EXISTS (SELECT 1 FROM profile_extras e WHERE e.user_id = u.id AND e.country IS NOT NULL AND NOT (t.countries ? e.country)))
       AND (t.platform IS NULL OR coalesce((SELECT nullif(r.platform, 'unknown') FROM device_accounts a JOIN device_registry r ON r.id = a.device_id WHERE a.user_id = u.id ORDER BY a.first_seen_at LIMIT 1), t.platform) = t.platform)
       AND NOT EXISTS (SELECT 1 FROM referrals f WHERE f.invitee_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM device_accounts a JOIN device_accounts o ON o.device_id = a.device_id AND o.user_id <> a.user_id JOIN users ou ON ou.id = o.user_id
                        WHERE a.user_id = u.id AND ou.created_at < u.created_at)),
  sale AS MATERIALIZED (
    SELECT p.base, p.id, c.id AS transfer FROM p JOIN coin_transfers c ON c.to_user = p.id AND c.created_at < p.cut
     WHERE ((c.kind = 'bank_sale' AND NOT ${treatSale('c')}) OR (c.kind = 'admin_load' AND c.value_tl > 0))
       AND NOT EXISTS (SELECT 1 FROM coin_transfers r WHERE r.reverses = c.id)),
  worth AS (${SALE_VALUES.replace('$1::bigint[]', 'ARRAY(SELECT transfer FROM sale)')}),
  k AS (
    SELECT p.*,
           EXISTS (SELECT 1 FROM presence_log l WHERE l.user_id = p.id AND l.room LIKE 'oda-%' AND l.joined_at < least(p.born + interval '24 hours', p.cut))
             OR EXISTS (SELECT 1 FROM room_presence r WHERE r.identity = p.id::text AND r.room LIKE 'oda-%' AND r.joined_at < least(p.born + interval '24 hours', p.cut)) AS room,
           p.cut >= ${START('p.d + 2')} AS ready,
           EXISTS (SELECT 1 FROM presence_log l WHERE l.user_id = p.id AND l.room LIKE 'oda-%' AND l.joined_at < ${START('p.d + 2')} AND l.left_at >= ${START('p.d + 1')})
             OR EXISTS (SELECT 1 FROM room_presence r WHERE r.identity = p.id::text AND r.room LIKE 'oda-%' AND r.joined_at < ${START('p.d + 2')})
             OR EXISTS (SELECT 1 FROM ledger g WHERE g.user_id = p.id AND g.created_at >= ${START('p.d + 1')} AND g.created_at < ${START('p.d + 2')}) AS came,
           (SELECT count(*) FROM purchases b WHERE b.user_id = p.id AND b.status = 'credited' AND b.platform <> 'test' AND NOT b.sandbox AND b.created_at < p.cut)
             + (SELECT count(*) FROM sale s WHERE s.id = p.id AND s.base = p.base) AS buys,
           (SELECT coalesce(sum(b.price_tl), 0) FROM purchases b WHERE b.user_id = p.id AND b.status = 'credited' AND b.platform <> 'test' AND NOT b.sandbox AND b.created_at < p.cut)
             + (SELECT coalesce(sum(o.kurus), 0) / 100 FROM sale s JOIN worth o ON o.id = s.transfer WHERE s.id = p.id AND s.base = p.base) AS tl
      FROM p)
  SELECT base, day, count(*)::int AS signups, count(*) FILTER (WHERE room)::int AS room, count(*) FILTER (WHERE ready)::int AS ready,
         count(*) FILTER (WHERE ready AND came)::int AS returned, count(*) FILTER (WHERE buys > 0)::int AS buyers, round(coalesce(sum(tl), 0), 2)::float8 AS tl
    FROM k GROUP BY base, day`;

const NOBODY = { signups: 0, room: 0, ready: 0, returned: 0, buyers: 0, tl: 0 };

export async function cohortOf({ targets, windows, weeks }) {
  const c = await db.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await c.query(`SET LOCAL statement_timeout = ${LIMIT_MS}`);
    const rows = (await c.query(COHORT, [testIdsOf(live().testIds) ?? [], JSON.stringify(targets), JSON.stringify(windows), weeks])).rows;
    // Before the app had anybody there is nothing to compare with.
    const first = (await c.query("SELECT min(created_at) AS at, now() AS now FROM users WHERE role = 'user' AND deleted_at IS NULL")).rows[0];
    await c.query('COMMIT');
    const of = (day, base) => {
      const r = rows.find((x) => x.day === day && x.base === base);
      return r ? Object.fromEntries(Object.keys(NOBODY).map((k) => [k, r[k]])) : NOBODY;
    };
    const start = Math.min(...windows.map((w) => w.from)) * 1000 - weeks * 7 * 864e5;
    return {
      asOf: first.now,
      weeks,
      comparable: !!first.at && first.at.getTime() <= start,
      days: [...new Set(windows.map((w) => w.day))].sort().map((day) => ({ day, ad: of(day, false), base: of(day, true) })),
    };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    if (e?.code === '57014') throw new HttpError(503, 'Hesap şu an çok uzun sürdü; daha kısa bir aralık seçin');
    throw e;
  } finally {
    c.release();
  }
}

export const adCohortRoutes = {
  async 'GET /api/admin/ads/cohort'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    let asked;
    try {
      asked = askedCohort(url.searchParams);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    return cohortOf(asked);
  },
};
