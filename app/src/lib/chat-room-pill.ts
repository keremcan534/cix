// The room the person I am writing to is in now, as a small purple pill in the one-to-one chat's top bar, just left of
// the call buttons (owners, 15 Dec 2026: "profilde gösterdiğimiz gibi yerini gösterelim"). The same rules as the
// profile's cover pill (app/kullanici/[id].tsx): live mode shows only what the server's GET /api/user `room` gives
// (their "Bulunduğum odayı göster", blocks either way, a room that would keep me out, a resting or members-only room
// and one-to-one calls are already left out there; a password room comes `locked`, the door asks it); the demo shows
// its sample room when their privacy shows rooms. Nothing while I block them or the person is unknown. A tap follows
// them in (`via`, the room hears I came following them), as the profile does.
import { followRoute, presenceOf } from '@/data/presence';
import { privacyOf } from '@/data/privacy';
import type { HereRoom } from '@/lib/follow-room';

export type ChatRoomPill = { title: string; locked: boolean; route: ReturnType<typeof followRoute> };

export function chatRoomPill(o: {
  userId: string;
  /** A server address is set (live mode). */
  live: boolean;
  /** Live mode: the server's `room` for them (null: none or not shown; undefined: not read yet). */
  here: HereRoom | null | undefined;
  /** I block them. */
  blocked: boolean;
  /** A live build that doesn't know the person (a sample id from an old link). */
  missing: boolean;
}): ChatRoomPill | null {
  if (o.blocked || o.missing) return null;
  if (o.live) return o.here ? { title: o.here.title, locked: o.here.locked, route: followRoute(o.here.id, o.userId) } : null;
  const p = privacyOf(o.userId).showCurrentRoom ? presenceOf(o.userId) : null;
  return p?.kind === 'room' ? { title: p.title, locked: p.locked, route: followRoute(p.roomId, o.userId) } : null;
}

/** How often an open chat reads their room again (and once each time the chat comes back into view). */
export const CHAT_ROOM_EVERY_MS = 45_000;
