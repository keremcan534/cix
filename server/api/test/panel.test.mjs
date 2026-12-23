// Finance Control acting on this API (panel.mjs): with PANEL_API_KEY, from this machine only (never a forwarded
// request), on the listed routes only, naming its user in every audit row; on this side each panel user is an
// account of their own (panelActorId), an admin that is no person and appears in no list, so two panel users are two
// people to the rules that need two (a proposed sanction's approver).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PANEL_ACTOR, PANEL_ROUTES, panelActorId } from '../panel.mjs';
import { startApi } from './harness.mjs';

const KEY = 'a'.repeat(64);
const h = startApi({
  PANEL_API_KEY: KEY,
  // A stand-in storage: upload addresses are signed without reaching it, and uploads aren't looked up (UPLOAD_VERIFY 0).
  S3_ENDPOINT: 'http://127.0.0.1:9',
  S3_BUCKET: 'media',
  S3_KEY: 'testkey',
  S3_SECRET: 'testsecret',
  S3_PUBLIC_URL: 'https://pub-test.r2.dev',
  // A lifetime ban waits for a second person, even when the first may give it.
  SANCTION_HEAVY_APPROVAL: '1',
});
const q = (s, p) => h.sql.query(s, p);
const WHO = { id: 7, email: 'ayse@panel.test', name: 'Ayşe Finans', role: 'operations_manager' };
const OTHER = { id: 8, email: 'mert@panel.test', name: 'Mert Moderasyon', role: 'moderation' };
/** The account WHO acts as on this side. */
const ME = panelActorId(WHO.id);
const user = (who = WHO) => Buffer.from(JSON.stringify(who)).toString('base64url');
/** [status, json] of a call the way the panel's server makes it (or with `headers` changed). */
async function panel(method, path, body, headers = {}, who = WHO) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': user(who), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return [r.status, await r.json()];
}
const lastPanelRows = async (n = 5) => (await q("SELECT detail FROM audit_events WHERE action = 'panel.request' ORDER BY id DESC LIMIT $1", [n])).rows.map((x) => x.detail);

describe('Finans paneli API’de', () => {
  test('anahtar, sunucunun içinden ve listedeki uçlarda; panel kullanıcısı zorunlu', async () => {
    const [ok, list] = await panel('GET', '/api/admin/gifts');
    assert.equal(ok, 200, list.error);
    assert.deepEqual(list.gifts, []);
    // A wrong key, a forwarded request (it came through Caddy), a route not on the list, no panel user.
    assert.equal((await panel('GET', '/api/admin/gifts', undefined, { 'x-panel-key': 'b'.repeat(64) }))[0], 401);
    const [fwd, fj] = await panel('GET', '/api/admin/gifts', undefined, { 'x-forwarded-for': '203.0.113.9' });
    assert.equal(fwd, 403);
    assert.match(fj.error, /sunucunun kendi içinden/);
    // A person's own routes are not the panel's: the list holds admin routes only.
    const [off, oj] = await panel('GET', '/api/ledger');
    assert.equal(off, 403);
    assert.match(oj.error, /finans panelinden yapılamaz/);
    assert.ok(!PANEL_ROUTES.has('GET /api/ledger'));
    assert.equal((await panel('GET', '/api/admin/gifts', undefined, { 'x-panel-user': 'bozuk' }))[0], 400);
    assert.equal((await panel('GET', '/api/admin/gifts', undefined, { 'x-panel-user': user({ id: 0, email: '' }) }))[0], 400);
    // Without the header the route is the app's own: a session is needed.
    assert.equal((await fetch(`${h.base}/api/admin/gifts`)).status, 401);
  });

  test('panelden hediye eklenir: panel kullanıcısının kendi hesabıyla, denetimde onun adıyla', async () => {
    const [st, up] = await panel('POST', '/api/media/upload-url', { kind: 'gifticon', contentType: 'image/png', size: 1000 });
    assert.equal(st, 200, up.error);
    assert.match(up.publicUrl, new RegExp(`/gifticon/${ME}/`));
    const [cs, created] = await panel('POST', '/api/admin/gifts', { name: 'Panel Yıldızı', price: 777, cat: 'hot', icon: up.publicUrl });
    assert.equal(cs, 200, created.error);
    const row = (await q('SELECT created_by, updated_by FROM custom_gifts WHERE id = $1', [created.gift.id])).rows[0];
    assert.deepEqual(row, { created_by: ME, updated_by: ME });
    const audit = (await q("SELECT actor, detail FROM audit_events WHERE action = 'gift.create' AND detail->>'gift' = $1", [created.gift.id])).rows[0];
    assert.equal(audit.actor, ME);
    assert.deepEqual(audit.detail.panelUser, WHO);
    // The account: an admin named for the panel user, kept out of lists like the shared Finance Control one.
    const acct = (await q('SELECT name, role, deleted_at IS NOT NULL AS hidden FROM users WHERE id = $1', [ME])).rows[0];
    assert.deepEqual(acct, { name: 'Finance Control · Ayşe Finans', role: 'admin', hidden: true });
    // Every panel change is also a 'panel.request' row, and so is a refusal; a plain read is not.
    // Since 4 Dec 2026 price 0 is a free gift; a negative price is still a refusal.
    const [bad] = await panel('POST', '/api/admin/gifts/update', { id: created.gift.id, price: -1 });
    assert.equal(bad, 400);
    const rows = await lastPanelRows(3);
    assert.deepEqual(rows[0], { method: 'POST', path: '/api/admin/gifts/update', status: 400, panelUser: WHO });
    assert.deepEqual(rows[1], { method: 'POST', path: '/api/admin/gifts', status: 200, panelUser: WHO });
    assert.deepEqual(rows[2], { method: 'POST', path: '/api/media/upload-url', status: 200, panelUser: WHO });
    await panel('GET', '/api/admin/gifts');
    assert.deepEqual((await lastPanelRows(1))[0], rows[0]);
  });

  test('finans uçları panelden: okumalar açık; Canlı ayar önizleme bir şey yazmaz, kayıt panel kullanıcısıyla', async () => {
    for (const p of [
      '/api/admin/withdrawals?status=pending',
      '/api/admin/agency/payouts',
      '/api/admin/agency/settings',
      '/api/admin/purchases',
      '/api/admin/live-settings',
      '/api/admin/live-settings/history',
      '/api/admin/alerts',
      '/api/admin/finance-sync',
    ]) {
      const [st, j] = await panel('GET', p);
      assert.equal(st, 200, `${p}: ${j.error}`);
    }
    const view = (await panel('GET', '/api/admin/live-settings'))[1];
    const before = (await q('SELECT count(*)::int AS n FROM live_settings')).rows[0].n;
    const [ds, dry] = await panel('POST', '/api/admin/live-settings', { changes: { exchange_usd_try: 50 }, reason: 'Panelden kur denemesi', baseV: view.v, dryRun: true });
    assert.equal(ds, 200, dry.error);
    assert.equal(dry.preview[0].key, 'exchange_usd_try');
    assert.equal((await q('SELECT count(*)::int AS n FROM live_settings')).rows[0].n, before, 'önizleme yazmaz');
    const [ss, saved] = await panel('POST', '/api/admin/live-settings', { changes: { exchange_usd_try: 50 }, reason: 'Panelden kur', baseV: view.v, confirm: true });
    assert.equal(ss, 200, saved.error);
    const row = (await q("SELECT set_by FROM live_settings WHERE key = 'exchange_usd_try' ORDER BY id DESC LIMIT 1")).rows[0];
    assert.equal(row.set_by, ME);
    assert.deepEqual((await lastPanelRows(1))[0], { method: 'POST', path: '/api/admin/live-settings', status: 200, panelUser: WHO });
    assert.equal((await fetch(`${h.base}/api/catalog`).then((r) => r.json())).exchange.usdTry, 50);
  });

  test('operasyon uçları panelden: duyuru, askıya alma ve kaldırma, destek', async () => {
    for (const p of [
      '/api/admin/users?q=Panel',
      '/api/admin/reports?status=open',
      '/api/admin/support?status=waiting',
      '/api/admin/team',
      '/api/admin/events?status=review',
      '/api/admin/events/categories',
      '/api/admin/events/report?days=30',
    ]) {
      const [st, j] = await panel('GET', p);
      assert.equal(st, 200, `${p}: ${j.error}`);
    }
    // A notice put up from the panel is the panel user's account's, and comes down again.
    const [ns, n] = await panel('POST', '/api/admin/team', { kind: 'update', title: 'Panelden duyuru', body: 'Bakım gece 03.00’te.' });
    assert.equal(ns, 200, n.error);
    assert.equal((await q('SELECT created_by FROM team_notices WHERE id = $1', [n.notice.id])).rows[0].created_by, ME);
    assert.equal((await panel('POST', '/api/admin/team/remove', { id: n.notice.id }))[0], 200);
    // A ban and lifting it: a sanction by the panel user's account; each a panel.request row.
    const someone = await h.account('Panel Denek');
    const [bs, b] = await panel('POST', '/api/admin/ban', { user: someone.user.id, days: 3 });
    assert.equal(bs, 200, b.error);
    assert.ok(b.bannedUntil);
    assert.equal((await lastPanelRows(1))[0].path, '/api/admin/ban');
    const [ls, l] = await panel('POST', '/api/admin/ban', { user: someone.user.id, days: null });
    assert.equal(ls, 200, l.error);
    assert.equal(l.bannedUntil, null);
    // A staff reply on a ticket that isn't there: the app's answer, and a row for the refusal.
    const [rs] = await panel('POST', '/api/admin/support/reply', { id: 999999, text: 'Merhaba' });
    assert.equal(rs, 404);
    assert.deepEqual((await lastPanelRows(1))[0], { method: 'POST', path: '/api/admin/support/reply', status: 404, panelUser: WHO });
  });

  test('uygulamanın bütün yönetim uçları panelde: yaptırımlar, itirazlar, ajans personeli, mağaza eşyaları, Jeton Noktası', async () => {
    const someone = await h.account('Okunan Kişi');
    for (const p of [
      '/api/admin/sanctions/meta',
      '/api/admin/sanctions/search?q=Okunan',
      `/api/admin/sanctions/user?id=${someone.user.id}`,
      '/api/admin/sanctions/pending',
      '/api/admin/appeals',
      `/api/admin/sanction-permissions?user=${someone.user.id}`,
      '/api/admin/agency/roles',
      '/api/admin/agency/staff',
      '/api/admin/agency/appeals',
      `/api/admin/economy/user?id=${someone.user.id}`,
      '/api/admin/economy/reviews',
    ]) {
      const [st, j] = await panel('GET', p);
      assert.equal(st, 200, `${p}: ${j.error}`);
    }
    // What an editor outside the app needs: the items a grant may give, the agency roles' permission names.
    const eco = (await panel('GET', `/api/admin/economy/user?id=${someone.user.id}`))[1];
    assert.ok(eco.grantable.some((x) => x.sku === 'fr-neon' && x.days === 7));
    assert.ok(eco.grantable.some((x) => x.sku.startsWith('pack-') && x.days === null));
    const roles = (await panel('GET', '/api/admin/agency/roles'))[1];
    assert.ok(Object.keys(roles.agencyPerms).length > 0 && Object.keys(roles.platformPerms).length > 0);
    // Jeton Noktası: an account turned into a bank from the panel, by the panel user's account.
    const [js, j] = await panel('POST', '/api/admin/jeton/bank', { user: someone.user.id, enabled: true });
    assert.equal(js, 200, j.error);
    assert.equal(j.role, 'coins_bank');
    const ev = (await q("SELECT actor FROM audit_events WHERE action LIKE 'jeton.bank.%' AND target = $1", [someone.user.id])).rows[0];
    assert.equal(ev.actor, ME);
  });

  test('paneldeki rol yaptırım yetkisini belirler: moderatör ömür boyu yasak veremez, onaylayamaz', async () => {
    const MOD = { id: 9, email: 'mod@panel.test', name: 'Mod Ece', role: 'moderator', perms: ['app.sanctions', 'app.support'] };
    const target = await h.account('Susturulacak');
    const meta = (await panel('GET', '/api/admin/sanctions/meta', undefined, {}, MOD))[1];
    assert.deepEqual(meta.perms.sort(), ['sanction.appeal', 'sanction.ban', 'sanction.device_ban', 'sanction.lift', 'sanction.mute', 'sanction.view']);
    const reason = meta.reasons[0].code;
    const [ms, m] = await panel('POST', '/api/admin/sanctions', { evidence: [{ kind: 'screenshot', content: 'https://ornek.test/ekran.png' }], user: target.user.id, type: 'mute_global_text', minutes: 60, reason, description: 'Hakaret' }, {}, MOD);
    assert.equal(ms, 200, m.error);
    // A lifetime ban: a moderator may only propose it; it waits for someone with the full permissions.
    const [bs, b] = await panel('POST', '/api/admin/sanctions', { evidence: [{ kind: 'screenshot', content: 'https://ornek.test/ekran.png' }], user: target.user.id, type: 'account_ban', minutes: null, reason, description: 'Ömür boyu' }, {}, MOD);
    assert.equal(bs, 200, b.error);
    const prop = (await q("SELECT id, status FROM user_sanctions WHERE user_id = $1 AND sanction_type = 'account_ban'", [target.user.id])).rows[0];
    assert.equal(prop.status, 'pending');
    const [ma, mj] = await panel('POST', '/api/admin/sanctions/approve', { id: Number(prop.id), approve: true, note: 'Onaylıyorum' }, {}, MOD);
    assert.equal(ma, 403);
    assert.match(mj.error, /yetkin yok/);
    // An Operasyon yöneticisi approves it.
    const FULL = { ...OTHER, role: 'operations_manager', perms: ['app.sanctions_full'] };
    const [fa, fj] = await panel('POST', '/api/admin/sanctions/approve', { id: Number(prop.id), approve: true, note: 'Kanıtlar yeterli' }, {}, FULL);
    assert.equal(fa, 200, fj.error);
    // No sanction permission in the panel role: nothing, not even the meta.
    const NONE = { id: 10, email: 'fin@panel.test', name: 'Finans', role: 'finance_manager', perms: ['app.withdrawals'] };
    assert.equal((await panel('GET', '/api/admin/sanctions/meta', undefined, {}, NONE))[0], 403);
  });

  // Audit authz#3: the panel's account is an admin here, but a panel Moderatör acts with an app moderator's rank.
  test('panel moderatörü uygulama moderatörünün seviyesinde: yöneticinin yasağını kaldıramaz, moderatöre yaptırım veremez', async () => {
    const MOD = { id: 14, email: 'mod3@panel.test', name: 'Mod Deniz', role: 'moderator', perms: ['app.sanctions', 'app.support'] };
    const FULL = { id: 15, email: 'full2@panel.test', name: 'Tam Yetkili 2', role: 'moderation', perms: ['app.sanctions_full'] };
    const evidence = [{ kind: 'screenshot', content: 'https://ornek.test/kanit.png' }];
    const admin = await h.account('Uygulama Yöneticisi', 'admin');
    const appMod = await h.account('Uygulama Moderatörü', 'moderator');
    const target = await h.account('Yasaklı Kişi');
    const reason = (await panel('GET', '/api/admin/sanctions/meta', undefined, {}, MOD))[1].reasons[0].code;
    // A 30-day account ban an admin gave in the app: a panel moderator can't lift it, as an app moderator can't.
    const [bs, bj] = await h.call('POST', '/api/admin/sanctions', { evidence, user: target.user.id, type: 'account_ban', minutes: 30 * 1440, reason, description: 'Dolandırıcılık' }, admin.session);
    assert.equal(bs, 200, bj.error);
    const banId = bj.sanctions[0].id;
    assert.equal(bj.sanctions[0].status, 'active');
    const [ls, lj] = await panel('POST', '/api/admin/sanctions/lift', { id: banId, reason: 'Kaldırıyorum' }, {}, MOD);
    assert.equal(ls, 403);
    assert.equal(lj.error, 'Bu yaptırımı senden üst yetkili biri verdi; yalnızca o seviyede biri kaldırabilir');
    assert.equal((await q('SELECT status FROM user_sanctions WHERE id = $1', [banId])).rows[0].status, 'active');
    // Nor sanction an app moderator.
    const [ms, mj] = await panel('POST', '/api/admin/sanctions', { evidence, user: appMod.user.id, type: 'mute_global_text', minutes: 60, reason, description: 'Hakaret' }, {}, MOD);
    assert.equal(ms, 403);
    assert.equal(mj.error, 'Kendi yetki seviyende veya üstündeki birine yaptırım uygulayamazsın');
    // What a panel moderator gives is a moderator's: an app moderator may lift it.
    const [gs, gj] = await panel('POST', '/api/admin/sanctions', { evidence, user: target.user.id, type: 'mute_global_voice', minutes: 60, reason, description: 'Küfür' }, {}, MOD);
    assert.equal(gs, 200, gj.error);
    assert.equal((await q('SELECT created_role FROM user_sanctions WHERE id = $1', [gj.sanctions[0].id])).rows[0].created_role, 'moderator');
    const [as, aj] = await h.call('POST', '/api/admin/sanctions/lift', { id: gj.sanctions[0].id, reason: 'Yanlışlıkla verildi' }, appMod.session);
    assert.equal(as, 200, aj.error);
    // An app admin is a Süper yönetici (STAFF_RANK): a panel role below it can't lift their ban either, even with the
    // full sanctions; a Süper yönetici can.
    const [fs, fj] = await panel('POST', '/api/admin/sanctions/lift', { id: banId, reason: 'İnceledim, kaldırıyorum' }, {}, FULL);
    assert.equal(fs, 403);
    assert.equal(fj.error, 'Bu yaptırımı senden üst yetkili biri verdi; yalnızca o seviyede biri kaldırabilir');
    const SUPER = { id: 17, email: 'super3@panel.test', name: 'Süper 3', role: 'super_admin', perms: ['app.sanctions_full'] };
    const [ss, sj] = await panel('POST', '/api/admin/sanctions/lift', { id: banId, reason: 'İnceledim, kaldırıyorum' }, {}, SUPER);
    assert.equal(ss, 200, sj.error);
    assert.equal(sj.sanction.status, 'lifted');
  });

  // Güncelleme 8, madde 9, with the owners' word of 23 Dec 2026: a sanction needs evidence; without it a role below
  // Operasyon yöneticisi only proposes, and an Operasyon yöneticisi or a Süper yönetici decides (sanction-rank.test.mjs).
  test('alt rolün kanıtsız yaptırımı onaya düşer; Süper yönetici kanıtsız da verir', async () => {
    const MOD = { id: 11, email: 'mod2@panel.test', name: 'Mod Can', role: 'moderator', perms: ['app.sanctions'] };
    const FULL = { id: 12, email: 'full@panel.test', name: 'Tam Yetkili', role: 'moderation', perms: ['app.sanctions_full'] };
    const SUPER = { id: 13, email: 'super@panel.test', name: 'Süper', role: 'super_admin', perms: ['app.sanctions_full'] };
    const target = await h.account('Kanıtsız Ceza');
    const reason = (await panel('GET', '/api/admin/sanctions/meta', undefined, {}, MOD))[1].reasons[0].code;
    const mute = { user: target.user.id, type: 'mute_global_text', minutes: 60, reason, description: 'Hakaret' };
    const [st, j] = await panel('POST', '/api/admin/sanctions', mute, {}, MOD);
    assert.equal(st, 200, j.error);
    assert.equal(j.sanctions[0].status, 'pending', 'kanıtsız: bekler');
    assert.equal(j.sanctions[0].needsSuper, true);
    const id = j.sanctions[0].id;
    const [fs, fj] = await panel('POST', '/api/admin/sanctions/approve', { id, approve: true, note: 'Onaylıyorum' }, {}, FULL);
    assert.equal(fs, 403);
    assert.match(fj.error, /yetkin yok/);
    const [ss, sj] = await panel('POST', '/api/admin/sanctions/approve', { id, approve: true, note: 'Gördüm, doğru' }, {}, SUPER);
    assert.equal(ss, 200, sj.error);
    assert.equal(sj.sanction.status, 'active');
    // With evidence: at once. A Süper yönetici: at once without it too.
    const [es, ej] = await panel('POST', '/api/admin/sanctions', { ...mute, evidence: [{ kind: 'screenshot', content: 'https://ornek.test/1.png' }] }, {}, MOD);
    assert.equal(es, 200, ej.error);
    assert.equal(ej.sanctions[0].status, 'active');
    assert.equal(ej.sanctions[0].evidence[0].kind, 'screenshot');
    const [ps, pj] = await panel('POST', '/api/admin/sanctions', mute, {}, SUPER);
    assert.equal(ps, 200, pj.error);
    assert.deepEqual([pj.sanctions[0].status, pj.sanctions[0].needsSuper], ['active', false]);
    // Waiting widens nothing: a moderator still can't give what their role doesn't allow, evidence or not.
    const [ls, lj] = await panel('POST', '/api/admin/sanctions', { user: target.user.id, type: 'account_ban', minutes: null, reason, description: 'Ömür boyu' }, {}, { ...MOD, perms: ['app.support'] });
    assert.equal(ls, 403, lj.error);
  });

  test('iki panel kullanıcısı iki kişidir: ömür boyu yasak önerisini öneren değil, Operasyon yöneticisi onaylar', async () => {
    // A panel role below Operasyon yöneticisi (one made in the panel) with the full sanctions: its lifetime ban waits.
    const LOW = { id: 16, email: 'tam3@panel.test', name: 'Tam Yetkili 3', role: 'moderation', perms: ['app.sanctions_full'] };
    const target = await h.account('Yasaklanacak');
    const meta = (await panel('GET', '/api/admin/sanctions/meta'))[1];
    const reason = meta.reasons[0].code;
    const [ps, proposed] = await panel('POST', '/api/admin/sanctions', { evidence: [{ kind: 'screenshot', content: 'https://ornek.test/ekran.png' }], user: target.user.id, type: 'account_ban', minutes: null, reason, description: 'Tekrarlayan dolandırıcılık' }, {}, LOW);
    assert.equal(ps, 200, proposed.error);
    const id = (await q("SELECT id, status, created_by FROM user_sanctions WHERE user_id = $1 AND sanction_type = 'account_ban'", [target.user.id])).rows[0];
    assert.deepEqual([id.status, id.created_by], ['pending', panelActorId(LOW.id)], 'ikinci kişiyi bekler');
    const [own, oj] = await panel('POST', '/api/admin/sanctions/approve', { id: Number(id.id), approve: true, note: 'Kendim onaylıyorum' }, {}, LOW);
    assert.equal(own, 403);
    assert.match(oj.error, /yetkin yok/);
    const [as, aj] = await panel('POST', '/api/admin/sanctions/approve', { id: Number(id.id), approve: true, note: 'Kanıtlar yeterli' }, {}, { ...OTHER, role: 'operations_manager' });
    assert.equal(as, 200, aj.error);
    const done = (await q('SELECT status, approved_by FROM user_sanctions WHERE id = $1', [id.id])).rows[0];
    assert.deepEqual(done, { status: 'active', approved_by: panelActorId(OTHER.id) });
    // Neither panel account is a person anywhere: not in the staff's own user search.
    const found = (await panel('GET', '/api/admin/users?q=Finance'))[1];
    assert.deepEqual(found.users ?? found.rows ?? [], []);
    assert.equal((await q('SELECT count(*)::int AS n FROM users WHERE id IN ($1, $2) AND deleted_at IS NULL', [ME, panelActorId(OTHER.id)])).rows[0].n, 0);
    assert.ok(PANEL_ACTOR !== ME);
  });

  test('Ajans merkezi panelden: okumalar ve simülasyon; ajans kurulur ve askıya alınır; personel rolleri ve işler', async () => {
    for (const p of [
      '/api/admin/agency/overview',
      '/api/admin/agency/tree',
      '/api/admin/agency/list?status=pending&pendingWith=center',
      '/api/admin/agency/performance',
      '/api/admin/agency/transfers?status=pending',
      '/api/admin/agency/audit',
      '/api/admin/agency/report',
    ]) {
      const [st, j] = await panel('GET', p);
      assert.equal(st, 200, `${p}: ${j.error}`);
    }
    const [ss, sim] = await panel('POST', '/api/admin/agency/simulate', { base: 100000 });
    assert.equal(ss, 200, sim.error);
    assert.equal(sim.base, 100000);
    // An agency the centre sets up from the panel: the panel user's account's, approved at once.
    const [cs, created] = await panel('POST', '/api/admin/agency/create', { name: 'Panel Ajansı', country: 'Türkiye' });
    assert.equal(cs, 200, created.error);
    assert.equal(created.agency.status, 'approved');
    assert.equal((await q('SELECT created_by FROM agencies WHERE id = $1', [created.agency.id])).rows[0].created_by, ME);
    const [st, s] = await panel('POST', '/api/admin/agency/status', { id: created.agency.id, status: 'suspended', reason: 'Panelden deneme askısı' });
    assert.equal(st, 200, s.error);
    const audit = (await q("SELECT actor_id FROM agency_audit WHERE action = 'agency.status' AND target_id = $1", [created.agency.id])).rows[0];
    assert.equal(audit.actor_id, ME);
    assert.deepEqual((await lastPanelRows(1))[0], { method: 'POST', path: '/api/admin/agency/status', status: 200, panelUser: WHO });
    // The centre's own staff roles and the background jobs are the panel's too now.
    assert.equal((await panel('GET', '/api/admin/agency/roles'))[0], 200);
    const [js, jobs] = await panel('POST', '/api/admin/agency/jobs/run', {});
    assert.equal(js, 200, jobs.error);
  });

  test('Finance Control hesabı bir kişi değil: listelerde görünmez, oturumu yok', async () => {
    const admin = await h.account('Yönetici', 'admin');
    const r = await fetch(`${h.base}/api/admin/users?q=Finance`, { headers: { authorization: `Bearer ${admin.session}` } });
    assert.equal((await r.json()).total, 0);
    const acct = (await q('SELECT name, role, deleted_at FROM users WHERE id = $1', [PANEL_ACTOR])).rows[0];
    assert.equal(acct.name, 'Finance Control');
    assert.equal(acct.role, 'admin');
    assert.ok(acct.deleted_at);
    assert.equal((await q('SELECT count(*)::int AS n FROM sessions WHERE user_id = $1', [PANEL_ACTOR])).rows[0].n, 0);
  });
});
