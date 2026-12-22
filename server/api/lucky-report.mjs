// Şanslı hediye raporu (Yönetim paneli › Şanslı hediye ayarı › Rapor; owners, 21 Dec 2026: the TingU report's
// summary and detail, for Şanslı sends). Read only, admins (the same as GET /api/admin/lucky). People by their app ID
// (public_no) and name, rooms by their owner's app ID and title: never a server id.
//
//   GET /api/admin/lucky/summary?period=|from=&to=&who=   → { from, to, period, who, testIds, totals, days, gifts,
//                                                            mults, topPlayed, topWon, topLost, limit }
//   GET /api/admin/lucky/sends?period=|from=&to=&who=&user=&gift=&minMult=&room=&page=
//                                                          → { from, to, page, more, rows }        (50 a page)
//   GET /api/admin/lucky/person?user=&period=|from=&to=    → { from, to, person, totals, days, gifts }
//
// The span: `period` today (default), yesterday, 7d, 30d or month, or `from` and `to` (YYYY-MM-DD, both days in, at
// most 93 days); Istanbul days. `who` real (default: without the Test hesapları, Canlı ayarlar › test_ids), test or all.
//
// Draws. A row's `draws` holds a multiplier for each gift to each recipient (recipient i's k-th gift:
// draws[i × count + k]). Since cix#555 (21 Dec 2026) a send to several people draws once per gift for all of them, so
// every recipient's slice is the same draw repeated; a row like that counts its first slice only (`count` draws).
// Before, each recipient had a draw of their own: all of them count.
import { HttpError, auth, db, int, publicNoOf } from './core.mjs';
import { crewSql, notCrew } from './crew-rule.mjs';
import { DEFAULT_CONFIG } from './lucky-rules.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';

const TZ = 'Europe/Istanbul';
const DAY_START = `(date_trunc('day', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`;
const PERIODS = {
  today: [DAY_START, 'now()'],
  yesterday: [`(${DAY_START} - interval '1 day')`, DAY_START],
  '7d': [`(${DAY_START} - interval '6 days')`, 'now()'],
  '30d': [`(${DAY_START} - interval '29 days')`, 'now()'],
  month: [`(date_trunc('month', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`, 'now()'],
};
const MAX_DAYS = 93;
const PAGE = 50;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** One draw for all recipients from this day on (cix#555); earlier rows never fold, whatever their draws look like. */
export const ONE_DRAW_FROM = '2026-12-21T00:00:00+03:00';
/**
 * The draws a send really made (SQL, on a lucky_sends row `s`): a send since ONE_DRAW_FROM to more than one person
 * whose recipients' slices are all the same is `count` draws; any other row is all of its draws.
 */
const EFF = `CASE WHEN cardinality(s.recipients) > 1 AND s.created_at >= '${ONE_DRAW_FROM}'::timestamptz
    AND cardinality(s.draws) = s.count * cardinality(s.recipients)
    AND NOT EXISTS (SELECT 1 FROM generate_subscripts(s.draws, 1) i WHERE s.draws[i] IS DISTINCT FROM s.draws[((i - 1) % s.count) + 1])
  THEN s.draws[1:s.count] ELSE s.draws END`;

/** Whose sends ($3: the Test hesapları's app IDs; the team's test accounts, crew-rule.mjs, count as tests too). */
const WHO = {
  real: `NOT (coalesce(u.public_no::text, '') = ANY($3::text[])) AND ${notCrew('u.id')}`,
  test: `(u.public_no::text = ANY($3::text[]) OR ${crewSql('u.id')})`,
  all: 'cardinality($3::text[]) >= 0',
};

/** A group's sums (of the sends `s`, with their real draws `eff`). */
const SUMS = `count(*) AS sends, count(DISTINCT s.user_id) AS players,
  coalesce(sum(s.count * cardinality(s.recipients)), 0) AS gifts,
  coalesce(sum(s.cost), 0) AS played, coalesce(sum(s.payout), 0) AS paid, coalesce(sum(s.shared), 0) AS shared,
  coalesce(max(s.best_mult), 0) AS best,
  coalesce(sum(cardinality(s.eff)), 0) AS draws,
  coalesce(sum((SELECT count(*) FROM unnest(s.eff) m WHERE m > 0)), 0) AS wins`;
const n = (v) => Number(v ?? 0);
/**
 * Coins: played (what senders paid), paid (rewards), net: what stayed with us (played − paid; a player's own `net`
 * is the other way round, see personSums); returnPct: paid of played in percent (one decimal), null with nothing played.
 */
const sumsOf = (r) => {
  const played = n(r?.played);
  const paid = n(r?.paid);
  return {
    sends: n(r?.sends),
    players: n(r?.players),
    gifts: n(r?.gifts),
    played,
    paid,
    net: played - paid,
    returnPct: played ? Math.round((paid * 1000) / played) / 10 : null,
    shared: n(r?.shared),
    best: n(r?.best),
    draws: n(r?.draws),
    wins: n(r?.wins),
  };
};
/** A player's figures: what they played, won and their result (won − played; above 0: they came out ahead). */
const personSums = (r) => {
  const s = sumsOf(r);
  return { sends: s.sends, gifts: s.gifts, played: s.played, won: s.paid, net: s.paid - s.played, returnPct: s.returnPct, shared: s.shared, best: s.best, draws: s.draws, wins: s.wins };
};

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
function bad(message) {
  throw new HttpError(400, message);
}

/** The span asked for: [from, to) as timestamps, and how it was asked. */
async function spanOf(url) {
  const f = url.searchParams.get('from');
  const t = url.searchParams.get('to');
  if (f || t) {
    if (!DAY.test(f ?? '') || !DAY.test(t ?? '') || Number.isNaN(Date.parse(f)) || Number.isNaN(Date.parse(t))) bad('Tarihler YYYY-AA-GG olmalı (başlangıç ve bitiş)');
    const days = (Date.parse(t) - Date.parse(f)) / 864e5;
    if (days < 0) bad('Bitiş başlangıçtan önce olamaz');
    if (days >= MAX_DAYS) bad(`En çok ${MAX_DAYS} gün seçilebilir`);
    const r = await db.query(`SELECT ($1::date::timestamp AT TIME ZONE '${TZ}') AS f, LEAST(($2::date + 1)::timestamp AT TIME ZONE '${TZ}', now()) AS t`, [f, t]);
    return { period: null, from: r.rows[0].f, to: r.rows[0].t };
  }
  const period = url.searchParams.get('period') ?? 'today';
  if (!Object.hasOwn(PERIODS, period)) bad('Dönem today, yesterday, 7d, 30d ya da month olmalı');
  const [a, b] = PERIODS[period];
  const r = await db.query(`SELECT ${a} AS f, ${b} AS t`);
  return { period, from: r.rows[0].f, to: r.rows[0].t };
}
const whoOf = (url) => {
  const who = url.searchParams.get('who') ?? 'real';
  if (!Object.hasOwn(WHO, who)) bad('Kimler real, test ya da all olmalı');
  return who;
};
const appIdOf = (v, what) => (v && /^\d{6,12}$/.test(v) ? v : bad(`${what}: uygulama ID’si yaz (6–12 rakam)`));

/** The packages in force (names for the report; one taken out since shows its id). */
async function config() {
  const r = (await db.query('SELECT config FROM lucky_config WHERE id = 1')).rows[0];
  return r ? r.config : DEFAULT_CONFIG;
}
const giftName = (cfg, id) => cfg.gifts.find((g) => g.id === id)?.name ?? id;

/** The sends of the span ($1, $2) for whom ($3), with their real draws (`eff`) and the sender's app ID and name. */
const sendsIn = (who, extra = '') => `WITH s AS (
  SELECT s.*, u.public_no, u.name, ${EFF} AS eff FROM lucky_sends s JOIN users u ON u.id = s.user_id
   WHERE s.created_at >= $1 AND s.created_at < $2 AND ${WHO[who]} ${extra})`;
const daysOf = `SELECT d.day::date::text AS day FROM generate_series(($1::timestamptz AT TIME ZONE '${TZ}')::date, (($2::timestamptz - interval '1 microsecond') AT TIME ZONE '${TZ}')::date, interval '1 day') AS d(day)`;
const ON_DAY = `(s.created_at AT TIME ZONE '${TZ}')::date::text`;

/** A room as staff see it: its owner's app ID and its title; a room not on the server (or gone) is just "oda". */
const ROOM_JOIN = `LEFT JOIN rooms r ON r.id = CASE WHEN s.room ~* '^(oda-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN regexp_replace(s.room, '^oda-', '')::uuid END
  LEFT JOIN users ro ON ro.id = r.owner`;

export const luckyReportRoutes = {
  async 'GET /api/admin/lucky/summary'(req, url) {
    await admin(req);
    const span = await spanOf(url);
    const who = whoOf(url);
    const ids = testIdsOf(live().testIds) ?? [];
    const p = [span.from, span.to, ids];
    const cfg = await config();
    const base = sendsIn(who);
    const person = (r) => ({ publicNo: publicNoOf(r), name: r.name ?? '', ...personSums(r) });
    const [totals, days, gifts, mults, topPlayed, topWon, topLost, today] = await Promise.all([
      db.query(`${base} SELECT ${SUMS} FROM s`, p),
      db.query(`${base}, x AS (SELECT ${ON_DAY} AS on_day, ${SUMS} FROM s GROUP BY 1) SELECT d.day, x.* FROM (${daysOf}) d LEFT JOIN x ON x.on_day = d.day ORDER BY d.day DESC`, p),
      db.query(`${base} SELECT s.gift_id, ${SUMS} FROM s GROUP BY s.gift_id ORDER BY played DESC, s.gift_id`, p),
      db.query(`${base} SELECT m AS mult, count(*) AS hits FROM s, unnest(s.eff) m GROUP BY m ORDER BY m`, p),
      db.query(`${base} SELECT s.public_no, s.name, ${SUMS} FROM s GROUP BY s.user_id, s.public_no, s.name ORDER BY played DESC, paid DESC LIMIT 20`, p),
      db.query(`${base} SELECT s.public_no, s.name, ${SUMS} FROM s GROUP BY s.user_id, s.public_no, s.name HAVING sum(s.payout) > sum(s.cost) ORDER BY sum(s.payout) - sum(s.cost) DESC LIMIT 10`, p),
      db.query(`${base} SELECT s.public_no, s.name, ${SUMS} FROM s GROUP BY s.user_id, s.public_no, s.name HAVING sum(s.payout) < sum(s.cost) ORDER BY sum(s.payout) - sum(s.cost) LIMIT 10`, p),
      // The daily limit counts every real person's rewards since the start of today, as the send does (lucky.mjs paidToday).
      db.query(`SELECT coalesce(sum(payout), 0) AS n FROM lucky_sends l WHERE created_at >= ${DAY_START} AND ${notCrew('l.user_id')}`),
    ]);
    const draws = mults.rows.reduce((a, r) => a + n(r.hits), 0);
    const used = n(today.rows[0].n);
    return {
      period: span.period,
      who,
      from: span.from,
      to: span.to,
      testIds: ids.length,
      totals: sumsOf(totals.rows[0]),
      days: days.rows.map((r) => ({ day: r.day, ...sumsOf(r) })),
      gifts: gifts.rows.map((r) => ({ id: r.gift_id, name: giftName(cfg, r.gift_id), ...sumsOf(r) })),
      mults: mults.rows.map((r) => ({ mult: n(r.mult), hits: n(r.hits), pct: draws ? Math.round((n(r.hits) * 1000) / draws) / 10 : 0 })),
      topPlayed: topPlayed.rows.map(person),
      topWon: topWon.rows.map(person),
      topLost: topLost.rows.map(person),
      limit: { daily: n(cfg.dailyPayoutLimit), usedToday: used, left: Math.max(0, n(cfg.dailyPayoutLimit) - used) },
    };
  },

  async 'GET /api/admin/lucky/sends'(req, url) {
    await admin(req);
    const span = await spanOf(url);
    const who = whoOf(url);
    const page = int(Number(url.searchParams.get('page') ?? 1), 1, 200) ?? bad('Sayfa 1–200 olmalı');
    const ids = testIdsOf(live().testIds) ?? [];
    const p = [span.from, span.to, ids];
    const where = [];
    const user = url.searchParams.get('user');
    if (user) where.push(`u.public_no::text = $${p.push(appIdOf(user, 'Gönderen'))}`);
    const gift = url.searchParams.get('gift');
    if (gift) where.push(`s.gift_id = $${p.push(/^[A-Za-z0-9_-]{1,30}$/.test(gift) ? gift : bad('Geçersiz paket'))}`);
    const minMult = url.searchParams.get('minMult');
    if (minMult) where.push(`s.best_mult >= $${p.push(int(Number(minMult), 1, 1_000_000) ?? bad('En az çarpan 1 ya da üstü olmalı'))}`);
    const room = url.searchParams.get('room');
    if (room) {
      const no = appIdOf(room, 'Oda');
      where.push(`s.room ~* '^(oda-)?[0-9a-f-]{36}$' AND regexp_replace(s.room, '^oda-', '')::uuid IN (SELECT r.id FROM rooms r JOIN users o ON o.id = r.owner WHERE o.public_no::text = $${p.push(no)})`);
    }
    const cfg = await config();
    const offset = p.push((page - 1) * PAGE);
    const rows = (
      await db.query(
        `${sendsIn(who, where.map((w) => `AND ${w}`).join(' '))}
         SELECT s.id, s.created_at, s.public_no, s.name, s.gift_id, s.count, s.unit_price, s.cost, s.shared, s.payout, s.best_mult,
                cardinality(s.recipients) AS recipients_n, (SELECT count(*) FROM unnest(s.eff) m WHERE m > 0) AS wins, cardinality(s.eff) AS draws,
                (SELECT coalesce(json_agg(json_build_object('publicNo', x.public_no::text, 'name', x.name) ORDER BY t.i), '[]')
                   FROM unnest(s.recipients) WITH ORDINALITY t(uid, i) LEFT JOIN users x ON x.id = t.uid) AS to_people,
                s.room IS NOT NULL AS in_room, ro.public_no AS room_owner, r.title AS room_title
           FROM s ${ROOM_JOIN}
          ORDER BY s.created_at DESC, s.id DESC LIMIT ${PAGE + 1} OFFSET $${offset}`,
        p,
      )
    ).rows;
    return {
      period: span.period,
      who,
      from: span.from,
      to: span.to,
      page,
      more: rows.length > PAGE,
      rows: rows.slice(0, PAGE).map((r) => ({
        at: r.created_at,
        sender: { publicNo: publicNoOf(r), name: r.name ?? '' },
        to: r.to_people.map((x) => ({ publicNo: x.publicNo ?? null, name: x.name ?? '' })),
        recipients: n(r.recipients_n),
        giftId: r.gift_id,
        gift: giftName(cfg, r.gift_id),
        count: n(r.count),
        price: n(r.unit_price),
        cost: n(r.cost),
        shared: n(r.shared),
        payout: n(r.payout),
        best: n(r.best_mult),
        wins: n(r.wins),
        draws: n(r.draws),
        room: r.in_room ? { ownerNo: r.room_owner === null ? null : String(r.room_owner), title: r.room_title ?? null } : null,
      })),
    };
  },

  async 'GET /api/admin/lucky/person'(req, url) {
    await admin(req);
    const no = appIdOf(url.searchParams.get('user'), 'Kişi');
    const span = await spanOf(url);
    const u = (await db.query('SELECT id, public_no, name FROM users WHERE public_no::text = $1', [no])).rows[0];
    if (!u) throw new HttpError(404, 'Bu uygulama ID’sinde kişi yok');
    const cfg = await config();
    // Everyone's sends (`who` all), then only this person's.
    const p = [span.from, span.to, [], u.id];
    const base = sendsIn('all', 'AND s.user_id = $4');
    const [totals, days, byTo, gifts] = await Promise.all([
      db.query(`${base} SELECT ${SUMS} FROM s`, p),
      db.query(`${base}, x AS (SELECT ${ON_DAY} AS on_day, ${SUMS} FROM s GROUP BY 1) SELECT d.day, x.* FROM (${daysOf}) d LEFT JOIN x ON x.on_day = d.day ORDER BY d.day DESC`, p),
      db.query(`${base} SELECT ${ON_DAY} AS day, cardinality(s.recipients) AS k, count(*) AS sends FROM s GROUP BY 1, 2`, p),
      db.query(`${base} SELECT s.gift_id, ${SUMS} FROM s GROUP BY s.gift_id ORDER BY played DESC, s.gift_id`, p),
    ]);
    /** Sends by how many people each went to: { "1": 4, "3": 1 } (a day's, or the whole span's with no day). */
    const toOf = (day) => {
      const out = {};
      for (const r of byTo.rows) if (day === undefined || r.day === day) out[r.k] = (out[r.k] ?? 0) + n(r.sends);
      return out;
    };
    return {
      period: span.period,
      from: span.from,
      to: span.to,
      person: { publicNo: publicNoOf(u), name: u.name ?? '' },
      totals: { ...personSums(totals.rows[0]), byTo: toOf() },
      days: days.rows.map((r) => ({ day: r.day, ...personSums(r), byTo: toOf(r.day) })),
      gifts: gifts.rows.map((r) => ({ id: r.gift_id, name: giftName(cfg, r.gift_id), ...personSums(r) })),
    };
  },
};
