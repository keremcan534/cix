// Jeton Ekonomisi ve Satış Tahmini (docs/JETON_EKONOMISI.md; owners, 28 Dec 2026): what each coin row of the ledger is,
// and the sums, averages and spreads the page shows. Pure: no database, no clock; coin-economy.mjs reads the rows.
//
// Every coin row is one kind, and the kinds add up to the balance:
//   closing = opening + bought + voided + free + converted + test + other − undo − net
//   net (net tüketim) = spend:* − back:* − won:*
// - load        coins that came with a purchase or a Coins Bank sale: split into bought and free by its lots; what a
//               refund or a taken-back load undid later is voided, never bought (a sale that didn't stand is no sale)
// - free:*      given without a payment, by source
// - won:*       won back in the API games and Şanslı hediye
// - back:*      a spend given back (a cancelled game turn, a bond not accepted, a message not answered, an item removed)
// - converted   one's own diamonds turned into coins
// - undo:*      coins taken back (a store refund, a wrong load, a revoked reward); undo:load is split as its load was
// - spend:*     what coins were spent on; one this list doesn't know is spend:other, never lost
// - bank        a Coins Bank account's own stock (such accounts are left out before anything is added up)
// - other       coins in from a source this list doesn't know: the page says so in red

export const TZ = 'Europe/Istanbul';
/** The moving averages, in finished days. */
export const WINDOWS = [3, 7, 14];
/** Active: a coin movement within this many days. */
export const ACTIVE_DAYS = 14;
/** How far back the page goes, in whole days before today. */
export const MAX_SPAN = 90;
/** What coins are spent on, in the page's order. */
export const USES = ['gift', 'game', 'lucky', 'shop', 'talk', 'bond', 'family', 'other'];
export const FREE = ['welcome', 'invite', 'task', 'family', 'rocket', 'wheel', 'purchase', 'promo', 'room', 'reward'];
/** coin_lots channels a payment made. */
export const PAID_CHANNELS = ['google', 'apple', 'web', 'jeton_noktasi'];

/** SQL: the kind of coin row `g` (ledger). Refs with ':' are the server's own, so nobody can write one to be miscounted. */
export const kindSql = (g) => `CASE
  WHEN ${g}.channel = 'toptan' AND ${g}.amount > 0 OR ${g}.ref LIKE 'jeton-toptan-geri:%' OR ${g}.reason IN ('Jeton Noktası satışı', 'Yönetim jeton yüklemesi') THEN 'bank'
  WHEN ${g}.amount > 0 THEN CASE
    WHEN ${g}.detail ? 'purchase' OR (${g}.channel = 'jeton_noktasi' AND ${g}.detail ? 'transfer') THEN 'load'
    WHEN ${g}.detail ? 'stake' OR (${g}.ref LIKE 'gp:%:k' AND ${g}.channel = 'oyun' AND ${g}.reason LIKE '%: iade') THEN 'back:game'
    WHEN ${g}.ref LIKE 'bond:%:iade' THEN 'back:bond'
    WHEN ${g}.ref LIKE 'msg:%:iade' THEN 'back:talk'
    WHEN ${g}.detail ? 'refundOf' OR ${g}.detail ? 'refund' THEN 'back:shop'
    WHEN ${g}.channel = 'oyun' THEN 'won:game'
    WHEN ${g}.channel = 'ugurlu' AND (${g}.ref LIKE 'lucky:%' OR ${g}.reason LIKE 'Şanslı%') THEN 'won:lucky'
    WHEN ${g}.channel = 'ugurlu' AND ${g}.ref LIKE 'wind:free:%' THEN 'free:wheel'
    WHEN ${g}.channel = 'ugurlu' THEN 'free:rocket'
    WHEN ${g}.channel = 'hosgeldin' OR ${g}.reason LIKE 'Hoş geldin%' THEN 'free:welcome'
    WHEN ${g}.channel = 'davet' OR ${g}.reason LIKE 'Davet ödülü%' THEN 'free:invite'
    WHEN ${g}.channel IN ('odul', 'gorev') AND ${g}.reason LIKE 'Görev ödülü%' THEN 'free:task'
    WHEN ${g}.channel IN ('odul', 'gorev') AND ${g}.reason LIKE 'Aile sandığı%' THEN 'free:family'
    WHEN ${g}.channel IN ('odul', 'gorev') THEN 'free:reward'
    WHEN ${g}.channel = 'tanitim' THEN 'free:promo'
    WHEN ${g}.channel IN ('bonus', 'kampanya') THEN 'free:purchase'
    WHEN ${g}.channel = 'canta' THEN 'free:room'
    WHEN ${g}.channel IN ('cevir', 'bozdurma') THEN 'converted'
    WHEN ${g}.channel = 'test' THEN 'test'
    ELSE 'other' END
  WHEN ${g}.ref LIKE 'refund:%' OR ${g}.ref LIKE 'web-recover:%' THEN 'undo:load'
  WHEN ${g}.ref LIKE 'jeton-geri:%' THEN CASE WHEN ${g}.channel = 'tanitim' THEN 'undo:free' ELSE 'undo:load' END
  WHEN ${g}.detail ? 'revoked' THEN 'undo:free'
  WHEN ${g}.detail->>'game' LIKE 'api:%' THEN 'spend:game'
  WHEN ${g}.ref LIKE 'lucky:%' THEN 'spend:lucky'
  WHEN ${g}.detail ? 'bondKind' THEN 'spend:bond'
  WHEN ${g}.detail ? 'oneOnOne' OR ${g}.detail ? 'privateAlbum' THEN 'spend:talk'
  WHEN ${g}.reason LIKE 'Hediye gönderildi%' THEN 'spend:gift'
  WHEN ${g}.reason LIKE 'Aile kurma%' THEN 'spend:family'
  WHEN ${g}.detail ?| ARRAY['sku', 'decor', 'animation', 'seatColor', 'vipExtend'] OR ${g}.reason LIKE 'Mağaza hediyesi%' THEN 'spend:shop'
  ELSE 'spend:other' END`;

const DAY_MS = 864e5;
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '') && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
/** `day` (YYYY-MM-DD) moved by `n` days. */
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
/** Every day from `a` to `b`, both in; empty when b is before a. */
export const dayList = (a, b) => Array.from({ length: Math.max(0, daysBetween(a, b) + 1) }, (_, i) => addDays(a, i));
/** Turkey's day of a moment (no summer time there since 2016). */
export const dayAt = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 10);
/** When Turkey's `day` starts, in ms. */
export const startOf = (day) => Date.parse(`${day}T00:00:00Z`) - 3 * 3600e3;

/**
 * The first day that counts as whole: the day of the first record, when that came within its first hour (the live data
 * was emptied at 00.37 on 5 Dec 2026), else the day after.
 */
export const firstWholeDay = (firstMs) => {
  const day = dayAt(firstMs);
  return firstMs - startOf(day) <= 3600e3 ? day : addDays(day, 1);
};

/** The span asked for (?from=&to=, Turkey's days, both in): the last 30 whole days and today without one. Throws in Turkish. */
export function askedSpan(params, today) {
  const to = params.get('to') || today;
  const from = params.get('from') || addDays(to, -30);
  if (!isDay(from) || !isDay(to)) throw new Error('Başlangıç ve bitiş YYYY-AA-GG biçiminde birer tarih olmalı');
  if (from > to) throw new Error('Bitiş günü başlangıçtan önce olamaz');
  if (from > today) throw new Error('Bu dönem henüz başlamadı');
  const oldest = addDays(today, -MAX_SPAN);
  if (from < oldest) throw new Error(`Bu sayfa son ${MAX_SPAN} günü gösterir; en erken ${oldest.split('-').reverse().join('.')} seçilebilir`);
  return { from, to: to > today ? today : to };
}

/** The page's figures of some rows' sums by kind ({ kind: coins, all positive }; the loads and what undid them already split). */
export function figuresOf(k) {
  const v = (x) => k[x] ?? 0;
  const uses = Object.fromEntries(USES.map((u) => [u, v(`spend:${u}`) - v(`back:${u}`) - v(`won:${u}`)]));
  const sum = (group, keys) => keys.reduce((s, x) => s + v(`${group}:${x}`), 0);
  const gross = sum('spend', USES);
  const returned = sum('back', USES);
  const won = sum('won', USES);
  return {
    bought: v('bought'),
    voided: v('voided'),
    gross,
    returned,
    won,
    net: gross - returned - won,
    uses,
    returns: { game: v('back:game'), bond: v('back:bond'), talk: v('back:talk'), shop: v('back:shop') },
    played: v('spend:game') - v('back:game'),
    gameWon: v('won:game'),
    luckyPlayed: v('spend:lucky') - v('back:lucky'),
    luckyWon: v('won:lucky'),
    free: sum('free', FREE),
    freeBy: Object.fromEntries(FREE.map((f) => [f, v(`free:${f}`)])),
    converted: v('converted'),
    undoBought: v('undo:bought'),
    undoFree: v('undo:free'),
    undoTest: v('undo:test'),
    test: v('test'),
    other: v('other') + v('bank'),
  };
}
/** What the figures change the balance by. */
export const changeOf = (f) => f.bought + f.voided + f.free + f.converted + f.test + f.other - f.undoBought - f.undoFree - f.undoTest - f.net;

const over = (a, b) => (b > 0 ? a / b : null);
const round = (x, d = 0) => (x === null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/** Each figure of a day: [key, digits, of a list of whole days (a sum's mean, a ratio of the sums)]. */
const sumOf = (rows, k) => rows.reduce((s, r) => s + (r[k] ?? 0), 0);
const mean = (k) => (rows) => sumOf(rows, k) / rows.length;
const SERIES = [
  ...['bought', 'gross', 'net', 'returned', 'won', 'played', 'gameWon', 'free', 'tl', 'payersNew', 'payersAgain'].map((k) => [k, k.startsWith('payers') ? 1 : 0, mean(k)]),
  ['balance', 0, mean('balance')],
  ['active', 0, mean('active')],
  // Bought ÷ net consumption, what games gave back, and net consumption a person: nothing to divide by, no figure.
  ['ratio', 2, (rows) => over(sumOf(rows, 'bought'), sumOf(rows, 'net'))],
  ['rtp', 1, (rows) => { const x = over(sumOf(rows, 'gameWon'), sumOf(rows, 'played')); return x === null ? null : x * 100; }],
  ['perUser', 0, (rows) => over(sumOf(rows, 'net'), sumOf(rows, 'spenders'))],
  // How many days the active people's balance lasts at that window's daily net consumption, with nothing sold.
  ['runway', 1, (rows) => { const net = sumOf(rows, 'net') / rows.length; return over(rows.at(-1).balance ?? 0, net); }],
];

/**
 * The daily rows with their moving averages: `rows` the whole days in order, without a gap, from the first one there is;
 * those from `from` on come out, each { day, bought, bought_3, bought_7, bought_14, … }. A window that reaches back
 * before the first day has no figure (null).
 */
export function seriesOf(rows, from) {
  const out = [];
  rows.forEach((r, i) => {
    if (r.day < from) return;
    const x = { day: r.day };
    for (const [key, digits, of] of SERIES) {
      x[key] = round(of([r]), digits);
      for (const w of WINDOWS) x[`${key}_${w}`] = i + 1 >= w ? round(of(rows.slice(i + 1 - w, i + 1)), digits) : null;
    }
    out.push(x);
  });
  return out;
}

/**
 * The active people's balance and number at the end of each day of `days`. `moves`: Map user → [[day, closing balance]],
 * days ascending, only days with a movement; `gone`: Map user → the day the account was deleted (its coins are out of
 * circulation from then on). A person counts from a movement until ACTIVE_DAYS later.
 */
export function activeBalance(moves, days, gone = new Map()) {
  const at = new Map(days.map((d, i) => [d, i]));
  const [first, last] = [days[0], days.at(-1)];
  const coins = new Float64Array(days.length + 1);
  const people = new Float64Array(days.length + 1);
  for (const [user, list] of moves) {
    const end = gone.get(user) ?? null;
    list.forEach(([day, balance], i) => {
      // [day, until): from this movement to the next one, or until it is too old.
      let until = addDays(day, ACTIVE_DAYS);
      if (list[i + 1] && list[i + 1][0] < until) until = list[i + 1][0];
      if (end && end < until) until = end;
      if (day > last || until <= first || until <= day) return;
      const a = at.get(day < first ? first : day);
      const b = until > last ? days.length : at.get(until);
      coins[a] += balance;
      coins[b] -= balance;
      people[a] += 1;
      people[b] -= 1;
    });
  }
  let [c, p] = [0, 0];
  return days.map((day, i) => ({ day, balance: (c += coins[i]), active: (p += people[i]) }));
}

/** The q-th quantile (0–1) between the two nearest values; null with none. */
export function quantile(values, q) {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const x = (v.length - 1) * q;
  const lo = Math.floor(x);
  return v[lo] + (v[Math.min(lo + 1, v.length - 1)] - v[lo]) * (x - lo);
}
/** How many values fall in each bin: `edges` are the bins' upper ends (in it), the last bin everything above. */
export function histogram(values, edges) {
  const bins = [...edges.map((to) => ({ to, n: 0 })), { to: null, n: 0 }];
  for (const v of values) bins[edges.findIndex((e) => v <= e) === -1 ? edges.length : edges.findIndex((e) => v <= e)].n += 1;
  return bins;
}

/** Balance right before a purchase, coins. */
export const BEFORE_EDGES = [50, 100, 250, 500, 1000];
/** Time between two purchases, days. */
export const GAP_EDGES = [1, 2, 4, 7, 14];

/** Purchases by person, each list in time order. `buys`: [{ user, at (ms), … }]. */
export function byPerson(buys) {
  const m = new Map();
  for (const b of buys) m.has(b.user) ? m.get(b.user).push(b) : m.set(b.user, [b]);
  for (const l of m.values()) l.sort((a, b) => a.at - b.at);
  return m;
}
/** The days between each purchase and the same person's one before it, for purchases in [from, to). */
export function gapsOf(people, from = -Infinity, to = Infinity) {
  const out = [];
  for (const l of people.values()) for (let i = 1; i < l.length; i++) if (l[i].at >= from && l[i].at < to) out.push((l[i].at - l[i - 1].at) / DAY_MS);
  return out;
}
/**
 * Who bought again: of everyone who ever bought, and within `w` days of the first purchase among those whose first was
 * at least `w` days ago (someone newer has not had the time yet).
 */
export function repeatRates(people, now, windows = [1, 3, 7, 14]) {
  const all = [...people.values()];
  return {
    buyers: all.length,
    again: all.filter((l) => l.length > 1).length,
    within: windows.map((days) => {
      const ripe = all.filter((l) => l[0].at <= now - days * DAY_MS);
      return { days, of: ripe.length, again: ripe.filter((l) => l[1] && l[1].at - l[0].at <= days * DAY_MS).length };
    }),
  };
}

/** What each person paid (`tl`) and the first `n` people's share of all of it. */
export function topPayers(buys, n = 20) {
  const m = new Map();
  for (const b of buys) {
    const x = m.get(b.user) ?? { user: b.user, tl: 0, coins: 0, count: 0 };
    x.tl += b.tl;
    x.coins += b.coins;
    x.count += 1;
    m.set(b.user, x);
  }
  const all = [...m.values()].filter((x) => x.tl > 0).sort((a, b) => b.tl - a.tl || b.coins - a.coins);
  const total = all.reduce((s, x) => s + x.tl, 0);
  const rows = all.slice(0, n);
  const top = rows.reduce((s, x) => s + x.tl, 0);
  return { payers: all.length, total: round(total, 2), top: round(top, 2), share: over(top * 100, total), rows: rows.map((x) => ({ ...x, tl: round(x.tl, 2), share: over(x.tl * 100, total) })) };
}
