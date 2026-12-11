// Following a room, on the server. A room that closes and opens again is a new room id (rooms.mjs: one open room
// per owner), so a follow is kept on the room's account, its owner, like the follower invite's daily limit
// (room-social.mjs): it survives the room closing, and the room that account opens next is the followed one.
//
//   POST /api/rooms/follow    { room }   → { following: true, followers }
//   POST /api/rooms/unfollow  { room }   → { following: false, followers }
//   GET  /api/rooms/followed             → { rooms }   (open ones first, fullest first; then the closed ones)
//   GET  /api/room?id= (rooms.mjs) carries `followers` and `following` (roomFollowOf).
//
// "Takip ettiğin oda açıldı": when the owner opens their room or comes back into it (their voice token, rooms.mjs
// voiceAccess), its followers hear so once, at most every 6 hours per room account. As the follower invite does
// (room-social.mjs): one row per send, which each follower's phone turns into a notice through
// GET /api/me/room-invites, and a push. Nobody who takes room invites from nobody (privacy.mjs) gets one.
// Retention (UK GDPR): a follow stays until it is taken back, a block comes between the two (social.mjs) or either
// account is erased (social.mjs eraseAccount); an open notice (one row per send, none per follower) is pruned after
// 8 days.
import { HttpError, PLAN_PER_CALL, auth, blockedBetween, db, env, limit, readJson, tx } from './core.mjs';
import { notify } from './push.mjs';
// rooms.mjs and room-social.mjs import this file too; their functions are only used inside handlers, after all
// three have loaded.
import { withRoomBadges } from './room-social.mjs';
import { ROOM_SELECT, joinRoomMembers, rankOf, roomOut, roomRow, withVoiceCounts } from './rooms.mjs';

/** Most rooms one person follows (the Odalarım list reads them all at once). */
export const ROOM_FOLLOW_MAX = 200;
/** One "room opened" notice per room account in this window. */
export const ROOM_OPEN_NOTICE_MS = 6 * 3600_000;
/** At most this many followers get the push (the newest follows first); every follower still gets the notice. */
const OPEN_PUSH_MAX = 5_000;

/** SQL: `user` has a running kick or the blacklist in `room` (both SQL expressions). */
const banOf = (room, user) => `EXISTS (SELECT 1 FROM room_bans rb WHERE rb.room_id = ${room} AND rb.user_id = ${user} AND (rb.until IS NULL OR rb.until > now()))`;
const followerCount = async (owner, q = db) => (await q.query('SELECT count(*)::int AS n FROM room_follows WHERE owner_id = $1', [owner])).rows[0].n;

/**
 * The follower count the room read gives is kept FOLLOWERS_MS per room account (ROOM_FOLLOWERS_CACHE_MS, default 30 s;
 * 0: every read counts). Counting walks all of the account's followers, and every phone in a room reads the room each
 * minute and all of them at once when it changes (load audit, Dec 2026: a count over a growing table on each read).
 * Every change of an account's followers here (follow, unfollow, a block, an erasure) drops it, so the count stays
 * exact; one made past these routes shows within FOLLOWERS_MS.
 */
const FOLLOWERS_MS = Math.max(0, Number(env.ROOM_FOLLOWERS_CACHE_MS ?? 30_000) || 0);
/** owner → { n, at }; n null: the followers changed at `at`, and a count begun before then isn't kept. */
const followers = new Map();
let swept = 0;

/**
 * The followers of these room accounts changed: their next room read counts again. Called once the change is
 * committed; an erasure calls it inside its transaction, so a read in that moment may keep the old count a while.
 */
export function followersChanged(owners) {
  const at = Date.now();
  for (const o of owners) followers.set(o, { n: null, at });
}

async function followersOf(owner) {
  const began = Date.now();
  const hit = followers.get(owner);
  if (hit && hit.n !== null && began - hit.at < FOLLOWERS_MS) return hit.n;
  const n = await followerCount(owner);
  const last = followers.get(owner);
  if (FOLLOWERS_MS && (!last || last.at < began)) {
    followers.set(owner, { n, at: Date.now() });
    // Counts past their time go once the map grows, at most once per FOLLOWERS_MS (thousands of rooms read at once
    // must not walk the map on every count).
    if (followers.size > 5_000 && Date.now() - swept >= FOLLOWERS_MS) {
      swept = Date.now();
      for (const [o, x] of followers) if (swept - x.at >= FOLLOWERS_MS) followers.delete(o);
    }
  }
  return n;
}

/**
 * What the room read says about following (rooms.mjs GET /api/room): how many follow the room's account (kept a
 * while, followersOf), and whether `me` does (its own row, read each time). Never fails the room read: on an error
 * the room goes out without them.
 */
export async function roomFollowOf(owner, me) {
  try {
    const mine = await db.query('SELECT 1 FROM room_follows WHERE owner_id = $1 AND user_id = $2', [owner, me]);
    return { followers: await followersOf(owner), following: mine.rowCount > 0 };
  } catch (e) {
    console.error('room follow', String(e).slice(0, 200));
    return {};
  }
}

// --- "Room opened" notices -------------------------------------------------------------------------------------
/**
 * The followers a "room opened" notice reaches ($1 the room's account, $2 the room): not deleted, no block either
 * way with the owner, not kept out of the room, and not someone who takes room invites from nobody (privacy.mjs;
 * following the room is asking to hear from it, so "only people I follow" lets it through).
 */
const OPEN_RECIPIENTS = `FROM room_follows f JOIN users u ON u.id = f.user_id
                        WHERE f.owner_id = $1 AND u.deleted_at IS NULL
                          AND NOT EXISTS (SELECT 1 FROM privacy_settings p WHERE p.user_id = f.user_id AND p.invites_from = 'nobody')
                          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = f.user_id AND b.blocked = $1) OR (b.blocked = f.user_id AND b.blocker = $1))
                          AND NOT ${banOf('$2', 'f.user_id')}`;
let openNoticesPrunedAt = 0;

/**
 * The owner opened their room or came back into it: its followers are told once, unless they were told in the last
 * 6 hours (kept on the room's account, so closing and reopening the room doesn't start it again). Nothing is
 * written when nobody would be told. Never throws: the owner gets into their room either way.
 */
export async function roomOpened(roomId, owner) {
  try {
    const recent = () => `SELECT 1 FROM room_open_notices WHERE owner_id = $1 AND created_at > now() - make_interval(secs => ${ROOM_OPEN_NOTICE_MS / 1000}) LIMIT 1`;
    // The common case costs two small reads: told already, or nobody follows.
    if ((await db.query(recent(), [owner])).rowCount) return 0;
    if (!(await db.query('SELECT 1 FROM room_follows WHERE owner_id = $1 LIMIT 1', [owner])).rowCount) return 0;
    const room = (await db.query('SELECT r.title, r.closed_at, u.deleted_at FROM rooms r JOIN users u ON u.id = r.owner WHERE r.id = $1 AND r.owner = $2', [roomId, owner])).rows[0];
    if (!room || room.closed_at || room.deleted_at) return 0;
    const sent = await tx(async (c) => {
      // The owner's two phones at once: the second waits here and then finds the first one's row.
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [owner]);
      if ((await c.query(recent(), [owner])).rowCount) return 0;
      const n = (await c.query(`${PLAN_PER_CALL} SELECT count(*)::int AS n ${OPEN_RECIPIENTS}`, [owner, roomId])).rows[0].n;
      if (n) await c.query('INSERT INTO room_open_notices (owner_id, room_id, recipients) VALUES ($1, $2, $3)', [owner, roomId, n]);
      return n;
    });
    if (!sent) return 0;
    const push = (await db.query(`${PLAN_PER_CALL} SELECT f.user_id ${OPEN_RECIPIENTS} ORDER BY f.created_at DESC LIMIT ${OPEN_PUSH_MAX}`, [owner, roomId])).rows.map((x) => x.user_id);
    // The same push type as a room invite: the phone opens the room, and its open app reads its notices now. Its
    // Bildirimler switch is "Takip ettiğin odalar açılınca" (notify-prefs.mjs room_open), not the invites'.
    notify(push, { title: 'Takip ettiğin oda açıldı', body: `"${room.title}" odası şimdi açık`, data: { type: 'room_invite', room: roomId }, kind: 'room_open' });
    if (Date.now() - openNoticesPrunedAt > 3_600_000) {
      openNoticesPrunedAt = Date.now();
      await db.query("DELETE FROM room_open_notices WHERE created_at < now() - interval '8 days'");
    }
    return sent;
  } catch (e) {
    console.error('room opened notice', roomId, String(e).slice(0, 200));
    return 0;
  }
}

/**
 * "Room opened" notices for `me`, shaped like the follower invites they are read with (room-social.mjs
 * GET /api/me/room-invites; `kind: 'open'` tells them apart): rooms I followed before they opened, in the last
 * 6 hours (older than that it is no news), still open, that I can still enter, unless I take room invites from
 * nobody. Newest first, at most 20.
 */
export async function openNoticesFor(me) {
  const r = await db.query(
    `SELECT n.id, n.room_id, n.created_at, r.title, o.id AS owner_id, o.name AS owner_name, o.avatar_url AS owner_avatar
       FROM room_open_notices n
       JOIN room_follows f ON f.owner_id = n.owner_id AND f.user_id = $1 AND f.created_at <= n.created_at
       JOIN rooms r ON r.id = n.room_id JOIN users o ON o.id = n.owner_id
      WHERE n.created_at > now() - make_interval(secs => ${ROOM_OPEN_NOTICE_MS / 1000}) AND r.closed_at IS NULL AND o.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM privacy_settings p WHERE p.user_id = $1 AND p.invites_from = 'nobody')
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = n.owner_id) OR (b.blocked = $1 AND b.blocker = n.owner_id))
        AND NOT ${banOf('n.room_id', '$1')}
      ORDER BY n.id DESC LIMIT 20`,
    [me],
  );
  return r.rows.map((x) => ({
    id: Number(x.id),
    kind: 'open',
    room: { id: x.room_id, title: x.title },
    host: { id: x.owner_id, name: x.owner_name, avatarUrl: x.owner_avatar ?? null },
    at: x.created_at,
  }));
}

export const roomFollowRoutes = {
  /**
   * Follow a room (its account: the follow stays when the room closes and opens again). Not my own room, not while
   * the owner and I have blocked each other or the room keeps me out; at most ROOM_FOLLOW_MAX rooms per person.
   */
  async 'POST /api/rooms/follow'(req) {
    const me = await auth(req);
    const room = await roomRow((await readJson(req)).room);
    if (room.owner === me.id) throw new HttpError(400, 'Kendi odanı takip edemezsin');
    limit(`roomfollow:${me.id}`, 30, 'Çok sık takip ediyorsun, biraz bekle');
    if (!(await db.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [room.owner])).rowCount) throw new HttpError(404, 'Oda bulunamadı');
    if ((await blockedBetween(room.owner, me.id)) || (await db.query(`SELECT ${banOf('$1', '$2')} AS yes`, [room.id, me.id])).rows[0].yes) {
      throw new HttpError(403, 'Bu odayı takip edemezsin');
    }
    // The heart also joins the room's members by its rules (owners, 11 Dec 2026): a member at once in an open room, a
    // request in an 'apply' room; a closed or full room, a staff member or a room already shut only follows.
    let membership = null;
    let joined = null;
    if (!room.closed_at && !((await rankOf(room, me.id)) > 0)) {
      const was = (await db.query('SELECT status FROM room_members WHERE room_id = $1 AND user_id = $2', [room.id, me.id])).rows[0]?.status ?? null;
      membership = await joinRoomMembers(room, me.id).catch((e) => (e instanceof HttpError ? was : Promise.reject(e)));
      joined = membership !== was ? membership : null;
    }
    const mine = await db.query('SELECT count(*)::int AS n, coalesce(bool_or(owner_id = $2), false) AS has FROM room_follows WHERE user_id = $1', [me.id, room.owner]);
    if (!mine.rows[0].has) {
      if (mine.rows[0].n >= ROOM_FOLLOW_MAX) throw new HttpError(409, `En fazla ${ROOM_FOLLOW_MAX} oda takip edebilirsin`);
      // Both accounts' key locks in id order first, as follows (social.mjs) and the money routes take them.
      await tx(async (c) => {
        await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR KEY SHARE', [[room.owner, me.id]]);
        await c.query('INSERT INTO room_follows (owner_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [room.owner, me.id]);
      });
      followersChanged([room.owner]);
      // The room's owner and its admins hear of a new follower (owners, 11 Dec 2026); a tap opens the follower.
      const staff = await db.query('SELECT $1::uuid AS id UNION SELECT user_id FROM room_admins WHERE room_id = $2', [room.owner, room.id]);
      const to = staff.rows.map((x) => x.id).filter((id) => id !== me.id);
      const did = joined === 'member' ? 'odasına üye oldu' : joined === 'pending' ? 'odasına üyelik başvurusu yaptı' : 'odasını takip etmeye başladı';
      notify(to, { title: 'Odana yeni takipçi', body: `${me.name} "${room.title}" ${did}`, data: { type: 'follow', from: me.id, room: room.id } });
    }
    return { following: true, followers: await followerCount(room.owner), ...(membership && { membership }) };
  },

  /** Take the follow back (always possible: a closed room, a block or a kick doesn't keep someone following). */
  async 'POST /api/rooms/unfollow'(req) {
    const me = await auth(req);
    const room = await roomRow((await readJson(req)).room);
    limit(`roomfollow:${me.id}`, 30, 'Çok sık takip ediyorsun, biraz bekle');
    if ((await db.query('DELETE FROM room_follows WHERE owner_id = $1 AND user_id = $2', [room.owner, me.id])).rowCount) followersChanged([room.owner]);
    return { following: false, followers: await followerCount(room.owner) };
  },

  /**
   * Odalarım: the rooms I follow, one per followed account: its open room, else the one it closed last (`closed`).
   * Open ones first, fullest first; then the closed ones, the last closed first. None whose owner and I have blocked
   * each other, that keeps me out or whose owner is gone.
   */
  async 'GET /api/rooms/followed'(req) {
    const me = await auth(req);
    const r = await db.query(
      `${ROOM_SELECT} JOIN room_follows f ON f.owner_id = r.owner AND f.user_id = $1
        WHERE u.deleted_at IS NULL
          AND r.id = coalesce((SELECT x.id FROM rooms x WHERE x.owner = f.owner_id AND x.closed_at IS NULL),
                              (SELECT x.id FROM rooms x WHERE x.owner = f.owner_id ORDER BY x.created_at DESC LIMIT 1))
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = r.owner AND b.blocked = $1) OR (b.blocker = $1 AND b.blocked = r.owner))
          AND NOT ${banOf('r.id', '$1')}
        ORDER BY f.created_at DESC LIMIT ${ROOM_FOLLOW_MAX}`,
      [me.id],
    );
    // Nobody is in a closed room, whatever a missed webhook left behind.
    const rows = (await withVoiceCounts(r.rows)).map((x) => (x.closed_at ? { ...x, listeners: 0 } : x));
    rows.sort(
      (a, b) =>
        Number(!!a.closed_at) - Number(!!b.closed_at) ||
        (a.closed_at ? new Date(b.closed_at) - new Date(a.closed_at) : Number(b.listeners) - Number(a.listeners) || new Date(b.created_at) - new Date(a.created_at)),
    );
    return { rooms: await withRoomBadges(rows.map(roomOut)) };
  },
};
