// A room needs its staff (Güncelleme 4, madde 1). When neither the room's owner nor any of its admins (Süper
// Yönetici, Yönetici: rooms.mjs rankOf, room_admins) has been in its voice room for the live number of minutes
// (Canlı ayarlar › Odalar room_staff_away_minutes, 5: a short drop of the owner's connection must not close it),
// everyone is taken out of the voice room and the room rests: not live until its owner or an admin comes back.
// 0 (owners, 24 Dec 2026): a room without its staff never rests, full or empty; one resting already still waits for them.
// A room nobody is in has a time of its own (owners, 26 Dec 2026; room_empty_close_on, room_empty_minutes): sweepEmpty. While
// that is on, the staff rule counts only for rooms with people in them.
//
// Resting, not the owner's own close (POST /api/rooms/close): a closed room never opens again (closed_at; the
// owner's next "Oda oluştur" makes a new room), so its admins, members, rules, bans and room mutes, all kept by the
// room's id, would be lost. A resting room keeps all of them: rooms.paused_at is set, the phones in it are told why
// ('closed' packet, app lib/live/room-bus parseServerClosed) and the voice room is ended for everyone; it leaves the
// room list for all but its owner (its admins have it in Odalarım), nobody but its staff gets a voice token (rooms.mjs voiceAccess, mayStay), and the owner's
// or an admin's next voice token, or their being seen in its voice room, opens it again. An Odalar arası PK with it
// ends, as on a close. autoCloseRoom is the one place for what such a close does.
//
// While the count runs the people in the room are told ('closing' packet, tellClosing), so nobody is taken out without
// a word: a line in the room's chat says in how many minutes the room closes, and one more if its staff came back.
//
// The room of a closed agency (agency-room-hold.mjs, owners, 20 Dec 2026) rests too, staff in it or not, and nobody
// opens it: closeHeldRooms when the centre closes the agency, and every sweep for one still open.
//
// Who is in a room: LiveKit's own API when it is set (LIVEKIT_API_URL), else its webhooks (room_presence, only once
// a webhook came since this process started: live.mjs presenceTracked). What can't be read restarts the count of
// that room (all of them when nothing can be read): a room is never closed on what isn't known.
//
//   ROOM_STAFF_SWEEP_MS    how often the rooms are looked at (default 30 s; tests run it fast)
//   ROOM_CLOSE_NOTICE_MS   how long the phones get to read the notice before the voice room ends (default 1500)
import { allCallers } from './call-hold.mjs';
import { HELD_IDS, heldRooms } from './agency-room-hold.mjs';
import { db, env, LIVE_SANCTION } from './core.mjs';
import { live } from './live-settings.mjs';
import { deleteVoiceRoom, presenceTracked, roomPacket, roomPacketTo, voiceParticipants, voiceRoomsNow } from './live.mjs';
import { endCrossPkOfRoom } from './pk-cross.mjs';
import { liveKitName } from './rooms.mjs';

const ROOM = /^oda-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const NOTICE_MS = (() => {
  const n = Number(env.ROOM_CLOSE_NOTICE_MS ?? 1500);
  return Number.isFinite(n) && n >= 0 && n <= 10_000 ? n : 1500;
})();

/**
 * A room without its staff closes: it rests, everyone in its voice room is told why and taken out, and only its
 * owner or an admin opens it again. `voice` false: nobody is in its voice room, nothing to tell or end. False when
 * the room was already resting or closed (nothing done). `reason` is what the phones are told: 'no_staff', or
 * 'agency_closed' (closeHeldRooms: then not even its staff open it).
 */
export async function autoCloseRoom(roomId, { voice = true, reason = 'no_staff' } = {}) {
  const r = await db.query('UPDATE rooms SET paused_at = now(), no_staff_since = NULL, empty_since = NULL WHERE id = $1 AND closed_at IS NULL AND paused_at IS NULL RETURNING id', [roomId]);
  if (!r.rowCount) return false;
  await endCrossPkOfRoom(roomId);
  if (!voice) return true;
  const name = liveKitName(roomId);
  // The notice first, so the phones say why (older apps show their own "Oda sona erdi" when the room ends).
  if (await roomPacket(name, reason === 'no_staff' ? { type: 'closed', reason, minutes: live().roomStaffAwayMinutes } : { type: 'closed', reason })) await new Promise((ok) => setTimeout(ok, NOTICE_MS));
  await deleteVoiceRoom(name);
  return true;
}

/** Shuts every room a closed agency holds that is still open; returns the ids of all it holds, resting ones too. */
export async function closeHeldRooms() {
  const held = await heldRooms();
  await Promise.all(held.filter((x) => x.awake).map((x) => autoCloseRoom(x.id, { reason: 'agency_closed' })));
  return held.map((x) => x.id);
}

/**
 * Who is in each server room's voice room now: `here` [room id, identity] pairs, `unknown` ids of rooms whose people
 * couldn't be read. Null when nothing is known (no LiveKit API and no webhook yet, or LiveKit can't be reached).
 */
async function whoIsIn() {
  if (env.LIVEKIT_API_URL) {
    const open = await voiceRoomsNow();
    if (!open) return null;
    const here = [];
    const unknown = [];
    for (const x of open) {
      const m = ROOM.exec(x.name);
      if (!m || x.people <= 0) continue;
      try {
        for (const p of await voiceParticipants(x.name)) here.push([m[1], p.identity]);
      } catch (e) {
        console.error('room staff ListParticipants', x.name, String(e).slice(0, 200));
        unknown.push(m[1]);
      }
    }
    return { here, unknown };
  }
  if (!presenceTracked()) return null;
  const r = await db.query("SELECT room, identity FROM room_presence WHERE room LIKE 'oda-%'");
  return { here: r.rows.map((x) => [ROOM.exec(x.room)?.[1], x.identity]).filter((x) => x[0]), unknown: [] };
}

/** Sets `set` on every room matching `where`, locking them in id order (music.mjs dropFromQueues locks several too). */
const setRooms = (set, where, args = []) =>
  db.query(`UPDATE rooms r SET ${set} FROM (SELECT id FROM rooms WHERE ${where} ORDER BY id FOR NO KEY UPDATE) x WHERE r.id = x.id`, args);

/**
 * Who read that their room is closing: room id → the people in it then. Only in memory: after a restart they read it
 * once more, with the minutes left then.
 */
const told = new Map();
/**
 * "Ses odası 5 dk sonra kapanacaktır" (owners, 24 Dec 2026): everyone in a room whose count runs is told once in how many
 * minutes it closes, who comes in during the count too ({ type: 'closing', minutes }). Its staff back: who read it is told
 * it stays open (minutes null). A packet that didn't go out is sent again on the next look. `here` as whoIsIn's,
 * `staffed` the rooms with staff in them. Older apps drop the packet.
 */
async function tellClosing(here, staffed) {
  const people = Map.groupBy(here, (x) => x[0]);
  const r = await db.query(
    `SELECT id, greatest(1, ceil(extract(epoch FROM no_staff_since - now()) / 60 + $1::int))::int AS minutes FROM rooms
      WHERE id = ANY($2::uuid[]) AND no_staff_since IS NOT NULL AND paused_at IS NULL AND closed_at IS NULL`,
    [live().roomStaffAwayMinutes, [...people.keys()]],
  );
  const counting = new Map(r.rows.map((x) => [x.id, x.minutes]));
  const inside = (id) => (people.get(id) ?? []).map((x) => x[1]);
  const sends = [];
  for (const [id, who] of told) {
    if (counting.has(id)) continue;
    told.delete(id);
    const still = staffed.includes(id) ? inside(id).filter((p) => who.has(p)) : [];
    if (still.length) sends.push(roomPacketTo(liveKitName(id), still, { type: 'closing', minutes: null }));
  }
  for (const [id, minutes] of counting) {
    const now = inside(id);
    const fresh = now.filter((p) => !told.get(id)?.has(p));
    told.set(id, new Set(now));
    if (fresh.length) sends.push(roomPacketTo(liveKitName(id), fresh, { type: 'closing', minutes }).then((sent) => sent || fresh.forEach((p) => told.get(id)?.delete(p))));
  }
  await Promise.all(sends);
}

/**
 * Boş oda (owners, 26 Dec 2026): while Canlı ayarlar › room_empty_close_on is on, a room nobody is in rests after
 * room_empty_minutes, whatever the staff rule says; anyone's coming stops the count. `inside`: the rooms with people in
 * them or whose people aren't known. Returns how many closed.
 */
async function sweepEmpty(inside) {
  if (live().roomEmptyCloseOn !== 1) {
    await setRooms('empty_since = NULL', 'empty_since IS NOT NULL');
    return 0;
  }
  await setRooms('empty_since = NULL', 'empty_since IS NOT NULL AND id = ANY($1::uuid[])', [inside]);
  // An empty room keeps this rule's time only: a count its staff's leaving began stops here.
  await setRooms('empty_since = coalesce(empty_since, now()), no_staff_since = NULL', '(empty_since IS NULL OR no_staff_since IS NOT NULL) AND closed_at IS NULL AND paused_at IS NULL AND NOT (id = ANY($1::uuid[]))', [inside]);
  const due = await db.query(
    // Not a room someone came into in the last minute by LiveKit's webhook: its room list can lag behind, or was read
    // before they came.
    `SELECT id FROM rooms r WHERE closed_at IS NULL AND paused_at IS NULL AND empty_since <= now() - make_interval(mins => $1) AND NOT (id = ANY($2::uuid[]))
        AND NOT EXISTS (SELECT 1 FROM room_presence p WHERE p.room = 'oda-' || r.id::text AND p.joined_at > now() - interval '1 minute')
      ORDER BY empty_since LIMIT 200`,
    [live().roomEmptyMinutes, inside],
  );
  const closed = await Promise.all(due.rows.map((x) => autoCloseRoom(x.id, { voice: false })));
  return closed.filter(Boolean).length;
}

/**
 * One look at every open room: staff in it stops its count (and opens it again if it rested), none starts it, and
 * a room whose count reached the live minutes closes (autoCloseRoom). A room nobody is in: sweepEmpty. Returns how many closed.
 */
export async function sweepStaff() {
  const minutes = live().roomStaffAwayMinutes;
  const held = new Set(await closeHeldRooms());
  const seen = await whoIsIn();
  if (!seen) {
    told.clear();
    await setRooms('no_staff_since = NULL, empty_since = NULL', '(no_staff_since IS NOT NULL OR empty_since IS NOT NULL)');
    return 0;
  }
  // Dropped out during an outside call (call-hold.mjs): their room counts them as in it, but opens for nobody not there.
  const inIt = new Set(seen.here.map((x) => x.join()));
  const callers = allCallers().filter((x) => !inIt.has(x.join()));
  const counted = [...seen.here, ...callers];
  // The rooms whose owner or one of whose admins is in the voice room.
  const present = (
    await db.query(
      `SELECT r.id, bool_or(h.here) AS here, bool_or(h.here AND h.identity = r.owner::text) AS owner FROM unnest($1::uuid[], $2::text[], $3::bool[]) h(room, identity, here) JOIN rooms r ON r.id = h.room
        WHERE h.identity = r.owner::text OR EXISTS (SELECT 1 FROM room_admins a WHERE a.room_id = r.id AND a.user_id::text = h.identity)
        GROUP BY r.id`,
      [counted.map((x) => x[0]), counted.map((x) => x[1]), counted.map((_, i) => i < seen.here.length)],
    )
  ).rows;
  const staffed = present.map((x) => x.id);
  // A resting room opens again for its owner; for an admin only while Canlı ayarlar › room_admin_open lets admins
  // open it (rooms.mjs openRefusal, owners 17 Dec 2026).
  // A closed agency's opens for neither, nor does a suspended owner's (a timed ban rests it, sanctions.mjs takeEffect).
  const opens = present.filter((x) => x.here && (live().roomAdminOpen || x.owner) && !held.has(x.id)).map((x) => x.id);
  // Staff here, or not known: the count stops (it starts again from the next look that knows).
  const stop = [...staffed, ...seen.unknown];
  await setRooms('no_staff_since = NULL', 'no_staff_since IS NOT NULL AND id = ANY($1::uuid[])', [stop]);
  // An agency closed while this look was going isn't in `held`: asked again here, or its room opened for one look.
  await setRooms('paused_at = NULL', `paused_at IS NOT NULL AND closed_at IS NULL AND id = ANY($1::uuid[]) AND id NOT IN ${HELD_IDS}
    AND NOT EXISTS (SELECT 1 FROM user_sanctions s WHERE s.user_id = rooms.owner AND s.sanction_type = 'account_ban' AND ${LIVE_SANCTION})`, [opens]);
  const occupied = new Set(seen.here.map((x) => x[0]));
  const emptied = await sweepEmpty([...occupied, ...seen.unknown, ...callers.map((x) => x[0])]);
  if (minutes === 0) {
    // Nothing closes, and no count is left to close a room at once when the setting is minutes again.
    await setRooms('no_staff_since = NULL', 'no_staff_since IS NOT NULL');
    await tellClosing(seen.here, staffed);
    return emptied;
  }
  // A room whose empty count runs is sweepEmpty's.
  await setRooms('no_staff_since = now()', 'no_staff_since IS NULL AND empty_since IS NULL AND closed_at IS NULL AND paused_at IS NULL AND NOT (id = ANY($1::uuid[]))', [stop]);
  const due = await db.query(
    // Never a room this very look found staffed or couldn't read, even if its count changed meanwhile.
    'SELECT id FROM rooms WHERE closed_at IS NULL AND paused_at IS NULL AND empty_since IS NULL AND no_staff_since <= now() - make_interval(mins => $1) AND NOT (id = ANY($2::uuid[])) ORDER BY no_staff_since LIMIT 200',
    [minutes, stop],
  );
  const closed = await Promise.all(due.rows.map((x) => autoCloseRoom(x.id, { voice: occupied.has(x.id) })));
  await tellClosing(seen.here, staffed);
  return emptied + closed.filter(Boolean).length;
}

let timer = null;
/** ROOM_STAFF_SWEEP_MS: tests run it often; otherwise every 30 seconds. A run still going skips the next tick. */
export function startStaffSweep() {
  if (timer) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    await sweepStaff().catch((e) => console.error('room staff sweep', e.message));
    running = false;
  };
  const every = Number(env.ROOM_STAFF_SWEEP_MS);
  timer = setInterval(run, Number.isFinite(every) && every >= 100 ? every : 30_000);
  timer.unref();
  void run();
}
export function stopStaffSweep() {
  clearInterval(timer);
  timer = null;
}
