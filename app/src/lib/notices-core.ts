// Bildirimler in a live build (server/api/notices.mjs): the server keeps every notification it sends (a follow, a gift,
// a family request, a missed call…), so the list is the same on every phone and after a reinstall. This module reads
// its answers defensively (anything malformed is left out or read as empty, never a crash), names the kind and icon
// each notification type is shown with, lists the types the phone's own Bildirim tercihleri mute, writes a row's time,
// and merges the server's list with the notices this phone made itself (store notify: a level reached, a room gift's
// diamonds, locked diamonds opening). Pure, so the unit tests import it.
import type Ionicons from '@expo/vector-icons/Ionicons';

import { pushTarget } from '@/lib/push-target';

export type NoticeKind = 'social' | 'finance' | 'security' | 'system';
export type NoticeIcon = keyof typeof Ionicons.glyphMap;
type Value = string | number | boolean | null;

/** One notice as the server keeps it; `at` in epoch ms. */
export type ServerNotice = { id: number; type: string; title: string; body: string; data: Record<string, Value>; at: number; read: boolean };
export type NoticePage = { notices: ServerNotice[]; unread: number; more: boolean };

const TYPE = /^[a-z][a-z0-9_]{0,31}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** A notice id: a positive whole number (or its digits), else null. */
const idOf = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const countOf = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);

function dataOf(v: unknown): Record<string, Value> {
  if (!record(v)) return {};
  const out: Record<string, Value> = {};
  for (const [k, x] of Object.entries(v)) {
    if (typeof x === 'string') out[k] = x.slice(0, 200);
    else if ((typeof x === 'number' && Number.isFinite(x)) || typeof x === 'boolean' || x === null) out[k] = x;
  }
  return out;
}

/** One notice of an answer, or null when it can't be shown (no id, no text, no time). */
export function noticeOf(v: unknown): ServerNotice | null {
  if (!record(v)) return null;
  const id = idOf(v.id);
  const title = str(v.title, 120).trim();
  const body = str(v.body, 500).trim();
  const at = typeof v.at === 'string' ? Date.parse(v.at) : typeof v.at === 'number' ? v.at : NaN;
  if (id === null || (!title && !body) || !Number.isFinite(at)) return null;
  const type = typeof v.type === 'string' && TYPE.test(v.type) ? v.type : 'note';
  return { id, type, title, body, data: { ...dataOf(v.data), type }, at, read: v.read === true };
}

/** GET /api/notices read defensively: a malformed answer is an empty page. */
export function parseNoticePage(v: unknown): NoticePage {
  if (!record(v) || !Array.isArray(v.notices)) return { notices: [], unread: countOf(record(v) ? v.unread : null) ?? 0, more: false };
  const seen = new Set<number>();
  const notices = v.notices.flatMap((x) => {
    const n = noticeOf(x);
    if (!n || seen.has(n.id)) return [];
    seen.add(n.id);
    return [n];
  });
  return { notices, unread: countOf(v.unread) ?? notices.filter((n) => !n.read).length, more: v.more === true && notices.length > 0 };
}

/** POST /api/notices/read's count, or null when the answer has none. */
export const parseUnread = (v: unknown): number | null => (record(v) ? countOf(v.unread) : null);

// --- Kinds and icons -----------------------------------------------------------------------------------------
/** From people: Sosyal. (A family's news is social too.) */
const SOCIAL = new Set([
  'message', 'gift', 'follow', 'visit', 'room_invite', 'pk_invite', 'call', 'bond', 'relationship', 'guard', 'moment',
  'family_request', 'family_joined', 'family_invite', 'family_removed', 'family_rank', 'family_status', 'family_transfer',
  'family_disband', 'family_closed', 'family_chat',
]);
/** Money: Finans & Güvenlik. */
const FINANCE = new Set(['withdrawal', 'invite', 'rocket']);
/** SimilarClub Sistem's categories (server/api/auto-chat-rules.mjs NOTICE_CATEGORIES) that tell of money. */
const FINANCE_CATEGORY = new Set(['voice_call', 'video_call', 'call_paid', 'message_summary', 'message_reward', 'rocket', 'event_reward', 'bag_gift', 'bonus']);

/** Which tab group a notification type is shown in; an unknown type is Sistem. */
export function kindOf(type: string, data: Record<string, Value> = {}): NoticeKind {
  if (type === 'team') return typeof data.category === 'string' && FINANCE_CATEGORY.has(data.category) ? 'finance' : data.category === 'pk' ? 'social' : 'system';
  if (SOCIAL.has(type)) return 'social';
  if (FINANCE.has(type)) return 'finance';
  return 'system';
}

const ICON: Record<string, NoticeIcon> = {
  message: 'chatbubble',
  gift: 'gift',
  follow: 'person-add',
  visit: 'eye',
  room_invite: 'mic',
  pk_invite: 'flash',
  call: 'call',
  bond: 'heart',
  relationship: 'heart',
  guard: 'shield',
  moment: 'chatbubble-ellipses',
  event: 'calendar',
  rocket: 'rocket',
  withdrawal: 'card',
  invite: 'share-social',
  team: 'megaphone',
  support: 'help-buoy',
  agency_assistant: 'business',
  assistant_removal: 'business',
  level_drop: 'trending-down',
  live_settings: 'settings',
};

/** The icon a notification type is drawn with (a family's news: people; anything else: a bell). */
export const iconOf = (type: string): NoticeIcon => ICON[type] ?? (type.startsWith('family_') ? 'people' : 'notifications');

// --- Muted types ---------------------------------------------------------------------------------------------
/** The social types the server sends (the list SOCIAL above), for Sosyal off. */
export const SOCIAL_TYPES = [...SOCIAL];
/** Oda ve arkadaş davetleri. */
export const INVITE_TYPES = ['room_invite', 'pk_invite'];

/**
 * The types the phone's Bildirim tercihleri mute, sent with every read so the list and the bell's count agree: Sosyal
 * off mutes everything from people (as the phone's own notices were), the invites switch the room and PK invites.
 * Payments and Sistem can't be muted.
 */
export function mutedTypes(s: { notifySocial: boolean; notifyTypes: { invite: boolean } }): string[] {
  const out = new Set<string>();
  if (!s.notifySocial) SOCIAL_TYPES.forEach((t) => out.add(t));
  if (!s.notifyTypes.invite) INVITE_TYPES.forEach((t) => out.add(t));
  return [...out].sort();
}

// --- Rows ----------------------------------------------------------------------------------------------------
const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const two = (n: number) => String(n).padStart(2, '0');
const dayStart = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** A row's time, in the phone's own clock: "14:05" today, "Dün", "28 Kas" this year, "28.11.2025" before. */
export function noticeTime(at: number, now: number): string {
  const d = new Date(at);
  const today = dayStart(now);
  if (at >= today) return `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (at >= dayStart(today - 1)) return 'Dün';
  if (d.getFullYear() === new Date(now).getFullYear()) return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** Where a server notice opens (the same as its tapped push, lib/push-target); null when that is this list. */
export function noticeTarget(n: Pick<ServerNotice, 'data'>): string | null {
  const to = pushTarget(n.data as Record<string, unknown>);
  return typeof to === 'string' && to !== '/bildirimler' ? to : null;
}

/** A notice this phone made (store notify); `at` is missing from those saved before it was kept. */
export type LocalNotice = { id: string; kind: NoticeKind; icon: string; title: string; body: string; time: string; read: boolean; href?: string; at?: number };

/** One row of the screen: a server notice (`serverId`) or one of this phone's. */
export type NoticeRow = {
  key: string;
  serverId: number | null;
  localId: string | null;
  kind: NoticeKind;
  icon: string;
  title: string;
  body: string;
  time: string;
  read: boolean;
  /** Where it opens: the server's from its data, this phone's as it was saved (the screen checks it, lib/notice-links). */
  href: string | null;
  at: number;
};

export function serverRow(n: ServerNotice, now: number): NoticeRow {
  return { key: `s${n.id}`, serverId: n.id, localId: null, kind: kindOf(n.type, n.data), icon: iconOf(n.type), title: n.title, body: n.body, time: noticeTime(n.at, now), read: n.read, href: noticeTarget(n), at: n.at };
}

/**
 * The server's notices and this phone's, newest first. While the server has older pages to give, this phone's older
 * than the oldest one loaded wait for them (so a row never jumps when the next page comes); its notices from before
 * they had a time go last.
 */
export function mergeNotices(server: ServerNotice[], local: LocalNotice[], more: boolean, now: number): NoticeRow[] {
  const rows = server.map((n) => serverRow(n, now));
  const floor = more && server.length ? Math.min(...server.map((n) => n.at)) : -Infinity;
  for (const n of local) {
    const at = typeof n.at === 'number' && Number.isFinite(n.at) ? n.at : 0;
    if (at < floor) continue;
    // Its time written like the server's ("Dün", "28 Kas"); one saved without a time keeps the clock it was made at.
    rows.push({ key: `l${n.id}`, serverId: null, localId: n.id, kind: n.kind, icon: n.icon, title: n.title, body: n.body, time: at ? noticeTime(at, now) : n.time, read: n.read, href: n.href ?? null, at });
  }
  return rows.sort((a, b) => b.at - a.at || (a.serverId === null ? 1 : 0) - (b.serverId === null ? 1 : 0));
}

/** The server's list with `ids` (or all, `null`) read: what the screen shows before the server answers. */
export function markRead(list: ServerNotice[], ids: number[] | null): ServerNotice[] {
  const set = ids && new Set(ids);
  return list.map((n) => (!n.read && (!set || set.has(n.id)) ? { ...n, read: true } : n));
}

/**
 * The first page read again (on opening the screen, on news, on pulling): its notices replace what it covers, and
 * the older pages already loaded stay below it, so the list doesn't shrink under a reader further down. A first page
 * that is everything (`more` false) is the whole list.
 */
export function takeFirstPage(list: ServerNotice[], more: boolean, page: NoticePage): { list: ServerNotice[]; more: boolean } {
  if (!page.more || !page.notices.length) return { list: page.notices, more: page.more };
  const oldest = page.notices[page.notices.length - 1].id;
  const older = list.filter((n) => n.id < oldest);
  return { list: [...page.notices, ...older], more: older.length ? more : page.more };
}

/** A next page added under the list, each notice once. */
export function appendPage(list: ServerNotice[], page: ServerNotice[]): ServerNotice[] {
  const ids = new Set(list.map((n) => n.id));
  return [...list, ...page.filter((n) => !ids.has(n.id))];
}
