// The embers rising behind a gold surface (ambient-gold.native): fixed once from a seed, so every phone draws the same.

/** A small seeded random (mulberry32), so every phone draws the same embers. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The embers rising all the time: where across, how fast a climb (ms), where in it, how far they sway, size. */
export function makeRising(n: number, seed = 11) {
  const r = seeded(seed);
  return Array.from({ length: n }, () => ({ x: r(), period: 2600 + r() * 2800, phase: r(), sway: 6 + r() * 22, size: 0.9 + r() * 1.9, color: r() < 0.6 ? 0 : 1 }));
}
