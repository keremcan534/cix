// Anlar: short posts with an optional photo, likes and comments, kept on the server so every phone sees them.
//
//   GET  /api/moments?tab=recent|popular|friends&topic=&user=&before=  → { moments, posting }   (50 per page, newest
//                                                                         first; popular: the last 7 days by likes and
//                                                                         comments, one page in an order ranked for
//                                                                         everyone and kept 30 s (popularIds);
//                                                                         posting: whether I may post, below)
//   POST /api/moments          { text, imageUrl?, topic?, event?, ref } → { moment, replay }  (event: below)
//   POST /api/moments/delete   { id }                                  → { deleted: true }  (the writer or staff)
//   POST /api/moments/like     { id, like }                            → { liked, likes }
//   GET  /api/moments/comments?id=                                     → { comments }  (oldest first, with likes)
//   POST /api/moments/comment  { id, text, ref }                       → { comment, comments }
//   POST /api/moments/comment/delete { id }                            → { deleted: true }  (its writer, the post's writer or staff)
//   POST /api/moments/comment/like   { id, like }                      → { liked, likes }
//
// Posting needs the Yankı level Seviye ayarları give `moments_post` (Lv.5 until the panel moves it, postNeed: the
// diamonds received in gifts, wallet.mjs charmPoints); staff may always post. Commenting and liking are open to everyone. Posts and comments also go through the spam filter
// (spam-filter.mjs: swearing, sexual text, ads and other apps), refused with 400 code text_blocked.
//
// A post can carry a room event (owners, 29 Dec 2026): its room's owner and the room's Süper Yöneticileri share it on
// their own Anlar, whatever their Yankı level, once per event while it is to come or running (events.mjs eventToPost).
// The post keeps only their note; the event is read as it is now, so a changed time, a start, an end or a cancellation
// shows on it. `event` holds its card, `note` the writer's words; `text` says both for an app that doesn't know the
// card. While the event is back in review, or once the platform took it down, nobody sees the post; the same when the
// reader and the room's owner blocked each other.
//
// Nobody sees the posts and comments of someone either side has blocked, of a deleted account or of a banned one.
// Text is checked for contact details like every public text (contact-filter.mjs), and a mute that covers public
// text (sanctions.mjs 'post') stops posting and commenting. A photo must be one this person uploaded to the
// app's storage (media.mjs, kind 'moment'). Posts and comments are reported with POST /api/report
// ('moment' / 'comment'); staff remove them from the report (Yönetim › Şikâyetler) or here.
import { HttpError, LIVE_SANCTION, REF, ageOf, auth, blockedBetween, db, env, int, limit, publicText, readJson, userId } from './core.mjs';
import { crewSeen, notCrew } from './crew-rule.mjs';
import { looksOf } from './economy.mjs';
import { eventCards, eventToPost } from './events.mjs';
import { notify } from './push.mjs';
import { assertMay } from './sanctions.mjs';
import { SPAM_MESSAGES, checkSpam } from './spam-filter.mjs';
import { charmPoints } from './wallet.mjs';
import { momentsNeed } from './levels.mjs';
import { removeFiles, verifyUpload } from './media.mjs';
import { distancesFrom } from './distances.mjs';
import { nearFrom } from './nearby.mjs';
import { hiddenFrom } from './privacy.mjs';
import { shownGender, shownGenderSql } from './woman-rule.mjs';

const PAGE = 50;
/** The topics the app offers (app/src/data/social-ui.ts MOMENT_TOPICS). */
export const TOPICS = ['date', 'pk', 'ootd', 'travel', 'music'];
/** The longest note beside a shared event. */
const NOTE_MAX = 300;
const TABS = ['recent', 'popular', 'friends'];

const isStaff = (u) => u.role === 'moderator' || u.role === 'admin';

/**
 * The Yankı level posting needs and the points it starts at, as Seviye ayarları have it (levels.mjs momentsNeed: Lv.5,
 * 250 points until the panel moves it). MOMENT_CHARM (points): tests post without it.
 */
const OVERRIDE = env.MOMENT_CHARM === undefined ? null : Number(env.MOMENT_CHARM);
export const postNeed = () => {
  const need = momentsNeed();
  return Number.isSafeInteger(OVERRIDE) && OVERRIDE >= 0 ? { level: need.level, points: OVERRIDE } : need;
};

/** Whether `me` may post: staff always, others from the Yankı level the settings ask. */
async function posting(me) {
  const points = await charmPoints(db, me.id);
  const need = postNeed();
  return { allowed: isStaff(me) || points >= need.points, needLevel: need.level, need: need.points, points };
}

/** Refuses swearing, sexual text and ads (spam-filter.mjs); `field` is the request's key. Returns `s`. */
function noSpam(s, field) {
  const r = checkSpam(s);
  if (r.ok) return s;
  throw Object.assign(new HttpError(400, SPAM_MESSAGES[r.category]), { extra: { code: 'text_blocked', category: r.category, field } });
}

/** A writer whose account is banned now. `a` is the writer's id. */
const banned = (a) => `EXISTS (SELECT 1 FROM user_sanctions s WHERE s.user_id = ${a} AND s.sanction_type = 'account_ban' AND ${LIVE_SANCTION})`;

/** Hidden from $1 (the reader): a writer either side blocked, a deleted or banned account. `a` is the writer's id. */
const hiddenWriter = (a) => `(wu.deleted_at IS NOT NULL
  OR EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = ${a}) OR (b.blocker = ${a} AND b.blocked = $1))
  OR ${banned(a)})`;

/** The event of post m (LEFT JOIN events ev) may be shown to everyone: approved, or cancelled by its organiser. */
const EVENT_SHOWN = `(m.event_id IS NULL OR ev.status = 'approved'
  OR (ev.status = 'cancelled' AND NOT EXISTS (SELECT 1 FROM event_log g WHERE g.event_id = ev.id AND g.action = 'remove')))`;
/** The room owner of post m's event, hidden from $1 as a writer is (a block, a deleted or banned account). */
const EVENT_OWNER_OK = `(m.event_id IS NULL OR (NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = ev.owner_id) OR (b.blocker = ev.owner_id AND b.blocked = $1))
  AND NOT EXISTS (SELECT 1 FROM users eo WHERE eo.id = ev.owner_id AND eo.deleted_at IS NOT NULL) AND NOT ${banned('ev.owner_id')}))`;

/** Post m's likes, and its comments not taken down by accounts not deleted: what a card shows and Önerilen ranks by. */
const LIKES = '(SELECT count(*) FROM moment_likes l WHERE l.moment = m.id)';
const COMMENTS = '(SELECT count(*) FROM moment_comments c JOIN users cu ON cu.id = c.author WHERE c.moment = m.id AND c.deleted_at IS NULL AND cu.deleted_at IS NULL)';
/** Önerilen's window: post m was made in the last 7 days (a rolling window, docs/SUNUCU.md). */
const WEEK = "m.created_at > now() - interval '7 days'";

/** A post with its counts, as $1 (the reader) sees it. */
const POST = () => `SELECT m.*, wu.name, wu.avatar_url, ${shownGenderSql('wu')} AS gender, wu.birth_date,
    ${LIKES}::int AS likes,
    ${COMMENTS}::int AS comments,
    EXISTS (SELECT 1 FROM moment_likes l WHERE l.moment = m.id AND l.user_id = $1) AS liked
  FROM moments m JOIN users wu ON wu.id = m.author LEFT JOIN events ev ON ev.id = m.event_id
  WHERE m.deleted_at IS NULL AND NOT ${hiddenWriter('m.author')} AND ${EVENT_SHOWN} AND ${EVENT_OWNER_OK}`;

/**
 * Önerilen (the tab the app opens Anlar on): the week's posts by score, a like 1 and a comment 2, the newer first on a
 * tie. Scoring counts every like and comment of the week's posts; done for each reader, every Anlar open cost about a
 * second of database time with 17.5k posts in the week (perf audit, Dec 2026). So the order is ranked once for
 * everyone and kept RANKINGS_CACHE_MS, as Sıralama's boards (0: every call ranks); a call while a ranking runs waits
 * for the same one. Each reader's page is read from it (GET /api/moments), with the counts as they are then.
 */
const POPULAR_MS = Math.max(0, Number(env.RANKINGS_CACHE_MS ?? 30_000) || 0);
/** The kept order's length: ten pages, so the posts one reader doesn't see (blocks) still leave a full page. */
const POPULAR_KEEP = 10 * PAGE;
const popularKept = new Map();

/**
 * The ids (strings) of the week's best posts of `topic` (null: all), best first. A post taken down and a deleted or
 * banned writer's are left out here; blocks are each reader's own, so the page leaves those out.
 */
function popularIds(topic) {
  if (!POPULAR_MS) return rankPopular(topic);
  const key = topic ?? '';
  const hit = popularKept.get(key);
  if (hit && Date.now() - hit.at < POPULAR_MS) return hit.ids;
  const ids = rankPopular(topic);
  popularKept.set(key, { at: Date.now(), ids });
  ids.catch(() => popularKept.get(key)?.ids === ids && popularKept.delete(key));
  return ids;
}

async function rankPopular(topic) {
  const r = await db.query(
    `SELECT m.id FROM moments m JOIN users wu ON wu.id = m.author LEFT JOIN events ev ON ev.id = m.event_id
      WHERE m.deleted_at IS NULL AND ${WEEK} AND wu.deleted_at IS NULL AND ${notCrew('m.author')} AND NOT ${banned('m.author')} AND ${EVENT_SHOWN}${topic ? ' AND m.topic = $1' : ''}
      ORDER BY ${LIKES} + 2 * ${COMMENTS} DESC, m.id DESC
      LIMIT ${POPULAR_KEEP}`,
    topic ? [topic] : [],
  );
  return r.rows.map((x) => String(x.id));
}

const writer = (x, looks) => ({
  id: x.author,
  name: x.name,
  avatarUrl: x.avatar_url ?? null,
  gender: x.gender ?? null,
  age: x.birth_date ? ageOf(x.birth_date) : null,
  vipLevel: looks?.vipLevel ?? 0,
  // The VIP icon and ring they turned off (economy.mjs looksOf); none when shown.
  ...(looks?.vipIcon === false && { vipIcon: false }),
  ...(looks?.vipFrame === false && { vipFrame: false }),
  frame: looks?.frame ?? null,
});

/** Posts as `me` reads them; each writer with how far they are from me by our two cities (distances.mjs). */
async function withWriters(rows, me) {
  const authors = [...new Set(rows.map((x) => x.author))];
  const looks = await looksOf(authors);
  const far = await distancesFrom(me, rows.map((x) => x.author));
  const near = await nearFrom(me.id, authors);
  // "Profilim herkese açık" off: someone the writer doesn't follow doesn't get their age (privacy.mjs).
  const hidden = await hiddenFrom(db, me.id, authors);
  const events = await eventCards([...new Set(rows.filter((x) => x.event_id).map((x) => x.event_id))], me.id);
  const textOf = (x) => {
    const e = x.event_id && events.get(String(x.event_id));
    return e ? { text: [x.body, e.shareText].filter(Boolean).join('\n'), note: x.body, event: e.card } : { text: x.body };
  };
  return rows.map((x) => ({
    id: String(x.id),
    author: { ...writer(x, looks[x.author]), ...(hidden.has(x.author) && { age: null }), distance: far.get(x.author) ?? null, ...(near.has(x.author) && { near: near.get(x.author) }) },
    ...textOf(x),
    imageUrl: x.image_url ?? null,
    topic: x.topic ?? null,
    likes: x.likes,
    comments: x.comments,
    liked: x.liked,
    createdAt: x.created_at,
  }));
}

const momentId = (v) => {
  const id = typeof v === 'string' && /^\d{1,18}$/.test(v) ? Number(v) : int(v, 1, Number.MAX_SAFE_INTEGER);
  if (!id || !Number.isSafeInteger(id)) throw new HttpError(400, 'Geçersiz an');
  return id;
};

/** A post $1 may see, or 404. */
async function visible(me, id) {
  const r = await db.query(`${POST()} AND m.id = $2`, [me.id, id]);
  if (!r.rowCount) throw new HttpError(404, 'Bu an artık yok');
  return r.rows[0];
}

/** Only a photo this person put in the storage for a moment (media.mjs: moment/<their id>/...). */
function photoOf(v, me) {
  if (v === undefined || v === null || v === '') return null;
  const base = (env.S3_PUBLIC_URL ?? '').replace(/\/$/, '');
  const mine = `${base}/moment/${me.id}/`;
  if (!base || typeof v !== 'string' || v.length > 500 || !v.startsWith(mine) || !/^[A-Za-z0-9._-]+$/.test(v.slice(mine.length)))
    throw new HttpError(400, 'Geçersiz fotoğraf');
  return v;
}

/** A post's comments as `me` reads them. A writer whose profile isn't public to them doesn't show their age (privacy.mjs). */
async function comments(me, id) {
  const r = await db.query(
    `SELECT c.*, wu.name, wu.avatar_url, ${shownGenderSql('wu')} AS gender, wu.birth_date,
        (SELECT count(*) FROM moment_comment_likes l WHERE l.comment = c.id)::int AS likes,
        EXISTS (SELECT 1 FROM moment_comment_likes l WHERE l.comment = c.id AND l.user_id = $1) AS liked
       FROM moment_comments c JOIN users wu ON wu.id = c.author
      WHERE c.moment = $2 AND c.deleted_at IS NULL AND NOT ${hiddenWriter('c.author')}
      ORDER BY c.id LIMIT 300`,
    [me.id, id],
  );
  const authors = [...new Set(r.rows.map((x) => x.author))];
  const looks = await looksOf(authors);
  const hidden = await hiddenFrom(db, me.id, authors);
  return r.rows.map((x) => ({ id: String(x.id), author: { ...writer(x, looks[x.author]), ...(hidden.has(x.author) && { age: null }) }, text: x.body, likes: x.likes, liked: x.liked, createdAt: x.created_at }));
}

export const momentRoutes = {
  async 'GET /api/moments'(req, url) {
    const me = await auth(req);
    const p = url.searchParams;
    const tab = p.get('tab') ?? 'recent';
    if (!TABS.includes(tab)) throw new HttpError(400, 'Geçersiz sekme');
    const topic = p.get('topic');
    if (topic && !TOPICS.includes(topic)) throw new HttpError(400, 'Geçersiz konu');
    const user = p.get('user') ? userId(p.get('user')) : null;
    if (user && user !== me.id && (await blockedBetween(me.id, user))) throw new HttpError(403, 'Bu kişinin anlarını göremezsin');
    if (tab === 'popular' && !user) {
      // Önerilen in everyone's kept order (popularIds), as this reader may see it: a block, a post taken down or a
      // writer banned since the ranking leaves the page at once. One page, no paging (the app asks for none).
      const r = await db.query(
        `SELECT p.* FROM (${POST()} AND ${WEEK}) p JOIN unnest($2::bigint[]) WITH ORDINALITY AS t(id, pos) ON t.id = p.id
          ORDER BY t.pos LIMIT ${PAGE}`,
        [me.id, await popularIds(topic || null)],
      );
      return { moments: await withWriters(r.rows, me), posting: await posting(me) };
    }
    const before = Number(p.get('before') ?? 0);
    const args = [me.id];
    const where = [];
    if (topic) where.push(`m.topic = $${args.push(topic)}`);
    if (user) where.push(`m.author = $${args.push(user)}`);
    // An Ekip test hesabı's posts are for the other test accounts (crew-rule.mjs), as everywhere people are listed.
    if (tab === 'recent' && !user) where.push(crewSeen('m.author', '$1'));
    if (tab === 'friends') where.push('(m.author = $1 OR m.author IN (SELECT followee FROM follows WHERE follower = $1))');
    if (Number.isSafeInteger(before) && before > 0) where.push(`m.id < $${args.push(before)}`);
    const r = await db.query(`SELECT * FROM (${POST()}${where.map((w) => ` AND ${w}`).join('')}) p ORDER BY p.id DESC LIMIT ${PAGE}`, args);
    return { moments: await withWriters(r.rows, me), posting: await posting(me) };
  },

  async 'POST /api/moments'(req) {
    const me = await auth(req);
    await assertMay(me, 'post');
    const b = await readJson(req);
    const carries = b.event !== undefined && b.event !== null;
    const may = await posting(me);
    if (!carries && !may.allowed) throw Object.assign(new HttpError(403, `Anlar'da paylaşım Yankı Lv.${may.needLevel} ve üstü için`), { extra: { code: 'charm', ...may } });
    if (!REF.test(b.ref ?? '')) throw new HttpError(400, 'Geçersiz istek kimliği');
    // A retry of a post already stored: not counted against the pace, and answered even if its event moved on since.
    const stored = (await db.query('SELECT 1 FROM moments WHERE author = $1 AND ref = $2', [me.id, b.ref])).rowCount > 0;
    // Its picture is the event's own: a photo beside it would open posting photos below the Yankı level.
    if (carries && b.imageUrl) throw new HttpError(400, 'Etkinlik paylaşımına fotoğraf eklenmez');
    const event = carries && !stored ? await eventToPost(b.event, me) : null;
    const image = photoOf(b.imageUrl, me);
    if (image) await verifyUpload(image, 'moment');
    if (b.topic !== undefined && b.topic !== null && !TOPICS.includes(b.topic)) throw new HttpError(400, 'Geçersiz konu');
    const body = noSpam(await publicText(b.text ?? '', image || carries ? 0 : 1, carries ? NOTE_MAX : 1000, 'An', me, 'moment.post', 'text'), 'text');
    if (!stored) limit(`moment:${me.id}`, 3, 'Çok hızlı paylaşıyorsun, biraz bekle');
    const r = await db.query(
      'INSERT INTO moments (author, body, image_url, topic, ref, event_id) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id',
      [me.id, body, image, b.topic ?? null, b.ref, event?.id ?? null],
    );
    const id = r.rows[0]?.id ?? (await db.query('SELECT id FROM moments WHERE author = $1 AND ref = $2', [me.id, b.ref])).rows[0]?.id;
    // Not this request's: the event is already on my Anlar (moments_one_event).
    if (!id) throw Object.assign(new HttpError(409, 'Bu etkinliği zaten anında paylaştın'), { extra: { code: 'event_posted' } });
    const row = await db.query(`${POST()} AND m.id = $2`, [me.id, id]);
    if (!row.rowCount) throw new HttpError(404, 'Bu an artık yok');
    return { moment: (await withWriters(row.rows, me))[0], replay: !r.rowCount };
  },

  async 'POST /api/moments/delete'(req) {
    const me = await auth(req);
    const id = momentId((await readJson(req)).id);
    const r = await db.query('SELECT author, image_url FROM moments WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (!r.rowCount) throw new HttpError(404, 'Bu an artık yok');
    if (r.rows[0].author !== me.id && !isStaff(me)) throw new HttpError(403, 'Yalnızca kendi anını silebilirsin');
    await db.query('UPDATE moments SET deleted_at = now(), removed_by = $2 WHERE id = $1', [id, me.id]);
    // Its author deleting it takes the photo out of the storage too. One staff took down, or one with an open
    // report, keeps it: that is what the report or an appeal is decided on.
    if (r.rows[0].author === me.id && r.rows[0].image_url) {
      const open = await db.query("SELECT 1 FROM reports WHERE target_type = 'moment' AND target_id = $1 AND status = 'open' LIMIT 1", [String(id)]);
      if (!open.rowCount) removeFiles([r.rows[0].image_url], me.id);
    }
    return { deleted: true };
  },

  async 'POST /api/moments/like'(req) {
    const me = await auth(req);
    limit(`moment-like:${me.id}`, 60, 'Çok hızlı, biraz bekle');
    const b = await readJson(req);
    const id = momentId(b.id);
    if (typeof b.like !== 'boolean') throw new HttpError(400, 'like true veya false olmalı');
    await visible(me, id);
    if (b.like) await db.query('INSERT INTO moment_likes (moment, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, me.id]);
    else await db.query('DELETE FROM moment_likes WHERE moment = $1 AND user_id = $2', [id, me.id]);
    const n = await db.query('SELECT count(*)::int AS n FROM moment_likes WHERE moment = $1', [id]);
    return { liked: b.like, likes: n.rows[0].n };
  },

  async 'GET /api/moments/comments'(req, url) {
    const me = await auth(req);
    const id = momentId(url.searchParams.get('id'));
    await visible(me, id);
    return { comments: await comments(me, id) };
  },

  async 'POST /api/moments/comment'(req) {
    const me = await auth(req);
    await assertMay(me, 'post');
    const b = await readJson(req);
    const id = momentId(b.id);
    if (!REF.test(b.ref ?? '')) throw new HttpError(400, 'Geçersiz istek kimliği');
    const post = await visible(me, id);
    const body = noSpam(await publicText(b.text, 1, 300, 'Yorum', me, 'moment.comment', 'text'), 'text');
    limit(`moment-comment:${me.id}`, 20, 'Çok hızlı yorum yapıyorsun, biraz bekle');
    const r = await db.query(
      'INSERT INTO moment_comments (moment, author, body, ref) VALUES ($1,$2,$3,$4) ON CONFLICT (author, ref) DO NOTHING RETURNING id',
      [id, me.id, body, b.ref],
    );
    if (r.rowCount && post.author !== me.id) notify([post.author], { title: me.name, body: `Anına yorum yaptı: ${body.slice(0, 80)}`, data: { type: 'moment', id: String(id) } });
    const all = await comments(me, id);
    const cid = String(r.rowCount ? r.rows[0].id : (await db.query('SELECT id FROM moment_comments WHERE author = $1 AND ref = $2', [me.id, b.ref])).rows[0].id);
    return { comment: all.find((c) => c.id === cid) ?? null, comments: all };
  },

  async 'POST /api/moments/comment/delete'(req) {
    const me = await auth(req);
    const v = (await readJson(req)).id;
    const id = momentId(v);
    const r = await db.query('SELECT c.author, m.author AS post_author FROM moment_comments c JOIN moments m ON m.id = c.moment WHERE c.id = $1 AND c.deleted_at IS NULL', [id]);
    if (!r.rowCount) throw new HttpError(404, 'Bu yorum artık yok');
    const c = r.rows[0];
    if (c.author !== me.id && c.post_author !== me.id && !isStaff(me)) throw new HttpError(403, 'Bu yorumu silemezsin');
    await db.query('UPDATE moment_comments SET deleted_at = now(), removed_by = $2 WHERE id = $1', [id, me.id]);
    return { deleted: true };
  },

  async 'POST /api/moments/comment/like'(req) {
    const me = await auth(req);
    limit(`moment-like:${me.id}`, 60, 'Çok hızlı, biraz bekle');
    const b = await readJson(req);
    const id = momentId(b.id);
    if (typeof b.like !== 'boolean') throw new HttpError(400, 'like true veya false olmalı');
    // A comment I can see: on a post I can see, by a writer I can see.
    const r = await db.query(
      `SELECT c.moment FROM moment_comments c JOIN users wu ON wu.id = c.author WHERE c.id = $2 AND c.deleted_at IS NULL AND NOT ${hiddenWriter('c.author')}`,
      [me.id, id],
    );
    if (!r.rowCount) throw new HttpError(404, 'Bu yorum artık yok');
    await visible(me, Number(r.rows[0].moment));
    if (b.like) await db.query('INSERT INTO moment_comment_likes (comment, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, me.id]);
    else await db.query('DELETE FROM moment_comment_likes WHERE comment = $1 AND user_id = $2', [id, me.id]);
    const n = await db.query('SELECT count(*)::int AS n FROM moment_comment_likes WHERE comment = $1', [id]);
    return { liked: b.like, likes: n.rows[0].n };
  },
};
