// Cilveli Mod and Sohbeti temizle: two of the room staff's quick controls (the room's settings button, app
// components/room/quick-controls).
//
//   GET  /api/rooms/cilve?room=             → { on, since, values: { [userId]: coins }, pk, now }
//   POST /api/rooms/cilve       { room, on } → the same (owner or a room admin)
//   POST /api/rooms/cilve/reset { room, user } → the same (owner or a room admin)
//   POST /api/rooms/chat/clear  { room }    → { ok, at } (owner or a room admin)
//
// Cilveli Mod: while it is on, every person's cilve is shown under their mic: the gift coins they received in this
// room today (Turkey's day; it starts again at 00:00 Istanbul). Nothing is counted apart: the value is read from
// gift_events (the room's id or LiveKit name, index gift_events_room_time), from the latest of
//   - today's 00:00 in Istanbul,
//   - when the mode was switched on (switching it off and on again starts everyone from zero),
//   - when the staff last reset that person ("Cilveyi sıfırla" in their seat menu),
//   - while a PK of the room runs (Oda içi or Odalar arası), its start: the values start from zero for the PK. It takes
//     the place of today's 00:00: a PK that goes past midnight keeps counting from its start, as its points do, so the
//     crown stays with the PK's first (24 Dec 2026: it went to whoever was given the first gift after midnight).
// When the PK ends its start drops out, so the value is what came before plus what came in the PK, as the owners
// asked (today's part of it, when the PK went past midnight). Gifts are coins of the gift's own: cilve never moves money.
//
// The phones read it on entering, when the server announces a change ({ type: 'cilve' }), after a gift is announced,
// and every few seconds as a fallback. Every phone in the room hears the same gift, and an older app reads 800 ms
// after it, all at once: so one read per room serves them all (read: a call while it runs waits for it, its answer is
// kept CACHE_MS, a kept answer is given without looking the room up). Sohbeti temizle: the room's chat lines live only
// on the phones (LiveKit data, lib/live/room-bus), so the server announces { type: 'chatClear' } and every phone
// empties its chat; a phone can't send that packet itself. An older app ignores both packets and shows no values.
import { HttpError, UUID, auth, db, env, limit, readJson } from './core.mjs';
import { roomPacket } from './live.mjs';
import { rankOf, roomRow } from './rooms.mjs';

const CACHE_MS = Math.max(0, Number(env.CILVE_CACHE_MS ?? 2_000) || 0);
const MAX_ROWS = 500;
/** Per room: `value`, the read's promise, and `until`, when its answer stops being given (Infinity while it runs). */
const cache = new Map();
/** A room by its id or its LiveKit name (oda-<id>), as the phones send either. */
const roomOf = (v) => roomRow(typeof v === 'string' ? v.replace(/^oda-/, '') : v);

/** The room's staff (owner, Süper Yönetici, Yönetici) only. */
async function staffRoom(me, id) {
  const room = await roomOf(id);
  if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
  if (!(await rankOf(room, me.id))) throw new HttpError(403, 'Bunu yalnızca oda sahibi ve yöneticiler yapabilir');
  return room;
}

/** The start of a PK running in the room now (its countdown over, its end not reached), or null. */
async function pkStart(roomId) {
  const r = await db.query(
    `SELECT max(s) AS start FROM (
       SELECT start_at AS s FROM room_pks WHERE room_id = $1 AND status = 'active' AND start_at <= now() AND end_at > now()
       UNION ALL
       SELECT start_at FROM room_cross_pks WHERE (red_room = $1 OR blue_room = $1) AND status = 'active' AND start_at <= now() AND end_at > now()
     ) x`,
    [roomId],
  );
  return r.rows[0].start ?? null;
}

async function load(roomId) {
  // The room itself is looked up here, once for everyone: no row is no room.
  const m = (await db.query('SELECT c.since FROM rooms r LEFT JOIN room_cilve c ON c.room_id = r.id WHERE r.id = $1', [roomId])).rows[0];
  if (!m) throw new HttpError(404, 'Oda bulunamadı');
  const since = m.since ?? null;
  let value = { on: false, since: null, values: {}, pk: false };
  if (since) {
    const pk = await pkStart(roomId);
    const r = await db.query(
      `SELECT g.recipient, sum(g.total)::bigint AS coins
         FROM gift_events g
         LEFT JOIN room_cilve_resets x ON x.room_id = $2 AND x.user_id = g.recipient
        WHERE g.room = ANY($1::text[])
          AND g.created_at >= greatest($3::timestamptz, coalesce($4::timestamptz, date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'))
          AND (x.at IS NULL OR g.created_at >= x.at)
        GROUP BY g.recipient ORDER BY coins DESC LIMIT ${MAX_ROWS}`,
      [[roomId, `oda-${roomId}`], roomId, since, pk],
    );
    value = { on: true, since: since.toISOString(), values: Object.fromEntries(r.rows.map((x) => [x.recipient, Number(x.coins)])), pk: !!pk };
  }
  return value;
}

/**
 * The room's values (`roomId` a room's uuid; 404 when there is no such room), read once for everyone: a call while
 * the read runs waits for the same read, and its answer is kept CACHE_MS from when it came. The entry is in the map
 * from the start, so a gift or a staff change that drops it drops a running read too: the next call reads again,
 * and an answer begun before the change is never kept after it. A failed read is not kept.
 */
function read(roomId) {
  const now = Date.now();
  const hit = cache.get(roomId);
  if (hit && hit.until > now) return hit.value;
  for (const [k, v] of cache) if (v.until <= now) cache.delete(k);
  const entry = { until: Infinity, value: load(roomId) };
  cache.set(roomId, entry);
  entry.value.then(
    () => void (cache.get(roomId) === entry && (entry.until = Date.now() + CACHE_MS)),
    () => void (cache.get(roomId) === entry && cache.delete(roomId)),
  );
  return entry.value;
}

const answer = async (roomId) => ({ ...(await read(roomId)), now: new Date().toISOString() });

/** A gift was paid in the room (gifts.mjs announceGift, after its commit): the next read counts it. */
export const forgetCilve = (room) => void cache.delete(String(room ?? '').replace(/^oda-/, ''));

/** A change the staff made: the cache goes and the phones are told to read again. */
function changed(roomId) {
  cache.delete(roomId);
  roomPacket(`oda-${roomId}`, { type: 'cilve' });
}

export const cilveRoutes = {
  async 'GET /api/rooms/cilve'(req, url) {
    await auth(req);
    // Every phone in the room reads this after each gift: the room is looked up only when the values are read
    // (read: 404 there), not for a kept answer.
    const id = String(url.searchParams.get('room') ?? '').replace(/^oda-/, '');
    if (!UUID.test(id)) throw new HttpError(400, 'Geçersiz oda');
    return answer(id);
  },

  async 'POST /api/rooms/cilve'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (typeof b.on !== 'boolean') throw new HttpError(400, 'on true veya false olmalı');
    const room = await staffRoom(me, b.room);
    limit(`cilve:${me.id}`, 30, 'Çok sık değiştirdin, biraz bekle');
    const was = (await db.query('SELECT since FROM room_cilve WHERE room_id = $1', [room.id])).rows[0]?.since ?? null;
    // Already as asked: nothing changes (a second tap doesn't zero everyone again).
    if (!!was !== b.on) {
      await db.query(
        `INSERT INTO room_cilve (room_id, since, changed_by) VALUES ($1, CASE WHEN $2 THEN now() END, $3)
         ON CONFLICT (room_id) DO UPDATE SET since = EXCLUDED.since, changed_by = EXCLUDED.changed_by, changed_at = now()`,
        [room.id, b.on, me.id],
      );
      // Switched on: everyone starts from zero, so the old resets mean nothing any more.
      if (b.on) await db.query('DELETE FROM room_cilve_resets WHERE room_id = $1', [room.id]);
      changed(room.id);
    }
    return answer(room.id);
  },

  async 'POST /api/rooms/cilve/reset'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (typeof b.user !== 'string' || !UUID.test(b.user)) throw new HttpError(400, 'Geçersiz kullanıcı');
    const room = await staffRoom(me, b.room);
    limit(`cilve:${me.id}`, 30, 'Çok sık değiştirdin, biraz bekle');
    if (!(await db.query('SELECT since FROM room_cilve WHERE room_id = $1', [room.id])).rows[0]?.since) throw new HttpError(409, 'Cilveli Mod kapalı');
    if (!(await db.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [b.user])).rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
    await db.query(
      `INSERT INTO room_cilve_resets (room_id, user_id, reset_by) VALUES ($1, $2, $3)
       ON CONFLICT (room_id, user_id) DO UPDATE SET at = now(), reset_by = EXCLUDED.reset_by`,
      [room.id, b.user, me.id],
    );
    changed(room.id);
    return answer(room.id);
  },

  async 'POST /api/rooms/chat/clear'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await staffRoom(me, b.room);
    limit(`chatclear:${me.id}`, 10, 'Çok sık temizledin, biraz bekle');
    const at = new Date().toISOString();
    const sent = await roomPacket(`oda-${room.id}`, { type: 'chatClear', by: me.id, at });
    return { ok: sent !== false, at };
  },
};
