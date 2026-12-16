// Staff taking an offensive profile photo or cover picture off (Kapak resmi, 261): the finance panel's Kullanıcılar
// page shows a person's two pictures and takes one off with a reason. The person then shows no photo (the app's
// placeholder) or, for the cover, their profile photo as before covers existed; they can put up a new one.
//   GET  /api/admin/photos?user=                             → { user, avatarUrl, coverUrl, animatedAvatarUrl }   (admin, panel)
//   POST /api/admin/photos/clear { user, which, reason? }    → { cleared }                      (admin, panel; audited)
// `which`: 'avatar', 'cover' or 'animated' (the Rütbe's hareketli profil fotoğrafı, rank-media.mjs: the still photo
// stays; it is taken off whether or not it shows now). Every call is an audit_events row 'photo.clear' with what came off (before) and that
// nothing shows now (after), even when there was nothing to take off. The file leaves the storage. A profile photo
// taken off drops the blue badge with it (core.mjs profileOf: the face was verified against that photo) and the rooms
// the person is in show the change at once (economy.mjs announceLook). An older app reads the same profile answers:
// no photo, or the profile photo where a cover was.
import { HttpError, auth, clientIp, db, readJson, tx, userId } from './core.mjs';
import { announceLook } from './economy.mjs';
import { removeFiles } from './media.mjs';
import { panelDetail } from './panel.mjs';

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}

/** The users column for each picture: a fixed list, so `which` never reaches SQL as text. */
const COLUMN = { avatar: 'avatar_url', cover: 'cover_url', animated: 'avatar_anim_url' };
/** What else goes with it: an animated photo's end and source. */
const ALSO = { animated: ', avatar_anim_until = NULL, avatar_anim_src = NULL' };

export const profilePhotoRoutes = {
  /** A person's profile photo and cover as staff see them (to look before taking one off). */
  async 'GET /api/admin/photos'(req, url) {
    await admin(req);
    const uid = userId(url.searchParams.get('user'), 'kişi');
    const u = (await db.query('SELECT id, name, avatar_url, cover_url, avatar_anim_url FROM users WHERE id = $1', [uid])).rows[0];
    if (!u) throw new HttpError(404, 'Kullanıcı bulunamadı');
    return { user: { id: u.id, name: u.name }, avatarUrl: u.avatar_url ?? null, coverUrl: u.cover_url ?? null, animatedAvatarUrl: u.avatar_anim_url ?? null };
  },

  /** Takes a person's profile photo or cover off; its file leaves the storage. */
  async 'POST /api/admin/photos/clear'(req) {
    const a = await admin(req);
    const b = await readJson(req, 2048);
    const uid = userId(b.user, 'kişi');
    if (!Object.hasOwn(COLUMN, b.which)) throw new HttpError(400, 'Hangi resim: profil fotoğrafı (avatar), kapak (cover) ya da hareketli fotoğraf (animated) seç');
    const col = COLUMN[b.which];
    const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 200) : null;
    const before = await tx(async (c) => {
      const cur = (await c.query(`SELECT ${col} AS url FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [uid])).rows[0];
      if (!cur) throw new HttpError(404, 'Kullanıcı bulunamadı');
      await c.query(`UPDATE users SET ${col} = NULL${ALSO[b.which] ?? ''} WHERE id = $1`, [uid]);
      await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [
        a.id,
        'photo.clear',
        uid,
        JSON.stringify({ user: uid, which: b.which, reason: reason || null, before: cur.url ? { url: cur.url } : null, after: null, ...panelDetail(a) }),
        clientIp(req),
      ]);
      return cur.url ?? null;
    });
    if (before) {
      removeFiles([before], uid);
      if (b.which !== 'cover') void announceLook(uid);
    }
    return { cleared: !!before };
  },
};
