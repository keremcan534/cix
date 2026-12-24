// Finds the moments the app's own work (JavaScript) stood still while it was on screen: buttons do nothing then, though
// the picture may still scroll. The phone's own part of the reporter (lib/reporting) sees only a frozen screen, not this.
// A timer that should ring every TICK_MS and rings much later is a freeze. The phone also stops timers in the background,
// so a late ring counts only once the next one has come with no trip to the background around it.

export const TICK_MS = 500;
/** Shorter waits are everyday work (a room opening), not what people call a freeze. */
export const FREEZE_MS = 1_000;
/** One visit never sends more than this: a phone that freezes all the time says so well enough. */
export const MOST = 20;

export type Watch = { last: number; held: number; sent: number };
export const newWatch = (): Watch => ({ last: 0, held: 0, sent: 0 });

/** One ring of the timer: what to keep, and how long the freeze to report was (0: none). */
export function ring(w: Watch, now: number, front: boolean): { watch: Watch; froze: number } {
  if (!front) return { watch: { ...w, last: 0, held: 0 }, froze: 0 };
  const late = w.last ? now - w.last - TICK_MS : 0;
  const froze = w.held && w.sent < MOST ? w.held : 0;
  return { watch: { last: now, held: late >= FREEZE_MS ? late : 0, sent: w.sent + (froze ? 1 : 0) }, froze };
}

/** The app went to the background or came back: whatever was measured around it is no freeze. */
export const moved = (w: Watch): Watch => ({ ...w, last: 0, held: 0 });
