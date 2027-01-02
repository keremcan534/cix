// "Similar Club'ı Google Play'de değerlendir" (owners, 27 Dec 2026; our own card with "Daha sonra" since 2 Jan 2027): when
// it may open. Pure rules, no React; the watching and the card are in components/play-review. Google never says who rated,
// so it is asked until "Değerlendir" is pressed. Google Play forbids a reward for it, and asking often or for a good mark.
import type { RoomSession } from '@/lib/room-session';

/** Days the app was opened on (they needn't follow each other) before it may be asked. */
export const DAYS_NEEDED = 3;
/** A visit shorter than this says little about the app. */
export const MIN_VISIT_MS = 5 * 60_000;

/** "Daha sonra", the back button or closing the app under the card: asked again after a week, at the next good visit. */
export const SNOOZE_MS = 7 * 24 * 3600_000;

/** Kept on the phone: the first DAYS_NEEDED days of use, when it was last asked, and whether "Değerlendir" was pressed. */
export type ReviewState = { days: string[]; askedAt: number | null; done: boolean };
export const NEW_REVIEW: ReviewState = { days: [], askedAt: null, done: false };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const two = (n: number) => String(n).padStart(2, '0');
/** The phone's own day, "2027-01-05". */
export const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** The saved copy, anything malformed left out. */
export function reviewOf(raw: unknown): ReviewState {
  if (!raw || typeof raw !== 'object') return NEW_REVIEW;
  const r = raw as Record<string, unknown>;
  const days = Array.isArray(r.days) ? [...new Set(r.days.filter((d): d is string => typeof d === 'string' && DAY.test(d)))].slice(0, DAYS_NEEDED) : [];
  return { days, askedAt: typeof r.askedAt === 'number' && Number.isFinite(r.askedAt) ? r.askedAt : null, done: r.done === true };
}

/** The same object when there is nothing new to save. */
export const withDay = (s: ReviewState, day: string): ReviewState =>
  s.days.length >= DAYS_NEEDED || s.days.includes(day) ? s : { ...s, days: [...s.days, day] };

/** An `askedAt` still to come was written while the phone's clock ran ahead: it doesn't hold the card back. */
export const mayAsk = (s: ReviewState, at: number) =>
  !s.done && s.days.length >= DAYS_NEEDED && (s.askedAt === null || at < s.askedAt || at - s.askedAt >= SNOOZE_MS);

/**
 * The room visit that just went from `was` to `now` ended well: the person left it themselves (being removed or the room
 * closing leaves an 'ended' session first), was connected, stayed long enough, and isn't in another room already.
 */
export const goodVisit = (was: RoomSession | null, now: RoomSession | null, at: number) =>
  !!was && !now && was.status === 'connected' && was.everConnected && at - was.startedAt >= MIN_VISIT_MS;

/** The tabs only: over a chat, a call, a payment or a form the window would interrupt something. */
const TABS = new Set(['/', '/kesfet', '/anlar', '/mesajlar', '/profil']);
export const calmPath = (path: string) => TABS.has(path);

/** What asking needs from the phone (components/play-review gives the real ones). */
export type ReviewDoor = {
  /** null: storage couldn't be read, so it isn't known whether it was asked. */
  load: () => Promise<ReviewState | null>;
  save: (s: ReviewState) => Promise<unknown>;
  calm: () => boolean;
  show: () => void;
  /** Opens our page in Google Play; rejects when it can't. */
  store: () => Promise<unknown>;
};

export async function noteDay(door: Pick<ReviewDoor, 'load' | 'save'>, day: string) {
  const s = await door.load();
  const next = s && withDay(s, day);
  if (next && next !== s) await door.save(next);
}

/** Saved before it shows: closing the app under the card counts as "Daha sonra". */
export async function askNow(door: Pick<ReviewDoor, 'load' | 'save' | 'calm' | 'show'>, at: number) {
  const s = await door.load();
  if (!s || !mayAsk(s, at) || !door.calm()) return;
  await door.save({ ...s, askedAt: at });
  if (door.calm()) door.show();
  else await door.save(s);
}

/** "Değerlendir": never asked again once the store page opened. */
export async function rateNow(door: Pick<ReviewDoor, 'load' | 'save' | 'store'>) {
  await door.store();
  const s = await door.load();
  if (s) await door.save({ ...s, done: true });
}

/** After leaving a room: the screen behind it has come back and the person has seen it. */
export const SETTLE_MS = 2500;

/** Calls `then` a moment after each good visit, unless another room opened meanwhile. Returns how to stop. */
export function afterGoodVisit(current: () => RoomSession | null, watch: (l: () => void) => () => void, then: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let was = current();
  const off = watch(() => {
    const now = current();
    if (now === was) return;
    clearTimeout(timer);
    if (goodVisit(was, now, Date.now())) timer = setTimeout(then, SETTLE_MS);
    was = now;
  });
  return () => {
    clearTimeout(timer);
    off();
  };
}
