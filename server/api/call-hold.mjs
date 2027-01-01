// Dış aramadaki kişi (owners, 27 Dec 2026: "biz odadan ve uygulamadan kimseyi düşürmeyelim arama esnasında"): someone in
// a room who answered a phone or WhatsApp call says so with their activity report (room-rank.mjs POST
// /api/rooms/activity, onCall). Many networks cut the internet during a phone call, and an iPhone puts the app to sleep,
// so they may drop out of the voice room without wanting to. Until they say the call is over, or HOLD_MS after
// their last word:
//   - Mikrofonda AFK doesn't take them off their mic (room-rank.mjs afkSeats): their mic is off and nobody touches the phone;
//   - the mic they dropped from is anyone's (owners, 31 Dec 2026: every phone draws it empty, so nobody is refused it).
//     Back on it they sit there again; when someone sat down meanwhile that person stays, and they get a free mic
//     (seat-settle.mjs);
//   - the owner or an admin counts as in the room for its closing, and the room isn't empty (room-autoclose.mjs);
//   - they come back into a full room (rooms.mjs voiceAccess).
// Only in memory: after a restart the next report says it again. An older app says nothing, and nothing changes for it.

/** The longest it holds without a word from the phone. */
export const HOLD_MS = 60 * 60_000;

/** room id → user id → when their phone last said they are on a call. */
const calls = new Map();

export function dropCall(roomId, uid) {
  const m = calls.get(roomId);
  if (m?.delete(uid) && !m.size) calls.delete(roomId);
}

export function noteCall(roomId, uid, on, now = Date.now()) {
  // Their phone is in this room now: nothing is kept for them in one they left (its goodbye may never have got out).
  for (const id of [...calls.keys()]) if (id !== roomId) dropCall(id, uid);
  if (!on) return dropCall(roomId, uid);
  if (!calls.has(roomId)) calls.set(roomId, new Map());
  calls.get(roomId).set(uid, now);
}

export function onCall(roomId, uid, now = Date.now()) {
  const at = calls.get(roomId)?.get(uid);
  if (at === undefined) return false;
  if (now - at <= HOLD_MS) return true;
  dropCall(roomId, uid);
  return false;
}

/** Who of a room is on a call now. */
export const callersOf = (roomId, now = Date.now()) => [...(calls.get(roomId)?.keys() ?? [])].filter((uid) => onCall(roomId, uid, now));

/** Everyone on a call, as [room id, user id]. */
export const allCallers = (now = Date.now()) => [...calls.keys()].flatMap((id) => callersOf(id, now).map((uid) => [id, uid]));
