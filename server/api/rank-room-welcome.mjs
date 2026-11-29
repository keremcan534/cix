// Özel oda karşılama mesajı (the owners' Rütbe şartnamesi §23; docs/RUTBE_MOTORU.md "Faz 5"): a Rütbe of the right's
// tier (Kont and above until the panel moves it) writes, in a room they own or hold Süper Yönetici in, a short welcome.
// Each newcomer's own app shows it once as a system line on their own screen (never as anyone's message, never a DM),
// at most once every `repeatHours` for the same person in the same room. `{ad}` becomes the newcomer's name. The text
// passes the contact filter, as the room's announcement does, and is at most `maxChars` long (both panel-set). It is
// kept for the room's owner (rooms reopen as new rows; the welcome stays, as Oda süslemesi does) and shows only while
// its author still holds the right and still has that seat in the room: a Rütbe that ends, is suspended or turned off
// silences it without deleting it. Turning it off or removing it never needs the right. Staff remove one from the
// panel (rank-privileges-admin.mjs).
//   GET  /api/rooms/welcome?room=     → { welcome, right, maxChars, repeatHours, variable }   (owner or Süper Yönetici)
//   POST /api/rooms/welcome           { room, text?, enabled? } → { welcome }
//   POST /api/rooms/welcome/remove    { room } → { ok }
//   POST /api/rooms/welcome/take      { room } → { welcome: { text, by } | null }   (the newcomer's app, on entry)
import { HttpError, allow, auth, blockedBetween, db, publicText, readJson } from './core.mjs';
import { rankOf, roomRow } from './rooms.mjs';
import { PRIVILEGE } from './rank-privilege-rules.mjs';
import { hasPrivilege, privilegeOf, ruleFor, validatePrivilegeAccess } from './rank-privileges.mjs';

const KEY = 'RANK_ROOM_WELCOME_MESSAGE';
/** Who may write a room's welcome: its owner (3) and Süper Yönetici (2), as for its name and announcement. */
const EDITOR = 2;
/** The newcomer's name in the text. */
export const NAME_VAR = '{ad}';
const params = () => {
  const p = ruleFor(PRIVILEGE.get(KEY)).params ?? {};
  return { maxChars: Number(p.maxChars) || 120, repeatHours: Number(p.repeatHours) || 24 };
};
/** The text with every `{ad}` (any case) as `name`. */
export const fillWelcome = (text, name) => text.replace(/\{ad\}/gi, () => name);

const ROW = `SELECT w.owner_id, w.author_id, w.text, w.enabled, w.updated_at, u.name AS author_name, u.public_no AS author_no, u.deleted_at AS author_gone
               FROM rank_room_welcomes w JOIN users u ON u.id = w.author_id WHERE w.owner_id = $1`;
const rowOf = async (owner, q = db) => (await q.query(ROW, [owner])).rows[0] ?? null;

/** Whether the welcome shows now: on, its author still on their seat in the room (`room`) and holding the right. */
async function showing(w, room) {
  if (!w?.enabled || w.author_gone) return false;
  if ((await rankOf(room, w.author_id)) < EDITOR) return false;
  return hasPrivilege(db, w.author_id, KEY);
}

const viewOf = async (w, room, me) =>
  w
    ? {
        text: w.text,
        enabled: w.enabled,
        author: { id: w.author_id, name: w.author_name, publicNo: w.author_no === null || w.author_no === undefined ? null : String(w.author_no) },
        mine: w.author_id === me.id,
        // false while it is off or its author can't give it now (their Rütbe ended, suspended, turned off, or no seat).
        showing: await showing(w, room),
        updatedAt: w.updated_at,
      }
    : null;

/** The room, and my seat in it, for an editor; refused for anyone else and for a closed room. */
async function editorRoom(me, id) {
  const room = await roomRow(id);
  const rank = await rankOf(room, me.id);
  if (rank < EDITOR) throw new HttpError(403, 'Karşılama mesajını oda sahibi veya Süper Yönetici düzenler');
  return { room, rank };
}
/** A welcome someone else wrote is changed only by its author or someone above them in the room. */
async function mayChange(room, rank, me, w) {
  if (!w || w.author_id === me.id) return;
  if ((await rankOf(room, w.author_id)) > rank) throw new HttpError(403, 'Bu karşılama mesajını oda sahibi yazdı; yalnız o değiştirebilir');
}

export const rankWelcomeRoutes = {
  async 'GET /api/rooms/welcome'(req, url) {
    const me = await auth(req);
    const { room } = await editorRoom(me, url.searchParams.get('room'));
    const [w, right] = await Promise.all([rowOf(room.owner), privilegeOf(db, me.id, KEY)]);
    return {
      welcome: await viewOf(w, room, me),
      // Mine to write with: its state (Rütbe Ayrıcalıklarım's words) and the tier it opens at.
      right: { status: right.status, active: right.active, requiredRank: right.requiredRank, requiredRankName: right.requiredRankName },
      ...params(),
      variable: NAME_VAR,
    };
  },

  async 'POST /api/rooms/welcome'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (b.text === undefined && b.enabled === undefined) throw new HttpError(400, 'Değişiklik yok');
    if (b.enabled !== undefined && typeof b.enabled !== 'boolean') throw new HttpError(400, 'Geçersiz açık/kapalı');
    const { room, rank } = await editorRoom(me, b.room);
    if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
    if (!allow(`room-welcome:${me.id}`, 10)) throw new HttpError(429, 'Çok sık değiştirdin; biraz sonra tekrar dene');
    const w = await rowOf(room.owner);
    await mayChange(room, rank, me, w);
    // Writing or turning it on is the right's; turning it off is anyone's who may edit it.
    if (b.text !== undefined || b.enabled === true) await validatePrivilegeAccess(db, me.id, KEY, { owns: true });
    if (b.text !== undefined) {
      const text = await publicText(b.text, 1, params().maxChars, 'Karşılama mesajı', me, 'room.welcome', 'welcome');
      await db.query(
        `INSERT INTO rank_room_welcomes (owner_id, author_id, text, enabled) VALUES ($1, $2, $3, $4)
         ON CONFLICT (owner_id) DO UPDATE SET author_id = $2, text = $3, enabled = $4, updated_at = now()`,
        [room.owner, me.id, text, b.enabled ?? true],
      );
    } else {
      if (!w) throw new HttpError(404, 'Önce bir karşılama mesajı yaz');
      await db.query('UPDATE rank_room_welcomes SET enabled = $2, updated_at = now() WHERE owner_id = $1', [room.owner, b.enabled]);
    }
    return { welcome: await viewOf(await rowOf(room.owner), room, me) };
  },

  async 'POST /api/rooms/welcome/remove'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { room, rank } = await editorRoom(me, b.room);
    await mayChange(room, rank, me, await rowOf(room.owner));
    await db.query('DELETE FROM rank_room_welcomes WHERE owner_id = $1', [room.owner]);
    return { ok: true };
  },

  /**
   * The newcomer's app asks once as it comes in: the welcome to show, or null (none, off, its author can't give it
   * now, I wrote it, one of us blocked the other, or it showed me within `repeatHours`). Asking claims the showing,
   * so two phones of mine or a quick rejoin don't show it twice.
   */
  async 'POST /api/rooms/welcome/take'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (!allow(`room-welcome-take:${me.id}`, 30)) return { welcome: null };
    const room = await roomRow(b.room);
    if (room.closed_at) return { welcome: null };
    const w = await rowOf(room.owner);
    if (!w || w.author_id === me.id || !(await showing(w, room)) || (await blockedBetween(me.id, w.author_id))) return { welcome: null };
    const claimed = await db.query(
      `INSERT INTO rank_room_welcome_seen (owner_id, user_id) VALUES ($1, $2)
       ON CONFLICT (owner_id, user_id) DO UPDATE SET seen_at = now()
         WHERE rank_room_welcome_seen.seen_at <= now() - make_interval(hours => $3::int)
       RETURNING 1`,
      [room.owner, me.id, params().repeatHours],
    );
    if (!claimed.rowCount) return { welcome: null };
    pruneSeen();
    return { welcome: { text: fillWelcome(w.text, me.name), by: { name: w.author_name } } };
  },
};

let prunedAt = 0;
/** Once an hour, showings past the longest repeat the panel allows (a week) go. */
function pruneSeen() {
  if (Date.now() - prunedAt < 3_600_000) return;
  prunedAt = Date.now();
  db.query("DELETE FROM rank_room_welcome_seen WHERE seen_at < now() - interval '8 days'").catch((e) => console.error('welcome prune', e.message));
}

/** For an account's erasure (social.mjs eraseAccount), inside its transaction: its welcomes and their showings. */
export async function eraseWelcomes(c, id) {
  await c.query('DELETE FROM rank_room_welcomes WHERE owner_id = $1 OR author_id = $1', [id]);
  await c.query('DELETE FROM rank_room_welcome_seen WHERE owner_id = $1 OR user_id = $1', [id]);
}
