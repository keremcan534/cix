// Room social features of a live build (server/api/room-social.mjs) in the shapes the room screen and the Odalar tab
// already draw for the demo: a server mic invite as the presence model's invite, the server poll as the poll card's,
// the room share's message. Pure, so the node tests check it. (Follower invites are Bildirimler notices on the server.)
import type { ServerMicInvite, ServerPoll } from '@/lib/api';
import { FOLLOWER_INVITE_COOLDOWN_MS, roomInviteText } from '@/lib/room-invites';
import type { MicInvite } from '@/lib/room-presence';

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

/** The mic an accepted invite asks for: the invite's own, else the first free unlocked mic after the owner's. */
export function inviteSeat(seat: number | undefined, seats: readonly (string | null)[], locked: readonly number[]) {
  if (seat !== undefined) return seat;
  return seats.findIndex((s, i) => i > 0 && !s && !locked.includes(i));
}

// --- Poll ----------------------------------------------------------------------------------------------------
/** The poll card's shape (components/room/community Poll). */
export type LivePoll = { id: string; question: string; options: { text: string; votes: number }[]; myVote: number | null; endsIn: number; live: boolean; closed: boolean };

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
  };
}

// --- Follower invites ----------------------------------------------------------------------------------------
/** When the room's account last invited its followers, on this phone's clock, from the server's wait (none: free). */
export const followerInviteAt = (waitMs: number, now: number) => (waitMs > 0 ? now - (FOLLOWER_INVITE_COOLDOWN_MS - Math.min(waitMs, FOLLOWER_INVITE_COOLDOWN_MS)) : undefined);

// --- Share -----------------------------------------------------------------------------------------------------
/**
 * The room share as a direct message: the invite line and the room's public number (the room search finds it). No
 * link: links don't pass the contact filter in messages; the sender's own chat shows the room card.
 */
export const roomShareText = (title: string, code: string) => `${roomInviteText(title)} Oda ID: ${code}`;
/** The room ID in a shared room's message (roomShareText), for the family and agency chats' "Odaya git"; null in any other text. */
export function sharedRoomCode(text: string): string | null {
  const m = /Oda ID: (\d{12})(?!\d)/.exec(text);
  return m ? m[1] : null;
}
/** A shared room's message as the chat shows it over its card: the invite line without the number, and the room's name. */
export function sharedRoomInvite(text: string): { code: string; line: string; title: string } | null {
  const code = sharedRoomCode(text);
  if (!code) return null;
  const line = text.replace(/\s*Oda ID: \d{12}(?!\d)/, '').trim();
  const title = /"(.+)" odasına/.exec(line)?.[1] ?? 'Oda';
  return { code, line, title };
}
