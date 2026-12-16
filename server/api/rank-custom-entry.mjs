// Kişiselleştirilmiş giriş efekti (the owners' Rütbe şartnamesi; RANK_CUSTOM_ENTRY_EFFECT, Dük until the panel moves
// it; docs/RUTBE_MOTORU.md): the person picks one of the app's entrance templates, a colour and a short line ("Dük
// geldi, selamlar"); staff approve it in the panel before any room shows it. What rooms show is the approved one
// (`live_*`), carried in their look (economy.mjs looksOf → rank.customEntry) only while the right applies to them: a
// Rütbe that ends, is suspended or turned off hides it without deleting it, and it comes back with the Rütbe. A new
// request waits (`draft_*`, pending) while the approved one keeps showing; a refusal keeps its reason for the person.
// The line passes the contact filter. Staff take an approved one down with a reason.
//   GET  /api/ranks/me/custom-entry                       → { right, templates, colors, maxChars, entry }
//   POST /api/ranks/me/custom-entry  { template, color, line } → { entry }        (the right; waits for staff)
//   POST /api/ranks/me/custom-entry/remove                → { entry: null }       (never needs the right)
//   GET  /api/admin/ranks/custom-entries?status=pending|live → { entries }         (admin; panel)
//   POST /api/admin/ranks/custom-entries/review { userId, approve, reason? } → { entry }   (admin; audited)
//   POST /api/admin/ranks/custom-entries/remove { userId, reason } → { ok }       (admin; audited)
import { HttpError, allow, auth, clientIp, db, limit, publicText, readJson, text, tx, userId } from './core.mjs';
import { announceLook } from './economy.mjs';
import { panelDetail } from './panel.mjs';
import { CUSTOM_ENTRY_COLORS, CUSTOM_ENTRY_MAX, CUSTOM_ENTRY_TEMPLATES } from './rank-privilege-rules.mjs';
import { privilegeOf, validatePrivilegeAccess } from './rank-privileges.mjs';
import { systemNotice } from './system-notices.mjs';

const KEY = 'RANK_CUSTOM_ENTRY_EFFECT';
const TEMPLATE = new Map(CUSTOM_ENTRY_TEMPLATES.map((x) => [x.key, x]));
const COLOR = new Map(CUSTOM_ENTRY_COLORS.map((x) => [x.key, x]));
const iso = (t) => (t === null || t === undefined ? null : new Date(t).toISOString());

const rowOf = async (uid, q = db) => (await q.query('SELECT * FROM rank_custom_entries WHERE user_id = $1', [uid])).rows[0] ?? null;
const part = (template, color, line) => (template ? { template, color, colors: COLOR.get(color)?.colors ?? null, line } : null);
/** The person's own view: what rooms show now (approved) and the request waiting or turned down. */
function viewOf(r) {
  if (!r || (!r.live_template && !r.draft_template)) return null;
  return {
    live: r.live_template ? { ...part(r.live_template, r.live_color, r.live_line), at: iso(r.live_at) } : null,
    draft: r.draft_template ? { ...part(r.draft_template, r.draft_color, r.draft_line), status: r.draft_status, reason: r.draft_status === 'rejected' ? r.reason : null, at: iso(r.draft_at) } : null,
  };
}

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const audited = (c, a, action, target, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [a.id, action, target, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);

/** For an account's erasure (social.mjs eraseAccount), inside its transaction. */
export async function eraseCustomEntry(c, id) {
  await c.query('DELETE FROM rank_custom_entries WHERE user_id = $1', [id]);
}

export const rankCustomEntryRoutes = {
  async 'GET /api/ranks/me/custom-entry'(req) {
    const me = await auth(req);
    const [right, r] = await Promise.all([privilegeOf(db, me.id, KEY), rowOf(me.id)]);
    return {
      right: { status: right.status, active: right.active, available: right.available, requiredRank: right.requiredRank, requiredRankName: right.requiredRankName },
      templates: CUSTOM_ENTRY_TEMPLATES,
      colors: CUSTOM_ENTRY_COLORS,
      maxChars: CUSTOM_ENTRY_MAX,
      entry: viewOf(r),
    };
  },

  async 'POST /api/ranks/me/custom-entry'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    await validatePrivilegeAccess(db, me.id, KEY);
    if (!TEMPLATE.has(b.template)) throw new HttpError(400, 'Bir şablon seç');
    if (!COLOR.has(b.color)) throw new HttpError(400, 'Bir renk seç');
    if (!allow(`rank-custom-entry:${me.id}`, 5)) throw new HttpError(429, 'Çok sık gönderdin; biraz sonra tekrar dene');
    const line = await publicText(b.line, 2, CUSTOM_ENTRY_MAX, 'Giriş yazısı', me, 'rank.custom_entry', 'line');
    if (/\n/.test(line)) throw new HttpError(400, 'Giriş yazısı tek satır olmalı');
    await db.query(
      `INSERT INTO rank_custom_entries (user_id, draft_template, draft_color, draft_line, draft_status, draft_at) VALUES ($1, $2, $3, $4, 'pending', now())
       ON CONFLICT (user_id) DO UPDATE SET draft_template = $2, draft_color = $3, draft_line = $4, draft_status = 'pending', draft_at = now(), reason = NULL`,
      [me.id, b.template, b.color, line],
    );
    return { entry: viewOf(await rowOf(me.id)) };
  },

  async 'POST /api/ranks/me/custom-entry/remove'(req) {
    const me = await auth(req);
    const r = await db.query('DELETE FROM rank_custom_entries WHERE user_id = $1 RETURNING live_template', [me.id]);
    if (r.rows[0]?.live_template) void announceLook(me.id);
    return { entry: null };
  },

  /** The requests waiting for staff (oldest first), or the approved ones (newest first). */
  async 'GET /api/admin/ranks/custom-entries'(req, url) {
    await admin(req);
    const live = url.searchParams.get('status') === 'live';
    const r = await db.query(
      `SELECT c.*, u.name, u.public_no FROM rank_custom_entries c JOIN users u ON u.id = c.user_id
        WHERE ${live ? 'c.live_template IS NOT NULL' : "c.draft_status = 'pending'"}
        ORDER BY ${live ? 'c.live_at DESC' : 'c.draft_at'} LIMIT 200`,
    );
    return {
      entries: r.rows.map((x) => ({
        user: { id: x.user_id, name: x.name, publicNo: x.public_no === null ? null : String(x.public_no) },
        ...viewOf(x),
      })),
    };
  },

  /**
   * Approve or turn down the waiting request of `userId`. Approved: rooms show it from now on (in place of an earlier
   * approved one). Turned down: the reason (required) is the person's to read; an approved one keeps showing. Either
   * way the person gets a Similar Ekibi notice.
   */
  async 'POST /api/admin/ranks/custom-entries/review'(req) {
    const a = await admin(req);
    limit(`ranks-admin:${a.id}`, 60, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const uid = userId(b.userId);
    if (typeof b.approve !== 'boolean') throw new HttpError(400, 'Onay ya da ret seç');
    const reason = b.approve ? (b.reason ? text(b.reason, 1, 300, 'Not') : null) : text(b.reason, 3, 300, 'Gerekçe');
    const row = await tx(async (c) => {
      const r = (await c.query('SELECT * FROM rank_custom_entries WHERE user_id = $1 FOR UPDATE', [uid])).rows[0];
      if (!r || r.draft_status !== 'pending') throw new HttpError(409, 'Bu kişinin onay bekleyen giriş efekti yok');
      const before = part(r.draft_template, r.draft_color, r.draft_line);
      const out = b.approve
        ? await c.query(
            `UPDATE rank_custom_entries SET live_template = draft_template, live_color = draft_color, live_line = draft_line, live_at = now(),
                    draft_template = NULL, draft_color = NULL, draft_line = NULL, draft_status = NULL, draft_at = NULL, reason = NULL,
                    reviewed_by = $2, reviewed_at = now() WHERE user_id = $1 RETURNING *`,
            [uid, a.id],
          )
        : await c.query("UPDATE rank_custom_entries SET draft_status = 'rejected', reason = $3, reviewed_by = $2, reviewed_at = now() WHERE user_id = $1 RETURNING *", [uid, a.id, reason]);
      await audited(c, a, b.approve ? 'ranks.custom_entry_approve' : 'ranks.custom_entry_reject', uid, { before, reason }, req);
      return out.rows[0];
    });
    void systemNotice({
      target: uid,
      category: 'rank',
      title: b.approve ? 'Giriş efektin onaylandı' : 'Giriş efektin onaylanmadı',
      body: b.approve
        ? 'Kişiselleştirilmiş giriş efektin artık odalara girişinde görünüyor.'
        : `Kişiselleştirilmiş giriş efektin onaylanmadı: ${reason} Rütbe Ayrıcalıklarım'dan düzenleyip yeniden gönderebilirsin.`,
      ref: `rank-custom-entry:${uid}:${new Date(row.reviewed_at).getTime()}`,
    });
    if (b.approve) void announceLook(uid);
    return { entry: viewOf(row) };
  },

  /** Take an approved entrance down (moderation), with why; a waiting request stays for review. */
  async 'POST /api/admin/ranks/custom-entries/remove'(req) {
    const a = await admin(req);
    limit(`ranks-admin:${a.id}`, 60, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const uid = userId(b.userId);
    const reason = text(b.reason, 3, 300, 'Gerekçe');
    await tx(async (c) => {
      const r = (await c.query('SELECT * FROM rank_custom_entries WHERE user_id = $1 FOR UPDATE', [uid])).rows[0];
      if (!r?.live_template) throw new HttpError(404, 'Bu kişinin onaylı giriş efekti yok');
      await c.query('UPDATE rank_custom_entries SET live_template = NULL, live_color = NULL, live_line = NULL, live_at = NULL, reviewed_by = $2, reviewed_at = now() WHERE user_id = $1', [uid, a.id]);
      await audited(c, a, 'ranks.custom_entry_remove', uid, { before: part(r.live_template, r.live_color, r.live_line), reason }, req);
    });
    void systemNotice({
      target: uid,
      category: 'rank',
      title: 'Giriş efektin kaldırıldı',
      body: `Kişiselleştirilmiş giriş efektin ekip tarafından kaldırıldı: ${reason}`,
      ref: `rank-custom-entry-remove:${uid}:${Date.now()}`,
    });
    void announceLook(uid);
    return { ok: true };
  },
};
