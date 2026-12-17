// When the JS engine collects its garbage on purpose (lib/native-gc wires it to the phone).
//
// React Native keeps everything it draws twice: a small JS object, which Hermes counts, and a copy in native memory
// (the "shadow node": props, layout, children), which Hermes doesn't. Every commit (a chat line, a gift, a talking ring,
// someone joining) replaces copies, and the old ones are freed only when Hermes collects their small JS objects in a
// full (old-generation) collection. Hermes starts one when its own heap fills; a room whose JS makes little garbage of
// its own hardly ever fills it: measured on an emulator in such a room (Dec 2026, docs/DENETIM.md › Bellek), the app
// went from 234 to 454 MB in 12 minutes, while one full collection gave back most of what had grown. In a busy voice
// room the voice connection's own JS work fills the heap and Hermes collects by itself; a collection of ours there
// gave nothing back and only held the JS thread (30 to 150 ms on the emulator).
//
// So, while the app is in front, a full collection once every `COLLECT_EVERY_MS`, when the JS thread is idle (not in
// the middle of a gesture or a transition), only if the JS engine has worked in that minute (a screen standing still
// makes no such copies) and Hermes made no full collection of its own in it; and one when the app goes to the
// background, where the phone ends apps that hold the most memory first. Measured the same way with this on: 205 MB on
// entering, then level at about 311 MB from the sixth minute to the twelfth.
//
// Never while a gift or an effect plays (lib/fx-busy): a full collection holds the JS thread, and forced in the middle
// of each effect on an emulator (Dec 2026, docs/DENETIM.md › Hediye efektleri) it held it 57 to 676 ms and once kept a
// gift's video off the screen past the moment it shows without one. The minute's collection is tried again every
// `BUSY_RETRY_MS` until the screen is free of them.

export const COLLECT_EVERY_MS = 60_000;
/** How much the engine must have worked since the last collection for the next one (Hermes: young collections). */
export const MIN_WORK = 8;
/** How soon a collection put off by a playing gift or effect is tried again. */
export const BUSY_RETRY_MS = 2_000;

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
  /** A count that goes up as the JS engine works (Hermes: its collections); null where unknown: always collect. */
  work?: () => number | null;
  /** The engine's full collections so far, ours included (Hermes: old-generation ones); null where unknown. */
  full?: () => number | null;
  /** Whether a gift or an effect plays now (lib/fx-busy): the collection waits until none does. */
  busy?: () => boolean;
  /** Calls `fn` once after `ms`; returns the cancel. Without it a collection put off by `busy` waits for the next minute. */
  after?: (fn: () => void, ms: number) => () => void;
};

/** Starts the collections; returns their stop. */
export function startCollector(d: CollectorDeps): () => void {
  const gc = d.gc;
  if (!gc) return () => {};
  const read = (f: (() => number | null) | undefined) => {
    try {
      return f?.() ?? null;
    } catch {
      return null;
    }
  };
  const work = () => read(d.work);
  const full = () => read(d.full);
  // What the engine had done at the last decision (or collection): each minute is judged on its own.
  let workAtLast = work();
  let fullAtLast = full();
  const mark = () => {
    workAtLast = work();
    fullAtLast = full();
  };
  const collect = () => {
    try {
      gc();
    } catch {
      // A failed collection is only memory not given back yet.
    }
    mark();
  };
  const needed = () => {
    const w = work();
    const f = full();
    const worked = w === null || workAtLast === null || w - workAtLast >= MIN_WORK;
    const collectedItself = f !== null && fullAtLast !== null && f > fullAtLast;
    return worked && !collectedItself;
  };
  const busy = () => {
    try {
      return !!d.busy?.();
    } catch {
      return false;
    }
  };
  // The minute's collection waiting: for the JS thread to be idle, or for a playing effect to end.
  let cancelWait: (() => void) | null = null;
  const attempt = () => {
    cancelWait = d.idle(() => {
      cancelWait = null;
      if (d.state() !== 'active') return;
      if (busy()) {
        // Not decided: this minute's work stays counted for the try after the effect.
        if (d.after) cancelWait = d.after(attempt, BUSY_RETRY_MS);
        return;
      }
      if (needed()) collect();
      else mark();
    });
  };
  const stopEvery = d.every(() => {
    if (cancelWait || d.state() !== 'active') return;
    attempt();
  }, COLLECT_EVERY_MS);
  let last = d.state();
  const stopState = d.onState((next) => {
    // Nothing is seen in the background: a playing effect doesn't hold this one.
    if (next === 'background' && last !== 'background') collect();
    last = next;
  });
  return () => {
    stopEvery();
    stopState();
    cancelWait?.();
    cancelWait = null;
  };
}
