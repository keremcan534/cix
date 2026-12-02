// Oda katkı sıralaması: who sent (Cömertlik) and who received (Yankı) the most gift coins in one server room this
// hour, day or week. Turkey's calendar, as the other rankings (gifts.mjs): the hour and the day start on the clock
// in Istanbul, the week on Monday 00:00. 1 coin of a gift = 1 point: the gift's coins as gift_events keeps them.
//
//   GET /api/rooms/contrib?room=&side=sent|received&period=hour|day|week
//     → { rows: [{ rank, user: { id, name, avatarUrl }, score }], me: { rank, score }, since }
//
// `rows`: the top 50; a tie goes to whoever gave (or got) their first gift of the period earlier. `me`: my own place
// in the whole list (rank null and score 0 when I'm not in it). Any signed-in person may read it, for any server
// room (404 when there is none); deleted accounts leave the list. Nothing is stored for this: it reads gift_events
// by the room's id or its LiveKit name, as the app sends either (index gift_events_room_time).
//
// Every phone in a room reads its board (the room's top bar, every minute and after gifts), so one room's board is
// read once and kept ROOM_CONTRIB_CACHE_MS (default 10 s) for everyone, with every giver's place; a gift in the room
// drops it (gifts.mjs announceGift), so the next read shows it.
import { HttpError, UUID, auth, db, env } from './core.mjs';

export const CONTRIB_SIDES = { sent: 'sender', received: 'recipient' };
export const CONTRIB_PERIODS = ['hour', 'day', 'week'];
const TOP = 50;

const KEEP_MS = Math.max(0, Number(env.ROOM_CONTRIB_CACHE_MS ?? 10_000) || 0);
const boards = new Map();

/** Drops the kept boards of a room (its id or LiveKit name): a gift was just sent in it. */
export function forgetRoomContrib(room) {
  const id = `${String(room ?? '').replace(/^oda-/, '')}:`;
  for (const k of boards.keys()) if (k.startsWith(id)) boards.delete(k);
}

/**
 * One room's whole board: `top`, the first `n` with names, and `places`, every giver's (or receiver's) rank and
 * score. Kept KEEP_MS for everyone; a call while it is read waits for the same read.
 */
function readBoard(roomId, side, period, n) {
  const key = `${roomId}:${side}:${period}:${n}`;
  const now = Date.now();
  const hit = boards.get(key);
  if (hit && now - hit.at < KEEP_MS) return hit.board;
  const board = (async () => {
    const col = CONTRIB_SIDES[side];
    const since = (await db.query(`SELECT date_trunc($1, now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul' AS since`, [period])).rows[0].since;
    const r = await db.query(
      `WITH s AS (
         SELECT g.${col} AS who, sum(g.total) AS score, min(g.created_at) AS first
           FROM gift_events g
          WHERE g.room = ANY($1::text[]) AND g.created_at >= $2
          GROUP BY g.${col}
       ), ranked AS (
         SELECT s.who, s.score, u.name, u.avatar_url, row_number() OVER (ORDER BY s.score DESC, s.first, s.who) AS rank
           FROM s JOIN users u ON u.id = s.who
          WHERE u.deleted_at IS NULL AND s.score > 0
       )
       SELECT who, score, rank, CASE WHEN rank <= $3 THEN name END AS name, CASE WHEN rank <= $3 THEN avatar_url END AS avatar_url
         FROM ranked ORDER BY rank`,
      [[roomId, `oda-${roomId}`], since, n],
    );
    const top = r.rows.filter((x) => Number(x.rank) <= n).map((x) => ({ rank: Number(x.rank), user: { id: x.who, name: x.name, avatarUrl: x.avatar_url ?? null }, score: Number(x.score) }));
    return { top, places: new Map(r.rows.map((x) => [x.who, { rank: Number(x.rank), score: Number(x.score) }])), since: since.toISOString() };
  })();
  if (KEEP_MS) {
    for (const [k, v] of boards) if (now - v.at >= KEEP_MS) boards.delete(k);
    boards.set(key, { at: now, board });
    board.catch(() => boards.get(key)?.board === board && boards.delete(key));
  }
  return board;
}

/** The board of one room: its top `n` and my place. `roomId` is the room's uuid. */
export async function roomContrib(roomId, side, period, me, n = TOP) {
  const b = await readBoard(roomId, side, period, n);
  const mine = b.places.get(me);
  return { rows: b.top, me: { rank: mine ? mine.rank : null, score: mine ? mine.score : 0 }, since: b.since };
}

export const roomContribRoutes = {
  async 'GET /api/rooms/contrib'(req, url) {
    const me = await auth(req);
    const roomId = String(url.searchParams.get('room') ?? '').replace(/^oda-/, '');
    if (!UUID.test(roomId)) throw new HttpError(400, 'Geçersiz oda');
    const side = url.searchParams.get('side') ?? 'sent';
    const period = url.searchParams.get('period') ?? 'day';
    // Own keys only: 'constructor' would otherwise reach the SQL as a column name.
    if (!Object.hasOwn(CONTRIB_SIDES, side) || !CONTRIB_PERIODS.includes(period)) throw new HttpError(400, 'Geçersiz sıralama');
    if (!(await db.query('SELECT 1 FROM rooms WHERE id = $1', [roomId])).rowCount) throw new HttpError(404, 'Oda bulunamadı');
    return roomContrib(roomId, side, period, me.id);
  },
};
