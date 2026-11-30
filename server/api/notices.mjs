// Bildirimler on the server (docs/SUNUCU.md, migration 181): every notification push.mjs notify() sends is also kept as
// a notice for each recipient, so the app's Bildirimler lists it on any phone, after a reinstall, and when it came while
// the app was closed. Before this the list lived only on the phone and was made only while the app was open.
//
//   GET  /api/notices?before=<id>&limit=<1-50>&hide=<type,…>   → { notices: [{ id, type, title, body, data, at, read }], unread, more }
//   POST /api/notices/read { ids: [id, …] } | { all: true }, hide? → { unread }
//
// Newest first; `before` pages by the last id shown. `hide`: types the phone's own Bildirim tercihleri mute (Sosyal off,
// davetler off); they are left out of the page and of the unread count, so the bell's dot and the list agree. Marking
// all read marks hidden ones too. Notices from someone either side blocked are left out the same way.
//
// Writing never blocks or fails the request that caused it: one INSERT for all recipients, in the background, its
// error only logged (like the push itself). Only live accounts get one: panel and system accounts and deleted ones
// have deleted_at set. A sweep keeps at most KEEP_PER_USER per person and nothing older than KEEP_DAYS.
//
// Kinds of notification that are NOT kept (noticeKept), and why:
//   message      A direct message (messages.mjs, auto-chat.mjs). Mesajlar is already the server-kept list of them,
//                with its own read marks and unread badge. One notice per message would flood this list (a chat is
//                dozens of lines), and a notice kept per sender would stay unread here after the chat was read there,
//                so the bell would show a dot for things already read. None is kept.
//   call         A ringing call (one-on-one.mjs): the call card rings while it can be answered and the call is in
//                Arama geçmişi afterwards; there is nothing to read later. A missed call (data.missed) IS kept.
//   family_chat  A family chat line (a mention, an announcement, Aile Asistanı's news): the family chat keeps them with
//                its own read marks, and a busy family would flood every member's list. The mute notice (family-chat.mjs)
//                is about the person, not a chat line, and passes keep: true.
//   bag          Şanslı çanta's prize (lucky-bags.mjs): the feature is out of the new app and off on the server, and
//                its name may not reach the new app (test/app-words.test.mjs).
// A caller can decide for one notification with notify(…, { keep: true | false }).
import { HttpError, UUID, auth, db, env, limit, readJson } from './core.mjs';

export const KEEP_PER_USER = 200;
export const KEEP_DAYS = 90;
const TITLE_MAX = 120;
const BODY_MAX = 500;
const DATA_MAX = 2000;
const PAGE_MAX = 50;
const TYPE = /^[a-z][a-z0-9_]{0,31}$/;

/** Whether a notification with this data is kept in Bildirimler (see the list above); `keep` overrides. */
export function noticeKept(data, keep) {
  if (keep === true || keep === false) return keep;
  const type = data?.type;
  if (type === 'message' || type === 'family_chat' || type === 'bag') return false;
  if (type === 'call') return !!data.missed;
  return true;
}

/** At most `max` characters (whole code points, as Postgres counts them), with an ellipsis when cut. */
function clip(v, max) {
  const chars = [...String(v ?? '')];
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('')}…`;
}

/** The data a tap needs, as JSON: plain values only, and only its type when it is somehow too big. */
function dataJson(data, type) {
  const out = {};
  for (const [k, v] of Object.entries(data ?? {})) if (['string', 'number', 'boolean'].includes(typeof v) || v === null) out[k] = v;
  const s = JSON.stringify(out);
  return s.length <= DATA_MAX ? s : JSON.stringify({ type });
}

/**
 * Keeps one notice per recipient (push.mjs notify, after noticeKept). Returns at once: the write goes on in the
 * background (no transaction of the caller's, no lock on anyone's account) and a failure is only logged.
 */
export function keepNotices(userIds, { title, body, data = {} }) {
  const ids = [...new Set((userIds ?? []).filter((id) => typeof id === 'string' && UUID.test(id)))];
  if (!ids.length) return;
  const type = typeof data.type === 'string' && TYPE.test(data.type) ? data.type : 'note';
  db.query(
    `INSERT INTO notices (user_id, type, title, body, data)
     SELECT u.id, $2, $3, $4, $5 FROM users u WHERE u.id = ANY($1::uuid[]) AND u.deleted_at IS NULL`,
    [ids, type, clip(title, TITLE_MAX), clip(body, BODY_MAX), dataJson(data, type)],
  ).catch((e) => console.error('notice failed', String(e).slice(0, 200)));
}

/** Notices the reader doesn't see: muted types (`$2`) and anyone either side blocked (`$1`: the reader). */
const VISIBLE = `NOT (n.type = ANY($2::text[]))
  AND coalesce(n.data->>'from', '') NOT IN (SELECT (CASE WHEN b.blocker = $1 THEN b.blocked ELSE b.blocker END)::text FROM blocks b WHERE b.blocker = $1 OR b.blocked = $1)`;

const unreadOf = async (uid, hide) =>
  (await db.query(`SELECT count(*)::int AS n FROM notices n WHERE n.user_id = $1 AND n.read_at IS NULL AND ${VISIBLE}`, [uid, hide])).rows[0].n;

/** `hide` from a query string ("follow,visit") or a body (["follow"]): known-shaped types only, at most 60. */
function hideOf(v) {
  const list = Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : [];
  return [...new Set(list.filter((t) => typeof t === 'string' && TYPE.test(t)))].slice(0, 60);
}

/** A notice id from input: a whole number (or its digits), else null. */
const idOf = (v) => {
  const s = typeof v === 'number' ? String(v) : v;
  return typeof s === 'string' && /^[1-9]\d{0,17}$/.test(s) ? s : null;
};

const view = (x) => ({ id: Number(x.id), type: x.type, title: x.title, body: x.body, data: x.data ?? {}, at: x.created_at, read: !!x.read_at });

export const noticeRoutes = {
  async 'GET /api/notices'(req, url) {
    const me = await auth(req);
    limit(`notices:${me.id}`, 120);
    const q = url.searchParams;
    const before = q.get('before') ? idOf(q.get('before')) : null;
    if (q.get('before') && !before) throw new HttpError(400, 'Geçersiz sayfa');
    const n = q.get('limit') ? Number(q.get('limit')) : 30;
    if (!Number.isSafeInteger(n) || n < 1 || n > PAGE_MAX) throw new HttpError(400, `Sayfa 1–${PAGE_MAX} bildirim olabilir`);
    const hide = hideOf(q.get('hide'));
    const r = await db.query(
      `SELECT n.id, n.type, n.title, n.body, n.data, n.created_at, n.read_at FROM notices n
        WHERE n.user_id = $1 AND ($3::bigint IS NULL OR n.id < $3) AND ${VISIBLE}
        ORDER BY n.id DESC LIMIT $4`,
      [me.id, hide, before, n + 1],
    );
    return { notices: r.rows.slice(0, n).map(view), unread: await unreadOf(me.id, hide), more: r.rows.length > n };
  },

  async 'POST /api/notices/read'(req) {
    const me = await auth(req);
    limit(`notices-read:${me.id}`, 120);
    const b = await readJson(req);
    const hide = hideOf(b.hide);
    if (b.all === true) {
      await db.query('UPDATE notices SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [me.id]);
    } else {
      if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > 100) throw new HttpError(400, 'Okundu sayılacak bildirimleri seç (en çok 100)');
      const ids = b.ids.map(idOf);
      if (ids.includes(null)) throw new HttpError(400, 'Geçersiz bildirim');
      // Only my own: someone else's id changes nothing.
      await db.query('UPDATE notices SET read_at = now() WHERE user_id = $1 AND id = ANY($2::bigint[]) AND read_at IS NULL', [me.id, ids]);
    }
    return { unread: await unreadOf(me.id, hide) };
  },
};

// --- Retention ---------------------------------------------------------------------------------------------------
/**
 * Deletes notices older than KEEP_DAYS (in batches) and, for the people who got one since the last sweep (the ids past
 * the last sweep's highest), all but their newest KEEP_PER_USER. The first sweep after a start looks at everyone over
 * the limit once. A row whose insert commits after a later id's (sequences don't wait) can be missed by this pass;
 * its person is trimmed at their next notice, so the limit is a soft one.
 */
let sweptTo = null;
export async function sweepNotices() {
  for (;;) {
    const r = await db.query(`DELETE FROM notices WHERE id IN (SELECT id FROM notices WHERE created_at < now() - make_interval(days => ${KEEP_DAYS}) ORDER BY id LIMIT 5000)`);
    if (r.rowCount < 5000) break;
  }
  const top = (await db.query('SELECT coalesce(max(id), 0)::text AS m FROM notices')).rows[0].m;
  const users = (
    sweptTo === null
      ? await db.query(`SELECT user_id FROM notices GROUP BY user_id HAVING count(*) > ${KEEP_PER_USER}`)
      : await db.query('SELECT DISTINCT user_id FROM notices WHERE id > $1 AND id <= $2', [sweptTo, top])
  ).rows.map((x) => x.user_id);
  // A notice written while its person's account was being deleted (eraseAccount had not committed yet) goes too.
  if (sweptTo !== null) await db.query('DELETE FROM notices n USING users u WHERE n.id > $1 AND n.id <= $2 AND u.id = n.user_id AND u.deleted_at IS NOT NULL', [sweptTo, top]);
  sweptTo = top;
  for (let i = 0; i < users.length; i += 500) {
    await db.query(
      `DELETE FROM notices n USING (
         SELECT u, (SELECT id FROM notices WHERE user_id = u ORDER BY id DESC OFFSET ${KEEP_PER_USER} LIMIT 1) AS cut FROM unnest($1::uuid[]) u
       ) x WHERE n.user_id = x.u AND n.id <= x.cut`,
      [users.slice(i, i + 500)],
    );
  }
}

let timer = null;
let sweeping = false;
export function startNoticeSweep() {
  if (timer) return;
  const every = Number(env.NOTICE_SWEEP_MS);
  // One sweep at a time: a long one isn't joined by the next tick.
  const run = () => {
    if (sweeping) return;
    sweeping = true;
    sweepNotices()
      .catch((e) => console.error('notice sweep', e.message))
      .finally(() => (sweeping = false));
  };
  timer = setInterval(run, Number.isFinite(every) && every >= 100 ? every : 10 * 60_000);
  timer.unref();
}
export function stopNoticeSweep() {
  clearInterval(timer);
  timer = null;
}
