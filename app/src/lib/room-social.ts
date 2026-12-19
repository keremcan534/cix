// Room social features of a live build (server/api/room-social.mjs) in the shapes the room screen and the Odalar tab
// already draw for the demo: a server mic invite as the presence model's invite, the server poll as the poll card's,
// follower invites as notices, the room share's message. Pure, so the node tests check it.
import type { FollowerRoomInvite, ServerMicInvite, ServerPoll } from '@/lib/api';
import { FOLLOWER_INVITE_COOLDOWN_MS, roomInviteShown, roomInviteText } from '@/lib/room-invites';
import type { MicInvite } from '@/lib/room-presence';
import { freeMic } from '@/lib/crown-seat';
import { raw } from '@/lib/i18n';

// --- Mic invites ---------------------------------------------------------------------------------------------
/** The presence model's id of a server invite, and back (null: not a server invite). */
export const inviteKey = (id: number) => `srv-${id}`;
export const serverInviteId = (key: string) => {
  const m = /^srv-(\d{1,15})$/.exec(key);
  return m ? Number(m[1]) : null;
};

/**
 * A server invite as the presence model keeps it: this phone's ids (`toLocal`), the mic as the app numbers it (the
 * server's seat is the same index; null = any free mic), and its end on this phone's clock from the server's
 * "milliseconds left", so a phone whose clock is off still counts the right 30 seconds.
 */
export function localInvite(i: ServerMicInvite, toLocal: (id: string) => string, now: number): MicInvite {
  return {
    id: inviteKey(i.id),
    roomId: i.room,
    fromId: toLocal(i.from.id),
    toId: toLocal(i.to.id),
    ...(i.seat === null ? {} : { seat: i.seat }),
    status: i.status,
    at: now - Math.max(0, 30_000 - i.expiresIn),
    expiresAt: now + Math.max(0, i.expiresIn),
    ...(i.note ? { note: i.note } : {}),
  };
}

/**
 * The mic an accepted invite asks for: the invite's own, else the first free unlocked mic, the crowned mic 1 last and
 * only when `crown` (lib/crown-seat: the owner doesn't keep it).
 */
export function inviteSeat(seat: number | undefined, seats: readonly (string | null)[], locked: readonly number[], crown = false) {
  if (seat !== undefined) return seat;
  return freeMic(seats, locked, crown);
}

// --- Poll ----------------------------------------------------------------------------------------------------
/**
 * The poll card's shape (components/room/community Poll). `endsAt` (this phone's clock): a server poll, whose card
 * counts its own seconds from it (pollAt); the demo's has none and counts `endsIn` down itself.
 */
export type LivePoll = { id: string; question: string; options: { text: string; votes: number }[]; myVote: number | null; endsIn: number; live: boolean; closed: boolean; endsAt?: number };

/**
 * The server's poll on this phone at `now`: the seconds left counted from `endsAt` (when it was read, plus what the
 * server said was left), closed once they run out. Results the server keeps from me (not live, not voted, still
 * open) come as 0: the card doesn't show them then.
 */
export function livePoll(p: ServerPoll, endsAt: number, now: number): LivePoll {
  const endsIn = p.closed ? 0 : Math.max(0, Math.ceil((endsAt - now) / 1000));
  return {
    id: String(p.id),
    question: p.question,
    options: p.options.map((o) => ({ text: o.text, votes: o.votes ?? 0 })),
    myVote: p.myVote,
    endsIn,
    live: p.live,
    closed: p.closed || endsIn === 0,
    endsAt,
  };
}

/**
 * The poll as its card shows it at `now`: a server poll's seconds counted down from its `endsAt` (never above what
 * the read gave), closed at 0. The room holds the poll as read and only the card follows the clock, so the room isn't
 * drawn again every second. The same object while nothing changes; the demo's poll as it is.
 */
export function pollAt<T extends LivePoll>(p: T, now: number): T {
  if (p.endsAt === undefined || p.closed) return p;
  const endsIn = Math.min(p.endsIn, Math.max(0, Math.ceil((p.endsAt - now) / 1000)));
  return endsIn === p.endsIn ? p : { ...p, endsIn, closed: endsIn === 0 };
}

// --- Follower invites ----------------------------------------------------------------------------------------
/** When the room's account last invited its followers, on this phone's clock, from the server's wait (none: free). */
export const followerInviteAt = (waitMs: number, now: number) => (waitMs > 0 ? now - (FOLLOWER_INVITE_COOLDOWN_MS - Math.min(waitMs, FOLLOWER_INVITE_COOLDOWN_MS)) : undefined);

/**
 * `type`: the Ayarlar › Bildirimler switch the notice follows, as the server's push does (notify-prefs.mjs): a followed
 * room opening is 'live', an invite 'invite'. It stays in the Sosyal tab (kind) but the Sosyal switch doesn't hide it.
 */
export type RoomInviteNotice = { kind: 'social'; icon: 'mic'; title: string; body: string; href: string; type: 'live' | 'invite' };
/** At most this many room invites become notices at once (the newest). */
export const MAX_INVITE_NOTICES = 3;
/** On a phone's first read, invites this recent are still told; older ones only set the mark. */
export const FRESH_INVITE_MS = 60 * 60_000;

/**
 * Room invites from accounts I follow (GET /api/me/room-invites) as Bildirimler notices. `seen` is the newest invite
 * time already told (server ms), or null on this phone's first read: then only the last hour's are told.
 */
export function roomInviteNotices(invites: readonly FollowerRoomInvite[], seen: number | null, now: number): { notices: RoomInviteNotice[]; mark: number } {
  const at = (i: FollowerRoomInvite) => Date.parse(i.at) || 0;
  const mark = invites.reduce((t, i) => Math.max(t, at(i)), seen ?? 0);
  const after = seen ?? now - FRESH_INVITE_MS;
  const fresh = invites
    .filter((i) => at(i) > after)
    .sort((a, b) => at(b) - at(a))
    .slice(0, MAX_INVITE_NOTICES)
    // Oldest first, so the newest ends up on top of the list.
    .reverse();
  return {
    notices: fresh.map((i) =>
      // A room I follow opened (server/api/room-follow.mjs): told the same way, with its own words.
      i.kind === 'open'
        ? { kind: 'social', icon: 'mic', title: 'Takip ettiğin oda açıldı', body: `"${i.room.title}" odası şimdi açık`, href: `/oda/${i.room.id}`, type: 'live' }
        : { kind: 'social', icon: 'mic', title: 'Oda daveti', body: `${i.host.name} seni "${i.room.title}" odasına davet ediyor`, href: `/oda/${i.room.id}`, type: 'invite' },
    ),
    mark,
  };
}

// --- Share -----------------------------------------------------------------------------------------------------
/**
 * The room share as a direct message: the invite line and the room's public number (the room search finds it). No
 * link: links don't pass the contact filter in messages; the sender's own chat shows the room card.
 */
export const roomShareText = (title: string, code: string) => raw(`${roomInviteText(title)} Oda ID: ${code}`);
/** The room ID in a shared room's message (roomShareText), for the family and agency chats' "Odaya git"; null in any other text. */
export function sharedRoomCode(text: string): string | null {
  const m = /Oda ID: (\d{8})(?!\d)/.exec(text);
  return m ? m[1] : null;
}
/** A shared room's message as the chat shows it over its card: the invite line without the number, and the room's name. */
export function sharedRoomInvite(text: string): { code: string; line: string; title: string } | null {
  const code = sharedRoomCode(text);
  if (!code) return null;
  const line = text.replace(/\s*Oda ID: \d{8}(?!\d)/, '').trim();
  const title = /"(.+)" odasına/.exec(line)?.[1];
  // Sent in Turkish by every phone (older apps read it too), shown in this one's language.
  return { code, line: title && line === roomInviteText(title) ? roomInviteShown(title) : line, title: title ?? 'Oda' };
}
