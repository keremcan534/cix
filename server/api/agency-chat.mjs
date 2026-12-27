// Ajans sohbet grubu: one private group per approved agency. In it: the agency's streamers (an open membership),
// its owner and its staff (an open assignment in that agency). A sub-agency has its own group: the parent agency's
// people are not in it, and neither is the centre. Nobody else reads a line or sees who is in the group.
//
// A closed agency's group is passive (owners, 20 Dec 2026): those who were in it as it closed still read it, nobody
// writes in it and it shows nobody's presence.
//
//   GET  /api/agency/chat/groups        → { groups: [{ id, name, role, passive? }] }   (the groups I am in)
//   GET  /api/agency/chat?id=&after=    → { messages }                       (oldest first, at most 100)
//   POST /api/agency/chat { id, text, mentions? } → { message }
//   GET  /api/agency/chat/members?id=   → { members }                        (who is online, in which room, last seen)
//
// Messages pass the contact filter and a mute on public text stops writing (as in the family chat). "@Name" of someone
// in the group is a mention, no social media handle; the people in `mentions` get a notification that opens this chat
// (not the writer, nor someone who blocked them), and the line stands out for them (owners, 27 Dec 2026). The members
// list respects each person's own privacy choices (privacy.mjs): "Çevrimiçi durumumu göster" off hides whether they
// are online and when they were last seen, "Bulunduğum odayı göster" off hides the room.
import { HttpError, assertClean, auth, db, limit, readJson, text } from './core.mjs';
import { stripMentions } from './family-rules.mjs';
import { privacyMap } from './privacy.mjs';
import { notify } from './push.mjs';
import { assertMay } from './sanctions.mjs';
import { assertRankEmojiText } from './rank-emoji.mjs';
import { shownGender, shownGenderSql } from './woman-rule.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Seen in the last 5 minutes counts as online (the family's list says the same). */
const ONLINE_MS = 5 * 60_000;
const MEMBERS_MAX = 500;
/** People one line may name (as the family chat's). */
const MENTIONS_MAX = 10;

/** My place in each approved agency's group, and in each closed one's: owner before staff before streamer. */
const GROUPS = `
  SELECT a.id, a.name, a.status = 'closed' AS passive,
         CASE WHEN a.owner_id = $1 THEN 'owner'
              WHEN EXISTS (SELECT 1 FROM staff_assignments s WHERE s.user_id = $1 AND s.agency_id = a.id AND s.revoked_at IS NULL) THEN 'staff'
              ELSE 'streamer' END AS role
    FROM agencies a
   WHERE a.status IN ('approved', 'closed')
     AND (a.owner_id = $1
          OR EXISTS (SELECT 1 FROM staff_assignments s WHERE s.user_id = $1 AND s.agency_id = a.id AND s.revoked_at IS NULL)
          OR EXISTS (SELECT 1 FROM agency_streamers m WHERE m.streamer_id = $1 AND m.agency_id = a.id AND (m.ended_at IS NULL OR (a.status = 'closed' AND m.end_reason = 'agency_closed'))))`;

/** The group `id` as I am in it, or 403: the same answer for an agency that isn't there, so nothing is told. */
async function groupOf(uid, id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new HttpError(400, 'Geçersiz ajans');
  const r = await db.query(`${GROUPS} AND a.id = $2`, [uid, id]);
  if (!r.rowCount) throw new HttpError(403, 'Bu ajans grubuna yalnızca ajansın üyeleri girebilir');
  return r.rows[0];
}

const authorOf = (x) => ({ id: x.author, name: x.name, avatarUrl: x.avatar_url ?? null, gender: x.gender ?? null });

/** Everyone in agency $1's group, once each. */
const PEOPLE = `SELECT owner_id AS id FROM agencies WHERE id = $1 AND owner_id IS NOT NULL
         UNION SELECT user_id FROM staff_assignments WHERE agency_id = $1 AND revoked_at IS NULL
         UNION SELECT streamer_id FROM agency_streamers WHERE agency_id = $1 AND ended_at IS NULL`;

/** Tells the people a new line names, except its writer and who blocked them. */
async function tellNamed(g, me, body, named) {
  const to = (await db.query('SELECT x.id FROM unnest($1::uuid[]) AS x(id) WHERE x.id <> $2 AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker = x.id AND b.blocked = $2)', [named, me.id])).rows.map((x) => x.id);
  if (to.length) notify(to, { title: g.name, body: `${me.name}: ${body}`, data: { type: 'agency_chat', agency: g.id } });
}

/**
 * The members list of agency $1: one line per person, by their highest place in the agency. Their room is joined on
 * rooms' key: matched as 'oda-' || r.id::text, each member in a room read every open room, resting ones included
 * (0.9 s for 500 members with 9,300 open rooms; 15 ms on the key). The name is checked before the cast, so a
 * call-… or any other name is simply no room.
 */
export const membersSql = () => `WITH m AS (
         SELECT owner_id AS id, 'owner' AS role, 0 AS ord FROM agencies WHERE id = $1 AND owner_id IS NOT NULL
         UNION ALL SELECT user_id, 'staff', 1 FROM staff_assignments WHERE agency_id = $1 AND revoked_at IS NULL
         UNION ALL SELECT streamer_id, 'streamer', 2 FROM agency_streamers WHERE agency_id = $1 AND ended_at IS NULL
       ), one AS (SELECT DISTINCT ON (id) id, role, ord FROM m ORDER BY id, ord)
       SELECT one.id, one.role, one.ord, u.name, u.avatar_url, ${shownGenderSql('u')} AS gender,
              rm.id AS room_id, rm.title AS room_title,
              (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = one.id) AS seen
         FROM one JOIN users u ON u.id = one.id AND u.deleted_at IS NULL
         LEFT JOIN LATERAL (SELECT r.id, r.title FROM room_presence p
                              JOIN rooms r ON r.id = CASE WHEN p.room ~ '^oda-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                                          THEN substr(p.room, 5)::uuid END
                                          AND r.closed_at IS NULL
                             WHERE p.identity = one.id::text ORDER BY p.joined_at DESC LIMIT 1) rm ON true
        ORDER BY one.ord, u.name, one.id LIMIT ${MEMBERS_MAX}`;

export const agencyChatRoutes = {
  async 'GET /api/agency/chat/groups'(req) {
    const me = await auth(req);
    const r = await db.query(`${GROUPS} ORDER BY a.status = 'closed', a.name, a.id`, [me.id]);
    return { groups: r.rows.map((g) => ({ id: g.id, name: g.name, role: g.role, ...(g.passive && { passive: true }) })) };
  },

  async 'GET /api/agency/chat'(req, url) {
    const me = await auth(req);
    const g = await groupOf(me.id, url.searchParams.get('id'));
    const after = Number(url.searchParams.get('after') ?? 0);
    const r = await db.query(
      `SELECT * FROM (SELECT m.id, m.author, m.body, m.mentions, m.created_at, u.name, u.avatar_url, ${shownGenderSql('u')} AS gender
         FROM agency_messages m JOIN users u ON u.id = m.author
        WHERE m.agency_id = $1 AND m.id > $2 AND u.deleted_at IS NULL ORDER BY m.id DESC LIMIT 100) x ORDER BY id`,
      [g.id, Number.isSafeInteger(after) && after > 0 ? after : 0],
    );
    return { messages: r.rows.map((x) => ({ id: String(x.id), author: authorOf(x), text: x.body, mentions: x.mentions, createdAt: x.created_at })) };
  },

  async 'POST /api/agency/chat'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const g = await groupOf(me.id, b.id);
    if (g.passive) throw new HttpError(409, 'Ajans kapandı; bu sohbete artık yazılamaz');
    await assertMay(me, 'post');
    const body = text(b.text, 1, 500, 'Mesaj');
    // The group's @names aren't contact handles: the filter reads them as plain names (the line keeps them).
    const names = body.includes('@') ? (await db.query(`SELECT u.name FROM (${PEOPLE}) p JOIN users u ON u.id = p.id`, [g.id])).rows.map((x) => x.name) : [];
    await assertClean(stripMentions(body, names), me, 'agency.chat', 'text');
    // Rütbe Emojileri: only a Rütbe that opens them sends one (rank-emoji.mjs).
    await assertRankEmojiText(db, me.id, body);
    limit(`agency-chat:${me.id}`, 30, 'Çok hızlı yazıyorsun, biraz bekle');
    // An older app sends none; someone who isn't in the group isn't named.
    const asked = Array.isArray(b.mentions) ? [...new Set(b.mentions.filter((x) => typeof x === 'string' && UUID.test(x)))].slice(0, MENTIONS_MAX) : [];
    const named = asked.length ? (await db.query(`SELECT p.id FROM (${PEOPLE}) p WHERE p.id = ANY($2::uuid[])`, [g.id, asked])).rows.map((x) => x.id) : [];
    const r = await db.query('INSERT INTO agency_messages (agency_id, author, body, mentions) VALUES ($1, $2, $3, $4) RETURNING id, created_at', [g.id, me.id, body, named]);
    if (named.length) void tellNamed(g, me, body, named).catch((e) => console.error('agency mention', e.message));
    return {
      message: {
        id: String(r.rows[0].id),
        author: { id: me.id, name: me.name, avatarUrl: me.avatar_url ?? null, gender: shownGender(me) },
        text: body,
        mentions: named,
        createdAt: r.rows[0].created_at,
      },
    };
  },

  async 'GET /api/agency/chat/members'(req, url) {
    const me = await auth(req);
    const g = await groupOf(me.id, url.searchParams.get('id'));
    if (g.passive) return { members: [] };
    const r = await db.query(membersSql(), [g.id]);
    const shows = await privacyMap(db, r.rows.map((x) => x.id));
    // "Son görülme bilgimi göster" off hides mine and, in turn, everyone's from me (privacy.mjs presenceOf).
    const mine = shows.get(me.id) ?? { showLastSeen: true };
    const fresh = Date.now() - ONLINE_MS;
    const members = r.rows.map((x) => {
      // My own line is never hidden from me.
      const p = x.id === me.id ? { showOnline: true, showLastSeen: true, showCurrentRoom: true } : shows.get(x.id);
      const seen = x.seen ? new Date(x.seen) : null;
      const room = p.showCurrentRoom && x.room_id ? { id: x.room_id, title: x.room_title } : null;
      return {
        id: x.id,
        name: x.name,
        avatarUrl: x.avatar_url ?? null,
        gender: x.gender ?? null,
        role: x.role,
        // null: they chose not to show it.
        online: p.showOnline ? !!room || (!!seen && seen.getTime() > fresh) : room ? true : null,
        room,
        lastSeenAt: p.showOnline && (x.id === me.id || (p.showLastSeen && mine.showLastSeen)) && seen ? seen.toISOString() : null,
      };
    });
    return { members };
  },
};
