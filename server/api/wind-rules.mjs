// Rüzgâr (wind.mjs, docs/RUZGAR.md): the numbers of the wheel in the rooms. Pure: no database, no core.mjs.
//
// Three wheels (arenas), a fixed price a turn, twelve slices each. A slice pays coins, the arena's JACKPOT fund, or one
// of three Çarşı prizes (a gift, a frame, an entry effect). Owners, 24 Dec 2026: of everything spent, 80 % goes out and
// 20 % stays, with what a gift brings its streamer counted too. So a turn's average is worked out from the prices of
// that moment, and two slices (LOW and EVEN) share what is left so that it comes out at exactly the share that goes back:
// a price changed in the panel moves the chances, never the share. All sums are integers in thousandths of a coin.
//
// Nothing here may ever be shown to a player: no chance, rate or limit is written in the game (owners).

/** The provider and the game in API oyunları (migration 339): our own, so no provider's commission is due on it. */
export const WIND_PROVIDER = 'ruzgar';
/** A turn's draw is uniform over this many. */
export const TOTAL = 1_000_000;
/** Turns bought at once. */
export const COUNTS = Object.freeze([1, 10, 50]);
export const SLICES = 12;
export const JACKPOT = 7;
/** What a coin slice pays, in thousandths of the turn's price; null: the JACKPOT or a prize. */
const PAYS = Object.freeze([200, null, 1_000, 25_000, 300, null, 3_000, null, 500, null, 2_000, 100_000]);
/** The two slices whose chances balance the wheel: one pays a fifth of the price, one the price itself. */
const LOW = 0;
const EVEN = 2;
/** A new JACKPOT fund starts at this many prices; every turn adds this share (thousandths) of its price. */
const SEED_PRICES = 20;
const FUND_SHARE = 30;
/**
 * What a won gift costs the house, times its price: sent to someone it brings them that much in diamonds, which count in
 * their weekly earnings, and the weekly bonus adds at most half (host-bonus-rules.mjs). The highest is reckoned.
 */
export const GIFT_COST = 1.5;

const gift = (key, id) => Object.freeze({ key, kind: 'gift', id });
const item = (key, kind, sku, days, extra) => Object.freeze({ key, kind, id: sku, days, ...extra });
/**
 * Arena → price, the chances (of TOTAL) of every slice but LOW and EVEN, and what stands on slices 1, 5 and 9. `key` is
 * the prize's picture on the page (website/ruzgar/img/esya). `ask`: whoever wins it is asked whether to give it to
 * someone, owned or not (an effect with a princess in it: owners).
 */
export const ARENAS = Object.freeze({
  kiyi: Object.freeze({
    price: 100,
    odds: Object.freeze([null, 15_000, null, 1_800, 220_000, 6_000, 25_000, 250, 220_000, 2_500, 70_000, 200]),
    prizes: Object.freeze({ 1: gift('zipi', 'a28'), 5: item('carklar', 'frame', 'sf27', 30), 9: item('hali', 'entry', 'se101', 7) }),
  }),
  acik: Object.freeze({
    price: 250,
    odds: Object.freeze([null, 10_000, null, 1_800, 220_000, 6_000, 25_000, 250, 220_000, 2_500, 70_000, 200]),
    prizes: Object.freeze({ 1: item('tramvay', 'entry', 'se98', 15), 5: item('atlantis', 'frame', 'sf68', 30), 9: gift('yuzuk', 'c13') }),
  }),
  okyanus: Object.freeze({
    price: 550,
    odds: Object.freeze([null, 10_000, null, 1_800, 220_000, 6_000, 25_000, 250, 220_000, 2_500, 70_000, 200]),
    prizes: Object.freeze({ 1: item('masal', 'entry', 'se8', 15, { ask: true }), 5: item('ejder', 'frame', 'sf105', 30), 9: gift('otomobil', 'a25') }),
  }),
});
/**
 * The day's free turn (owners, 30 Dec 2026: "sadece 1 yere", "kazanma şansı düşük olsun"): one turn of this wheel, at
 * chances of its own that no price moves and that leave the paid turns' share as it is. It never stops on the JACKPOT,
 * nor adds to it; about a quarter of a turn's price comes back on average, mostly as the smallest slice.
 */
export const FREE_ARENA = 'kiyi';
/** The free turn's coins in the ledger; the finance panel hears them by it (finance-sync.mjs). */
export const WIND_FREE_REASON = 'Rüzgâr: ücretsiz tur';
export const FREE_ODDS = Object.freeze([780_000, 100, 15_000, 10, 150_000, 100, 400, 0, 50_000, 100, 4_289, 1]);
/** The gifts the wheel gives (backpack.mjs bagGift: one is worth no more than its price on the shelf). */
export const WIND_GIFTS = new Set(Object.values(ARENAS).flatMap((a) => Object.values(a.prizes).filter((p) => p.kind === 'gift').map((p) => p.id)));

/** The least and the most coins one request may take, and the most its round may pay (times its stake) in the wallet. */
export const WIND_MIN_BET = Math.min(...Object.values(ARENAS).map((a) => a.price));
export const WIND_MAX_BET = Math.max(...Object.values(ARENAS).map((a) => a.price)) * Math.max(...COUNTS);
export const WIND_MAX_WIN_X = 5_000;

export const seedMilli = (arena) => ARENAS[arena].price * SEED_PRICES * 1_000;
export const shareMilli = (arena) => ARENAS[arena].price * FUND_SHARE;
/** The coins a slice pays; 0 on the JACKPOT and on a prize. */
export const coinsOf = (arena, s) => (ARENAS[arena].price * (PAYS[s] ?? 0)) / 1_000;

/**
 * The twelve chances (of TOTAL) at which a turn of `arena` gives back `backPct` % on average, with its prizes worth
 * `values` (slice → coins, a gift's before GIFT_COST) now; null when no pair of the two balancing slices can do that (a
 * price moved too far: that wheel waits, wind.mjs).
 */
export function oddsOf(arena, values, backPct) {
  const a = ARENAS[arena];
  let rest = TOTAL;
  // Thousandths of a coin over TOTAL turns: the fund's share of every turn, and its seed each time it is won.
  let out = shareMilli(arena) * TOTAL + a.odds[JACKPOT] * seedMilli(arena);
  for (let s = 0; s < SLICES; s++) {
    const w = a.odds[s];
    if (w === null) continue;
    rest -= w;
    const p = a.prizes[s];
    if (p) {
      const v = values[s];
      if (!(Number.isSafeInteger(v) && v > 0)) return null;
      out += w * v * (p.kind === 'gift' ? GIFT_COST * 1_000 : 1_000);
    } else if (s !== JACKPOT) out += w * coinsOf(arena, s) * 1_000;
  }
  const need = a.price * 10 * backPct * TOTAL - out;
  const low = coinsOf(arena, LOW) * 1_000;
  const even = coinsOf(arena, EVEN) * 1_000;
  const x = Math.round((rest * even - need) / (even - low));
  if (!(x >= 0 && x <= rest)) return null;
  return a.odds.map((w, s) => (s === LOW ? x : s === EVEN ? rest - x : w));
}

/** What a turn gives back on average with these chances, in percent (the panel and the tests). */
export function backOf(arena, odds, values) {
  let out = shareMilli(arena) * TOTAL + odds[JACKPOT] * seedMilli(arena);
  for (let s = 0; s < SLICES; s++) {
    const p = ARENAS[arena].prizes[s];
    if (p) out += odds[s] * values[s] * (p.kind === 'gift' ? GIFT_COST * 1_000 : 1_000);
    else if (s !== JACKPOT) out += odds[s] * coinsOf(arena, s) * 1_000;
  }
  return out / (ARENAS[arena].price * 10 * TOTAL);
}

/** The slice a draw 0…TOTAL−1 stops on. */
export function sliceAt(odds, d) {
  let left = d;
  for (let s = 0; s < SLICES; s++) {
    left -= odds[s];
    if (left < 0) return s;
  }
  throw new RangeError(`draw ${d}`);
}

/**
 * `count` turns: each first adds its share to the fund (`fund`, thousandths), then stops on a slice. The JACKPOT pays the
 * fund's whole coins and starts it again (what is under a coin stays in it). `draw()` → 0…TOTAL−1.
 * { slices, wins (coins of each turn, 0 on a prize), prizes (slice → times), coins, jackpot, fund }
 */
export function playTurns(arena, odds, count, fund, draw) {
  const slices = [];
  const wins = [];
  const prizes = {};
  let coins = 0;
  let jackpot = 0;
  for (let i = 0; i < count; i++) {
    fund += shareMilli(arena);
    const s = sliceAt(odds, draw());
    let win = 0;
    if (s === JACKPOT) {
      win = Math.floor(fund / 1_000);
      jackpot += win;
      fund = seedMilli(arena) + (fund - win * 1_000);
    } else if (ARENAS[arena].prizes[s]) prizes[s] = (prizes[s] ?? 0) + 1;
    else win = coinsOf(arena, s);
    slices.push(s);
    wins.push(win);
    coins += win;
  }
  return { slices, wins, prizes, coins, jackpot, fund };
}
