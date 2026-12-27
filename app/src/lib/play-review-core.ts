// Google Play'in kendi puan penceresi (owners, 27 Dec 2026): when it may open. Pure rules, no React; the watching and the
// opening are in components/play-review. Google's own rules shape them (developer.android.com › in-app review): only
// after enough use, not often, nothing asked before it, and never from a button (its quota may leave the button dead).
import type { RoomSession } from '@/lib/room-session';

/** Days the app was opened on (they needn't follow each other) before it may be asked. */
export const DAYS_NEEDED = 3;
/** A visit shorter than this says little about the app. */
export const MIN_VISIT_MS = 5 * 60_000;

/** Kept on the phone: the first DAYS_NEEDED days of use, and when Google was asked for the window (once per phone). */
export type ReviewState = { days: string[]; askedAt: number | null };
export const NEW_REVIEW: ReviewState = { days: [], askedAt: null };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const two = (n: number) => String(n).padStart(2, '0');
/** The phone's own day, "2027-01-05". */
export const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** The saved copy, anything malformed left out. */
export function reviewOf(raw: unknown): ReviewState {
  if (!raw || typeof raw !== 'object') return NEW_REVIEW;
  const r = raw as Record<string, unknown>;
  const days = Array.isArray(r.days) ? [...new Set(r.days.filter((d): d is string => typeof d === 'string' && DAY.test(d)))].slice(0, DAYS_NEEDED) : [];
  return { days, askedAt: typeof r.askedAt === 'number' && Number.isFinite(r.askedAt) ? r.askedAt : null };
}

/** The same object when there is nothing new to save. */
export const withDay = (s: ReviewState, day: string): ReviewState =>
  s.days.length >= DAYS_NEEDED || s.days.includes(day) ? s : { ...s, days: [...s.days, day] };

export const mayAsk = (s: ReviewState) => s.askedAt === null && s.days.length >= DAYS_NEEDED;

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
  available: () => Promise<boolean>;
  open: () => Promise<unknown>;
};

export async function noteDay(door: Pick<ReviewDoor, 'load' | 'save'>, day: string) {
  const s = await door.load();
  const next = s && withDay(s, day);
  if (next && next !== s) await door.save(next);
}

export async function askOnce(door: ReviewDoor, at: number) {
  const s = await door.load();
  if (!s || !mayAsk(s) || !door.calm()) return;
  if (!(await door.available()) || !door.calm()) return;
  // Saved first: if the app closes under the window, it isn't asked again. Google refusing to open one (no internet, no
  // account in Google Play) gives the chance back for the next good visit.
  await door.save({ ...s, askedAt: at });
  try {
    await door.open();
  } catch {
    await door.save({ ...s, askedAt: null });
  }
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
