// Exact money arithmetic (Dec 2026, finance hardening; docs/PARA_DENETIMI.md › Kuruş hesabı). Coins and diamonds are
// whole numbers; rates and TL have two decimals. A JavaScript number holds neither 10.01 nor 49.37 exactly, so a sum
// like (10010 / 1000) * 100 came out 1000.9999999999999 and Math.floor made it $10.00 instead of $10.01, and
// Math.round(10.01 * 49.5 * 100) rounded 495.495 TL down to 495.49 instead of up to 495.50. Here every sum is worked
// out on integers (BigInt, so no size is too big) and rounded once, at the end:
//   - an amount owed to a person (TL paid, coins given) is never rounded up past what the rule gives;
//   - the TL of a payout rounds half up to the kuruş, as the bank transfer is written.
// Inputs are the numbers the routes already have (a rate like 49.37, TL per 1.000 coins like 220): each is turned into
// an integer of hundredths first; one with more than two decimals is refused (the registry never stores one).
// Pure: imports nothing; catalog.mjs and agency-lib.mjs build their sums from these.

const B = BigInt;

/** Hundredths of a non-negative value with at most two decimals (49.37 → 4937). Throws on anything else. */
export function hundredths(v, what = 'tutar') {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new RangeError(`${what} geçersiz: ${v}`);
  const c = Math.round(n * 100);
  // 49.37 * 100 is 4936.999999999999: within a millionth of a whole hundredth is that hundredth; further off is a third decimal.
  if (Math.abs(c - n * 100) > 1e-6 + Math.abs(n) * 1e-10) throw new RangeError(`${what} en çok iki ondalık olabilir: ${v}`);
  if (!Number.isSafeInteger(c)) throw new RangeError(`${what} çok büyük: ${v}`);
  return c;
}

/** A whole, non-negative count (diamonds, coins). */
function whole(v, what) {
  if (typeof v === 'bigint') {
    if (v < 0n) throw new RangeError(`${what} geçersiz: ${v}`);
    return v;
  }
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError(`${what} geçersiz: ${v}`);
  return B(v);
}
const positive = (v, what) => {
  const n = whole(v, what);
  if (n === 0n) throw new RangeError(`${what} sıfır olamaz`);
  return n;
};
/** floor(a / b) for a ≥ 0, b > 0. */
const floorDiv = (a, b) => a / b;
/** a / b rounded half up, for a ≥ 0, b > 0. */
const halfUp = (a, b) => (2n * a + b) / (2n * b);
const num = (x) => {
  const n = Number(x);
  if (!Number.isSafeInteger(n)) throw new RangeError(`sonuç çok büyük: ${x}`);
  return n;
};

/** The USD cents `diamonds` are worth at `perUsd` diamonds a dollar, rounded down (a request is never worth more). */
export const usdCentsOf = (diamonds, perUsd) => num(floorDiv(whole(diamonds, 'elmas') * 100n, positive(perUsd, 'elmas değeri')));

/**
 * The same in 1/10,000 diamonds (agency earnings, agency-lib.mjs e4; a reversal is negative), to the cent the way
 * Math.round always did it: half toward +∞ (2.5 → 3, −2.5 → −2).
 */
export const usdCentsOfE4 = (e4, perUsd) => {
  if (!Number.isSafeInteger(e4) && typeof e4 !== 'bigint') throw new RangeError(`elmas geçersiz: ${e4}`);
  const d = positive(perUsd, 'elmas değeri') * 10_000n;
  const a = 2n * B(e4) * 100n + d;
  const b = 2n * d;
  // floor(a / b) for any sign of a (BigInt division cuts toward zero).
  const q = a / b;
  return num(a % b !== 0n && a < 0n ? q - 1n : q);
};

/** Kuruş paid for `usdCents` at `rateCents` (TL per USD, in hundredths), rounded half up: the transfer's amount. */
export const tlKurusOfUsd = (usdCents, rateCents) => num(halfUp(whole(usdCents, 'USD') * whole(rateCents, 'kur'), 100n));

/** Kuruş `diamonds` are paid at `rateCents` and `perUsd`, rounded half up once (no cent rounding on the way). */
export const tlKurusOfDiamonds = (diamonds, rateCents, perUsd) =>
  num(halfUp(whole(diamonds, 'elmas') * whole(rateCents, 'kur'), positive(perUsd, 'elmas değeri')));

/** Kuruş for `coins` at `per1000Cents` (TL per 1.000 coins, in hundredths), rounded half up. */
export const tlKurusOfCoins = (coins, per1000Cents) => num(halfUp(whole(coins, 'jeton') * whole(per1000Cents, 'jeton değeri'), 1000n));

/**
 * Çevir: coins for `diamonds` at `usdTryCents` (TL a USD) and `coinValueCents` (TL per 1.000 coins), `perUsd` diamonds a
 * dollar, rounded down: diamonds / perUsd × usdTry × 1000 / coinValue.
 */
export const exchangeCoinsOf = (diamonds, usdTryCents, coinValueCents, perUsd) =>
  num(floorDiv(whole(diamonds, 'elmas') * whole(usdTryCents, 'kur') * 1000n, positive(perUsd, 'elmas değeri') * positive(coinValueCents, 'jeton değeri')));

/**
 * A Jeton Noktası buying a host's diamonds: their TL value at `rateCents` plus `feeBps` (1/10,000; 300 = 3 %), in coins
 * at `coinValueCents`, rounded down.
 */
export const bankCoinsOf = (diamonds, coinValueCents, rateCents, perUsd, feeBps) =>
  num(
    floorDiv(
      whole(diamonds, 'elmas') * whole(rateCents, 'kur') * 1000n * (10_000n + whole(feeBps, 'komisyon')),
      positive(perUsd, 'elmas değeri') * positive(coinValueCents, 'jeton değeri') * 10_000n,
    ),
  );

/** Hundredths as the two-decimal number the database and the app read (4937 → 49.37). */
export const fromHundredths = (c) => num(c) / 100;
