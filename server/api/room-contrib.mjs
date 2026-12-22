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
// read once and kept ROOM_CONTRIB_CACHE_MS (default 10 s) for everyone, with every giver's place. A gift paid in the
// room goes onto its kept boards at once (noteRoomGift, from gifts.mjs announceGift), so the next read shows it without
// summing the period again: dropping the boards instead made a busy room sum its whole day (or week) of gifts once per
// gift. Names and photos come from the read, so a new name shows with the next one (at most ROOM_CONTRIB_CACHE_MS on).
import { HttpError, UUID, auth, db, env } from './core.mjs';
import { crewSql } from './crew-rule.mjs';

export const CONTRIB_SIDES = { sent: 'sender', received: 'recipient' };
export const CONTRIB_PERIODS = ['hour', 'day', 'week'];
const TOP = 50;

const KEEP_MS = Math.max(0, Number(env.ROOM_CONTRIB_CACHE_MS ?? 10_000) || 0);
/** `${roomId}:${side}:${period}:${n}` → { at, board (the read), value (the board once read), later (gifts paid meanwhile) }. */
const boards = new Map();
/** Gifts kept for a board still being read; past this many it is dropped instead (a read that hangs). */
const LATER_MAX = 500;

/** Whether entry `a` ranks above `b`, as the read ranks them: more points, then the earlier first gift, then the id. */
const ahead = (a, b) => a.score > b.score || (a.score === b.score && (a.first < b.first || (a.first === b.first && a.who < b.who)));
/** The first `n` as the answer lists them: a new list each time, so an answer on its way keeps the one it took. */
const topOf = (order, n) => order.slice(0, n).map((e) => ({ rank: e.rank, user: { id: e.who, name: e.name, avatarUrl: e.avatarUrl }, score: e.score }));

/**
 * One room's whole board: `order`, everyone with points in rank order ({ who, score, first (µs), rank, name,
 * avatarUrl }; name and photo for the first `n` only, null for the rest), `places` (who → that entry), `top` (the first
 * `n` as answered), the period's `since` as answered, its bounds in µs (`sinceUs`, `untilUs`: the read sums the gifts
 * made in between, by the database's clock) and `seen`: the room's gift events of the last ten minutes the read holds
 * (a gift paid while it ran may be one). Kept KEEP_MS for everyone; a call while it is read waits for the same read.
 */
function readBoard(roomId, side, period, n) {
  const key = `${roomId}:${side}:${period}:${n}`;
  const now = Date.now();
  const hit = boards.get(key);
  if (hit && now - hit.at < KEEP_MS) return hit.board;
  const board = (async () => {
    const col = CONTRIB_SIDES[side];
    // The period's bounds by the database's clock, in µs as well: a gift is placed by its own created_at (take).
    const span = (
      await db.query(
        `SELECT since, until, (extract(epoch FROM since) * 1000000)::bigint AS since_us, (extract(epoch FROM until) * 1000000)::bigint AS until_us
           FROM (SELECT d AT TIME ZONE 'Europe/Istanbul' AS since, (d + ('1 ' || $1)::interval) AT TIME ZONE 'Europe/Istanbul' AS until
                   FROM (SELECT date_trunc($1, now() AT TIME ZONE 'Europe/Istanbul') AS d) x) y`,
        [period],
      )
    ).rows[0];
    const r = await db.query(
      `WITH s AS (
         SELECT g.${col} AS who, sum(g.total) AS score, min(g.created_at) AS first,
                array_agg(g.id) FILTER (WHERE g.created_at > now() - interval '10 minutes') AS recent
           FROM gift_events g
          WHERE g.room = ANY($1::text[]) AND g.created_at >= $2 AND g.created_at < $4
            -- A test account's gifts are on a test room's boards only (crew-rule.mjs roomCounts, as the room's level).
            AND ${crewSql('g.sender')} = coalesce((SELECT ${crewSql('r.owner')} FROM rooms r WHERE r.id = $5::uuid), false)
          GROUP BY g.${col}
       ), ranked AS (
         SELECT s.who, s.score, s.first, s.recent, u.name, u.avatar_url, row_number() OVER (ORDER BY s.score DESC, s.first, s.who) AS rank
           FROM s JOIN users u ON u.id = s.who
          WHERE u.deleted_at IS NULL AND s.score > 0
       )
       SELECT who, score, rank, (extract(epoch FROM first) * 1000000)::bigint AS first_us, recent,
              CASE WHEN rank <= $3 THEN name END AS name, CASE WHEN rank <= $3 THEN avatar_url END AS avatar_url
         FROM ranked ORDER BY rank`,
      [[roomId, `oda-${roomId}`], span.since, n, span.until, roomId],
    );
    const order = r.rows.map((x) => ({ who: x.who, score: Number(x.score), first: Number(x.first_us), rank: Number(x.rank), name: x.name ?? null, avatarUrl: x.avatar_url ?? null }));
    const seen = new Set(r.rows.flatMap((x) => x.recent ?? []).map(Number));
    return { side, n, order, places: new Map(order.map((e) => [e.who, e])), top: topOf(order, n), since: span.since.toISOString(), sinceUs: Number(span.since_us), untilUs: Number(span.until_us), seen };
  })();
  if (KEEP_MS) {
    for (const [k, v] of boards) if (now - v.at >= KEEP_MS) boards.delete(k);
    const kept = { at: now, board, value: null, later: [] };
    boards.set(key, kept);
    board.then(
      (value) => {
        // The gifts paid while it was read go on first (those it doesn't hold), before anyone waiting for it reads it.
        const all = kept.later.every((g) => take(value, g));
        Object.assign(kept, { value, later: [] });
        if (!all && boards.get(key) === kept) boards.delete(key);
      },
      () => boards.get(key) === kept && boards.delete(key),
    );
  }
  return board;
}

/**
 * Adds `total` to `who` on board `b` (a gift made at `at`, µs) and moves them up past everyone they now beat. False,
 * with nothing changed, when they would enter the first `n` without a known name and photo (`named`: the sender's,
 * which the gift brings).
 */
function add(b, who, total, at, named) {
  let e = b.places.get(who);
  const probe = { who, score: (e?.score ?? 0) + total, first: Math.min(e?.first ?? at, at) };
  let to = e ? e.rank - 1 : b.order.length;
  while (to > 0 && ahead(probe, b.order[to - 1])) to--;
  if (to < b.n && (e?.name ?? named?.name ?? null) === null) return false;
  if (!e) {
    e = { who, score: 0, first: at, rank: b.order.length + 1, name: null, avatarUrl: null };
    b.order.push(e);
    b.places.set(who, e);
  }
  if (e.name === null && named) Object.assign(e, { name: named.name, avatarUrl: named.avatarUrl ?? null });
  Object.assign(e, { score: probe.score, first: probe.first });
  for (let i = e.rank - 1; i > to; i--) {
    b.order[i] = b.order[i - 1];
    b.order[i].rank = i + 1;
  }
  b.order[to] = e;
  e.rank = to + 1;
  if (to < b.n) b.top = topOf(b.order, b.n);
  return true;
}

/**
 * Gift `g` onto board `b`, unless its read holds it already; false when the board can't take it (noteRoomGift). The
 * gift's own time places it, as the read does (`created_at >= since AND < until`), not the clock when it arrives
 * here: created_at is when its transaction began, so a gift begun just before the hour (day, week) turned can come
 * after the new period's board was read. It counts in the period before, so this board stays as it is; a gift of a
 * later period means this board's period is over, and so does a gift with no time.
 */
function take(b, g) {
  if (!Number.isFinite(g.at) || g.at >= b.untilUs) return false;
  if (g.at < b.sinceUs || b.seen.has(g.eventId)) return true;
  return add(b, b.side === 'sent' ? g.from.id : g.to, g.total, g.at, b.side === 'sent' ? g.from : null);
}

/**
 * A gift paid in a server room (gifts.mjs announceGift, after its commit): its coins go onto the room's kept boards,
 * so the next read shows it without summing the period again; a board still being read takes it once read, unless
 * that read holds it already; one of an earlier period (by its own time, take) leaves a board as it is. A board is
 * dropped instead, and the next read takes it from the database, once its time is over, when a gift of a later period
 * comes, or when the receiver would enter its first `n` with no name known (the sender's come with the gift).
 * `gift`: { eventId, at (its created_at, µs), from: { id, name, avatarUrl }, to, total }; a free gift's 0 moves nobody.
 */
export function noteRoomGift(room, gift) {
  if (!KEEP_MS || !(gift.total > 0)) return;
  const prefix = `${String(room ?? '').replace(/^oda-/, '')}:`;
  const now = Date.now();
  for (const [key, kept] of boards) {
    if (!key.startsWith(prefix)) continue;
    const keep = now - kept.at < KEEP_MS && (kept.value ? take(kept.value, gift) : kept.later.push(gift) <= LATER_MAX);
    if (!keep) boards.delete(key);
  }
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
