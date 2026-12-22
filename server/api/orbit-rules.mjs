// Yörünge (orbit.mjs, docs/YORUNGE.md): the numbers of the live rocket. Pure: no database, no core.mjs.
//
// Fuel goes on board while the countdown runs, then the rocket climbs from 1,00× at e^(RATE · t) and blows up at the
// round's crash point. Who leaves before gets fuel × the multiplier at that moment; fuel still on board is lost.
// Every multiplier is an integer in hundredths (2,15× is 215), so the money never meets a rounding.
//
// The crash point is drawn before the round opens: c = ⌊ret · N / (d + 1)⌋ for a uniform draw d in 0…N−1, ret the share
// that goes back (100 − orbit_house_pct). Then P(c ≥ 100·x) ≤ ret% / x: leaving at any x, by hand or by itself, returns
// at most ret % on average, and about house % of the rounds blow up on the pad.

/** The provider and the game in API oyunları (migration 313): our own, so no provider's commission is due on it. */
export const ORBIT_PROVIDER = 'yorunge';
export const DRAW = 1_000_000;
/** The multiplier t seconds after launch is e^(RATE · t): 2× in 9,2 s, 10× in 31 s, 100× in 61 s, 500× in 83 s. */
export const RATE = 0.075;
export const AUTO_MIN = 101;
/** The fuel cans, as far as the games' lowest and highest spend (provider_min_bet, provider_max_bet) allow. */
export const CANS = Object.freeze([10, 50, 100, 500, 1_000, 5_000]);

/** Crash point in hundredths for a draw 0…DRAW−1, at most `max`; 0: it blows up on the pad. */
export function crashOf(d, retPct, max) {
  const c = Math.floor((retPct * DRAW) / (d + 1));
  return c < 100 ? 0 : Math.min(c, max);
}

/** The exact chance (0…1) that the crash point is at least `x` hundredths. */
export function reachChance(x, retPct, max) {
  if (x > max) return 0;
  return Math.min(DRAW, Math.floor((retPct * DRAW) / Math.max(x, 100))) / DRAW;
}

/** The multiplier in hundredths `ms` after launch, never rounded up. */
export const multAt = (ms, rate = RATE) => (ms <= 0 ? 100 : Math.floor(100 * Math.exp((rate * ms) / 1000) + 1e-9));

/** The first whole millisecond after launch at which the climb has reached `x` hundredths. */
export function msTo(x, rate = RATE) {
  if (x <= 100) return 0;
  let t = Math.ceil((1000 * Math.log(x / 100)) / rate);
  while (t > 0 && multAt(t - 1, rate) >= x) t--;
  while (multAt(t, rate) < x) t++;
  return t;
}

/** What `fuel` coins pay at `x` hundredths (whole coins, rounded down). */
export const payoutOf = (fuel, x) => Math.floor((fuel * x) / 100);

/** The most fuel one seat may take into a round: at 2× it still fits under the most a round pays a person. */
export const maxFuelOf = (maxBet, maxWin) => Math.min(maxBet, Math.floor(maxWin / 2));

/** The two fuels a person may fly at once (Tek / Çift). */
export const SEATS = 2;

/** Where a seat leaves by itself: its own target, the round's top, or where all the fuel its owner has in the round
    (`fuel`, both seats) has won the most a round pays: the two together never pass it, whichever leaves first. */
export const landOf = (fuel, auto, maxWin, max) => Math.min(auto ?? max, max, Math.floor((maxWin * 100) / fuel));

export const cansOf = (min, max) => {
  const out = CANS.filter((x) => x >= min && x <= max);
  return out.length || min > max ? out : [Math.max(1, min)];
};

/** An automatic escape from a request, in hundredths (an integer): null for none, undefined when invalid. */
export function autoOf(v, max) {
  if (v === null || v === undefined) return null;
  return Number.isSafeInteger(v) && v >= AUTO_MIN && v <= max ? v : undefined;
}
