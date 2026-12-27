// Everyone's own number (users.public_no, 082, 8 digits since 238; docs/KIMLIK_NUMARASI.md): the ID a profile shows,
// given by the server and never changed, and a room's ID, which is its owner's. Anyone can be found by it, so nobody needs the
// account's uuid ("Sunucu hesabı"): the app's search, an agency invite by ID, the PK room search and staff searches
// (admin.mjs, the panel). What older apps show is found too: a special ID someone has (the shop's "ID 777") and an
// open room's old 8-digit ID (rooms.mjs roomCode, a hash of that room's own id, new every time it opens): someone's own
// number comes first, as it has 8 digits too.
//
//   GET /api/lookup?no=<digits> → { user: { id, name, avatarUrl, publicNo }, room: { id, title, code } | null }
//        404 when nobody has it or they blocked me; 30 a minute.
//   GET /api/admin/lookup?no=<digits> → { user: { id, name, username, publicNo, role }, room } (admins, the panel:
//        every field there that takes an account takes the person's number instead, panel.mjs PANEL_ROUTES)
//   GET /api/admin/people/names?ids=<uuid,uuid…> → { people: [{ id, name, publicNo }] } (admins, the panel: its books keep
//        account ids; its lists show the name and number instead). 100 at most; an unknown id is left out.
import { HttpError, auth, db, limit, publicNoOf } from './core.mjs';
import { roomCode } from './rooms.mjs';

/** A number as a person types or pastes it: digits, spaces and dashes ("1010 0042", "ID 777"). */
const digitsOf = (v) => (typeof v === 'string' ? v.replace(/^\s*ID\s*/i, '').replace(/[\s-]/g, '') : '');

/**
 * The account (not deleted) a number names: its own 8-digit number, a special ID someone has now (one owner each,
 * economy.mjs), or an open room's old 8-digit ID (its owner), in that order. null when it names nobody. Staff searches reach further:
 * `anyRoom`, a room closed since (the latest with that ID: a report from an older app names it); `deleted`, a deleted
 * account (its sanctions and devices stay).
 */
export async function whoIs(no, q = db, { anyRoom = false, deleted = false } = {}) {
  const s = digitsOf(no);
  if (!/^\d{1,8}$/.test(s)) return null;
  const alive = deleted ? '' : ' AND deleted_at IS NULL';
  if (s.length === 8) {
    const own = (await q.query(`SELECT * FROM users WHERE public_no = $1${alive}`, [s])).rows[0];
    if (own) return own;
  }
  const special = await q.query(
    `SELECT u.* FROM entitlements e JOIN users u ON u.id = e.user_id
      WHERE e.kind = 'specialId' AND e.sku = $1 AND e.revoked_at IS NULL AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now())
        AND u.deleted_at IS NULL
      LIMIT 1`,
    [`id-${s.replace(/^0+(?=\d)/, '')}`],
  );
  if (special.rowCount) return special.rows[0];
  if (s.length !== 8) return null;
  // The old ID is a hash of the room's own id (rooms.mjs roomCode), so it is matched here, not in SQL. Staff reach
  // closed rooms too and read every room (a rare search); the app's searches use the open rooms' codes kept below.
  const room = anyRoom
    ? (await q.query('SELECT id, owner FROM rooms ORDER BY created_at DESC')).rows.find((r) => roomCode(r.id) === s)
    : await openRoomByCode(s, q);
  return room ? ((await q.query(`SELECT * FROM users WHERE id = $1${alive}`, [room.owner])).rows[0] ?? null) : null;
}

// The open rooms' old 8-digit IDs: code → ids of the open rooms with it. Rooms stay open while they rest, so an 8-digit
// search read and hashed every room anyone ever opened, on each search, and the app's search and the PK room search ask
// as a person types (load audit, Dec 2026). Now the open rooms are read
// whole at most every CODES_MS, and a search reads only the rooms opened since, by the index of awake rooms (193
// rooms_awake). A new room is in that index until it rests, and it rests a minute after it opens at the earliest
// (room_staff_away_minutes is at least 1, or 0: it never rests by its staff's rule; room_empty_minutes at least 1), longer than CODES_MS plus the 15 seconds before the read that a room's
// created_at (its insert's start) may lag, so no open room is missed. The rooms a code names are read again by id:
// one closed since is never answered (a closed room never opens again), and the newest open one counts, as before.
const CODES_MS = 30_000;
let codes = null;

/** The newest open room (`id`, `owner`) whose old 8-digit ID is `s`, or null. */
async function openRoomByCode(s, q) {
  if (!codes || Date.now() - codes.read >= CODES_MS) {
    const read = Date.now();
    const at = (await q.query('SELECT now() AS at')).rows[0].at;
    const by = new Map();
    for (const { id } of (await q.query('SELECT id FROM rooms WHERE closed_at IS NULL')).rows) {
      const code = roomCode(id);
      const ids = by.get(code);
      if (ids) ids.push(id);
      else by.set(code, [id]);
    }
    codes = { read, at, by };
  }
  const since = await q.query("SELECT id FROM rooms WHERE closed_at IS NULL AND paused_at IS NULL AND created_at >= $1::timestamptz - interval '15 seconds'", [codes.at]);
  const ids = [...(codes.by.get(s) ?? []), ...since.rows.map((r) => r.id).filter((id) => roomCode(id) === s)];
  if (!ids.length) return null;
  return (await q.query('SELECT id, owner FROM rooms WHERE id = ANY($1::uuid[]) AND closed_at IS NULL ORDER BY created_at DESC LIMIT 1', [ids])).rows[0] ?? null;
}

/** The open room of an account, if it has one (one at most: rooms_one_open_per_owner). */
export const openRoomOf = async (uid, q = db) => (await q.query('SELECT id, title FROM rooms WHERE owner = $1 AND closed_at IS NULL', [uid])).rows[0] ?? null;

const ACCOUNT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const NAMES_MAX = 100;

export const lookupRoutes = {
  /** A person, and their room if it is open, by the number they gave me (or an older app's room or special ID). */
  async 'GET /api/lookup'(req, url) {
    const me = await auth(req);
    limit(`lookup:${me.id}`, 30, 'Çok fazla arama, biraz bekle');
    const u = await whoIs(url.searchParams.get('no'));
    // Someone who blocked me isn't found, as their profile shows me nothing; one I blocked is (to unblock them).
    const blocked = u && u.id !== me.id ? (await db.query('SELECT 1 FROM blocks WHERE blocker = $1 AND blocked = $2', [u.id, me.id])).rowCount > 0 : false;
    if (!u || blocked) throw new HttpError(404, 'Bu numarada kimse yok: numarayı kontrol et');
    const room = await openRoomOf(u.id);
    return {
      user: { id: u.id, name: u.name, avatarUrl: u.avatar_url ?? null, publicNo: publicNoOf(u) },
      room: room ? { id: room.id, title: room.title, code: publicNoOf(u) } : null,
    };
  },

  /** Staff: the account a number names (no block between staff and people), for the panel's account fields. */
  async 'GET /api/admin/lookup'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const u = await whoIs(url.searchParams.get('no'));
    if (!u) throw new HttpError(404, 'Bu numarada hesap yok: kişinin profilindeki ID’yi yazın');
    const room = await openRoomOf(u.id);
    return {
      user: { id: u.id, name: u.name, username: u.username ?? null, publicNo: publicNoOf(u), role: u.role },
      room: room ? { id: room.id, title: room.title, code: publicNoOf(u) } : null,
    };
  },

  /** Staff: who the accounts in a list are, a deleted one too (its past payments stay in the books). */
  async 'GET /api/admin/people/names'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const ids = [...new Set((url.searchParams.get('ids') ?? '').toLowerCase().split(',').filter(Boolean))];
    if (!ids.length || ids.length > NAMES_MAX || !ids.every((id) => ACCOUNT_ID.test(id))) throw new HttpError(400, `Bir seferde 1–${NAMES_MAX} hesap sorulabilir`);
    const r = await db.query('SELECT id, name, public_no FROM users WHERE id = ANY($1::uuid[])', [ids]);
    return { people: r.rows.map((u) => ({ id: u.id, name: u.name, publicNo: publicNoOf(u) })) };
  },
};
