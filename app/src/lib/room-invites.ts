// Room access rules that sit next to the presence model: the mic queue ("Mikrofon kuyruğu"), the speak
// request list kept in step with the Balkon, and room invites (to in-app friends, and the managers'
// once-a-day invite to every follower of the room's account).
import type { RoomType } from '@/data/catalog';
import { FOLLOWS_ME, USERS, userById } from '@/data/mock';
import { raw } from '@/lib/i18n';
import type { Role, RoomView } from '@/lib/room-presence';

// --- Mic queue -------------------------------------------------------------------------------------
/** Rooms that never set it: only "Serbest sohbet" lets people sit without asking (the old behaviour). */
export const defaultMicQueue = (roomType: RoomType = 'free') => roomType !== 'free';

/**
 * Taking a free mic. Queue off: anyone sits directly. Queue on: a member's tap becomes a speak request that
 * the owner or an admin approves; managers always sit directly.
 */
export const seatAccess = (micQueue: boolean, role: Role): 'direct' | 'request' => (micQueue && role === 'member' ? 'request' : 'direct');

/**
 * Speak requests that still mean something: only people on the Balkon (in the room, not on a mic, not
 * hidden), once each, in the order they asked. Someone who got a mic or left the room drops out.
 */
export function balconyOnly(ids: string[], view: RoomView): string[] {
  const balcony = new Set(view.balconyIds);
  return [...new Set(ids)].filter((uid) => balcony.has(uid));
}

// --- Room invites ----------------------------------------------------------------------------------
export const FOLLOWER_INVITE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export const roomInviteText = (title: string) => raw(`🎙️ Seni "${title}" odasına davet ediyorum!`);
/** The same line in this phone's language, for reading. */
export const roomInviteShown = (title: string) => `🎙️ Seni "${title}" odasına davet ediyorum!`;

/** Time left before the room can invite its account's followers again (0 = can send now). */
export const followerInviteLeft = (lastAt: number | undefined, now = Date.now()) =>
  lastAt === undefined ? 0 : Math.min(FOLLOWER_INVITE_COOLDOWN_MS, Math.max(0, lastAt + FOLLOWER_INVITE_COOLDOWN_MS - now));

/** "5 sa 12 dk", "12 dk", "1 dk" (never "0 dk" while something is left). */
export function formatWait(ms: number) {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h} sa ${m} dk` : `${h} sa`) : `${m} dk`;
}

export type FollowerInviteCheck = { ok: true } | { ok: false; reason: string; left?: number };
/** Only the owner and admins can send it, once every 24 hours per room. */
export function canInviteFollowers(role: Role, lastAt: number | undefined, now = Date.now()): FollowerInviteCheck {
  if (role === 'member') return { ok: false, reason: 'Takipçilere davet yalnızca oda sahibi ve yöneticilere açık.' };
  const left = followerInviteLeft(lastAt, now);
  if (left > 0) return { ok: false, reason: `Bu oda takipçilerine günde bir kez davet gönderebilir. Tekrar ${formatWait(left)} sonra.`, left };
  return { ok: true };
}

/**
 * Whom "Odaya davet et" reaches, for its confirmation: everyone who follows the room's account or the room, once each
 * (server/api/room-social.mjs). `owner` null: my own room.
 */
export const followerInviteWho = (owner: string | null) =>
  owner === null ? 'Hesabını ya da odanı takip eden' : `${owner} hesabını ya da odasını takip eden`;

/** Most people in the Paylaş sheet's "Son mesajlaştıkların" part; the rest of the chats go under it. */
export const SHARE_RECENT_MAX = 10;
/**
 * Who the Paylaş sheet offers, in two parts: the people I last wrote with (newest chat first, by its last message;
 * chats with no time keep their list order after the dated ones) and then everyone else I chat with or follow, once
 * each. `ok` drops people the room can't be sent to (blocked, sample people in a server room).
 */
export function shareFriendIds(
  conversations: readonly { userId: string; messages: readonly { at?: string }[] }[],
  following: Iterable<string>,
  ok: (id: string) => boolean,
): { recent: string[]; rest: string[] } {
  const lastAt = (c: (typeof conversations)[number]) => c.messages[c.messages.length - 1]?.at ?? '';
  const chats = conversations
    .map((c, i) => ({ id: c.userId, at: lastAt(c), i }))
    .sort((a, b) => (a.at && b.at ? b.at < a.at ? -1 : b.at > a.at ? 1 : 0 : a.at ? -1 : b.at ? 1 : a.i - b.i));
  const seen = new Set<string>();
  const take = (id: string) => (seen.has(id) || !ok(id) ? false : (seen.add(id), true));
  const ordered = chats.map((c) => c.id).filter(take);
  return { recent: ordered.slice(0, SHARE_RECENT_MAX), rest: [...ordered.slice(SHARE_RECENT_MAX), ...[...following].filter(take)] };
}

/** Follower count shown on profiles (the demo account has 128; others as on their profile page). */
export const followerCount = (accountId: string) => (accountId === 'me' ? 128 : (userById(accountId).age * 37) % 900);
/** Followers of the account that we know as users (the rest of the count are people outside the demo data). */
export const knownFollowers = (accountId: string) =>
  accountId === 'me' ? [...FOLLOWS_ME] : USERS.filter((u, i) => u.id !== accountId && (i + accountId.length) % 3 !== 0).map((u) => u.id);
