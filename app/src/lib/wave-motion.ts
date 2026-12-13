// The voice waves' moving shapes as numbers (components/room/wave-skia draws them with Skia on the UI thread, each
// frame). A wave lives in a thin band round the face: outside it on a seat (its cell lets it go `reach` px past the
// face, lib/seat-cell ringReach), or, on a face that wears a picture frame, inside the frame's hole over the photo's
// rim (the frame never covers the wave, the wave never covers the frame). Every function here is a worklet and pure,
// so the tests check that nothing leaves its band.

/**
 * Where a wave is drawn: the centre (px, in its canvas), the ring's base radius (its middle line at rest), which way the
 * voice takes it (+1 out past the face, -1 in over the photo's rim), how far (px) its middle line may go that way, and
 * the ring's width at rest.
 */
export type Band = { c: number; rb: number; dir: 1 | -1; travel: number; w: number };

export function clamp01(x: number) {
  'worklet';
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** The radius `u` of the way along the band (0: at rest, 1: as far as the voice may take it). */
export function along(b: Band, u: number) {
  'worklet';
  return b.rb + b.dir * clamp01(u) * b.travel;
}

/**
 * The band a wave may use on a seat: outside the face (`size` px), `reach` px past it at most, its ring `w` wide at rest
 * just outside the face (`gap` px off it). The canvas is the face plus the reach each way.
 */
export function outsideBand(size: number, reach: number, w: number, gap = 1): { side: number; band: Band } {
  const rb = size / 2 + gap + w / 2;
  // The middle line's travel: at full voice the ring's outer edge is at the edge of the reach (a seat with less room
  // than the ring itself: 1 px past the ring at rest, as the plain ring is drawn there).
  const travel = Math.max(1, reach - gap - w);
  const side = Math.ceil(2 * (rb + travel + w / 2));
  return { side, band: { c: side / 2, rb, dir: 1, travel, w } };
}

/**
 * The band inside a picture frame's hole (`disc`: the photo's part that shows, px): a thinner ring (three quarters of a
 * seat's) on the photo's rim, the voice taking it a little further in (a tenth of the hole's radius, at least 1.5 px):
 * at full voice it covers at most about a quarter of the photo's radius. The canvas is the hole.
 */
export function insideBand(disc: number, w: number): { side: number; band: Band } {
  const rd = disc / 2;
  const t = Math.max(2, Math.round(w * 0.75));
  return { side: disc, band: { c: rd, rb: rd - 0.5 - t / 2, dir: -1, travel: Math.max(1.5, rd * 0.1), w: t } };
}

/** A speaking-like level from the clock (ms) for the shop's sample: syllables (about four a second) in phrases with pauses. */
export function talkLevel(t: number) {
  'worklet';
  const phrase = 0.5 + 0.5 * Math.sin(t / 900);
  const syll = 0.5 + 0.5 * Math.sin(t / 38 + 2 * Math.sin(t / 260));
  return clamp01(phrase < 0.16 ? 0.06 : 0.12 + 0.88 * syll * (0.45 + 0.55 * phrase));
}

/** A number in [0, 1) from any number, always the same for the same one. */
export function hash(x: number) {
  'worklet';
  const s = Math.sin(x * 127.1 + 311.7) * 43_758.5453;
  return s - Math.floor(s);
}

/**
 * Ses dalgası (flow): how far along the band the wave's line is at angle `a` (radians) at time `t` (ms) for a loudness
 * `amp` (0..1); `k` shifts a second line's phase. Whole numbers of crests, so the line closes round the face.
 */
export function flow(a: number, t: number, amp: number, k: number) {
  'worklet';
  const n = 0.5 * Math.sin(6 * a + t * 0.0042 + k) + 0.3 * Math.sin(11 * a - t * 0.0063 + 2 * k) + 0.2 * Math.sin(17 * a + t * 0.009 - k);
  return clamp01((0.1 + 0.9 * amp) * (0.5 + 0.5 * n));
}

/** Ekolayzır: bar `i` of `n`'s height along the band (0..1): neighbours move together like a spectrum's, louder higher. */
export function bar(i: number, n: number, t: number, amp: number) {
  'worklet';
  const a = (i / n) * Math.PI * 2;
  const s = 0.5 + 0.5 * Math.sin(3 * a + t * 0.006) * Math.cos(5 * a - t * 0.0047);
  const j = 0.5 + 0.5 * Math.sin(t * 0.019 + i * 2.39);
  return clamp01(0.1 + amp * (0.45 * s + 0.55 * j) * 1.15);
}

/** A particle of Yıldız tozu: its own place on the ring, speed, distance out, size and twinkle. */
export type Mote = { ph: number; speed: number; out: number; size: number; tw: number };
/** `n` particles, the same every time. */
export function motes(n: number, seed = 1): Mote[] {
  return Array.from({ length: n }, (_, i) => ({
    ph: hash(seed * 13 + i * 1.7) * Math.PI * 2,
    // Radians per ms: most turn slowly one way, a few faster.
    speed: (0.00035 + hash(seed * 7 + i * 2.3) * 0.0009) * (hash(i * 5.1 + seed) < 0.8 ? 1 : -1),
    out: hash(seed * 3 + i * 3.1),
    size: 0.55 + 0.45 * hash(seed * 11 + i * 0.7),
    tw: hash(seed * 17 + i * 4.3) * Math.PI * 2,
  }));
}

/** A heartbeat (Kalp atışı): the progress (0..1) of the ripple that left at beat `k` (0 or 1) of the period, or -1 between. */
export function beat(t: number, period: number, k: 0 | 1) {
  'worklet';
  const p = (t % period) / period - (k ? 0.16 : 0);
  return p < 0 || p > 0.5 ? -1 : p / 0.5;
}

/** The ring's thump with the heartbeat: 1 at rest, a little more on each beat (0..1 of the band). */
export function thump(t: number, period: number) {
  'worklet';
  const p = (t % period) / period;
  const one = (x: number, at: number, w: number) => Math.max(0, 1 - Math.abs(x - at) / w);
  return Math.max(one(p, 0.06, 0.06), 0.7 * one(p, 0.22, 0.06));
}

/** Elektrik: how far along the band point `i` of a crackling line is in step `step` (a new shape every few frames). */
export function jag(i: number, step: number, seed: number, amp: number) {
  'worklet';
  const h = hash(i * 3.7 + step * 19.3 + seed * 101.1);
  return clamp01(0.15 + (0.25 + 0.75 * amp) * h * 0.95);
}

/**
 * Hareketli halka's picture (the 30 waves, server/api/anim-waves): the face's edge is at ANIM_FACE of the picture's half
 * side, its main line at ANIM_LINE, its light reaches ANIM_OUT (the edge of what is drawn).
 */
export const ANIM_FACE = 0.647;
export const ANIM_LINE = 0.68;
export const ANIM_OUT = 0.955;
/**
 * The scale at rest and at full voice of a moving ring round a face of `size` px (its picture `size / ANIM_FACE` wide):
 * on a seat its light stays within `reach` px past the face at full voice and its main line never goes under the
 * photo (a seat with very little reach: the line on the photo's edge, still); inside a frame's hole it fills the hole.
 */
export function animScale(size: number, reach: number, inside?: boolean) {
  const half = size / 2 / ANIM_FACE;
  if (inside) return { rest: 0.97 * (size / 2 / (half * ANIM_OUT)), full: size / 2 / (half * ANIM_OUT) };
  const full = Math.min(1, (size / 2 + reach) / (half * ANIM_OUT));
  // The main line a little past the face.
  const least = (ANIM_FACE + 0.012) / ANIM_LINE;
  return { rest: Math.min(full, Math.max(least, full * 0.95)), full };
}
