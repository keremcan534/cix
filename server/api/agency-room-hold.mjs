// A closed agency's room stays shut (owners, 20 Dec 2026: "kapanan ajansın odası yönetici tarafından da açılamasın").
// Closing an agency only changed the agency; its room (agencies.room_id) knew nothing of it, so its owner and its
// Yöneticiler went on opening it. This is the one rule every way of opening a room asks (rooms.mjs openRefusal,
// voiceAccess, mayStay, POST /api/rooms; room-autoclose.mjs sweepStaff, which also shuts one still open).
//
// The rule goes by the room's owner, as a room's ID does (public-no.mjs): someone whose room a closed agency holds can't
// open it, nor close it and open another under the same ID. It ends when
//   · the room is linked to an open agency (Oda bağla, Oda oluştur: the closed one's link goes, agency-admin.mjs linkRoom),
//   · its owner owns an open agency, whose room it then is, or
//   · the centre takes the room off the closed agency (Ayır: POST /api/admin/agency/room, roomNo null).
// A suspended agency is not closed: its room works as before. The room itself keeps everything (it rests, paused_at),
// so it comes back with its admins, members and settings.
import { db } from './core.mjs';

/** SQL: no open agency is `owner`'s or has a room of theirs. */
const noOpenAgency = (owner) => `NOT EXISTS (SELECT 1 FROM agencies g LEFT JOIN rooms y ON y.id = g.room_id
                  WHERE g.status IN ('approved', 'suspended') AND (g.owner_id = ${owner} OR y.owner = ${owner}))`;

/** Whether the room of `owner` belongs to a closed agency, so nobody opens it. */
export async function heldByClosedAgency(owner, q = db) {
  const r = await q.query(
    `SELECT 1 FROM agencies a JOIN rooms x ON x.id = a.room_id WHERE a.status = 'closed' AND x.owner = $1 AND ${noOpenAgency('$1')} LIMIT 1`,
    [owner],
  );
  return r.rowCount > 0;
}

const HELD = `FROM agencies a JOIN rooms x ON x.id = a.room_id JOIN rooms r ON r.owner = x.owner AND r.closed_at IS NULL
        WHERE a.status = 'closed' AND ${noOpenAgency('x.owner')}`;
/** The ids of the held rooms, inside another query: read at that query's own moment. */
export const HELD_IDS = `(SELECT r.id ${HELD})`;

/** The rooms not closed for good that a closed agency holds: { id, awake }. */
export async function heldRooms(q = db) {
  return (
    await q.query(`SELECT DISTINCT r.id, r.paused_at IS NULL AS awake ${HELD}`)
  ).rows;
}

/** `owner`'s rooms leave the closed agencies that held them (the room now belongs to another agency). */
export const releaseRooms = (owner, q) =>
  q.query("UPDATE agencies SET room_id = NULL WHERE status = 'closed' AND room_id IN (SELECT id FROM rooms WHERE owner = $1)", [owner]);

/** What whoever tries to open the room, or go into it, reads. */
export const HELD_ROOM = 'Bu odanın ajansı kapandı; oda açılamaz';
/** What its owner reads when they try to open a new one. */
export const HELD_OWNER = 'Odanın bağlı olduğu ajans kapandı; yeni oda açamazsın';
