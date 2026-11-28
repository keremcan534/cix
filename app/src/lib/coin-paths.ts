// Where the coins of a burst or a shower fly (components/fx/coins): pure, so a test can pin them.

/**
 * One coin of a burst or a shower, as fractions the layer scales to its own size: where it starts and ends across
 * the width (0…1), how high it rises (0…1 of the height; a shower's coins don't rise), when in the show it sets off
 * (0…1) and how much it turns. A burst's coin also flies up or down (`dy`, a part of the height) and may leave the
 * stage: it is thrown at the viewer. Drawn from `rnd` (0…1) so a test can pin them.
 */
export type CoinPath = { x0: number; x1: number; rise: number; delay: number; turns: number; size: number; dy?: number };

export function coinPaths(n: number, kind: 'fountain' | 'rain' | 'burst', rnd: () => number = Math.random): CoinPath[] {
  return Array.from({ length: Math.max(0, Math.floor(n)) }, (_, i) => {
    if (kind === 'burst') {
      // An explosion from the middle: every way round, a little off its share of the circle, out past the edge.
      const a = (i / Math.max(1, n)) * Math.PI * 2 + (rnd() - 0.5) * 0.6;
      const d = 0.55 + rnd() * 0.4;
      return { x0: 0.5, x1: 0.5 + Math.cos(a) * d, dy: Math.sin(a) * d * 0.8, rise: 0, delay: rnd() * 0.08, turns: 1 + rnd() * 2.5, size: 18 + Math.round(rnd() * 14) };
    }
    if (kind === 'rain') {
      const x0 = rnd();
      return { x0, x1: Math.min(1, Math.max(0, x0 + (rnd() - 0.5) * 0.18)), rise: 0, delay: (i / Math.max(1, n)) * 0.62 + rnd() * 0.04, turns: 1 + rnd() * 2, size: 18 + Math.round(rnd() * 14) };
    }
    // A fountain opens like a fan from the middle: the further out a coin lands, the lower it flies.
    const side = (i % 2 ? 1 : -1) * (0.08 + rnd() * 0.42);
    return { x0: 0.5 + (rnd() - 0.5) * 0.06, x1: 0.5 + side, rise: 0.35 + rnd() * 0.4, delay: rnd() * 0.18, turns: 0.5 + rnd() * 1.5, size: 16 + Math.round(rnd() * 10) };
  });
}
