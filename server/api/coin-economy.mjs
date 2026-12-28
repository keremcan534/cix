// Jeton Ekonomisi ve Satış Tahmini (Yönetim paneli › Para › Jeton ve ödemeler; owners, 28 Dec 2026;
// docs/JETON_EKONOMISI.md): what the app's coins did, day by day, and what people are expected to buy next.
//
//   GET /api/admin/economy/analysis?from=&to=   (admin; Turkey's days, both in; the last 30 whole days and today without them)
//     → { ready: true, … } (viewOf below) or { ready: false, done, total } while the first read after a start runs
//
// Read only. Nobody but the lists' people (app ID and name) is named, and never by a server id.
//
// - Who counts: everyone but Coins Bank accounts (today's, and any that ever took wholesale stock), admins and test
//   accounts (Canlı ayarlar › test_ids, the team's, crew-rule.mjs, the smoke test's). A deleted account's past stays;
//   its coins are out of circulation from the day it closed.
// - What a row is: coin-economy-rules.mjs kindSql. The forecast: coin-forecast.mjs.
// - The ledger is append only, so a finished day never changes: each is read once and kept in memory summed by person
//   and kind. Every COIN_ECONOMY_CACHE_MS (10 minutes) only today, the same hours of the 7 days before and the buyers'
//   balances are read again, all in one snapshot. Who counts is looked up then too, so a change of role or of the test
//   accounts holds for the whole past.
import { HttpError, PLAN_PER_CALL, auth, db, env, publicNoOf } from './core.mjs';
import { TEST_ACCOUNT } from './admin.mjs';
import { ACTIVE_DAYS, BEFORE_EDGES, FREE, GAP_EDGES, MAX_SPAN, PAID_CHANNELS, activeBalance, addDays, askedSpan, byPerson, changeOf, dayAt, dayList, daysBetween, figuresOf, firstWholeDay, gapsOf, histogram, kindSql, quantile, repeatRates, seriesOf, startOf, topPayers } from './coin-economy-rules.mjs';
import { forecast } from './coin-forecast.mjs';
import { crewSql } from './crew-rule.mjs';
import { SALE_VALUES } from './jeton.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { treatSale } from './treat-sales.mjs';

const KEEP_MS = Math.max(0, Number(env.COIN_ECONOMY_CACHE_MS ?? 600_000) || 0);
/** How long a request waits for the figures before it says they are being read. */
const WAIT_MS = Math.max(0, Number(env.COIN_ECONOMY_WAIT_MS ?? 12_000) || 0);
/** One statement's limit: a day of the ledger, or the buyers' balances. */
const LIMIT_MS = Math.max(1, Number(env.COIN_ECONOMY_LIMIT_MS ?? 60_000) || 60_000);
/** After a read that failed: how long its reason is the answer before it is tried again. */
const RETRY_MS = Math.max(0, Number(env.COIN_ECONOMY_RETRY_MS ?? 60_000) || 0);
/** The oldest figures still shown while a newer read is slow or fails. */
const STALE_MS = 3600e3;
/** A day is kept once this long over: a change begun before midnight carries that day's time and may commit after it. */
const SETTLE_MS = 600_000;
const DAY_MS = 864e5;
/** Days read: today, what the page may show and the active window before it. */
const HISTORY = 1 + MAX_SPAN + ACTIVE_DAYS;
const SAME_TIME_DAYS = 7;
const PEOPLE_ROWS = 20;

const KIND = kindSql('g');
const PAID = `'{${PAID_CHANNELS.join(',')}}'::text[]`;
/** Coin rows of [$1, $2) by person, kind and API game (a given-back bet's from its bet); the person's first and last balance in it by row id. */
const MOVES = `${PLAN_PER_CALL}
  SELECT g.user_id AS user, ${KIND} AS kind,
         CASE WHEN g.detail ? 'stake' THEN (SELECT s.detail->>'game' FROM ledger s WHERE s.user_id = g.user_id AND s.currency = 'coin' AND s.ref = g.detail->>'stake' LIMIT 1)
              ELSE g.detail->>'game' END AS game,
         sum(g.amount) AS coins, min(ARRAY[g.id, g.balance - g.amount]) AS first, max(ARRAY[g.id, g.balance]) AS last
    FROM ledger g
   WHERE g.currency = 'coin' AND g.created_at >= $1 AND g.created_at < $2
   GROUP BY 1, 2, 3`;
/** The purchases and Coins Bank sales among them, and what a refund or a wrong load took back (below 0), one by one: the balance before, and the part that was paid for. */
const LOADS = `${PLAN_PER_CALL}
  SELECT g.user_id AS user, g.created_at AS at, g.amount, g.balance - g.amount AS before, g.detail->>'purchase' AS purchase, CASE WHEN g.amount > 0 THEN g.detail->>'transfer' ELSE g.detail->>'reverses' END AS transfer,
         CASE WHEN jsonb_typeof(g.detail->'lots') = 'array'
              THEN coalesce((SELECT sum((l->>'amount')::bigint) FROM jsonb_array_elements(g.detail->'lots') l WHERE l->>'channel' = ANY(${PAID})), 0)
              WHEN g.channel = ANY(${PAID}) THEN abs(g.amount) ELSE 0 END AS paid
    FROM ledger g
   WHERE g.currency = 'coin' AND g.created_at >= $1 AND g.created_at < $2
     AND (g.amount > 0 OR g.ref LIKE 'refund:%' OR g.ref LIKE 'jeton-geri:%' OR g.ref LIKE 'web-recover:%') AND ${KIND} IN ('load', 'undo:load')`;
/** The same hours of earlier days: $1 the days' starts, $2 how far into the day it is, in seconds. */
const SAME_TIME = `${PLAN_PER_CALL}
  SELECT d.i, g.user_id AS user, ${KIND} AS kind, sum(g.amount) AS coins
    FROM unnest($1::timestamptz[]) WITH ORDINALITY AS d(a, i)
    JOIN ledger g ON g.created_at >= d.a AND g.created_at < d.a + make_interval(secs => $2::float8)
   WHERE g.currency = 'coin' GROUP BY 1, 2, 3`;
/** Who is left out, and why; $1 the Test hesapları's app IDs. */
const OUT = `
  SELECT u.id, CASE WHEN u.role = 'coins_bank' OR EXISTS (SELECT 1 FROM coin_transfers t WHERE t.to_user = u.id AND t.kind = 'wholesale') THEN 'bank'
                    WHEN u.role = 'admin' THEN 'staff' ELSE 'test' END AS why
    FROM users u
   WHERE u.role IN ('coins_bank', 'admin') OR u.public_no::text = ANY($1::text[]) OR ${crewSql('u.id')} OR (${TEST_ACCOUNT})
      OR u.id IN (SELECT t.to_user FROM coin_transfers t WHERE t.kind = 'wholesale')`;
/** What was sold; `kept`: the share of its coins that stood, 0 for a refunded purchase or a load wholly taken back. */
const PURCHASES = `
  SELECT 'p' || p.id AS key, p.user_id AS user, p.created_at AS at, p.coins, p.price_tl AS tl, CASE WHEN p.platform = 'web' THEN 'web' ELSE 'store' END AS source,
         (p.platform = 'test' OR p.sandbox) AS test, false AS free,
         CASE WHEN p.status = 'refunded' THEN 0 ELSE 1 END AS kept
    FROM purchases p`;
/** Coins Bank sales and management's loads, at what they were booked for (jeton.mjs SALE_VALUES); a treat was free. */
const SALES = `
  WITH t AS (SELECT * FROM coin_transfers WHERE kind IN ('bank_sale', 'admin_load')),
  worth AS (${SALE_VALUES.replace('$1::bigint[]', 'ARRAY(SELECT id FROM t)')})
  SELECT 't' || t.id AS key, t.to_user AS user, t.created_at AS at, t.coins, w.kurus / 100 AS tl, 'bank' AS source,
         false AS test, (${treatSale('t')} OR (t.kind = 'admin_load' AND coalesce(t.value_tl, 0) = 0)) AS free,
         1 - least(coalesce(r.coins, 0), t.coins)::float8 / t.coins AS kept
    FROM t LEFT JOIN worth w ON w.id = t.id LEFT JOIN coin_transfers r ON r.reverses = t.id`;
/** Each buyer's balance 0, 1, 2 … $3 days before $2, newest first. */
const BALANCES = `${PLAN_PER_CALL}
  WITH cut AS MATERIALIZED (
    SELECT i, coalesce((SELECT g.id FROM ledger g WHERE g.created_at <= $2::timestamptz - make_interval(days => i) ORDER BY g.created_at DESC, g.id DESC LIMIT 1), 0) AS id FROM generate_series(0, $3::int) i)
  SELECT p.id, array_agg(coalesce((SELECT g.balance FROM ledger g WHERE g.user_id = p.id AND g.currency = 'coin' AND g.id <= c.id ORDER BY g.id DESC LIMIT 1), 0)::float8 ORDER BY c.i) AS balances
    FROM unnest($1::uuid[]) AS p(id) CROSS JOIN cut c GROUP BY 1`;

const n = (v) => Number(v ?? 0);
/** The kinds that may go either way keep their sign; every other one is written as how much moved. */
const sized = (kind, coins) => (kind === 'other' || kind === 'bank' ? n(coins) : Math.abs(n(coins)));

async function inTx(run, snapshot = false) {
  const c = await db.connect();
  try {
    await c.query(`BEGIN ${snapshot ? 'ISOLATION LEVEL REPEATABLE READ ' : ''}READ ONLY`);
    await c.query(`SET LOCAL statement_timeout = ${LIMIT_MS}`);
    const out = await run(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** One day of the ledger: Map user → { kinds, games, change, first, last }, and the day's loads. */
async function readDay(c, day) {
  const span = [new Date(startOf(day)), new Date(startOf(addDays(day, 1)))];
  const people = new Map();
  for (const r of (await c.query(MOVES, span)).rows) {
    let p = people.get(r.user);
    if (!p) people.set(r.user, (p = { kinds: {}, games: null, change: 0, first: null, last: null }));
    const coins = n(r.coins);
    p.kinds[r.kind] = (p.kinds[r.kind] ?? 0) + sized(r.kind, coins);
    p.change += coins;
    const [first, last] = [r.first.map(Number), r.last.map(Number)];
    if (!p.first || first[0] < p.first[0]) p.first = first;
    if (!p.last || last[0] > p.last[0]) p.last = last;
    if (r.game && r.kind.endsWith(':game')) {
      const g = ((p.games ??= {})[r.game] ??= { played: 0, won: 0 });
      if (r.kind === 'won:game') g.won += coins;
      else g.played -= coins;
    }
  }
  const rows = (await c.query(LOADS, span)).rows.map((r) => ({ user: r.user, at: r.at.getTime(), amount: Math.abs(n(r.amount)), back: n(r.amount) < 0, before: n(r.before), paid: n(r.paid), key: r.purchase ? `p${r.purchase}` : `t${r.transfer}` }));
  return { people, loads: rows.filter((r) => !r.back), undos: rows.filter((r) => r.back) };
}

/** The finished days read so far, by day; emptied of what is too old at each build. */
const kept = new Map();
let base = null;
let building = null;
let failed = null;
let progress = { done: 0, total: 0 };

async function build() {
  const first = (await db.query("SELECT now() AS now, (SELECT created_at FROM ledger WHERE currency = 'coin' ORDER BY id LIMIT 1) AS at")).rows[0];
  if (!first.at) return { at: Date.now(), now: first.now.getTime(), today: dayAt(first.now.getTime()), empty: true };
  const start = first.now.getTime();
  const oldest = [addDays(dayAt(start), 1 - HISTORY), dayAt(first.at.getTime())].sort().at(-1);
  for (const day of kept.keys()) if (day < oldest) kept.delete(day);
  const settled = dayList(oldest, addDays(dayAt(start), -1)).filter((d) => startOf(d) + DAY_MS + SETTLE_MS <= start);
  const missing = settled.filter((d) => !kept.has(d));
  progress = { done: 0, total: missing.length + 1 };
  for (const day of missing) {
    kept.set(day, await inTx((c) => readDay(c, day)));
    progress.done += 1;
  }

  const read = await inTx(async (c) => {
    const now = (await c.query('SELECT now() AS now')).rows[0].now.getTime();
    const today = dayAt(now);
    const days = new Map(kept);
    // Today, and a day that ended only now.
    for (const day of dayList(oldest, today)) if (!days.has(day)) days.set(day, await readDay(c, day));
    const out = new Map((await c.query(OUT, [testIdsOf(live().testIds) ?? []])).rows.map((r) => [r.id, r.why]));
    const buys = [...(await c.query(PURCHASES)).rows, ...(await c.query(SALES)).rows].map((r) => ({ ...r, at: r.at.getTime(), kept: n(r.kept), coins: Math.round(n(r.coins) * n(r.kept)), tl: n(r.tl) })).sort((a, b) => a.at - b.at);
    const whole = [firstWholeDay(first.at.getTime()), oldest].sort().at(-1);
    const before = dayList(addDays(today, -SAME_TIME_DAYS), addDays(today, -1)).filter((d) => d >= whole);
    const into = (now - startOf(today)) / 1000;
    const sameTime = before.length ? (await c.query(SAME_TIME, [before.map((d) => new Date(startOf(d))), into])).rows : [];
    const moved = [...new Set([...days.values()].flatMap((d) => [...d.people.keys()]))];
    const holding = new Map((await c.query('SELECT id, coins, deleted_at FROM users WHERE id = ANY($1::uuid[])', [moved])).rows.map((r) => [r.id, { coins: n(r.coins), gone: r.deleted_at && dayAt(r.deleted_at.getTime()) }]));
    const total = n((await c.query('SELECT coalesce(sum(coins), 0) AS n FROM users WHERE NOT (id = ANY($1::uuid[]))', [[...out.keys()]])).rows[0].n);
    const games = new Map((await c.query('SELECT g.id, p.name FROM provider_games g JOIN game_providers p ON p.id = g.provider')).rows.map((r) => [`api:${r.id}`, r.name]));
    const buyers = [...new Set(buys.filter((b) => !b.test && !b.free && !out.has(b.user)).map((b) => b.user))];
    const marks = Math.max(0, Math.min(MAX_SPAN, Math.floor((now - startOf(whole)) / DAY_MS)));
    const balances = new Map(buyers.length ? (await c.query(BALANCES, [buyers, new Date(now), marks])).rows.map((r) => [r.id, r.balances]) : []);
    return { now, today, days, out, buys, whole, before, sameTime, holding, total, games, balances };
  }, true);
  progress.done += 1;
  return shape(read);
}

/** What the page's answers are made from: everyone who counts, day by day. */
async function shape({ now, today, days, out, buys: all, whole, before, sameTime, holding, total, games, balances }) {
  const info = new Map(all.map((b) => [b.key, b]));
  const list = [...days.keys()].sort();
  const counted = all.filter((b) => !out.has(b.user) && !b.test && !b.free);
  const loads = list.flatMap((d) => days.get(d).loads);
  const beforeOf = new Map(loads.map((l) => [l.key, l.before]));
  // A sale given back is none on any day, the forecast's past ones included.
  const buys = counted.filter((b) => b.kept > 0).map((b) => ({ ...b, before: beforeOf.get(b.key) ?? null }));
  const firstBuy = new Map();
  for (const b of buys) if (!firstBuy.has(b.user)) firstBuy.set(b.user, b.at);

  /** A load's coins by kind: the paid part bought (voided as far as it didn't stand), the rest its gift; a treat all free, a test purchase all test. */
  const split = (l, to) => {
    const b = info.get(l.key);
    if (b?.test) to.test = (to.test ?? 0) + l.amount;
    else if (b?.free) to['free:promo'] = (to['free:promo'] ?? 0) + l.amount;
    else {
      const stood = Math.round(l.paid * (b?.kept ?? 1));
      to.bought = (to.bought ?? 0) + stood;
      to.voided = (to.voided ?? 0) + l.paid - stood;
      to['free:purchase'] = (to['free:purchase'] ?? 0) + l.amount - l.paid;
    }
  };
  /** Coins taken back, as the load they came with was split. */
  const unsplit = (l, to) => {
    const b = info.get(l.key);
    const paid = b?.test || b?.free ? 0 : l.paid;
    to['undo:bought'] = (to['undo:bought'] ?? 0) + paid;
    const rest = b?.test ? 'undo:test' : 'undo:free';
    to[rest] = (to[rest] ?? 0) + l.amount - paid;
  };
  const payersOf = (from, to) => {
    const who = new Map();
    let tl = 0;
    for (const b of buys) if (b.at >= from && b.at < to) {
      tl += b.tl;
      who.set(b.user, firstBuy.get(b.user) >= from);
    }
    const fresh = [...who.values()].filter(Boolean).length;
    return { tl, payersNew: fresh, payersAgain: who.size - fresh };
  };

  const moves = new Map();
  const byDay = new Map();
  const people = new Map();
  let [unknownIn, unknownOut] = [0, 0];
  for (const day of list) {
    const d = days.get(day);
    const kinds = {};
    const played = {};
    let spenders = 0;
    for (const [user, p] of d.people) {
      if (out.has(user)) continue;
      for (const [k, v] of Object.entries(p.kinds)) kinds[k] = (kinds[k] ?? 0) + v;
      unknownIn += Math.abs(p.kinds.other ?? 0) + Math.abs(p.kinds.bank ?? 0);
      unknownOut += p.kinds['spend:other'] ?? 0;
      if (Object.keys(p.kinds).some((k) => k.startsWith('spend:'))) spenders += 1;
      for (const [g, x] of Object.entries(p.games ?? {})) {
        const name = games.get(g) ?? 'Kaldırılan oyunlar';
        const to = (played[name] ??= { played: 0, won: 0 });
        to.played += x.played;
        to.won += x.won;
      }
      moves.has(user) ? moves.get(user).push([day, p.last[1]]) : moves.set(user, [[day, p.last[1]]]);
      const q = people.get(user) ?? { net: new Map(), change: 0, first: p.first, last: p.last };
      const net = figuresOf(p.kinds).net;
      q.net.set(day, { net, spent: Object.keys(p.kinds).some((k) => k.startsWith('spend:')) });
      q.change += p.change;
      if (p.first[0] < q.first[0]) q.first = p.first;
      if (p.last[0] > q.last[0]) q.last = p.last;
      people.set(user, q);
    }
    delete kinds.load;
    delete kinds['undo:load'];
    for (const l of d.loads) if (!out.has(l.user)) split(l, kinds);
    for (const l of d.undos) if (!out.has(l.user)) unsplit(l, kinds);
    const from = startOf(day);
    byDay.set(day, { day, ...figuresOf(kinds), ...payersOf(from, from + DAY_MS), spenders, games: played });
  }

  const gone = new Map([...holding].filter(([, h]) => h.gone).map(([id, h]) => [id, h.gone]));
  for (const x of activeBalance(moves, list, gone)) Object.assign(byDay.get(x.day), { balance: x.balance, active: x.active });
  // Each account's coins now against its first balance and everything the ledger says happened since.
  let [wrong, wrongCoins] = [0, 0];
  for (const [user, q] of people) {
    const off = (holding.get(user)?.coins ?? 0) - (q.first[1] + q.change);
    if (off) (wrong += 1), (wrongCoins += Math.abs(off));
  }

  // The same hours of the days before today, averaged.
  let same = null;
  if (before.length) {
    const kinds = {};
    for (const r of sameTime) if (!out.has(r.user)) kinds[r.kind] = (kinds[r.kind] ?? 0) + sized(r.kind, r.coins);
    delete kinds.load;
    const into = now - startOf(today);
    const early = before.map((d) => [startOf(d), startOf(d) + into]);
    for (const l of loads) if (!out.has(l.user) && early.some(([a, b]) => l.at >= a && l.at < b)) split(l, kinds);
    const f = figuresOf(kinds);
    const pay = early.map(([a, b]) => payersOf(a, b));
    const mean = (x) => Math.round(x / before.length);
    same = { days: before.length, ...Object.fromEntries(['bought', 'gross', 'net', 'free'].map((k) => [k, mean(f[k])])), tl: mean(pay.reduce((s, x) => s + x.tl, 0)), payers: Math.round((pay.reduce((s, x) => s + x.payersNew + x.payersAgain, 0) * 10) / before.length) / 10 };
  }

  // The week's net consumption before a mark, and whether coins moved on the two whole days before it: days that were
  // over by then only.
  const stateAt = (user, i) => {
    const day = addDays(today, -i);
    const q = people.get(user);
    let burn = 0;
    if (q) for (let k = 1; k <= 7; k++) burn += q.net.get(addDays(day, -k))?.net ?? 0;
    const known = Math.max(1, Math.min(7, daysBetween(moves.get(user)?.[0][0] ?? day, day)));
    return { balance: balances.get(user)?.[i] ?? 0, burn: Math.max(0, burn / known), live: !!q && (q.net.has(addDays(day, -1)) || q.net.has(addDays(day, -2))) };
  };
  const expected = await forecast({ now, start: startOf(whole), buys, stateAt });
  const why = [...out.values()];
  return {
    at: Date.now(), now, today, whole, list, byDay, buys, people, moves, holding, total, same, expected,
    out: Object.fromEntries(['bank', 'staff', 'test'].map((k) => [k, why.filter((x) => x === k).length])),
    check: { people: wrong, coins: wrongCoins, unknownIn, unknownOut },
  };
}

/**
 * The base of today, not older than KEEP_MS; the last one of the past hour when a newer read is slow or fails; null
 * while there is none. A read that failed is not run again for RETRY_MS: until then its error is the answer.
 */
async function current() {
  const age = base?.today === dayAt(Date.now()) ? Date.now() - base.at : Infinity;
  if (age < KEEP_MS) return base;
  const last = age < STALE_MS ? base : null;
  if (!building && failed && Date.now() - failed.at < RETRY_MS) {
    if (last) return last;
    throw failed.error;
  }
  building ??= build()
    .then((b) => ((failed = null), (base = b)))
    .catch((e) => {
      console.error('coin economy build failed', e?.code ?? '', e?.message);
      failed = { at: Date.now(), error: e };
      throw e;
    })
    .finally(() => (building = null));
  const work = building;
  let timer;
  const late = new Promise((r) => (timer = setTimeout(r, WAIT_MS)));
  try {
    return (await Promise.race([work, late])) ?? last;
  } catch (e) {
    if (last) return last;
    throw e;
  } finally {
    clearTimeout(timer);
    // One that fails after the wait is over is the next request's to report (`failed`).
    work.catch(() => {});
  }
}

const sumRows = (rows, pick) => rows.reduce((s, r) => s + (pick(r) ?? 0), 0);
const digits = (x, d) => (x === null || x === undefined ? null : Math.round(x * 10 ** d) / 10 ** d);

async function viewOf(b, { from, to }) {
  const whole = b.list.filter((d) => d >= b.whole && d < b.today && d <= to);
  const rows = whole.map((d) => b.byDay.get(d));
  const span = rows.filter((r) => r.day >= from);
  const end = whole.at(-1) ?? null;
  const [a, z] = [startOf(from), Math.min(startOf(addDays(to, 1)), b.now)];
  const inSpan = b.buys.filter((x) => x.at >= a && x.at < z);
  const everyone = byPerson(b.buys.filter((x) => x.at < z));
  const befores = inSpan.filter((x) => x.before !== null).map((x) => x.before);
  const gaps = gapsOf(everyone, a, z);
  const spread = (values, edges) => ({ n: values.length, median: digits(quantile(values, 0.5), 1), low: digits(quantile(values, 0.25), 1), high: digits(quantile(values, 0.75), 1), mean: values.length ? digits(values.reduce((s, v) => s + v, 0) / values.length, 1) : null, bins: histogram(values, edges) });

  const sums = Object.fromEntries(['bought', 'voided', 'gross', 'returned', 'won', 'net', 'played', 'gameWon', 'luckyPlayed', 'luckyWon', 'free', 'converted', 'undoBought', 'undoFree', 'undoTest', 'test', 'other', 'tl', 'spenders'].map((k) => [k, sumRows(span, (r) => r[k])]));
  const inner = (key) => Object.fromEntries(Object.keys(b.byDay.get(b.today)[key]).map((k) => [k, sumRows(span, (r) => r[key][k])]));
  const games = {};
  for (const r of span) for (const [name, x] of Object.entries(r.games)) {
    const g = (games[name] ??= { name, played: 0, won: 0 });
    g.played += x.played;
    g.won += x.won;
  }
  const rtp = (won, played) => (played > 0 ? digits((won * 100) / played, 1) : null);

  // The counted accounts' coins at the end of the last whole day, back from what they hold now.
  let bridge = null;
  if (span.length) {
    const closing = b.total - sumRows(b.list.filter((d) => d > end).map((d) => b.byDay.get(d)), changeOf);
    bridge = { from: span[0].day, to: end, opening: closing - sumRows(span, changeOf), closing };
  }
  const now = b.byDay.get(b.today);
  const running = to === b.today;

  // Who uses the most: net consumption a day, over the days they spent on.
  const users = [];
  if (span.length) for (const [user, q] of b.people) {
    let [net, days] = [0, 0];
    for (const [day, x] of q.net) if (day >= span[0].day && day <= end) {
      net += x.net;
      if (x.spent) days += 1;
    }
    if (days && net > 0) users.push({ user, perDay: Math.round(net / days), days, net, balance: b.holding.get(user)?.coins ?? 0 });
  }
  users.sort((x, y) => y.perDay - x.perDay);
  const top = topPayers(inSpan, PEOPLE_ROWS);
  const listed = users.slice(0, PEOPLE_ROWS);
  const names = new Map((await db.query('SELECT id, public_no, name FROM users WHERE id = ANY($1::uuid[])', [[...new Set([...top.rows, ...listed].map((x) => x.user))]])).rows.map((r) => [r.id, r]));
  const named = ({ user, ...x }) => ({ publicNo: publicNoOf(names.get(user)), name: names.get(user)?.name ?? null, ...x });

  return {
    ready: true,
    empty: false,
    asOf: new Date(b.now).toISOString(),
    today: b.today,
    from,
    to,
    firstDay: b.whole,
    lastDay: end,
    days: span.length,
    out: b.out,
    series: seriesOf(rows, from),
    running: running ? { ...Object.fromEntries(['bought', 'gross', 'net', 'returned', 'won', 'played', 'gameWon', 'free', 'tl', 'payersNew', 'payersAgain', 'spenders'].map((k) => [k, digits(now[k], 0)])), sameTime: b.same } : null,
    circulation: running ? { balance: now.balance, active: now.active } : end ? { balance: b.byDay.get(end).balance, active: b.byDay.get(end).active } : null,
    totals: sums,
    uses: inner('uses'),
    returns: inner('returns'),
    free: FREE.map((key) => ({ key, coins: sumRows(span, (r) => r.freeBy[key]) })),
    games: Object.values(games).filter((g) => g.played || g.won).sort((x, y) => y.played - x.played).map((g) => ({ ...g, rtp: rtp(g.won, g.played) })),
    rtp: rtp(sums.gameWon, sums.played),
    lucky: { played: sums.luckyPlayed, won: sums.luckyWon, rtp: rtp(sums.luckyWon, sums.luckyPlayed) },
    bridge,
    check: b.check,
    forecast: b.expected,
    before: spread(befores, BEFORE_EDGES),
    gaps: spread(gaps, GAP_EDGES),
    repeat: repeatRates(everyone, z),
    top: { ...top, share: digits(top.share, 1), rows: top.rows.map((x) => named({ ...x, share: digits(x.share, 1) })) },
    users: listed.map(named),
  };
}

export const coinEconomyRoutes = {
  async 'GET /api/admin/economy/analysis'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    let span;
    try {
      span = askedSpan(url.searchParams, dayAt(Date.now()));
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    let b;
    try {
      b = await current();
    } catch (e) {
      if (e?.code === '57014') throw new HttpError(503, 'Kayıtların okunması çok uzun sürdü; birkaç dakika sonra yeniden deneyin');
      throw e;
    }
    if (!b) return { ready: false, ...progress };
    if (b.empty) return { ready: true, empty: true, asOf: new Date(b.now).toISOString() };
    return viewOf(b, span);
  },
};
