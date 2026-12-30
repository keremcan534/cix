// When Android's battery saving is worth telling the user about (lib/room-battery): pure, so tests can read it.

/** The room's longest time without its connection while the app was away; `since`: such a time goes on now. */
export type Lost = { since: number | null; longest: number };
/** Shorter drops are the network's own (a lift, a change of Wi-Fi), not the phone's saving. */
export const LOST_MS = 15_000;
/** Asked at most this often. */
export const ASK_AGAIN_MS = 7 * 24 * 60 * 60 * 1000;

export function lostAwayFor(l: Lost, now: { away: boolean; lost: boolean }, at: number): Lost {
  if (now.away && now.lost) return l.since === null ? { ...l, since: at } : l;
  if (l.since === null) return l;
  return { since: null, longest: Math.max(l.longest, at - l.since) };
}

/** While a room is open the app counts itself awake this often. */
export const BEAT_MS = 5_000;
/** How long the phone kept the app stopped: it learns of the lost room only after the way back, so this counts too. */
export const frozenFor = (lastBeat: number, now: number) => Math.max(0, now - lastBeat - BEAT_MS);

export const askBattery = (x: { saving: boolean; longest: number; askedAt: number; now: number }) =>
  x.saving && x.longest >= LOST_MS && x.now - x.askedAt >= ASK_AGAIN_MS;
