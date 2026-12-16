// When the JS engine collects its garbage on purpose (lib/native-gc wires it to the phone).
//
// React Native keeps everything it draws twice: a small JS object, which Hermes counts, and a copy in native memory
// (the "shadow node": props, layout, children), which Hermes doesn't. Every commit (a chat line, a gift, a talking ring,
// someone joining) replaces copies, and the old ones are freed only when Hermes collects their small JS objects. Hermes
// collects its older objects when its own heap fills, and a busy room's JS garbage is a few kilobytes a commit, so it
// hardly ever does: measured on an emulator in a busy room (Dec 2026, docs/DENETIM.md › Bellek), the app went from 234
// to 454 MB in 12 minutes, while one full collection gave back most of what had grown. Play's numbers for the app
// (P50 424 MB, crashes out of memory in Fabric and Animated frames) look like the same thing.
//
// So, while the app is in front, a full collection once every `COLLECT_EVERY_MS`, when the JS thread is idle (not in
// the middle of a gesture or a transition) and only if the JS engine has worked since the last one (a screen standing
// still makes no such copies, and a collection holds the JS thread: 50 to 76 ms on the emulator); and one when the
// app goes to the background, where the phone ends apps that hold the most memory first. Measured the same way with
// this on: 205 MB on entering, then level at about 311 MB from the sixth minute to the twelfth.

export const COLLECT_EVERY_MS = 60_000;
/** How much the engine must have worked since the last collection for the next one (Hermes: young collections). */
export const MIN_WORK = 8;

export type CollectorDeps = {
  /** The engine's full collection; null where there is none (the web, an engine without it): nothing is started. */
  gc: (() => void) | null;
  /** Calls `fn` every `ms`; returns the stop. */
  every: (fn: () => void, ms: number) => () => void;
  /** Calls `fn` once the JS thread is idle; returns the cancel. */
  idle: (fn: () => void) => () => void;
  /** The app's state now: 'active' when it is in front. */
  state: () => string;
  /** Calls `fn` with each new state; returns the stop. */
  onState: (fn: (state: string) => void) => () => void;
  /** A count that goes up as the JS engine works (Hermes: its young collections); null where unknown: always collect. */
  work?: () => number | null;
};

/** Starts the collections; returns their stop. */
export function startCollector(d: CollectorDeps): () => void {
  const gc = d.gc;
  if (!gc) return () => {};
  const work = () => {
    try {
      return d.work?.() ?? null;
    } catch {
      return null;
    }
  };
  let workAtLast = work();
  const collect = () => {
    try {
      gc();
    } catch {
      // A failed collection is only memory not given back yet.
    }
    workAtLast = work();
  };
  const worked = () => {
    const now = work();
    return now === null || workAtLast === null || now - workAtLast >= MIN_WORK;
  };
  let cancelIdle: (() => void) | null = null;
  const stopEvery = d.every(() => {
    if (cancelIdle || d.state() !== 'active') return;
    cancelIdle = d.idle(() => {
      cancelIdle = null;
      if (d.state() === 'active' && worked()) collect();
    });
  }, COLLECT_EVERY_MS);
  let last = d.state();
  const stopState = d.onState((next) => {
    if (next === 'background' && last !== 'background') collect();
    last = next;
  });
  return () => {
    stopEvery();
    stopState();
    cancelIdle?.();
    cancelIdle = null;
  };
}
