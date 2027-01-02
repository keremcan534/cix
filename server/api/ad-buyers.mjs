// İlk alıcılar (owners, 2 Jan 2027; docs/ILK_ALICI.md): of the people who signed up on the days asked, by where their
// install came from (install-source.mjs), how many made their first real payment in their first 24 hours and 7 days.
//
//   POST /api/me/shop-step { step: 'view' | 'checkout', ref }   → { saved }   (the app, Jeton Yükle; new accounts only)
//   GET  /api/admin/ads/first-buyers?from=&to=                  (admin; the panel's Reklam ödemeleri)
//     → { asOf, since, stepsSince, active, rows: [{ source, gender, signups, d1, d7 }], days: [{ day, source, signups, ready, d1, d7 }],
//         rooms: [{ source, gender, room, signups, ready, buyers }] }
//       d1 / d7 = { ready, room, room10, talk, gift, view, checkout, buyers, repeat, refundedFirst, bank, gross, refund, net, top }
//
// Read only but for the app's step, and sums alone: nobody's name or ID. Nothing goes to an ad network.
//
// - Who counts is install-source.mjs's rule: people of the app (PERSON) on a phone with no older account.
// - A payment is a row of `purchases` (a store's or the card's, one per transaction), verified by the server before any
//   coin moved; test and sandbox ones are out, and an order nobody paid never gets a row. A refunded one still was the
//   person's first payment: it stays in `buyers`, is counted in `refundedFirst`, and its money leaves `net`. A card order
//   given back in part (store_reviews) lowers `net` by that part.
// - Coins Bank is apart (`bank`): who handed the bank the money isn't known, so its customer is not said to have paid.
// - The steps are not one after another: somebody can pay without the room, and an older app sends no `view`.
// - room10: 600 connected seconds in one stay. Coming back to the same room within REJOIN is the same stay; the time
//   away is not counted. The app in the background with the room on is connected.
// - talk: wrote a private message by hand (not an automatic one) or was in a call that connected. gift: sent one.
// - ready: how many have had the whole window. gross, refund, net: TL by price, before the stores' share, of the payments
//   made inside the window; a refund counts whenever it came. top: the biggest single payer's net.
// - active: for "6 active men for a streamer": men (agency owners and the like aside) and
//   approved agency streamers seen in the last day and the last 7. Paying isn't asked.
import { HttpError, auth, db, limit, readJson } from './core.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { approvedStreamerSql, streamerSql } from './streamer-rule.mjs';
import { treatSale } from './treat-sales.mjs';
import { PERSON, SEEN } from './user-summary.mjs';

const LIMIT_MS = 20_000;
const MAX_DAYS = 2 * 366;
const STEP_WINDOW = "interval '8 days'";
/** Far above what a person does in 8 days; a broken app can't fill the table. */
const MAX_STEPS = 300;
const REJOIN = "interval '2 minutes'";
const ROOM_SECONDS = 600;
const START = (d) => `((${d})::timestamp AT TIME ZONE 'Europe/Istanbul')`;
const WINDOWS = { d1: "interval '24 hours'", d7: "interval '168 hours'" };
const KEYS = Object.keys(WINDOWS);
const each = (f) => KEYS.map((k) => f(k, WINDOWS[k])).join(',\n           ');

/** One window's sums over `k`, as columns d1_… / d7_…. */
const SUMS = each(
  (w) => `count(*) FILTER (WHERE ${w}_ready)::int AS ${w}_ready, count(*) FILTER (WHERE ${w}_room)::int AS ${w}_room,
           count(*) FILTER (WHERE ${w}_sec >= ${ROOM_SECONDS})::int AS ${w}_room10, count(*) FILTER (WHERE ${w}_talk)::int AS ${w}_talk,
           count(*) FILTER (WHERE ${w}_gift)::int AS ${w}_gift, count(*) FILTER (WHERE ${w}_view)::int AS ${w}_view,
           count(*) FILTER (WHERE ${w}_checkout)::int AS ${w}_checkout, count(*) FILTER (WHERE ${w}_buys > 0)::int AS ${w}_buyers,
           count(*) FILTER (WHERE ${w}_buys > 1)::int AS ${w}_repeat, count(*) FILTER (WHERE ${w}_buys > 0 AND first_refunded)::int AS "${w}_refundedFirst",
           count(*) FILTER (WHERE ${w}_bank)::int AS ${w}_bank, round(sum(${w}_gross), 2)::float8 AS ${w}_gross,
           round(sum(${w}_refund), 2)::float8 AS ${w}_refund, round(sum(${w}_gross - ${w}_refund), 2)::float8 AS ${w}_net,
           round(max(${w}_gross - ${w}_refund), 2)::float8 AS ${w}_top`,
);

/** $1 test accounts' app IDs, $2 first day, $3 last day (dates). */
const REPORT = `
  WITH p AS MATERIALIZED (
    SELECT u.id, u.created_at AS born, to_char(u.created_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS day, coalesce(u.gender, '') AS gender,
           CASE WHEN coalesce(s.source, 'unknown') <> 'unknown' THEN s.source
                WHEN (SELECT r.platform FROM device_accounts a JOIN device_registry r ON r.id = a.device_id WHERE a.user_id = u.id ORDER BY a.first_seen_at LIMIT 1) = 'ios' THEN 'iphone'
                ELSE 'unknown' END AS source
      FROM users u LEFT JOIN user_install_source s ON s.user_id = u.id
     WHERE u.created_at >= ${START('$2::date')} AND u.created_at < ${START('$3::date + 1')} AND ${PERSON}
       AND NOT EXISTS (SELECT 1 FROM device_accounts a JOIN device_accounts o ON o.device_id = a.device_id AND o.user_id <> a.user_id JOIN users ou ON ou.id = o.user_id
                        WHERE a.user_id = u.id AND ou.created_at < u.created_at)),
  paid AS MATERIALIZED (
    SELECT p.id, b.created_at AS at, b.status = 'refunded' AS refunded, coalesce(b.price_tl, 0) AS tl,
           CASE WHEN b.status = 'refunded' THEN coalesce(b.price_tl, 0) ELSE least(coalesce(b.price_tl, 0), coalesce((
             SELECT max((v.detail->>'partialRefundKurus')::numeric) / 100 FROM store_orders o JOIN store_reviews v ON v.order_id = o.id
              WHERE b.platform = 'web' AND o.purchase_id = b.id AND v.detail->>'partialRefundKurus' ~ '^[0-9]{1,15}$'), 0)) END AS back,
           row_number() OVER (PARTITION BY p.id ORDER BY b.created_at, b.id) AS nth
      FROM p JOIN purchases b ON b.user_id = p.id
     WHERE b.platform <> 'test' AND NOT b.sandbox),
  stay AS MATERIALIZED (
    SELECT x.*, sum(x.fresh) OVER (PARTITION BY x.id, x.room ORDER BY x.a, x.b) AS n FROM (
      SELECT s.*, CASE WHEN s.a <= lag(s.b) OVER (PARTITION BY s.id, s.room ORDER BY s.a, s.b) + ${REJOIN} THEN 0 ELSE 1 END AS fresh FROM (
        SELECT p.id, p.born, l.room, l.joined_at AS a, l.left_at AS b FROM p JOIN presence_log l ON l.user_id = p.id
         WHERE l.room LIKE 'oda-%' AND l.joined_at < p.born + ${WINDOWS.d7}
        UNION ALL
        SELECT p.id, p.born, r.room, r.joined_at, now() FROM p JOIN room_presence r ON r.identity = p.id::text
         WHERE r.room LIKE 'oda-%' AND r.joined_at < p.born + ${WINDOWS.d7}) s) x),
  longest AS (
    SELECT id, ${each((w) => `bool_or(${w}_in) AS ${w}_room, max(${w}) AS ${w}_sec`)} FROM (
      SELECT id, room, n, ${each((w, t) => `bool_or(a < born + ${t}) AS ${w}_in, sum(greatest(0, extract(epoch FROM least(b, born + ${t}) - a))) AS ${w}`)}
        FROM stay GROUP BY id, room, n) y GROUP BY id),
  k AS MATERIALIZED (
    SELECT p.*, coalesce((SELECT m.refunded FROM paid m WHERE m.id = p.id AND m.nth = 1), false) AS first_refunded,
           ${each(
             (w, t) => `p.born <= now() - ${t} AS ${w}_ready, coalesce(l.${w}_room, false) AS ${w}_room, coalesce(l.${w}_sec, 0) AS ${w}_sec,
           EXISTS (SELECT 1 FROM messages m WHERE m.sender = p.id AND m.source IN ('manual', 'quick_reply') AND m.created_at < p.born + ${t})
             OR EXISTS (SELECT 1 FROM calls c WHERE c.caller = p.id AND c.started_at < p.born + ${t})
             OR EXISTS (SELECT 1 FROM calls c WHERE c.callee = p.id AND c.started_at < p.born + ${t}) AS ${w}_talk,
           EXISTS (SELECT 1 FROM gift_events g WHERE g.sender = p.id AND g.created_at < p.born + ${t}) AS ${w}_gift,
           EXISTS (SELECT 1 FROM shop_steps s WHERE s.user_id = p.id AND s.step = 'view' AND s.created_at < p.born + ${t}) AS ${w}_view,
           EXISTS (SELECT 1 FROM shop_steps s WHERE s.user_id = p.id AND s.step = 'checkout' AND s.created_at < p.born + ${t})
             OR EXISTS (SELECT 1 FROM store_orders o WHERE o.user_id = p.id AND NOT o.sandbox AND o.created_at < p.born + ${t}) AS ${w}_checkout,
           (SELECT count(*) FROM paid m WHERE m.id = p.id AND m.at < p.born + ${t}) AS ${w}_buys,
           (SELECT coalesce(sum(m.tl), 0) FROM paid m WHERE m.id = p.id AND m.at < p.born + ${t}) AS ${w}_gross,
           (SELECT coalesce(sum(m.back), 0) FROM paid m WHERE m.id = p.id AND m.at < p.born + ${t}) AS ${w}_refund,
           EXISTS (SELECT 1 FROM coin_transfers c WHERE c.to_user = p.id AND c.created_at < p.born + ${t}
                     AND ((c.kind = 'bank_sale' AND NOT ${treatSale('c')}) OR (c.kind = 'admin_load' AND c.value_tl > 0))
                     AND NOT EXISTS (SELECT 1 FROM coin_transfers r WHERE r.reverses = c.id)) AS ${w}_bank`,
           )}
      FROM p LEFT JOIN longest l ON l.id = p.id)
  SELECT CASE WHEN grouping(day) = 0 THEN 'days' WHEN grouping(d1_room) = 0 THEN 'rooms' ELSE 'rows' END AS part,
         source, gender, day, d1_room AS in_room, count(*)::int AS signups, ${SUMS}
    FROM k GROUP BY GROUPING SETS ((source, gender), (source, day), (source, gender, d1_room))
   ORDER BY day, source, gender, in_room`;

const ACTIVE = `
  SELECT ${[1, 7].map((d) => `count(*) FILTER (WHERE NOT earner AND gender = 'Erkek' AND seen > now() - interval '${d} days')::int AS men${d},
         count(*) FILTER (WHERE streamer AND seen > now() - interval '${d} days')::int AS streamers${d}`).join(', ')}
    FROM (SELECT u.gender, ${approvedStreamerSql('u.id')} AS streamer, ${streamerSql('u.id')} AS earner, ${SEEN} AS seen FROM users u WHERE ${PERSON}) a`;

const windowOf = (r, w) => Object.fromEntries(Object.entries(r).filter(([k]) => k.startsWith(`${w}_`)).map(([k, v]) => [k.slice(w.length + 1), v]));

async function reportOf(from, to) {
  const c = await db.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await c.query(`SET LOCAL statement_timeout = ${LIMIT_MS}`);
    const tests = testIdsOf(live().testIds) ?? [];
    const { rows } = await c.query(REPORT, [tests, from, to]);
    const active = (await c.query(ACTIVE, [tests])).rows[0];
    const first = (
      await c.query(`SELECT now() AS now, (SELECT to_char(min(created_at) AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') FROM user_install_source) AS source,
                            (SELECT to_char(min(created_at) AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') FROM shop_steps) AS steps`)
    ).rows[0];
    await c.query('COMMIT');
    const part = (name, f) => rows.filter((r) => r.part === name).map(f);
    return {
      asOf: first.now,
      since: first.source,
      stepsSince: first.steps,
      active,
      rows: part('rows', (r) => ({ source: r.source, gender: r.gender, signups: r.signups, d1: windowOf(r, 'd1'), d7: windowOf(r, 'd7') })),
      days: part('days', (r) => ({ day: r.day, source: r.source, signups: r.signups, d1: windowOf(r, 'd1'), d7: windowOf(r, 'd7') })),
      rooms: part('rooms', (r) => ({ source: r.source, gender: r.gender, room: r.in_room, signups: r.signups, ready: r.d7_ready, buyers: r.d7_buyers })),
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

export const adBuyersRoutes = {
  async 'POST /api/me/shop-step'(req) {
    const me = await auth(req);
    limit(`shop-step:${me.id}`, 30);
    const { step, ref } = await readJson(req);
    if (!['view', 'checkout'].includes(step) || typeof ref !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(ref)) throw new HttpError(400, 'Geçersiz adım');
    const r = await db.query(
      `INSERT INTO shop_steps (user_id, ref, step)
       SELECT id, $2, $3 FROM users WHERE id = $1 AND deleted_at IS NULL AND created_at > now() - ${STEP_WINDOW}
          AND (SELECT count(*) FROM shop_steps WHERE user_id = $1) < ${MAX_STEPS}
       ON CONFLICT (user_id, ref) DO NOTHING`,
      [me.id, ref, step],
    );
    return { saved: r.rowCount > 0 };
  },

  async 'GET /api/admin/ads/first-buyers'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const [from, to] = [url.searchParams.get('from') ?? '', url.searchParams.get('to') ?? ''];
    const days = (dayAt(to) - dayAt(from)) / 864e5;
    if (!(days >= 0 && days <= MAX_DAYS)) throw new HttpError(400, 'Geçersiz tarih aralığı');
    return reportOf(from, to);
  },
};
