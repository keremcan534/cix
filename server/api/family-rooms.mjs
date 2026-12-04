// Aile odaları (the owners' family spec §15, Aile Faz 2): a member links a room they own to the family as its general
// room (anyone may come in), a members-only room (only the family's members and the room's own staff), or its event
// room. Aile Merkezi lists them with who is in each; the Odalar list shows the linked family on the room's chip; the
// family's level gives the room no place in the room ranking (room-rank.mjs is untouched).
//
//   GET  /api/family/rooms                  → { rooms, mine }   (my family's: linked rooms, then the leader's open room;
//                                           mine: my own open room { id, title, linked: here|other|none } or null)
//   POST /api/family/rooms/link   { room, kind } → { rooms }   (Aile yetkileri: rooms; only a room I own, open)
//   POST /api/family/rooms/unlink { room }  → { rooms }   (the one who linked it, the room's owner, or a rank above them;
//                                           the owner also from another family or none, for a link left behind)
//
// A member's links end with their membership (families.mjs unlinkRoomsOf: they leave, are put out, the family closes).
// The members-only gate (familyRoomGate) runs where a voice token is given (live.mjs GET /token): someone outside the
// family is refused with the family's name; the room's owner, its admins and staff always come in.
import { HttpError, auth, db, readJson, tx } from './core.mjs';
import { FAMILY_ROOM_KINDS, rankStep } from './family-rules.mjs';
import { lockFamily, logFamily, memberIn, myMembership } from './families.mjs';

const UUIDISH = /^[0-9a-f-]{36}$/;
const KIND_NAME = { genel: 'Aile odası', uyeler: 'Yalnız üyelere', etkinlik: 'Etkinlik odası' };

/** My family's rooms: those linked, then the leader's own open room (the family room older apps know). */
export async function familyRooms(id) {
  const r = await db.query(
    `SELECT r.id, r.title, r.owner, u.name AS owner_name, fr.kind, fr.linked_by,
            (SELECT count(*) FROM room_presence p WHERE p.room = 'oda-' || r.id::text)::int AS listeners
       FROM family_rooms fr JOIN rooms r ON r.id = fr.room_id AND r.closed_at IS NULL JOIN users u ON u.id = r.owner
      WHERE fr.family_id = $1 ORDER BY listeners DESC, fr.linked_at`,
    [id],
  );
  const rooms = r.rows.map((x) => ({ id: x.id, title: x.title ?? '', owner: { id: x.owner, name: x.owner_name }, kind: x.kind, kindName: KIND_NAME[x.kind], listeners: x.listeners, linked: true }));
  const lead = (
    await db.query(
      `SELECT r.id, r.title, r.owner, u.name AS owner_name, (SELECT count(*) FROM room_presence p WHERE p.room = 'oda-' || r.id::text)::int AS listeners
         FROM families f JOIN rooms r ON r.owner = f.leader AND r.closed_at IS NULL JOIN users u ON u.id = r.owner WHERE f.id = $1 LIMIT 1`,
      [id],
    )
  ).rows[0];
  if (lead && !rooms.some((x) => x.id === lead.id)) rooms.push({ id: lead.id, title: lead.title ?? '', owner: { id: lead.owner, name: lead.owner_name }, kind: 'genel', kindName: 'Reisin odası', listeners: lead.listeners, linked: false });
  return rooms;
}

/** Refuses `u` a voice token for room `roomId` when it is a family's members-only room and they aren't in it. */
export async function familyRoomGate(roomId, u) {
  if (!UUIDISH.test(roomId) || u.role === 'admin') return;
  const g = (
    await db.query(
      `SELECT f.name, r.owner,
              EXISTS (SELECT 1 FROM family_members fm WHERE fm.family_id = fr.family_id AND fm.user_id = $2) AS member,
              EXISTS (SELECT 1 FROM room_admins a WHERE a.room_id = r.id AND a.user_id = $2) AS staff
         FROM family_rooms fr JOIN families f ON f.id = fr.family_id AND f.closed_at IS NULL JOIN rooms r ON r.id = fr.room_id
        WHERE fr.room_id = $1 AND fr.kind = 'uyeler'`,
      [roomId, u.id],
    )
  ).rows[0];
  if (!g || g.member || g.staff || g.owner === u.id) return;
  throw Object.assign(new HttpError(403, `Bu oda yalnız ${g.name} ailesinin üyelerine açık`), { extra: { code: 'family_room' } });
}

/** Each room's linked family for the Odalar chips (room-social.mjs): roomId → { id, name, tag, emblem, color, kind }. */
export async function linkedFamilies(roomIds) {
  if (!roomIds.length) return new Map();
  const r = await db.query(
    `SELECT fr.room_id, fr.kind, f.id, f.name, f.tag, f.emblem, f.color FROM family_rooms fr JOIN families f ON f.id = fr.family_id AND f.closed_at IS NULL WHERE fr.room_id = ANY($1::uuid[])`,
    [roomIds],
  );
  return new Map(r.rows.map((x) => [x.room_id, { id: String(x.id), name: x.name, tag: x.tag ?? '', emblem: x.emblem, color: x.color, membersOnly: x.kind === 'uyeler' }]));
}

async function myFamily(uid) {
  const m = await myMembership(uid);
  if (!m) throw new HttpError(403, 'Bir ailede değilsin');
  return Number(m.family_id);
}

export const familyRoomRoutes = {
  async 'GET /api/family/rooms'(req) {
    const me = await auth(req);
    const id = await myFamily(me.id);
    // My own open room, so the app can offer "Odamı bağla" and "Odamı paylaş" (linked: to this family, another one, or none).
    const own = (await db.query('SELECT r.id, r.title, fr.family_id FROM rooms r LEFT JOIN family_rooms fr ON fr.room_id = r.id WHERE r.owner = $1 AND r.closed_at IS NULL', [me.id])).rows[0];
    const mine = own ? { id: own.id, title: own.title ?? '', linked: own.family_id === null ? 'none' : Number(own.family_id) === id ? 'here' : 'other' } : null;
    return { rooms: await familyRooms(id), mine };
  },

  async 'POST /api/family/rooms/link'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (typeof b.room !== 'string' || !UUIDISH.test(b.room)) throw new HttpError(400, 'Geçersiz oda');
    const kind = b.kind ?? 'genel';
    if (!FAMILY_ROOM_KINDS.includes(kind)) throw new HttpError(400, 'Oda türü: genel, uyeler ya da etkinlik');
    const id = await myFamily(me.id);
    await tx(async (c) => {
      const f = await lockFamily(c, id);
      if (f.status === 'suspended') throw new HttpError(403, 'Bu aile yönetim tarafından askıya alındı');
      await memberIn(c, me.id, id, 'rooms');
      const room = (await c.query('SELECT id, owner, title FROM rooms WHERE id = $1 AND closed_at IS NULL FOR UPDATE', [b.room])).rows[0];
      if (!room) throw new HttpError(404, 'Bu oda kapalı ya da yok');
      if (room.owner !== me.id) throw new HttpError(403, 'Aileye yalnız kendi odanı bağlayabilirsin');
      const other = (await c.query('SELECT family_id FROM family_rooms WHERE room_id = $1', [b.room])).rows[0];
      if (other && Number(other.family_id) !== id) throw new HttpError(409, 'Bu oda başka bir aileye bağlı');
      await c.query(
        `INSERT INTO family_rooms (room_id, family_id, kind, linked_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (room_id) DO UPDATE SET kind = EXCLUDED.kind, linked_by = EXCLUDED.linked_by, linked_at = now()`,
        [b.room, id, kind, me.id],
      );
      await logFamily(c, id, 'room_linked', { actor: me.id, detail: { room: b.room, title: room.title ?? '', kind } });
    });
    return { rooms: await familyRooms(id) };
  },

  async 'POST /api/family/rooms/unlink'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (typeof b.room !== 'string' || !UUIDISH.test(b.room)) throw new HttpError(400, 'Geçersiz oda');
    // The room's owner takes their own room off whichever family holds it, theirs or not (a link left from a family
    // they are no longer in, or one since closed); anyone else only within their own family.
    const held = (await db.query('SELECT fr.family_id FROM family_rooms fr JOIN rooms r ON r.id = fr.room_id WHERE fr.room_id = $1 AND r.owner = $2', [b.room, me.id])).rows[0];
    const mine = await myMembership(me.id);
    if (!held && !mine) throw new HttpError(403, 'Bir ailede değilsin');
    const id = Number(held ? held.family_id : mine.family_id);
    await tx(async (c) => {
      // The family's row, closed or not (lockFamily refuses a closed one), so links of its rooms change one at a time.
      if (!(await c.query('SELECT 1 FROM families WHERE id = $1 FOR UPDATE', [id])).rowCount) throw new HttpError(404, 'Bu aile artık yok');
      const link = (await c.query('SELECT fr.linked_by, r.owner, r.title, fm.rank AS linker_rank FROM family_rooms fr JOIN rooms r ON r.id = fr.room_id LEFT JOIN family_members fm ON fm.user_id = fr.linked_by AND fm.family_id = fr.family_id WHERE fr.room_id = $1 AND fr.family_id = $2', [b.room, id])).rows[0];
      if (!link) throw new HttpError(404, 'Bu oda ailene bağlı değil');
      if (link.linked_by !== me.id && link.owner !== me.id) {
        const my = await memberIn(c, me.id, id, 'rooms');
        if (link.linker_rank && rankStep(link.linker_rank) <= my.step) throw new HttpError(403, 'Bu odayı bağlayanın rütbesi seninkinden aşağıda değil');
      }
      await c.query('DELETE FROM family_rooms WHERE room_id = $1', [b.room]);
      await logFamily(c, id, 'room_unlinked', { actor: me.id, detail: { room: b.room, title: link.title ?? '' } });
    });
    // My own family's rooms, as before (none when I have no family).
    return { rooms: mine ? await familyRooms(Number(mine.family_id)) : [] };
  },
};
