// What is on screen right now, and which pushes the open app has no need to show (lib/push): the app itself already
// tells of them. Plain logic: the unit tests import it.
let chat: string | null = null;
let room: string | null = null;
let agency: string | null = null;

/** The chat with `peer` (their server id) came on screen. Returns the call for when it leaves. */
export function markChatOpen(peer: string) {
  chat = peer;
  return () => {
    // Another chat may have opened over this one.
    if (chat === peer) chat = null;
  };
}

/** The server room `id` came on screen. Returns the call for when it leaves (or is made small). */
export function markRoomOpen(id: string) {
  room = id;
  return () => {
    if (room === id) room = null;
  };
}

/** Agency `id`'s group chat came on screen. Returns the call for when it leaves. */
export function markAgencyChatOpen(id: string) {
  agency = id;
  return () => {
    if (agency === id) agency = null;
  };
}

/** This notification is a message in the chat already on screen. */
export function isOpenChat(data: Record<string, unknown> | undefined) {
  if (!chat || data?.type !== 'message') return false;
  return (data.sender ?? data.from) === chat;
}

// Told inside the open app: a message and a gift by the chats and their counts, a follower, a visitor and an invite by
// Bildirimler, a family line by the family chat, a ringing call by its card.
const TOLD_IN_APP: readonly unknown[] = ['message', 'gift', 'follow', 'visit', 'room_invite', 'family_chat'];
// Told by the room itself while it is on screen: a rocket's prize, a PK invite's answer card.
const TOLD_IN_ROOM: readonly unknown[] = ['rocket', 'pk_invite'];

/**
 * Whether a push stays silent while the app is open (owners, 24 Dec 2026: "bu bildirimler uygulama arka plandayken veya
 * kapalıyken gelmesi"). What nothing in the app tells (a payout, a security or an agency notice) still shows, or it
 * would be lost.
 */
export function quietInApp(data: Record<string, unknown> | undefined) {
  if (!data) return false;
  if (data.type === 'call') return !data.missed || data.missed === 'false';
  // A line of the agency's chat that names me: nothing else in the app tells it, so it is silent only in that chat.
  if (data.type === 'agency_chat') return !!agency && data.agency === agency;
  return TOLD_IN_APP.includes(data.type) || (!!room && data.room === room && TOLD_IN_ROOM.includes(data.type));
}
