// Who is in the room I'm in now (its mics and its Balkon), as the room screen knows them, for screens outside it: the
// Mağaza's gift sheet ("Odadakiler", lib/shop-gift-core). The room writes it while it is open; a room I left reads as
// nobody (lib/room-session: the session's room and its state).
import { getSession } from '@/lib/room-session';

let now: { roomId: string; ids: readonly string[] } | null = null;

/** The room screen: its people now (`me` left out by the reader). */
export function setRoomPeople(roomId: string, ids: readonly string[]) {
  now = { roomId, ids };
}
/** The room screen closing: forget its people (only when they are still its own). */
export function clearRoomPeople(roomId: string) {
  if (now?.roomId === roomId) now = null;
}
/** The people of the room I'm in now, or none when I'm in no room (or left it). */
export function roomPeopleNow(): readonly string[] {
  const s = getSession().session;
  if (!now || !s || s.roomId !== now.roomId || s.status === 'ended' || s.status === 'disconnected') return [];
  return now.ids;
}
