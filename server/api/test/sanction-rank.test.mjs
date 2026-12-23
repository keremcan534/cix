// Yaptırımda rol sırası (owners, 17 Dec 2026; sanctions.mjs STAFF_RANK: Süper yönetici > Operasyon yöneticisi >
// Moderatör). Two rules read it:
//   - from Operasyon yöneticisi up a sanction starts at once, with no second person and without evidence too (owners,
//     23 Dec 2026); below it the heavy ones and those without evidence wait, and only Operasyon yöneticisi and up
//     approve or reject them.
//   - nobody lifts, shortens, approves or rejects, or decides the appeal of a sanction given from higher up; an equal
//     or higher one may. The staff views say so (higher) so the panel shuts the buttons.
//   POSTGRES_PASSWORD=… node --test test/sanction-rank.test.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { panelActorId } from '../panel.mjs';
import { startApi } from './harness.mjs';

const KEY = 'k'.repeat(64);
// A lifetime ban waits for a second person, even when the first may give it (as on the live server's rules).
const h = startApi({ PANEL_API_KEY: KEY, SANCTION_HEAVY_APPROVAL: '1' });
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const SUPER = { id: 31, email: 'super@panel.test', name: 'Süper', role: 'super_admin', perms: ['app.sanctions_full'] };
const OPS = { id: 32, email: 'ops@panel.test', name: 'Operasyon', role: 'operations_manager', perms: ['app.sanctions', 'app.sanctions_full'] };
const OPS2 = { id: 33, email: 'ops2@panel.test', name: 'Operasyon 2', role: 'operations_manager', perms: ['app.sanctions', 'app.sanctions_full'] };
const MOD = { id: 34, email: 'mod@panel.test', name: 'Moderatör', role: 'moderator', perms: ['app.sanctions', 'app.support'] };
async function panel(who, method, p, body) {
  const r = await fetch(h.base + p, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify(who)).toString('base64url') },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return [r.status, await r.json()];
}
const evidence = [{ kind: 'screenshot', content: 'https://ornek.test/kanit.png' }];
let reason;
const give = async (who, target, extra = {}) => {
  reason ??= (await panel(SUPER, 'GET', '/api/admin/sanctions/meta'))[1].reasons[0].code;
  const [st, j] = await panel(who, 'POST', '/api/admin/sanctions', { evidence, user: target.user.id, type: 'mute_global_voice', minutes: 1440, reason, description: 'Küfür', ...extra });
  assert.equal(st, 200, j.error);
  return j.sanctions[0];
};
const rowOf = async (id) => (await q('SELECT status, created_panel_role FROM user_sanctions WHERE id = $1', [id]))[0];
const viewOf = async (who, target, id) => (await panel(who, 'GET', `/api/admin/sanctions/user?id=${target.user.id}`))[1].sanctions.find((s) => s.id === id);

describe('yaptırımda rol sırası', () => {
  test('sıra tek yerde: Süper yönetici > Operasyon yöneticisi > Moderatör; eski panel satırı Operasyon sayılır', async () => {
    // sanctions.mjs reads the API's env when loaded: the test API's (as agency-chat.test.mjs).
    for (const k of ['PGHOST', 'PGPORT', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'LIVEKIT_KEYS']) if (h.env[k] !== undefined) process.env[k] = h.env[k];
    const { STAFF_RANK, givenRank } = await import('../sanctions.mjs');
    assert.ok(STAFF_RANK.super_admin > STAFF_RANK.operations_manager && STAFF_RANK.operations_manager > STAFF_RANK.moderator);
    const panelBy = panelActorId(5);
    assert.equal(givenRank({ created_by: panelBy, created_role: 'admin', created_panel_role: 'super_admin' }), STAFF_RANK.super_admin);
    assert.equal(givenRank({ created_by: panelBy, created_role: 'admin', created_panel_role: 'yeni_rol' }), STAFF_RANK.moderator, 'panelde açılan rol: Moderatör');
    assert.equal(givenRank({ created_by: panelBy, created_role: 'admin', created_panel_role: null }), STAFF_RANK.operations_manager);
    assert.equal(givenRank({ created_by: null, created_role: 'system' }), 0, 'otomatik sistem');
    assert.equal(givenRank({ created_by: 'x', created_role: 'room_owner' }, 'user'), 0, 'oda yetkilisi');
    assert.equal(givenRank({ created_by: 'x', created_role: 'admin' }, 'admin'), STAFF_RANK.super_admin, 'uygulamadaki yönetici');
  });

  test('Operasyon yöneticisi ve Süper yönetici ağır yaptırımı onaysız uygular; Moderatörünki onaya düşer', async () => {
    const target = await h.account('Ağır Ceza');
    const ban = { type: 'account_ban', minutes: null, description: 'Tekrarlayan dolandırıcılık' };
    const ops = await give(OPS, target, ban);
    assert.equal(ops.status, 'active', 'Operasyon: doğrudan');
    assert.equal((await rowOf(ops.id)).created_panel_role, 'operations_manager');
    const sup = await give(SUPER, await h.account('Ağır Ceza 2'), ban);
    assert.equal(sup.status, 'active', 'Süper: doğrudan');
    // Below Operasyon yöneticisi a heavy one still waits (a panel role with the full sanctions, made in the panel).
    const LOW = { id: 35, email: 'low@panel.test', name: 'Alt Rol', role: 'moderasyon_ekibi', perms: ['app.sanctions_full'] };
    const low = await give(LOW, await h.account('Ağır Ceza 3'), ban);
    assert.equal(low.status, 'pending');
    // The voice mute that stayed on "Onay bekliyor": an Operasyon yöneticisi's starts at once.
    const mute = await give(OPS, await h.account('Sesli Susturma'));
    assert.equal(mute.status, 'active');
  });

  // Owners, 23 Dec 2026: "operasyon yöneticisinde ban, yaptırım gibi yetkiler açık olsun, üst yönetici onayı istemesin".
  test('Operasyon yöneticisi kanıtsız da onaysız uygular: susturma, süreli ve ömür boyu ban, cihaz banı', async () => {
    const target = await h.account('Kanıtsız');
    const none = { evidence: undefined };
    for (const x of [{ type: 'mute_global_text', minutes: 60 }, { type: 'account_ban', minutes: 1440 }, { type: 'account_ban', minutes: null }]) {
      const s = await give(OPS, target, { ...none, ...x });
      assert.deepEqual([s.status, s.needsSuper, s.evidence.length], ['active', false, 0], x.type);
    }
    const owner = await h.signUp('Cihazlı');
    const [dev] = (await panel(OPS, 'GET', `/api/admin/sanctions/user?id=${owner.user.id}`))[1].devices;
    const d = await give(OPS, owner, { ...none, type: 'device_ban', minutes: null, deviceIds: [dev.id] });
    assert.equal(d.status, 'active', 'cihaz banı');
  });

  // "alt yetkiler operasyon yöneticisinden onay alsın".
  test('alt rolün kanıtsız ve ağır yaptırımını Operasyon yöneticisi onaylar ya da reddeder; alt rol hiçbirini', async () => {
    const LOW = { id: 37, email: 'low3@panel.test', name: 'Alt Rol 3', role: 'moderasyon_ekibi', perms: ['app.sanctions_full'] };
    const LOW2 = { ...LOW, id: 38, email: 'low4@panel.test', name: 'Alt Rol 4' };
    const plain = await give(MOD, await h.account('Mod Kanıtsız'), { evidence: undefined, type: 'mute_global_text', minutes: 60 });
    const ban = await give(LOW, await h.account('Alt Rol Banı'), { type: 'account_ban', minutes: null });
    assert.deepEqual([plain.status, plain.needsSuper, ban.status, ban.needsSuper], ['pending', true, 'pending', false]);
    // Whoever is below: neither their own nor each other's; their page says so (no 'sanction.approve').
    for (const who of [MOD, LOW, LOW2]) {
      assert.ok(!(await panel(who, 'GET', '/api/admin/sanctions/meta'))[1].perms.includes('sanction.approve'), who.name);
      for (const s of [plain, ban]) assert.equal((await panel(who, 'POST', '/api/admin/sanctions/approve', { id: s.id, approve: true, note: 'Onaylıyorum' }))[0], 403, who.name);
    }
    assert.ok((await panel(OPS, 'GET', '/api/admin/sanctions/meta'))[1].perms.includes('sanction.approve'));
    const [as, aj] = await panel(OPS, 'POST', '/api/admin/sanctions/approve', { id: plain.id, approve: true, note: 'Gördüm, doğru' });
    assert.equal(as, 200, aj.error);
    assert.equal(aj.sanction.status, 'active');
    const [rs, rj] = await panel(OPS, 'POST', '/api/admin/sanctions/approve', { id: ban.id, approve: false, note: 'Ömür boyu fazla' });
    assert.equal(rs, 200, rj.error);
    assert.equal(rj.sanction.status, 'rejected');
  });

  test('önceki kuraldan bekleyen Operasyon yaptırımını Operasyon yöneticisi kendisi başlatır', async () => {
    const s = await give(MOD, await h.account('Eski Bekleyen'), { evidence: undefined });
    await q("UPDATE user_sanctions SET created_panel_role = 'operations_manager', created_role = 'admin', created_by = $2 WHERE id = $1", [s.id, panelActorId(OPS.id)]);
    const [st, j] = await panel(OPS, 'POST', '/api/admin/sanctions/approve', { id: s.id, approve: true, note: 'Artık onay gerekmiyor' });
    assert.equal(st, 200, j.error);
    assert.equal(j.sanction.status, 'active');
  });

  // The app's own moderators: approving is a rank's, so it can't be handed out one by one either.
  test('onaylama yetkisi uygulama moderatörüne tek tek verilemez; eskiden verilmiş olanı da geçmez', async () => {
    const mod = await h.account('Uygulama Moderatörü 2', 'moderator');
    const [gs, gj] = await panel(SUPER, 'POST', '/api/admin/sanction-permissions', { user: mod.user.id, permission: 'sanction.approve', grant: true });
    assert.equal(gs, 400);
    assert.match(gj.error, /Operasyon yöneticisi/);
    assert.ok(!('sanction.approve' in (await panel(SUPER, 'GET', '/api/admin/sanctions/meta'))[1].allPerms));
    await q("INSERT INTO admin_permissions (user_id, permission, granted_by) VALUES ($1, 'sanction.approve', $1)", [mod.user.id]);
    const s = await give(MOD, await h.account('Bekleyen 2'), { evidence: undefined });
    assert.equal((await h.call('POST', '/api/admin/sanctions/approve', { id: s.id, approve: true, note: 'Onaylıyorum' }, mod.session))[0], 403);
    const [rs, rj] = await panel(SUPER, 'POST', '/api/admin/sanction-permissions', { user: mod.user.id, permission: 'sanction.approve', grant: false });
    assert.equal(rs, 200, rj.error);
  });

  // "kayıtları tutulsun, üst yönetim tarafından görüntülenebilsin": every staff member's sanction work in one list.
  test('Kayıtlar: kim ne verdi, onayladı, reddetti, kaldırdı; yalnız Süper yönetici görür', async () => {
    const target = await h.account('Kayıtlı Kişi');
    const no = (await q('SELECT public_no FROM users WHERE id = $1', [target.user.id]))[0].public_no;
    const mine = await give(OPS, target, { evidence: undefined, type: 'account_ban', minutes: 1440, description: 'Dolandırıcılık', note: 'Kanıt sonra gelecek' });
    const asked = await give(MOD, target, { evidence: undefined, type: 'mute_global_text', minutes: 60 });
    assert.equal((await panel(OPS, 'POST', '/api/admin/sanctions/approve', { id: asked.id, approve: false, note: 'Yeterli değil' }))[0], 200);
    assert.equal((await panel(OPS, 'POST', '/api/admin/sanctions/lift', { id: mine.id, reason: 'Yanlış kişi' }))[0], 200);
    const high = await give(SUPER, target);
    assert.equal((await panel(OPS, 'POST', '/api/admin/sanctions/lift', { id: high.id, reason: 'Deniyorum' }))[0], 403);
    for (const who of [OPS, MOD]) assert.equal((await panel(who, 'GET', '/api/admin/sanctions/log'))[0], 403, who.name);
    const [st, log] = await panel(SUPER, 'GET', '/api/admin/sanctions/log');
    assert.equal(st, 200, log.error);
    const rows = log.rows.filter((r) => r.user?.publicNo === String(no));
    assert.deepEqual(
      rows.map((r) => [r.action, r.result, r.actor.name, r.actor.role, r.sanction?.id, r.note]),
      [
        ['lift', 'denied', 'Operasyon', 'operations_manager', high.id, null],
        ['apply', 'ok', 'Süper', 'super_admin', high.id, 'Küfür'],
        ['lift', 'ok', 'Operasyon', 'operations_manager', mine.id, 'Yanlış kişi'],
        ['reject', 'ok', 'Operasyon', 'operations_manager', asked.id, 'Yeterli değil'],
        ['propose', 'ok', 'Moderatör', 'moderator', asked.id, 'Küfür'],
        ['apply', 'ok', 'Operasyon', 'operations_manager', mine.id, 'Dolandırıcılık · Kanıt sonra gelecek'],
      ],
    );
    const ban = rows.at(-1).sanction;
    assert.deepEqual([ban.type, ban.minutes, ban.evidence, ban.status], ['account_ban', 1440, 0, 'lifted'], 'kanıtsız verildiği görünür');
    // One person's work, and the older rows after the page's last.
    const ops = log.staff.find((x) => x.name === 'Operasyon');
    const only = (await panel(SUPER, 'GET', `/api/admin/sanctions/log?actor=${ops.id}`))[1].rows;
    assert.ok(only.length >= 4 && only.every((r) => r.actor.name === 'Operasyon'));
    const page = (await panel(SUPER, 'GET', '/api/admin/sanctions/log?limit=2'))[1];
    assert.equal(page.rows.length, 2);
    const next = (await panel(SUPER, 'GET', `/api/admin/sanctions/log?limit=2&before=${page.next}`))[1];
    assert.deepEqual([...page.rows, ...next.rows].map((r) => r.id), log.rows.slice(0, 4).map((r) => r.id));
    assert.ok(log.rows.every((r) => !/^(room_|sign_in|crew_)/.test(r.action)), 'yalnız yetkililerin yaptırım işleri');
    assert.equal((await panel(SUPER, 'GET', '/api/admin/sanctions/log?before=x'))[0], 400);
  });

  test('Operasyon yöneticisi Süper yöneticinin yaptırımını kaldıramaz; eşit ve üst rol kaldırır; panel satırı kilitli görür', async () => {
    const target = await h.account('Süperin Cezası');
    const s = await give(SUPER, target);
    assert.equal((await rowOf(s.id)).created_panel_role, 'super_admin');
    // The views: shut for the Operasyon yöneticisi, open for the Süper yönetici.
    assert.equal((await viewOf(OPS, target, s.id)).higher, true);
    assert.equal((await viewOf(SUPER, target, s.id)).higher, false);
    const [ls, lj] = await panel(OPS, 'POST', '/api/admin/sanctions/lift', { id: s.id, reason: 'Kaldırıyorum' });
    assert.equal(ls, 403);
    assert.equal(lj.error, 'Bu yaptırımı senden üst yetkili biri verdi; yalnızca o seviyede biri kaldırabilir');
    assert.equal((await rowOf(s.id)).status, 'active');
    const denied = await q("SELECT detail FROM sanction_audit_logs WHERE sanction_id = $1 AND action = 'lift' AND result = 'denied'", [s.id]);
    assert.equal(denied.length, 1, 'tek kayıt');
    assert.equal(denied[0].detail.why, 'issuer');
    // An Operasyon yöneticisi's: another Operasyon yöneticisi (equal) lifts it, and so does a Süper yönetici.
    const t2 = await h.account('Operasyonun Cezası');
    const o1 = await give(OPS, t2);
    assert.equal((await viewOf(OPS2, t2, o1.id)).higher, false);
    assert.equal((await panel(OPS2, 'POST', '/api/admin/sanctions/lift', { id: o1.id, reason: 'Eşit rol kaldırır' }))[0], 200);
    const o2 = await give(OPS, t2);
    assert.equal((await panel(SUPER, 'POST', '/api/admin/sanctions/lift', { id: o2.id, reason: 'Üst rol kaldırır' }))[0], 200);
    // A Moderatör can't lift an Operasyon yöneticisi's.
    const o3 = await give(OPS, t2);
    assert.equal((await viewOf(MOD, t2, o3.id)).higher, true);
    assert.equal((await panel(MOD, 'POST', '/api/admin/sanctions/lift', { id: o3.id, reason: 'Alt rol kaldıramaz' }))[0], 403);
  });

  test('bekleyen öneri: üst rolün önerisini alt rol onaylayamaz, reddedemez', async () => {
    const target = await h.account('Bekleyen');
    const LOW = { id: 36, email: 'low2@panel.test', name: 'Alt Rol 2', role: 'moderasyon_ekibi', perms: ['app.sanctions_full'] };
    const p = await give(LOW, target, { type: 'account_ban', minutes: null, description: 'Ömür boyu' });
    assert.equal(p.status, 'pending');
    // As if a Süper yönetici had proposed it (none waits today: theirs start at once).
    await q("UPDATE user_sanctions SET created_panel_role = 'super_admin' WHERE id = $1", [p.id]);
    for (const approve of [true, false]) {
      const [st, j] = await panel(OPS, 'POST', '/api/admin/sanctions/approve', { id: p.id, approve, note: 'Karar veriyorum' });
      assert.equal(st, 403);
      assert.match(j.error, /üst yetkili biri yaptı/);
    }
    assert.equal((await rowOf(p.id)).status, 'pending');
    assert.equal((await panel(OPS, 'GET', '/api/admin/sanctions/pending'))[1].sanctions.find((s) => s.id === p.id).higher, true);
    // An equal role decides it.
    const [ss, sj] = await panel(SUPER, 'POST', '/api/admin/sanctions/approve', { id: p.id, approve: false, note: 'Yeterli değil' });
    assert.equal(ss, 200, sj.error);
    assert.equal(sj.sanction.status, 'rejected');
  });

  test('itiraz: üst rolün yaptırımına alt rol karar veremez (Ek inceleme olur); Süper yönetici karar verir', async () => {
    const target = await h.account('İtiraz Eden');
    const s = await give(SUPER, target);
    const [as, aj] = await h.call('POST', '/api/sanctions/appeal', { sanction: s.id, text: 'Yanlış anlaşıldı, küfür etmedim, lütfen bakın.' }, target.session);
    assert.equal(as, 200, aj.error);
    const appeal = aj.appeal.id;
    const list = (await panel(OPS, 'GET', '/api/admin/appeals?status=open'))[1].appeals.find((a) => a.id === appeal);
    assert.equal(list.sanction.higher, true);
    assert.equal((await panel(OPS, 'GET', `/api/admin/appeals/detail?id=${appeal}`))[1].sanction.higher, true);
    for (const outcome of ['upheld', 'reduced', 'lifted']) {
      const [st, j] = await panel(OPS, 'POST', '/api/admin/appeals/decide', { id: appeal, outcome, note: 'Karar', minutes: 60 });
      assert.equal(st, 403, outcome);
      assert.match(j.error, /itirazına onun seviyesinde/);
    }
    assert.equal((await rowOf(s.id)).status, 'active');
    const [rs, rj] = await panel(OPS, 'POST', '/api/admin/appeals/decide', { id: appeal, outcome: 'needs_review', note: 'Süper yöneticiye' });
    assert.equal(rs, 200, rj.error);
    const [ds, dj] = await panel(SUPER, 'POST', '/api/admin/appeals/decide', { id: appeal, outcome: 'reduced', note: 'Bir saate indirdim', minutes: 60 });
    assert.equal(ds, 200, dj.error);
  });

  test('otomatik ve eski panel yaptırımları: sistemin cezasını Moderatör kaldırır; eski panel satırına rol, kendi isteğinden yazılır', async () => {
    // The system's: rank 0, as before.
    const target = await h.account('Otomatik');
    const sys = (
      await q(
        `INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, expires_at, is_permanent, status, created_by, created_role, source)
         VALUES ($1, 'mute_global_text', 'global', $2, 'Otomatik', now() + interval '1 hour', false, 'active', NULL, 'system', 'auto') RETURNING id`,
        [target.user.id, reason],
      )
    )[0];
    assert.equal((await panel(MOD, 'POST', '/api/admin/sanctions/lift', { id: Number(sys.id), reason: 'Yanlış pozitif' }))[0], 200);
    // One given through the panel before the role was kept: migration 294 reads it from that request's audit row.
    const t2 = await h.account('Eski Satır');
    const by = panelActorId(SUPER.id);
    const old = await give(SUPER, t2);
    await q('UPDATE user_sanctions SET created_panel_role = NULL WHERE id = $1', [old.id]);
    const sql = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations', '294_sanction_panel_role.sql'), 'utf8');
    await q(sql);
    assert.equal((await rowOf(old.id)).created_panel_role, 'super_admin', 'kendi panel.request satırından');
    assert.equal((await q('SELECT created_by FROM user_sanctions WHERE id = $1', [old.id]))[0].created_by, by);
    assert.equal((await panel(OPS, 'POST', '/api/admin/sanctions/lift', { id: old.id, reason: 'Eski satır' }))[0], 403);
  });
});
