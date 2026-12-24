// Mesaj izni (owners, 24 Dec 2026: "telefon numarası yazabilsin, mesajlaşması ücretsiz olsun, Coins Bank'ta yaptığımız
// gibi"): one account writes private messages free and may share a phone number in them, typed or spoken, and others may
// ask it for one. Those two only: it is no role, so nothing of a Coins Bank's money tools opens, and an IBAN, a link, a
// room message and a photo without a mutual follow stay as for anyone. The streamer it writes to earns nothing from it.
//
//   GET  /api/admin/users/message-right?id=            → { on, since, by, note, holders: [{ id, name, publicNo, since }] }
//   POST /api/admin/users/message-right { user, on, reason } → { on }
//
// Panel › Kişi kartı › Hesap ve güvenlik, a Süper yönetici only (checked here too). Who gave it and why is in the
// person's log (sanction_audit_logs), like the other corrections there.
import { HttpError, auth, db, publicNoOf, readJson, tx, userId } from './core.mjs';
import { isPanelActor, panelDetail, superAdmin } from './panel.mjs';
import { audit } from './sanctions.mjs';

/** Whether the account may share its phone number in private messages and writes them free: `u` with role and message_right_at. */
export const mayShareNumber = (u) => !!u && (u.role === 'coins_bank' || !!u.message_right_at);

async function owner(req) {
  const u = await auth(req);
  if (!superAdmin(u)) throw Object.assign(new HttpError(403, 'Mesaj iznini yalnız Süper yönetici verir'), { extra: { code: 'super_admin_required' } });
  return u;
}

export const dmRightRoutes = {
  async 'GET /api/admin/users/message-right'(req, url) {
    await owner(req);
    const id = userId(url.searchParams.get('id'));
    const u = (await db.query('SELECT message_right_at FROM users WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0];
    if (!u || isPanelActor(id)) throw new HttpError(404, 'Kullanıcı bulunamadı');
    const [log, holders] = await Promise.all([
      db.query("SELECT detail FROM sanction_audit_logs WHERE target_user = $1 AND action = 'message_right_on' ORDER BY id DESC LIMIT 1", [id]),
      db.query('SELECT id, name, public_no, message_right_at FROM users WHERE message_right_at IS NOT NULL AND deleted_at IS NULL ORDER BY message_right_at DESC, id LIMIT 100'),
    ]);
    const d = u.message_right_at ? log.rows[0]?.detail : null;
    return {
      on: !!u.message_right_at,
      since: u.message_right_at,
      by: d?.panelUser?.name ?? null,
      note: d?.reason ?? null,
      holders: holders.rows.map((x) => ({ id: x.id, name: x.name, publicNo: publicNoOf(x), since: x.message_right_at })),
    };
  },

  async 'POST /api/admin/users/message-right'(req) {
    const me = await owner(req);
    const b = await readJson(req);
    const id = userId(b.user);
    if (typeof b.on !== 'boolean') throw new HttpError(400, 'Açık ya da kapalı seç');
    const reason = typeof b.reason === 'string' ? b.reason.trim().replace(/\s+/g, ' ') : '';
    if (reason.length < 5 || reason.length > 300) throw new HttpError(400, 'Gerekçe 5–300 karakter olmalı');
    await tx(async (c) => {
      const u = (await c.query('SELECT message_right_at FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
      if (!u || isPanelActor(id)) throw new HttpError(404, 'Kullanıcı bulunamadı');
      if (b.on === !!u.message_right_at) throw new HttpError(409, b.on ? 'Bu hesabın mesaj izni zaten açık' : 'Bu hesabın mesaj izni zaten kapalı');
      await c.query('UPDATE users SET message_right_at = CASE WHEN $2 THEN now() END WHERE id = $1', [id, b.on]);
      await audit(c, { actor: me.id, role: me.role, action: b.on ? 'message_right_on' : 'message_right_off', target: id, detail: { reason, ...panelDetail(me) } });
    });
    return { on: b.on };
  },
};
