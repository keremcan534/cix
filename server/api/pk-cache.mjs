// One read of a room's PKs (GET /api/rooms/pk, pk.mjs), kept a moment for everyone in the room.
//
// Every phone in a room reads it: every 10 s while a PK is open, after gifts (at most every 4 s) and all at once when
// one starts or ends; in two 200-person rooms of an Odalar arası PK that is over 100 reads a second, each the same
// answer apart from what blocks hide (pk-cross.mjs crossFor, per viewer). So a room's read is kept PK_CACHE_MS
// (default 1 s) for everyone, and a call while it is read waits for the same read (room-contrib.mjs does the same).
// Nothing kept outlives what changes it:
//   - a gift paid in the room (gifts.mjs announceGift, after its commit) and every change of a PK (pk.mjs and
//     pk-cross.mjs announce, after theirs) drop it, for the other room of an Odalar arası PK too;
//   - which other room a read shows is known only once it is read: a read still under way when a room changes goes to
//     the calls that asked while it was read (a few ms), and is not kept if it turns out to show that room. Its own
//     room's change drops it at once, so a call after that reads again;
//   - a read is never kept past the moment its answer changes by itself (an invite's answer time, a PK's end, the end
//     of its result screen): the first read after it reads again and closes what is over.
import { env } from './core.mjs';

const KEEP_MS = Math.max(0, Number(env.PK_CACHE_MS ?? 1_000) || 0);
const kept = new Map();

/**
 * The room's read, kept or made now. `read()` resolves to { value, until, rooms }: what everyone in the room is shown,
 * the moment (ms) it stops being true by itself (Infinity: only a change does that) and the rooms it shows (a change
 * in any of them drops it).
 */
export function keptRoomPk(roomId, read) {
  const now = Date.now();
  const hit = kept.get(roomId);
  if (hit && now - hit.at < KEEP_MS && now < hit.until) return hit.value;
  // Set on the entry, never put back in the map: a drop while it is read stays a drop. `missed`: the rooms that
  // changed while it is read (forgetRoomPk), checked once it is known which rooms it shows.
  const entry = { at: now, until: Infinity, rooms: [roomId], missed: new Set(), value: null };
  entry.value = read().then((r) => {
    entry.rooms = [roomId, ...r.rooms];
    // A room it shows changed while it was read: it may be from before that, so the calls waiting get it and the next
    // one reads again.
    entry.until = r.rooms.some((x) => entry.missed.has(x)) ? 0 : r.until;
    entry.missed = null;
    return r.value;
  });
  if (KEEP_MS) {
    for (const [k, v] of kept) if (now - v.at >= KEEP_MS) kept.delete(k);
    kept.set(roomId, entry);
    entry.value.catch(() => kept.get(roomId) === entry && kept.delete(roomId));
  }
  return entry.value;
}

/** Drops the kept read of a room (its id or LiveKit name) and of any room whose PK shows it (the other side). */
export function forgetRoomPk(room) {
  const id = String(room ?? '').replace(/^oda-/, '');
  for (const [k, v] of kept) {
    if (k === id || v.rooms.includes(id)) kept.delete(k);
    else v.missed?.add(id); // still being read: whether it shows this room is known when it is read
  }
}
