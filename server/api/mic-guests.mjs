// Davetle mikrofona çıkan (owners, 27 Dec 2026: "sana davet atıyorum koltuğa çıkıyorsun, konuşamıyorsun"): in a room
// whose mics are for its members (room-rules.mjs micPermission) whoever its staff put on a mic speaks there without being
// a member: an accepted mic invite, a move by staff, up from the mic queue. They were seated and stayed silent before.
//
// The right is a row here (room_mic_guests) that sanctions.mjs roomRights reads, so a reconnect, a mute that ends or a
// server restart gives it again. It goes with the mic: at once when the server takes them off it (live.mjs writeSeat);
// when their own phone clears its seat the server isn't asked, so sweepMicGuests looks at who has a row every few
// seconds (seat-settle.mjs). A mute counts for them as for anyone.
import { db, env } from './core.mjs';
import { voiceParticipants } from './live.mjs';
import { applyVoice } from './sanctions.mjs';

/** How long someone must be off the mics before the right goes: a reconnecting phone is off its mic for a moment. */
const OFF_MS = Number(env.MIC_GUEST_OFF_MS) > 0 ? Number(env.MIC_GUEST_OFF_MS) : 10_000;
/** The same for someone not in the voice room at all: their phone may be coming back. */
const GONE_MS = OFF_MS * 6;

export async function addMicGuest(roomId, uid) {
  await db.query('INSERT INTO room_mic_guests (room_id, user_id) VALUES ($1, $2) ON CONFLICT (room_id, user_id) DO UPDATE SET created_at = now()', [roomId, uid]);
}
/** True when they had the right. */
export async function dropMicGuest(roomId, uid) {
  return (await db.query('DELETE FROM room_mic_guests WHERE room_id = $1 AND user_id = $2', [roomId, uid])).rowCount > 0;
}

/** `${room}:${user}` → when they were first seen off the mics (or out of the room). */
const offSince = new Map();

/** Takes the right back from everyone who came off their mic by themself or left. One room failing leaves the others. */
export async function sweepMicGuests() {
  const rows = (await db.query('SELECT room_id, user_id FROM room_mic_guests')).rows;
  const keys = new Set(rows.map((x) => `${x.room_id}:${x.user_id}`));
  for (const k of offSince.keys()) if (!keys.has(k)) offSince.delete(k);
  for (const roomId of new Set(rows.map((x) => x.room_id))) {
    const name = `oda-${roomId}`;
    try {
      const people = await voiceParticipants(name);
      if (!people) return;
      for (const { user_id: uid } of rows.filter((x) => x.room_id === roomId)) {
        const key = `${roomId}:${uid}`;
        const them = people.find((p) => p.identity === uid);
        if (them && them.seat !== null) {
          offSince.delete(key);
          continue;
        }
        const since = offSince.get(key);
        if (since === undefined) offSince.set(key, Date.now());
        else if (Date.now() - since >= (them ? OFF_MS : GONE_MS)) {
          // Not one staff took up again since this look began.
          const gone = await db.query('DELETE FROM room_mic_guests WHERE room_id = $1 AND user_id = $2 AND created_at <= to_timestamp($3::float8 / 1000)', [roomId, uid, since]);
          offSince.delete(key);
          if (gone.rowCount && them) await applyVoice(uid, name);
        }
      }
    } catch (e) {
      console.error('mic guests', name, String(e).slice(0, 200));
    }
  }
}
