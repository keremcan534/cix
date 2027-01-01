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
import { announceRoom } from './live.mjs';
import { live } from './live-settings.mjs';
import { roomLevelOf, roomOpens } from './levels.mjs';
import { keyOf, removeFiles } from './media.mjs';
import { PRIVILEGE } from './rank-privilege-rules.mjs';
import { membershipOf, onRankRightsChanged, privilegeOf, registerAssignments, ruleFor, validatePrivilegeAccess } from './rank-privileges.mjs';

const AVATAR = 'RANK_ANIMATED_AVATAR';
export const COVER = 'RANK_DYNAMIC_ROOM_COVER';
export const BACKGROUND = 'RANK_CUSTOM_ROOM_BACKGROUND';
/**
 * The same two come with the room's level too, from the level the panel's Oda seviyeleri opens them at (owners, 1 Jan
 * 2027: hareketli kapak, kendi resmi ücretsiz arka plan; closed until they open them). A Rütbe's right and the level's
 * are one right here: whoever has either has it, and what it put up stays while either holds.
 */
const BY_LEVEL = { [COVER]: 'right:cover', [BACKGROUND]: 'right:ownbg' };
export async function levelGives(q, uid, key) {
  if (!BY_LEVEL[key]) return false;
  const r = await q.query('SELECT room_xp FROM users WHERE id = $1 AND deleted_at IS NULL', [uid]);
  return !!r.rowCount && roomOpens(BY_LEVEL[key], roomLevelOf(r.rows[0].room_xp));
}
/** The right as it stands for `uid`: the Rütbe engine's answer, or open by the room's level (`byLevel`). */
export async function mediaRight(q, uid, key) {
  const v = await privilegeOf(q, uid, key);
  return v.active || !(await levelGives(q, uid, key)) ? v : { ...v, status: 'available', available: true, active: true, quota: Math.max(1, v.quota ?? 0), byLevel: true };
}
/** How long what the right puts up may stay: for good by the room's level (looked at again by the sweep), else till the Rütbe's end. */
export const mediaEnd = async (q, uid, key) => ((await levelGives(q, uid, key)) ? 'infinity' : rankEnd(await membershipOf(q, uid)));
/** A Rütbe background's term is marked by its server-made ref (a client's ref can't hold ':'). */
export const RANK_REF = 'rank:';
const roomName = (id) => `oda-${id}`;

/** The animated photo's limits now (the matrix's params: seconds, kilobytes, pixels). */
export const avatarLimits = () => {
  const x = ruleFor(PRIVILEGE.get(AVATAR)).params ?? {};
  return { maxSeconds: x.maxSeconds ?? 5, maxKb: x.maxKb ?? 3072, maxPx: x.maxPx ?? 512 };
};

/** A dynamic room cover's limits: the matrix's params when staff gave it some, else the photo's (a square card). */
export const coverLimits = () => {
  const x = ruleFor(PRIVILEGE.get(COVER)).params ?? {};
  const a = avatarLimits();
  return { maxSeconds: x.maxSeconds ?? a.maxSeconds, maxKb: x.maxKb ?? a.maxKb, maxPx: x.maxPx ?? a.maxPx };
};

// --- How many rooms carry an assignment now (the engine's active_assignments quotas) -----------------------------
/** Open rooms of theirs showing an animated cover now. */
export const coverCount = async (q, uid) =>
  Number((await q.query('SELECT count(*) AS n FROM rooms WHERE owner = $1 AND cover_anim_url IS NOT NULL AND cover_anim_until > now() AND closed_at IS NULL', [uid])).rows[0].n);
/** Their Rütbe background running now (one at most: the decoration is the owner's, for their open room). */
export const backgroundCount = async (q, uid) =>
  Number(
    (await q.query("SELECT count(*) AS n FROM room_decor WHERE owner = $1 AND starts_with(custom_ref, 'rank:') AND custom_url IS NOT NULL AND custom_until > now()", [uid])).rows[0].n,
  );
/** The counts the engine reads (rank-privileges.mjs ASSIGNMENTS) and its "rights changed" hook. Not at load: the modules import each other, and the
 *  engine's map exists only once it has loaded, which is before any of this module's microtasks run. */
let registered = false;
const registerCounts = () => {
  if (registered) return;
  registered = true;
  registerAssignments(COVER, coverCount);
  registerAssignments(BACKGROUND, backgroundCount);
  onRankRightsChanged(recheckRankMedia);
};
queueMicrotask(registerCounts);

/**
 * The right checked for an assignment right (a room's cover, a Rütbe background): refused as the engine refuses it,
 * except that one already counted (`holding`: the same room's cover replaced) needs no free place in the quota.
 */
export async function assignmentAccess(q, uid, key, holding, owns) {
  const v = await mediaRight(q, uid, key);
  if (v.byLevel || (holding && v.available && v.status === 'quota_exhausted')) return v;
  return validatePrivilegeAccess(q, uid, key, { owns });
}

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

  const rooms = (await db.query('SELECT id FROM rooms WHERE owner = $1 AND cover_anim_url IS NOT NULL AND closed_at IS NULL ORDER BY cover_anim_at DESC NULLS LAST', [uid])).rows;
  if (rooms.length) {
    const cv = await mediaRight(db, uid, COVER);
    const end = await mediaEnd(db, uid, COVER);
    // The right holds (a full quota counts these very rooms): the newest within the quota show until the Rütbe ends.
    const keep = cv.available && cv.status !== 'off';
    for (const [i, r] of rooms.entries()) {
      const next = keep && i < (cv.quota ?? 0) ? end : null;
      const u = await db.query('UPDATE rooms SET cover_anim_until = $2 WHERE id = $1 AND cover_anim_until IS DISTINCT FROM $2 RETURNING 1', [r.id, next]);
      if (u.rowCount) announceRoom(roomName(r.id));
    }
  }

  // A Rütbe background: its term follows the Rütbe's end (never past the normal term from when it was set); the right
  // gone (ended, suspended, closed by staff) ends the term now, and its picture leaves with room-decor.mjs sweepDecor.
  if ((await db.query("SELECT 1 FROM room_decor WHERE owner = $1 AND starts_with(custom_ref, 'rank:') AND custom_until > now()", [uid])).rowCount) {
    const v = await mediaRight(db, uid, BACKGROUND);
    const end = await mediaEnd(db, uid, BACKGROUND);
    const keep = v.available && v.status !== 'off' && end;
    const r = keep
      ? await db.query(
          `UPDATE room_decor SET custom_until = least($2::timestamptz, custom_paid_at + make_interval(days => $3::int)), updated_at = now()
            WHERE owner = $1 AND starts_with(custom_ref, 'rank:') AND custom_until > now()
              AND custom_until IS DISTINCT FROM least($2::timestamptz, custom_paid_at + make_interval(days => $3::int)) RETURNING 1`,
          [uid, end, live().roomBgCustomDays],
        )
      : await db.query("UPDATE room_decor SET custom_until = now(), updated_at = now() WHERE owner = $1 AND starts_with(custom_ref, 'rank:') AND custom_until > now() RETURNING 1", [uid]);
    if (r.rowCount) for (const x of (await db.query('SELECT id FROM rooms WHERE owner = $1 AND closed_at IS NULL', [uid])).rows) announceRoom(roomName(x.id));
  }
}

/** Everyone who has one of them, looked at again (a renewal moves the end; staff may have changed the matrix). */
export async function sweepRankMedia() {
  const r = await db.query(
    `SELECT id FROM users WHERE avatar_anim_url IS NOT NULL
     UNION SELECT owner FROM rooms WHERE cover_anim_url IS NOT NULL AND closed_at IS NULL
     UNION SELECT owner FROM room_decor WHERE starts_with(custom_ref, 'rank:') AND custom_until > now()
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
export const rightView = (v) => ({ status: v.status, available: v.available, active: v.active, requiredRank: v.requiredRank, requiredRankName: v.requiredRankName, ...(v.byLevel && { byLevel: true }) });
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
