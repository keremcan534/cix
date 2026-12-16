// Rütbe ayrıcalıklarının görselleri (docs/RUTBE_MOTORU.md › Hareketli profil fotoğrafı, Dinamik oda kapağı, Özel oda
// arka planı): what a Rütbe right puts on someone's profile or room lasts only while the right does.
//
//   GET  /api/me/animated-avatar                 → { right, url, shown, limits }
//   POST /api/me/animated-avatar { url }         → { right, url, shown, limits, replay }   url: their 'animsrc' upload (a video or GIF)
//   POST /api/me/animated-avatar/remove          → { removed }
//
// Hareketli profil fotoğrafı (RANK_ANIMATED_AVATAR, Vikont and above as the matrix says): the server makes a short,
// silent, looping animated WebP within the live rule's seconds, kilobytes and pixels (anim-media.mjs) and keeps it next
// to the still profile photo, which it never replaces. Others get it in an added field (core.mjs profileOf
// `avatarAnimUrl`, GET /api/looks `avatarAnimUrl`); older apps read avatarUrl and see the still photo. Staff take it off
// in the panel like a photo (profile-photos.mjs which: 'animated'). Taking it off needs no Rütbe.
//
// The right's life: users.avatar_anim_until, rooms.cover_anim_until (dinamik oda kapağı, room-decor.mjs) and a
// Rütbe background's room_decor.custom_until (room-decor.mjs) are kept at the end of the person's Rütbe while the right
// applies, so a Rütbe that runs out stops them at that moment with nothing to wait for. A suspension, their own off
// switch or staff closing the right (rank-privileges.mjs rankRightsChanged) and a renewal are looked at again here at
// once or by the sweep (every RANK_MEDIA_SWEEP_MS, 5 minutes): the photo and the cover are hidden and kept (back when the
// right is), a Rütbe background's term ends (its picture leaves the storage with room-decor.mjs sweepDecor).
import { makeAnimated } from './anim-media.mjs';
import { HttpError, auth, clientIp, db, env, limit, readJson } from './core.mjs';
import { announceLook } from './economy.mjs';
import { keyOf, removeFiles } from './media.mjs';
import { PRIVILEGE } from './rank-privilege-rules.mjs';
import { membershipOf, onRankRightsChanged, privilegeOf, ruleFor, validatePrivilegeAccess } from './rank-privileges.mjs';

const AVATAR = 'RANK_ANIMATED_AVATAR';

/** The animated photo's limits now (the matrix's params: seconds, kilobytes, pixels). */
export const avatarLimits = () => {
  const x = ruleFor(PRIVILEGE.get(AVATAR)).params ?? {};
  return { maxSeconds: x.maxSeconds ?? 5, maxKb: x.maxKb ?? 3072, maxPx: x.maxPx ?? 512 };
};

/** The counts the engine reads (rank-privileges.mjs ASSIGNMENTS) and its "rights changed" hook. Not at load: the modules import each other, and the
 *  engine's map exists only once it has loaded, which is before any of this module's microtasks run. */
let registered = false;
const registerCounts = () => {
  if (registered) return;
  registered = true;
  onRankRightsChanged(recheckRankMedia);
};
queueMicrotask(registerCounts);

/** The end of someone's Rütbe as a time (membershipOf gives milliseconds; null: none running, or suspended). */
export const rankEnd = (m) => (m.status !== 'active' ? null : m.until === null || m.until === undefined ? 'infinity' : new Date(m.until));

// --- Looking again ------------------------------------------------------------------------------------------------
/**
 * Puts what `uid`'s Rütbe rights keep in line with the rights now: the animated photo shown until their Rütbe's end
 * (hidden while the right doesn't apply), their rooms' animated covers likewise within the quota (the newest first),
 * a Rütbe background's term to the Rütbe's end (never past the normal term from when it was set), or ended. The rooms
 * and looks that changed are told.
 */
export async function recheckRankMedia(uid) {
  const m = await membershipOf(db, uid);
  const until = rankEnd(m);

  const av = await privilegeOf(db, uid, AVATAR);
  const a = await db.query('UPDATE users SET avatar_anim_until = $2 WHERE id = $1 AND avatar_anim_url IS NOT NULL AND avatar_anim_until IS DISTINCT FROM $2 RETURNING 1', [uid, av.active ? until : null]);
  if (a.rowCount) void announceLook(uid);

}

/** Everyone who has one of them, looked at again (a renewal moves the end; staff may have changed the matrix). */
export async function sweepRankMedia() {
  const r = await db.query(
    `SELECT id FROM users WHERE avatar_anim_url IS NOT NULL
     LIMIT 20000`,
  );
  for (const { id } of r.rows) await recheckRankMedia(id).catch((e) => console.error('rank media', String(e?.message ?? e).slice(0, 200)));
  return r.rowCount;
}
let timer = null;
export function startRankMedia() {
  registerCounts();
  if (timer) return;
  const every = Number(env.RANK_MEDIA_SWEEP_MS);
  timer = setInterval(() => void sweepRankMedia().catch((e) => console.error('rank media sweep', String(e?.message ?? e).slice(0, 200))), Number.isFinite(every) && every >= 100 ? every : 5 * 60_000);
  timer.unref();
}
export function stopRankMedia() {
  clearInterval(timer);
  timer = null;
}

// --- Routes --------------------------------------------------------------------------------------------------------
/** Whether a kept end is still ahead (Postgres' infinity reads as Infinity). */
export const ahead = (t) => t === Infinity || (t !== null && t !== undefined && new Date(t).getTime() > Date.now());
export const rightView = (v) => ({ status: v.status, available: v.available, active: v.active, requiredRank: v.requiredRank, requiredRankName: v.requiredRankName });
/** My animated photo as my settings show it. */
async function mine(uid) {
  const [v, r] = await Promise.all([privilegeOf(db, uid, AVATAR), db.query('SELECT avatar_anim_url, avatar_anim_until FROM users WHERE id = $1', [uid])]);
  const x = r.rows[0] ?? {};
  return { right: rightView(v), url: x.avatar_anim_url ?? null, shown: !!x.avatar_anim_url && ahead(x.avatar_anim_until), limits: avatarLimits() };
}

export const rankMediaRoutes = {
  async 'GET /api/me/animated-avatar'(req) {
    const u = await auth(req);
    return mine(u.id);
  },

  /**
   * Makes my animated photo from my uploaded video or GIF ('animsrc'). The right is checked before anything is made;
   * a request sent again after its answer was lost (the same upload) answers as done. The one it replaces leaves the
   * storage.
   */
  async 'POST /api/me/animated-avatar'(req) {
    const u = await auth(req);
    const b = await readJson(req);
    if (typeof b.url !== 'string' || b.url.length > 500) throw new HttpError(400, 'Videoyu ya da GIF’i uygulamadan yükleyip tekrar dene');
    const was = (await db.query('SELECT avatar_anim_url, avatar_anim_src FROM users WHERE id = $1', [u.id])).rows[0];
    if (was?.avatar_anim_url && was.avatar_anim_src === b.url) return { ...(await mine(u.id)), replay: true };
    const own = keyOf(b.url, u.id)?.startsWith('animsrc/');
    if (!own) throw Object.assign(new HttpError(400, 'Videoyu ya da GIF’i uygulamadan yükleyip tekrar dene'), { extra: { code: 'bad_upload' } });
    try {
      limit(`animavatar:${u.id}`, 3, 'Çok sık değiştirdin, biraz bekle');
      await validatePrivilegeAccess(db, u.id, AVATAR);
    } catch (e) {
      // Refused before it was read: the upload goes, as it would after a conversion.
      removeFiles([b.url], u.id);
      throw e;
    }
    const made = await makeAnimated(b.url, u.id, avatarLimits(), { kind: 'animavatar' });
    const m = await membershipOf(db, u.id);
    const r = await db.query(
      `UPDATE users x SET avatar_anim_url = $2, avatar_anim_src = $3, avatar_anim_until = $4
         FROM (SELECT id, avatar_anim_url FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE) old
        WHERE x.id = old.id RETURNING old.avatar_anim_url AS before`,
      [u.id, made.animUrl, b.url, rankEnd(m)],
    );
    if (!r.rowCount) {
      removeFiles([made.animUrl], u.id);
      throw new HttpError(404, 'Hesap bulunamadı');
    }
    if (r.rows[0].before && r.rows[0].before !== made.animUrl) removeFiles([r.rows[0].before], u.id);
    await db.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $1, $3, $4)', [
      u.id,
      'rank.animated_avatar',
      JSON.stringify({ before: r.rows[0].before ? { url: r.rows[0].before } : null, after: { url: made.animUrl, ms: made.ms, bytes: made.bytes, px: made.width } }),
      clientIp(req),
    ]);
    void announceLook(u.id);
    return { ...(await mine(u.id)), replay: false };
  },

  /** Takes my animated photo off (no Rütbe needed); the still photo stays. */
  async 'POST /api/me/animated-avatar/remove'(req) {
    const u = await auth(req);
    limit(`animavatar-off:${u.id}`, 10, 'Çok sık değiştirdin, biraz bekle');
    const r = await db.query(
      `UPDATE users x SET avatar_anim_url = NULL, avatar_anim_src = NULL, avatar_anim_until = NULL
         FROM (SELECT id, avatar_anim_url FROM users WHERE id = $1 AND avatar_anim_url IS NOT NULL FOR UPDATE) old
        WHERE x.id = old.id RETURNING old.avatar_anim_url AS before`,
      [u.id],
    );
    if (r.rowCount) {
      removeFiles([r.rows[0].before], u.id);
      void announceLook(u.id);
    }
    return { removed: r.rowCount > 0 };
  },
};
