// The same post can be on two screens at once: the Anlar tab stays drawn under a profile opened from it. Each screen
// keeps the list it read; what I do to a post (like, comment, delete) goes to every list here, so its counts are the
// same wherever it shows. Under Node in tests/moment-actions.test.ts.
import * as live from '@/lib/live/moments';
import type { LiveComment, LiveMoment } from '@/lib/live/moments';

/** What a post becomes; null when it is gone. */
type Change = (m: LiveMoment) => LiveMoment | null;
type Listener = (id: string, change: Change) => void;

const listeners = new Set<Listener>();

/** Calls `f` at each change of a post until the returned function is called. */
export function onMomentChange(f: Listener) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

const changeMoment: Listener = (id, change) => listeners.forEach((f) => f(id, change));

/** `list` with the change made; the same list when the post isn't in it. */
export function withChange(list: LiveMoment[] | null, id: string, change: Change): LiveMoment[] | null {
  if (!list?.some((m) => m.id === id)) return list;
  return list.flatMap((m) => (m.id === id ? (change(m) ?? []) : m));
}

const added = new Set<(m: LiveMoment) => void>();
/** Calls `f` with each post I make outside the Anlar tab's own composer, until the returned function is called. */
export function onNewMoment(f: (m: LiveMoment) => void) {
  added.add(f);
  return () => void added.delete(f);
}
/** `list` with my new post on top (once). */
export const withNew = (list: LiveMoment[] | null, m: LiveMoment) => list && [m, ...list.filter((x) => x.id !== m.id)];

/** A room event on my own Anlar: the open lists show it at once. */
export async function postEvent(event: number, note: string, ref: string): Promise<LiveMoment> {
  const m = await live.postEvent(event, note, ref);
  added.forEach((f) => f(m));
  return m;
}

const step = (m: LiveMoment, up: boolean) => ({ ...m, liked: up, likes: Math.max(0, m.likes + (up ? 1 : -1)) });

/** Likes the post, or takes my like back. It shows at once and goes back if the server refuses it (rejects). */
export async function toggleLike(m: LiveMoment) {
  const on = !m.liked;
  changeMoment(m.id, (x) => step(x, on));
  try {
    const r = await live.like(m.id, on);
    changeMoment(m.id, (x) => ({ ...x, liked: r.liked, likes: r.likes }));
  } catch (e) {
    changeMoment(m.id, (x) => (x.liked === on ? step(x, !on) : x));
    throw e;
  }
}

/** Resolves with the post's comments as the server now has them (mine included). */
export async function sendComment(id: string, text: string, ref: string): Promise<LiveComment[]> {
  const list = await live.comment(id, text, ref);
  changeMoment(id, (x) => ({ ...x, comments: list.length }));
  return list;
}

export async function dropComment(momentId: string, commentId: string) {
  await live.removeComment(commentId);
  changeMoment(momentId, (x) => ({ ...x, comments: Math.max(0, x.comments - 1) }));
}

export async function dropMoment(id: string) {
  await live.remove(id);
  changeMoment(id, () => null);
}
