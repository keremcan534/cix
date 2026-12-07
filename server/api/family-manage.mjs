// Aile, Faz 1's running of a family (docs/AILE_SISTEMI_PLAN.md): ranks, handing the family over, disbanding it, the
// invite link, the family's history and its cover. The family itself, joining and the chat are in families.mjs.
//
//   GET  /api/family/found-check                → { price, ok, conditions, categories }   (what founding needs and whether I have it)
//   POST /api/family/rank   { userId, rank }    → { members }        (ranks: below mine, within the rank's quota)
//   POST /api/family/transfer { userId }        → { transfer }       (the leader offers the family to a member)
//   POST /api/family/transfer/answer { accept } → { family }         (the one offered: accept leads it, decline ends it)
//   POST /api/family/transfer/cancel            → { ok }             (the leader takes the offer back)
//   POST /api/family/disband { name }           → { disbandAt }      (the leader, typing the family's name: closes after
//                                                                     family_disband_hours unless taken back)
//   POST /api/family/disband/cancel             → { ok }
//   POST /api/family/link   { renew? }          → { code, expiresAt } (link: the family's live code; renew ends the old one)
//   GET  /api/family/link?code=                 → { family, code, expiresAt }   (anyone signed in: what the code opens)
//   POST /api/family/link/join { code }         → { joined }         (the family's conditions, no request)
//   GET  /api/family/log?before=&scope=         → { entries, more }  (my family's history: social for members; manage
//                                                                     for those whose rank may read it)
//   GET  /api/family/history                    → { entries }        (my own memberships: joined, left, put out)
//   POST /api/family/cover  { url }             → { family }         (profile; null takes it off)
//
// Handing over: the new leader must accept within family_transfer_hours; the old leader takes the highest rank below
// that has room. Nobody becomes leader without saying yes (the spec: no automatic, unchecked handover).
import crypto from 'node:crypto';
import { HttpError, auth, db, limit, readJson, tx, userId } from './core.mjs';
import { notify } from './push.mjs';
import { live } from './live-settings.mjs';
import { keyOf, verifyUpload } from './media.mjs';
import {
  addMember,
  assertConditions,
  assertNotSuspended,
  assertRejoin,
  assertRoom,
  assertTakesMembers,
  familyView,
  foundConditions,
  iso,
  lockFamily,
  logFamily,
  managers,
  mayDo,
  memberIn,
  membersIds,
  membersOf,
  myMembership,
  rankHasRoom,
  rules,
  setRank,
} from './families.mjs';
import { roleOfRank } from './family-rules.mjs';
import { assistantSay, systemSay } from './family-assistant.mjs';

/** Link codes: 8 letters and digits without the ones people mix up (I, O, 0, 1). */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE = /^[A-HJ-NP-Z2-9]{8}$/;
const newCode = () => Array.from(crypto.randomBytes(8), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
const codeOf = (v) => {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (!CODE.test(s)) throw new HttpError(400, 'Davet kodu 8 harf ve rakamdan oluşur');
  return s;
};

/** My family's id, or 403. */
async function myFamily(uid) {
  const m = await myMembership(uid);
  if (!m) throw new HttpError(403, 'Bir ailede değilsin');
  return Number(m.family_id);
}

/** The highest rank below the leader that has room in family `id` (for the leader who hands the family over). */
async function stepDownRank(c, id, except) {
  for (const r of ['yardimci', 'yonetici', 'kidemli']) if (await rankHasRoom(c, id, r, except)) return r;
  return 'uye';
}

/** The leader of family `id` offers it to `who` (a member); one open offer a family. Used by the older apps' role route too. */
export async function offerTransfer(me, id, who) {
  if (who === me.id) throw new HttpError(400, 'Aile zaten senin');
  const out = await tx(async (c) => {
    const f = await lockFamily(c, id);
    assertNotSuspended(f);
    const mine = await memberIn(c, me.id, id);
    if (mine.rank !== 'reis') throw new HttpError(403, 'Aileyi yalnızca Aile Reisi devredebilir');
    const them = (await c.query('SELECT u.name FROM family_members fm JOIN users u ON u.id = fm.user_id WHERE fm.user_id = $1 AND fm.family_id = $2 AND u.deleted_at IS NULL', [who, id])).rows[0];
    if (!them) throw new HttpError(404, 'Bu kişi bu ailede değil');
    // An offer that ran out is closed before a new one opens.
    await c.query("UPDATE family_transfers SET outcome = 'expired', answered_at = now() WHERE family_id = $1 AND outcome IS NULL AND expires_at <= now()", [id]);
    const open = (await c.query('SELECT to_user FROM family_transfers WHERE family_id = $1 AND outcome IS NULL', [id])).rows[0];
    if (open && open.to_user !== who) throw new HttpError(409, 'Bekleyen bir devir teklifin var; önce onu geri al');
    let t = (await c.query('SELECT id, expires_at FROM family_transfers WHERE family_id = $1 AND outcome IS NULL', [id])).rows[0];
    if (!t) {
      t = (
        await c.query("INSERT INTO family_transfers (family_id, from_user, to_user, expires_at) VALUES ($1, $2, $3, now() + make_interval(hours => $4::int)) RETURNING id, expires_at", [
          id,
          me.id,
          who,
          live().familyTransferHours,
        ])
      ).rows[0];
      await logFamily(c, id, 'transfer_offered', { actor: me.id, target: who, scope: 'manage' });
    }
    return { id: String(t.id), expiresAt: iso(t.expires_at), name: them.name, family: f.name, fresh: !open };
  });
  if (out.fresh) notify([who], { title: out.family, body: `${me.name} seni Aile Reisi yapmak istiyor. Kabul edersen aile sana geçer.`, data: { type: 'family_transfer', family: String(id) } });
  return out;
}

export const familyManageRoutes = {
  /** What founding a family needs now and whether I have it (Aile kur's list). */
  async 'GET /api/family/found-check'(req) {
    const me = await auth(req);
    const conditions = await foundConditions(db, me);
    // The categories the panel keeps (Canlı ayarlar family_categories), for Aile kur and Aile ayarları.
    return { price: live().familyFoundPrice, ok: conditions.every((x) => x.ok), conditions, categories: rules().categories };
  },

  async 'POST /api/family/rank'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const who = userId(b.userId);
    const id = await myFamily(me.id);
    const changed = await tx(async (c) => {
      const f = await lockFamily(c, id);
      assertNotSuspended(f);
      return setRank(c, me, id, who, b.rank);
    });
    if (changed) {
      const name = rules().ranks.find((r) => r.id === b.rank)?.name ?? '';
      notify([who], { title: 'Aile', body: `Aile rütben değişti: ${name}`, data: { type: 'family_rank', family: String(id) } });
    }
    return { members: await membersOf(id) };
  },

  async 'POST /api/family/transfer'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const who = userId(b.userId);
    limit(`family-transfer:${me.id}`, 10, 'Çok hızlı, biraz bekle');
    const id = await myFamily(me.id);
    const t = await offerTransfer(me, id, who);
    return { transfer: { id: t.id, to: { id: who, name: t.name }, expiresAt: t.expiresAt } };
  },

  async 'POST /api/family/transfer/answer'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const offer = (await db.query('SELECT * FROM family_transfers WHERE to_user = $1 AND outcome IS NULL AND expires_at > now()', [me.id])).rows[0];
    if (!offer) throw new HttpError(404, 'Bu devir teklifi artık yok');
    const id = Number(offer.family_id);
    const out = await tx(async (c) => {
      const f = await lockFamily(c, id);
      const t = (await c.query('SELECT * FROM family_transfers WHERE id = $1 AND outcome IS NULL AND expires_at > now() FOR UPDATE', [offer.id])).rows[0];
      if (!t) throw new HttpError(404, 'Bu devir teklifi artık yok');
      if (b.accept !== true) {
        await c.query("UPDATE family_transfers SET outcome = 'declined', answered_at = now() WHERE id = $1", [t.id]);
        await logFamily(c, id, 'transfer_declined', { actor: me.id, target: t.from_user, scope: 'manage' });
        return { accepted: false, from: t.from_user, name: f.name };
      }
      assertNotSuspended(f);
      const lead = (await c.query("SELECT user_id FROM family_members WHERE family_id = $1 AND rank = 'reis'", [id])).rows[0];
      const mine = (await c.query('SELECT rank FROM family_members WHERE user_id = $1 AND family_id = $2', [me.id, id])).rows[0];
      if (!lead || lead.user_id !== t.from_user || !mine) {
        await c.query("UPDATE family_transfers SET outcome = 'cancelled', answered_at = now() WHERE id = $1", [t.id]);
        return { gone: true };
      }
      // The old leader steps down first (one leader a family, in the database too), to the highest rank with room.
      const down = await stepDownRank(c, id, me.id);
      await c.query('UPDATE family_members SET rank = $2, role = $3 WHERE user_id = $1', [t.from_user, down, roleOfRank(down)]);
      await c.query("UPDATE family_members SET rank = 'reis', role = 'owner' WHERE user_id = $1", [me.id]);
      await c.query('UPDATE families SET leader = $2, leader_issue = NULL, leader_issue_at = NULL WHERE id = $1', [id, me.id]);
      await c.query("UPDATE family_transfers SET outcome = 'accepted', answered_at = now() WHERE id = $1", [t.id]);
      await logFamily(c, id, 'leader', { actor: t.from_user, target: me.id, detail: { from: t.from_user, stepDown: down } });
      await assistantSay(c, id, 'leader', { ad: me.name });
      return { accepted: true, from: t.from_user, name: f.name };
    });
    if (out.gone) throw new HttpError(409, 'Bu teklif artık geçerli değil: aile ya da reis değişti');
    notify([out.from], { title: out.name, body: out.accepted ? `${me.name} reisliği kabul etti; ailenin yeni reisi o` : `${me.name} reislik teklifini kabul etmedi`, data: { type: 'family_transfer', family: String(id) } });
    return { family: out.accepted ? await familyView(id) : null };
  },

  async 'POST /api/family/transfer/cancel'(req) {
    const me = await auth(req);
    const id = await myFamily(me.id);
    const to = await tx(async (c) => {
      await lockFamily(c, id);
      if ((await memberIn(c, me.id, id)).rank !== 'reis') throw new HttpError(403, 'Bunu yalnızca Aile Reisi yapabilir');
      const r = await c.query("UPDATE family_transfers SET outcome = 'cancelled', answered_at = now() WHERE family_id = $1 AND outcome IS NULL RETURNING to_user", [id]);
      if (r.rowCount) await logFamily(c, id, 'transfer_cancelled', { actor: me.id, target: r.rows[0].to_user, scope: 'manage' });
      return r.rows[0]?.to_user ?? null;
    });
    if (!to) throw new HttpError(404, 'Bekleyen bir devir teklifi yok');
    return { ok: true };
  },

  /** The leader disbands the family: it closes after family_disband_hours unless they take it back. */
  async 'POST /api/family/disband'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const id = await myFamily(me.id);
    const out = await tx(async (c) => {
      const f = await lockFamily(c, id);
      if ((await memberIn(c, me.id, id)).rank !== 'reis') throw new HttpError(403, 'Aileyi yalnızca Aile Reisi dağıtabilir');
      if (f.disband_at) throw new HttpError(409, 'Aile zaten dağılıyor');
      const typed = typeof b.name === 'string' ? b.name.trim().toLocaleLowerCase('tr-TR') : '';
      if (typed !== f.name.toLocaleLowerCase('tr-TR')) throw new HttpError(400, 'Onaylamak için ailenin adını aynen yaz');
      const at = (await c.query('UPDATE families SET disband_at = now() + make_interval(hours => $2::int) WHERE id = $1 RETURNING disband_at', [id, live().familyDisbandHours])).rows[0].disband_at;
      await c.query('DELETE FROM family_requests WHERE family_id = $1', [id]);
      await c.query('UPDATE family_invite_links SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [id]);
      await logFamily(c, id, 'disband_started', { actor: me.id, detail: { at: iso(at) } });
      await systemSay(c, id, `⚠️ Aile Reisi aileyi dağıtmaya karar verdi. Aile ${new Date(at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}’de kapanacak; Reis bu süre içinde vazgeçebilir.`, 'disband');
      return { at, name: f.name };
    });
    const hours = live().familyDisbandHours;
    notify((await membersIds(id)).filter((u) => u !== me.id), { title: out.name, body: `Aile Reisi aileyi dağıtmaya karar verdi: aile ${hours} saat sonra kapanacak`, data: { type: 'family_disband', family: String(id) } });
    return { disbandAt: iso(out.at) };
  },

  async 'POST /api/family/disband/cancel'(req) {
    const me = await auth(req);
    const id = await myFamily(me.id);
    const name = await tx(async (c) => {
      const f = await lockFamily(c, id);
      if ((await memberIn(c, me.id, id)).rank !== 'reis') throw new HttpError(403, 'Bunu yalnızca Aile Reisi yapabilir');
      if (!f.disband_at) throw new HttpError(409, 'Aile dağılmıyor');
      await c.query('UPDATE families SET disband_at = NULL WHERE id = $1', [id]);
      await logFamily(c, id, 'disband_cancelled', { actor: me.id });
      await systemSay(c, id, '✅ Aile Reisi dağıtmaktan vazgeçti: aile devam ediyor.', 'disband');
      return f.name;
    });
    notify((await membersIds(id)).filter((u) => u !== me.id), { title: name, body: 'Aile Reisi dağıtmaktan vazgeçti: aile devam ediyor', data: { type: 'family_disband', family: String(id) } });
    return { ok: true };
  },

  /** The family's live invite link (code); renew ends the old one and makes another. */
  async 'POST /api/family/link'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    limit(`family-link:${me.id}`, 20, 'Çok hızlı, biraz bekle');
    const id = await myFamily(me.id);
    return tx(async (c) => {
      const f = await lockFamily(c, id);
      await memberIn(c, me.id, id, 'link');
      assertTakesMembers(f);
      const live_ = (await c.query('SELECT code, expires_at FROM family_invite_links WHERE family_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1', [id])).rows[0];
      if (live_ && b.renew !== true) return { code: live_.code, expiresAt: iso(live_.expires_at) };
      await c.query('UPDATE family_invite_links SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [id]);
      for (let i = 0; i < 5; i++) {
        const code = newCode();
        const r = await c.query(
          "INSERT INTO family_invite_links (code, family_id, created_by, expires_at) VALUES ($1, $2, $3, now() + make_interval(days => $4::int)) ON CONFLICT (code) DO NOTHING RETURNING expires_at",
          [code, id, me.id, live().familyLinkDays],
        );
        if (r.rowCount) {
          await logFamily(c, id, 'link', { actor: me.id, scope: 'manage' });
          return { code, expiresAt: iso(r.rows[0].expires_at) };
        }
      }
      throw new HttpError(503, 'Davet kodu oluşturulamadı, tekrar dene');
    });
  },

  /** What a code opens (Aileler shows the family with a join button). */
  async 'GET /api/family/link'(req, url) {
    await auth(req);
    const code = codeOf(url.searchParams.get('code'));
    const l = (await db.query('SELECT l.family_id, l.expires_at FROM family_invite_links l JOIN families f ON f.id = l.family_id AND f.closed_at IS NULL WHERE l.code = $1 AND l.revoked_at IS NULL AND l.expires_at > now()', [code])).rows[0];
    if (!l) throw new HttpError(404, 'Bu davet bağlantısı geçersiz ya da süresi dolmuş');
    return { family: await familyView(Number(l.family_id)), code, expiresAt: iso(l.expires_at) };
  },

  async 'POST /api/family/link/join'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const code = codeOf(b.code);
    limit(`family-join:${me.id}`, 10, 'Çok hızlı, biraz bekle');
    const l = (await db.query('SELECT family_id, created_by FROM family_invite_links WHERE code = $1 AND revoked_at IS NULL AND expires_at > now()', [code])).rows[0];
    if (!l) throw new HttpError(404, 'Bu davet bağlantısı geçersiz ya da süresi dolmuş');
    const id = Number(l.family_id);
    const name = await tx(async (c) => {
      const f = await lockFamily(c, id);
      if (await myMembership(me.id, c)) throw new HttpError(409, 'Zaten bir ailedesin');
      assertTakesMembers(f);
      // The link was ended while this waited for the lock.
      if (!(await c.query('SELECT 1 FROM family_invite_links WHERE code = $1 AND revoked_at IS NULL AND expires_at > now()', [code])).rowCount) throw new HttpError(404, 'Bu davet bağlantısı geçersiz ya da süresi dolmuş');
      await assertRejoin(c, me.id, id);
      await assertRoom(c, id);
      await assertConditions(c, me, f);
      await addMember(c, id, me.id, 'uye', { actor: l.created_by, via: 'link' });
      await c.query('UPDATE family_invite_links SET uses = uses + 1 WHERE code = $1', [code]);
      return f.name;
    });
    notify(await managers(id), { title: name, body: `${me.name} davet bağlantısıyla aileye katıldı`, data: { type: 'family_joined', family: String(id) } });
    return { joined: true };
  },

  /** My family's history, newest first: social for every member, the managers' part for those whose rank may read it. */
  async 'GET /api/family/log'(req, url) {
    const me = await auth(req);
    const m = await myMembership(me.id);
    if (!m) throw new HttpError(403, 'Bir ailede değilsin');
    const manage = url.searchParams.get('scope') === 'manage';
    if (manage && !mayDo(m.rank, 'log')) throw new HttpError(403, 'Yönetim kayıtlarını görmeye rütben yetmiyor');
    const before = Number(url.searchParams.get('before'));
    const r = await db.query(
      `SELECT l.id, l.kind, l.detail, l.created_at, l.actor, a.name AS actor_name, l.target, t.name AS target_name
         FROM family_log l LEFT JOIN users a ON a.id = l.actor LEFT JOIN users t ON t.id = l.target
        WHERE l.family_id = $1 AND l.scope = $2 AND ($3::bigint IS NULL OR l.id < $3) ORDER BY l.id DESC LIMIT 51`,
      [m.family_id, manage ? 'manage' : 'social', Number.isSafeInteger(before) && before > 0 ? before : null],
    );
    return { entries: r.rows.slice(0, 50).map(entryView), more: r.rowCount > 50 };
  },

  /** My own memberships across families, newest first (the spec's üyelik geçmişi). */
  async 'GET /api/family/history'(req) {
    const me = await auth(req);
    const r = await db.query(
      `SELECT l.id, l.kind, l.detail, l.created_at, l.family_id, f.name AS family_name, l.actor, a.name AS actor_name
         FROM family_log l JOIN families f ON f.id = l.family_id LEFT JOIN users a ON a.id = l.actor
        WHERE l.target = $1 AND l.scope = 'social' AND l.kind IN ('joined', 'left', 'removed', 'leader', 'rank') ORDER BY l.id DESC LIMIT 50`,
      [me.id],
    );
    return { entries: r.rows.map((x) => ({ ...entryView(x), family: { id: String(x.family_id), name: x.family_name } })) };
  },

  async 'POST /api/family/cover'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const id = await myFamily(me.id);
    let url = null;
    if (b.url !== null) {
      const key = typeof b.url === 'string' && b.url.length <= 500 ? keyOf(b.url, me.id) : null;
      if (!key || !key.startsWith('familycover/')) throw new HttpError(400, 'Geçersiz görsel');
      url = b.url;
    }
    limit(`family-cover:${me.id}`, 10, 'Çok sık değiştirdin, biraz bekle');
    if (url) await verifyUpload(url, 'familycover');
    await tx(async (c) => {
      const f = await lockFamily(c, id);
      assertNotSuspended(f);
      await memberIn(c, me.id, id, 'profile');
      await c.query('UPDATE families SET cover_url = $2 WHERE id = $1', [id, url]);
      await logFamily(c, id, 'profile', { actor: me.id, detail: { fields: ['cover'] }, scope: 'manage' });
    });
    return { family: await familyView(id) };
  },
};

function entryView(x) {
  // A reason (moderation) is never in the social history; the managers' entries keep it. A founding's ref (families.mjs)
  // is the founder's request id, for its retry only.
  const { reason, ref: _ref, ...rest } = x.detail ?? {};
  return {
    id: String(x.id),
    kind: x.kind,
    at: iso(x.created_at),
    actor: x.actor ? { id: x.actor, name: x.actor_name ?? '' } : null,
    target: x.target ? { id: x.target, name: x.target_name ?? '' } : null,
    detail: x.kind === 'kicked' ? { ...rest, reason } : rest,
  };
}

