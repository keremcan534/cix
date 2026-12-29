// Live mode (lib/live): Anlar on the server (server/api/moments.mjs). Posts, likes and comments are the server's;
// the screen (app/(tabs)/anlar) shows what it answers and never keeps a post the server refused.
// Ids here are server ids. Only lib/api, lib/live/profile (photo upload), lib/live/my-filled, lib/live/distances and data/mock are used, so the unit tests can run this under Node.
import * as api from '@/lib/api';
import { putServerUser } from '@/data/mock';
import { putDistance } from '@/lib/live/distances';
import { myFilledOwner, putMyFilled } from '@/lib/live/my-filled';
import { uploadPhoto, type PickedImage } from '@/lib/live/profile';

/** `distance`: how far the writer is from me by our two cities (posts only; null when unknown or private). */
export type MomentAuthor = { id: string; name: string; avatarUrl: string | null; gender: 'Kadın' | 'Erkek' | null; age: number | null; vipLevel: number; /** False when they turned their VIP icon / ring off (sent only then). */ vipIcon?: boolean; vipFrame?: boolean; frame: string | null; distance?: api.CityDistance | null; /** By the two phones, when both have a place (lib/live/distances). */ near?: api.NearDistance };
export type LiveMoment = {
  id: string;
  author: MomentAuthor;
  text: string;
  imageUrl: string | null;
  topic: string | null;
  likes: number;
  comments: number;
  liked: boolean;
  createdAt: string;
  /** A room event its organiser shared (server/api/moments.mjs): its card, and the writer's own words. `text` says both, for older apps. */
  event?: api.EventItem;
  note?: string;
};
export type LiveComment = { id: string; author: MomentAuthor; text: string; likes: number; liked: boolean; createdAt: string };
/** Whether I may post: Yankı Lv.`needLevel` (`need` points, I have `points`), or staff (server/api/moments.mjs). */
export type Posting = { allowed: boolean; needLevel: number; need: number; points: number };
/** Önerilen = popular (the last 7 days by likes and comments), Son = recent, Arkadaşlar = friends (whom I follow, and me). */
export type FeedTab = 'popular' | 'recent' | 'friends';

/** What this phone knows about a writer, so their profile and chat open with their name and photo. */
function know(a: MomentAuthor) {
  putServerUser({ id: a.id, name: a.name, ...(a.avatarUrl && { avatar: a.avatarUrl }), ...(a.gender && { gender: a.gender }), ...(typeof a.age === 'number' && { age: a.age }) });
  putDistance(a.id, a.distance, a.near);
}

type FeedQuery = { tab?: FeedTab; topic?: string | null; user?: string; before?: string };

/** A page of posts, and whether I may post (an older server leaves `posting` out). */
export async function feedPage(q: FeedQuery): Promise<{ moments: LiveMoment[]; posting: Posting | null }> {
  const p = new URLSearchParams();
  if (q.tab) p.set('tab', q.tab);
  if (q.topic) p.set('topic', q.topic);
  if (q.user) p.set('user', q.user);
  if (q.before) p.set('before', q.before);
  const r = await api.apiRequest<{ moments: LiveMoment[]; posting?: Posting }>('GET', `/api/moments?${p}`);
  r.moments.forEach((m) => know(m.author));
  return { moments: r.moments, posting: r.posting ?? null };
}

export const feed = async (q: FeedQuery): Promise<LiveMoment[]> => (await feedPage(q)).moments;

/** My own posts, as my profile lists them; one with a photo counts for my profile's completion (lib/live/my-filled). */
export async function myFeed(serverId: string): Promise<LiveMoment[]> {
  const list = await feed({ user: serverId });
  putMyFilled(serverId, { photoPost: list.some((m) => !!m.imageUrl) });
  return list;
}

/** The server's refusal of a post below Yankı Lv.5 (403 code charm), with where I stand; else null. */
export function postingRefusal(e: unknown): Posting | null {
  if (!(e instanceof api.ApiError) || e.data.code !== 'charm') return null;
  const d = e.data as { needLevel?: unknown; need?: unknown; points?: unknown };
  const n = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
  return { allowed: false, needLevel: n(d.needLevel, 5), need: n(d.need, 250), points: n(d.points, 0) };
}

/** A new post; the photo (if any) goes to the storage first. `ref` makes a retry of the same post count once. */
export async function post(text: string, image: PickedImage | null, topic: string | null, ref = api.newRef()): Promise<LiveMoment> {
  const owner = myFilledOwner();
  const imageUrl = image ? await uploadPhoto('moment', image) : null;
  const r = await api.apiRequest<{ moment: LiveMoment }>('POST', '/api/moments', { text, ref, ...(imageUrl && { imageUrl }), ...(topic && { topic }) });
  if (r.moment.imageUrl) putMyFilled(owner, { photoPost: true });
  return r.moment;
}

/** A room event on my own Anlar, with an optional note (the server checks that I may). */
export const postEvent = async (event: number, note: string, ref: string): Promise<LiveMoment> =>
  (await api.apiRequest<{ moment: LiveMoment }>('POST', '/api/moments', { event, text: note, ref })).moment;

const EVENT_STATES: api.EventState[] = ['draft', 'review', 'rejected', 'upcoming', 'live', 'ended', 'cancelled'];
/** The event of a post, when the answer holds all its card draws; else null, and the post shows its `text`. */
export function eventOf(m: Pick<LiveMoment, 'event'>): api.EventItem | null {
  const e = m.event as Partial<api.EventItem> | null | undefined;
  const ok =
    !!e && Number.isSafeInteger(e.id) && typeof e.title === 'string' && typeof e.theme === 'string' && typeof e.stateLabel === 'string' &&
    EVENT_STATES.includes(e.state as api.EventState) && !Number.isNaN(Date.parse(e.startsAt ?? '')) && typeof e.room?.title === 'string' && typeof e.category?.id === 'string';
  return ok ? (e as api.EventItem) : null;
}

export async function remove(id: string) {
  const owner = myFilledOwner();
  const r = await api.apiRequest<{ deleted: true }>('POST', '/api/moments/delete', { id });
  // It may have been my only post with a photo: my posts are read again where that counts (lib/live/me-stats).
  putMyFilled(owner, { photoPost: undefined });
  return r;
}

export const like = (id: string, on: boolean) => api.apiRequest<{ liked: boolean; likes: number }>('POST', '/api/moments/like', { id, like: on });

export async function comments(id: string): Promise<LiveComment[]> {
  const r = await api.apiRequest<{ comments: LiveComment[] }>('GET', `/api/moments/comments?id=${encodeURIComponent(id)}`);
  r.comments.forEach((c) => know(c.author));
  return r.comments;
}

/** Resolves with the post's comments as the server now has them (mine included). */
export async function comment(id: string, text: string, ref = api.newRef()): Promise<LiveComment[]> {
  const r = await api.apiRequest<{ comments: LiveComment[] }>('POST', '/api/moments/comment', { id, text, ref });
  r.comments.forEach((c) => know(c.author));
  return r.comments;
}

export const removeComment = (id: string) => api.apiRequest<{ deleted: true }>('POST', '/api/moments/comment/delete', { id });

export const likeComment = (id: string, on: boolean) => api.apiRequest<{ liked: boolean; likes: number }>('POST', '/api/moments/comment/like', { id, like: on });

/** "5 dakika önce", "3 saat önce", "2 gün önce", or the date for older posts. */
export function agoText(iso: string, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (min < 1) return 'şimdi';
  if (min < 60) return `${min} dakika önce`;
  if (min < 1440) return `${Math.floor(min / 60)} saat önce`;
  if (min < 7 * 1440) return `${Math.floor(min / 1440)} gün önce`;
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}
