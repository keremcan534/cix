// Sıralama › Oda XP: the open rooms that earned the most room XP this day, week or month (Turkey's calendar, as the
// gift rankings: gifts.mjs). Room XP is the coins of gifts sent in a room (gifts.mjs adds them to the
// owner's users.room_xp, which gives the room its level, rooms.mjs roomLevel), so a room's XP in a period is the sum
// of its gift_events then. Rooms whose owner I block, or who blocks me, are left out.
//
//   GET /api/rankings/room-xp?period=day|week|month → { rows: [{ rank, room, score }] }   (room as GET /api/rooms)
//
// Nothing is stored for this; it reads gift_events and rooms. The period's sum is the costly part (as Sıralama's
// boards, gifts.mjs topBoard): it is kept RANKINGS_CACHE_MS (default 30 s) and shared by everyone, each viewer's
// blocks and the rooms' own rows are read fresh on every call.
import { HttpError, auth, db, env } from './core.mjs';
import { notCrew } from './crew-rule.mjs';
import { PERIODS } from './gifts.mjs';
import { ROOM_SELECT, roomOut } from './rooms.mjs';

const SINCE = `date_trunc($1, now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'`;

const KEEP_MS = Math.max(0, Number(env.RANKINGS_CACHE_MS ?? 30_000) || 0);
/** How many of the period's top rooms are kept, before anyone's blocks are taken off. */
const KEEP = 100;
const tops = new Map();

/**
 * The period's top KEEP open rooms of live owners by XP, before anyone's blocks: [{ id, score }], highest first. One
 * read for everyone for KEEP_MS; a call while it runs waits for the same one.
 */
function topRooms(period) {
  const hit = tops.get(period);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.rows;
  const rows = db
    .query(
      `WITH xp AS (
         SELECT regexp_replace(g.room, '^oda-', '') AS rid, sum(g.total) AS score
           FROM gift_events g
          WHERE g.room IS NOT NULL AND g.created_at >= ${SINCE} AND ${notCrew('g.sender')}
          GROUP BY 1 HAVING sum(g.total) > 0
       )
       SELECT r.id, xp.score FROM rooms r JOIN users u ON u.id = r.owner JOIN xp ON xp.rid = r.id::text
        WHERE r.closed_at IS NULL AND u.deleted_at IS NULL AND ${notCrew('r.owner')}
        ORDER BY xp.score DESC, r.id LIMIT ${KEEP}`,
      [period],
    )
    .then((r) => r.rows.map((x) => ({ id: x.id, score: Number(x.score) })));
  if (KEEP_MS) {
    tops.set(period, { at: Date.now(), rows });
    rows.catch(() => tops.get(period)?.rows === rows && tops.delete(period));
  }
  return rows;
}

export async function roomXpBoard(viewer, period, n = 50) {
  if (n <= KEEP) {
    const top = await topRooms(period);
    // The kept rooms as they are now (closed rooms and deleted owners leave), without the ones blocked either way.
    const r = await db.query(
      `${ROOM_SELECT} WHERE r.id = ANY($1::uuid[]) AND r.closed_at IS NULL AND u.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $2 AND b.blocked = r.owner) OR (b.blocker = r.owner AND b.blocked = $2))`,
      [top.map((x) => x.id), viewer],
    );
    const rooms = new Map(r.rows.map((x) => [x.id, x]));
    const shown = top.filter((x) => rooms.has(x.id));
    // Fewer than n left of a full list: the rooms after the kept ones may belong on it, so the whole sum is read.
    if (shown.length >= n || top.length < KEEP) return shown.slice(0, n).map((x, i) => ({ rank: i + 1, room: roomOut(rooms.get(x.id)), score: x.score }));
  }
  const r = await db.query(
    `WITH xp AS (
       SELECT regexp_replace(g.room, '^oda-', '') AS rid, sum(g.total) AS score
         FROM gift_events g
        WHERE g.room IS NOT NULL AND g.created_at >= ${SINCE} AND ${notCrew('g.sender')}
        GROUP BY 1 HAVING sum(g.total) > 0
     )
     SELECT q.*, xp.score FROM (${ROOM_SELECT} WHERE r.closed_at IS NULL AND u.deleted_at IS NULL AND ${notCrew('r.owner')}) q JOIN xp ON xp.rid = q.id::text
      WHERE NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $2 AND b.blocked = q.owner) OR (b.blocker = q.owner AND b.blocked = $2))
      ORDER BY xp.score DESC, q.id LIMIT $3`,
    [period, viewer, n],
  );
  return r.rows.map((x, i) => ({ rank: i + 1, room: roomOut(x), score: Number(x.score) }));
}

export const roomXpRoutes = {
  async 'GET /api/rankings/room-xp'(req, url) {
    const me = await auth(req);
    const period = url.searchParams.get('period') ?? 'week';
    if (!PERIODS.includes(period)) throw new HttpError(400, 'Geçersiz sıralama');
    return { rows: await roomXpBoard(me.id, period) };
  },
};
