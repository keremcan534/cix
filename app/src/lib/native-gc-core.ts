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
// Freed is not yet given back: the memory allocator keeps freed pages for later, and Android (and Google Play's "total
// memory") still counts them as the app's. After a busy voice room the live native memory fell to 161 MB while Android
// counted 288. So when a room or a call has let the voice go and the app has settled (`SETTLE_MS`, the room's screen
// gone), a full collection and then the allocator's free pages back to the phone (`purge`, modules/similar-memory),
// unless a voice session started again meanwhile (another room); and the same purge after the collection on going to
// the background. Not every minute: the pages a room uses again would only be taken back from the phone.

export const COLLECT_EVERY_MS = 60_000;
/** How much the engine must have worked since the last collection for the next one (Hermes: young collections). */
export const MIN_WORK = 8;
/** After a room or call let the voice go: the room's screen is gone and its voice connection closed by then. */
export const SETTLE_MS = 5_000;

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
  /** Gives the memory allocator's free pages back to the phone (off the JS thread); null where there is none. */
  purge?: (() => void) | null;
  /** Calls `fn` once after `ms`; returns the cancel. */
  after?: (fn: () => void, ms: number) => () => void;
};

export type Collector = {
  stop: () => void;
  /** A room or a call let the voice go; `held` says whether a voice session runs again (another room opened). */
  voiceEnded: (held: () => boolean) => void;
};

/** Starts the collections. */
export function startCollector(d: CollectorDeps): Collector {
  const gc = d.gc;
  if (!gc) return { stop: () => {}, voiceEnded: () => {} };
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
  const giveBack = () => {
    try {
      d.purge?.();
    } catch {
      // The same: pages given back later (the next room left, the next background).
    }
  };
  const needed = () => {
    const w = work();
    const f = full();
    const worked = w === null || workAtLast === null || w - workAtLast >= MIN_WORK;
    const collectedItself = f !== null && fullAtLast !== null && f > fullAtLast;
    return worked && !collectedItself;
  };
  let cancelIdle: (() => void) | null = null;
  const stopEvery = d.every(() => {
    if (cancelIdle || d.state() !== 'active') return;
    cancelIdle = d.idle(() => {
      cancelIdle = null;
      if (d.state() !== 'active') return;
      if (needed()) collect();
      else mark();
    });
  }, COLLECT_EVERY_MS);
  let last = d.state();
  const stopState = d.onState((next) => {
    if (next === 'background' && last !== 'background') {
      collect();
      giveBack();
    }
    last = next;
  });
  // One wait at a time: a second end (a call after a room) starts it again.
  let cancelSettle: (() => void) | null = null;
  const voiceEnded = (held: () => boolean) => {
    // Only for the purge: where there is none (iOS, the web, older APKs) nothing changes.
    if (!d.after || !d.purge) return;
    cancelSettle?.();
    let cancelWait: () => void = () => {};
    const stopAfter = d.after(() => {
      cancelWait = d.idle(() => {
        cancelSettle = null;
        let again = false;
        try {
          again = held();
        } catch {
          // Unknown: given back as if nothing runs (the pages a room takes again are taken again).
        }
        if (again) return;
        collect();
        giveBack();
      });
    }, SETTLE_MS);
    cancelSettle = () => {
      stopAfter();
      cancelWait();
    };
  };
  return {
    stop: () => {
      stopEvery();
      stopState();
      cancelIdle?.();
      cancelIdle = null;
      cancelSettle?.();
      cancelSettle = null;
    },
    voiceEnded,
  };
}
