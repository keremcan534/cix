// Ekip cihazı (crew.mjs, auth.mjs refuseSecondAccount): on a phone a Süper yönetici marked, five live accounts may be
// opened instead of one. Nobody else marks one, the phone can't claim it, a reinstall keeps it, and bans, the emulator
// check and Tek cihaz run on it as on any phone. Taking the mark back leaves the accounts and only stops new ones.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const KEY = 'k'.repeat(64);
const h = startApi({
  PANEL_API_KEY: KEY,
  MAIL_PROVIDERS: 'log',
  EMAIL_MX_CHECK: '0',
  ONE_ACCOUNT_PER_DEVICE: '1',
  OTP_IP_PER_HOUR: '1000',
  EMAIL_IP_PER_HOUR: '1000',
  EMAIL_GLOBAL_PER_HOUR: '1000',
});
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const got = async (p, code, what = '') => {
  const [st, j] = await p;
  assert.equal(st, code, `${what}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
};
const SUPER = { id: 71, email: 'super@panel.test', name: 'Süper Kişi', role: 'super_admin', perms: ['app.users'] };
const OPS = { id: 72, email: 'ops@panel.test', name: 'Operasyon', role: 'operations_manager', perms: ['app.users'] };
async function panel(method, path, body, who = SUPER) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify(who)).toString('base64url') },
    body: body ? JSON.stringify(body) : undefined,
  });
  return [r.status, await r.json()];
}

/** A phone as the app describes it; the same `hardwareId` with a new installId is the app installed again. */
const phone = (hardwareId = rnd(8), more = {}) => ({ installId: rnd(20), hardwareId, platform: 'android', model: 'Pixel 9', os: 'Android 15', app: '1.0.0', ...more });
const address = () => `ekip.${rnd(6)}@example.com`;
/** Signs in by an e-mail code: [status, json]. */
async function signIn(email, deviceInfo) {
  const from = h.logs.length;
  const j = await got(call('POST', '/api/auth/email/start', { email }), 200, 'kod');
  const code = (await h.waitLog(new RegExp(`^otp-email ${email.replaceAll('.', '\\.')} \\d{6}$`), from)).split(' ')[2];
  return call('POST', '/api/auth/email/verify', { email, code, challenge: j.challenge, device: 'Pixel 9', deviceInfo });
}
const opens = async (hw, what) => got(signIn(address(), phone(hw)), 200, what);
const card = (id, who) => panel('GET', `/api/admin/crew/user?id=${id}`, null, who);
const mark = (user, device, on, who, reason = 'Yayıncı ekranı denemesi') => panel('POST', '/api/admin/crew/device', { user, device, on, reason }, who);
const DEVICE = '/api/admin/crew/device';
/** The team's phones and test accounts in one list (panel › Ekip ve test). */
const list = (who) => panel('GET', '/api/admin/crew', null, who);

describe('Ekip cihazı', () => {
  const hw = rnd(8);
  let first, device;

  test('işaretsiz telefonda kural herkes gibi: ikinci hesap açılmaz; telefonun kendi iddiası bir şey açmaz', async () => {
    first = await opens(hw, 'ilk hesap');
    const no = await got(signIn(address(), phone(hw)), 409, 'ikinci hesap');
    assert.deepEqual([no.code, no.method], ['device_has_account', 'email']);
    // Whatever the phone says about itself.
    await got(signIn(address(), phone(hw, { crew: true, ekipCihazi: true, role: 'admin' })), 409, 'iddia');
    const c = await got(card(first.user.id), 200, 'kart');
    assert.equal(c.devices.length, 1);
    assert.deepEqual([c.devices[0].platform, c.devices[0].model, c.devices[0].accounts, c.devices[0].crew, c.devices[0].banned], ['android', 'Pixel 9', 1, null, false]);
    assert.equal(c.max, 5);
    assert.equal(c.account, null);
    assert.deepEqual(c.may, { ok: false, why: ['Hesap bir Ekip cihazında açılmamış: önce telefonu Ekip cihazı yap, hesabı o telefonda aç.'] });
    device = c.devices[0].id;
  });

  test('yalnız Süper yönetici: başka panel rolü ve üye 403; gerekçe zorunlu; başkasının telefonu 404', async () => {
    assert.equal((await got(card(first.user.id, OPS), 403, 'kart')).code, 'super_admin_required');
    assert.equal((await got(list(OPS), 403, 'liste')).code, 'super_admin_required');
    await got(call('GET', '/api/admin/crew', null, first.session), 403, 'üyeye liste');
    assert.deepEqual(await got(list(), 200, 'boş liste'), { devices: [], accounts: [], max: 5 });
    assert.equal((await got(mark(first.user.id, device, true, OPS), 403, 'işaret')).code, 'super_admin_required');
    assert.equal((await got(call('POST', DEVICE, { user: first.user.id, device, on: true, reason: 'Deneme için' }, first.session), 403, 'üye')).code, 'super_admin_required');
    const mod = await h.account('Moderatör', 'moderator');
    await got(call('POST', DEVICE, { user: first.user.id, device, on: true, reason: 'Deneme için' }, mod.session), 403, 'moderatör');
    assert.match((await got(mark(first.user.id, device, true, SUPER, '  '), 400, 'gerekçesiz')).error, /Gerekçe/);
    const other = await h.account('Başkası');
    await got(mark(other.user.id, device, true), 404, 'başkasının telefonu');
    await got(mark(first.user.id, 999_999, true), 404, 'olmayan telefon');
    assert.equal((await q('SELECT 1 FROM crew_devices')).length, 0);
    await got(signIn(address(), phone(hw)), 409, 'kural sürüyor');
  });

  test('işaretlenince o telefonda 5 hesap açılır; uygulama silinip yeniden kurulsa da işaret kalır; 6. hesap açılmaz', async () => {
    assert.deepEqual(await got(mark(first.user.id, device, true), 200, 'işaret'), { on: true });
    assert.match((await got(mark(first.user.id, device, true), 409, 'ikinci kez')).error, /zaten Ekip cihazı/);
    const c = await got(card(first.user.id), 200, 'kart');
    assert.equal(c.devices[0].crew.by, 'Süper Kişi');
    assert.equal(c.devices[0].crew.note, 'Yayıncı ekranı denemesi');
    assert.ok(c.devices[0].crew.since);
    // phone(hw) makes a new installId every time: each of these is the app installed again on the same phone.
    const ids = [first.user.id];
    for (let i = 2; i <= 5; i++) ids.push((await opens(hw, `${i}. hesap`)).user.id);
    assert.equal(new Set(ids).size, 5);
    const no = await got(signIn(address(), phone(hw)), 409, '6. hesap');
    assert.equal(no.error, 'Bu Ekip cihazında zaten 5 hesap var. Yeni hesap açmak için önce birini sil.');
    // The app writes its own sentence only when it knows how the account there signs in: here it shows ours.
    assert.deepEqual([no.code, no.method, no.maskedId], ['device_has_account', undefined, undefined]);
    assert.equal((await got(card(first.user.id), 200, 'kart')).devices[0].accounts, 5);
    assert.equal((await q('SELECT 1 FROM device_registry')).length, 1, 'hepsi aynı telefon kaydı');
    // The list: the phone once, with everyone on it, whichever of them it was marked from.
    const l = await got(list(), 200, 'liste');
    assert.equal(l.devices.length, 1);
    const d = l.devices[0];
    assert.deepEqual([d.id, d.platform, d.model, d.os, d.banned, d.crew.by, d.crew.note], [device, 'android', 'Pixel 9', 'Android 15', false, 'Süper Kişi', 'Yayıncı ekranı denemesi']);
    assert.ok(d.crew.since && d.lastSeenAt);
    assert.equal(d.accounts, 5);
    assert.deepEqual(d.people.map((p) => p.id).sort(), [...ids].sort());
    assert.ok(d.people.every((p) => p.name && /^\d+$/.test(p.publicNo) && p.lastSeenAt));
  });

  test('biri silinince yeri açılır; aynı anda iki kayıt birden 5i aşamaz', async () => {
    const [one] = await q("SELECT a.user_id, i.subject FROM device_accounts a JOIN users u ON u.id = a.user_id JOIN auth_identities i ON i.user_id = u.id WHERE a.device_id = $1 AND a.user_id <> $2 AND u.deleted_at IS NULL LIMIT 1", [device, first.user.id]);
    const s = await got(signIn(one.subject, phone(hw)), 200, 'eski hesaba giriş');
    assert.equal(s.user.id, one.user_id);
    await got(call('DELETE', '/api/me', null, s.session), 200, 'hesabı sil');
    const both = await Promise.all([signIn(address(), phone(hw)), signIn(address(), phone(hw))]);
    assert.deepEqual(both.map(([st]) => st).sort(), [200, 409]);
    const [d] = (await got(list(), 200, 'liste')).devices;
    assert.equal(d.people.length, 5);
    assert.ok(!d.people.some((p) => p.id === one.user_id), 'silinen hesap listede yok');
    assert.equal((await got(card(first.user.id), 200, 'kart')).devices[0].accounts, 5);
  });

  test('başka telefonda kural değişmedi; fabrika ayarına dönen telefon yeni telefondur, yeniden işaretlenir', async () => {
    const hw2 = rnd(8);
    await opens(hw2, 'başka telefon');
    await got(signIn(address(), phone(hw2)), 409, 'başka telefonda ikinci');
    // A factory reset gives the phone a new id: a new record, without the mark.
    const reset = rnd(8);
    await opens(reset, 'sıfırlanan telefon');
    await got(signIn(address(), phone(reset)), 409, 'sıfırlanan telefonda ikinci');
    assert.equal((await q('SELECT 1 FROM crew_devices WHERE ended_at IS NULL')).length, 1);
  });

  test('emülatör engeli ve Tek cihaz Ekip cihazında da çalışır', async () => {
    const no = await got(signIn(address(), phone(hw, { emu: ['files', 'x86'] })), 403, 'emülatör');
    assert.equal(no.code, 'emulator_blocked');
    // Tek cihaz: a sign-in on another phone ends the session here.
    const mail = address();
    const [gone] = await q('SELECT a.user_id FROM device_accounts a JOIN users u ON u.id = a.user_id WHERE a.device_id = $1 AND a.user_id <> $2 AND u.deleted_at IS NULL LIMIT 1', [device, first.user.id]);
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.user_id]);
    const here = await got(signIn(mail, phone(hw)), 200, 'burada');
    await got(call('GET', '/api/me', null, here.session), 200, 'oturum');
    await got(signIn(mail, phone()), 200, 'başka telefonda');
    await got(call('GET', '/api/me', null, here.session), 401, 'ilk oturum bitti');
  });

  test('yasaklı telefon Ekip cihazı olsa da hesap açtırmaz; yasaklı telefon işaretlenmez', async () => {
    const hw3 = rnd(8);
    const a = await opens(hw3, 'yasaklanacak');
    const d = (await got(card(a.user.id), 200, 'kart')).devices[0].id;
    await got(mark(a.user.id, d, true), 200, 'işaret');
    const boss = await h.account('Yasaklayan', 'admin');
    await got(call('POST', '/api/admin/sanctions', { user: a.user.id, type: 'device_ban', minutes: 1440, deviceIds: [d], reason: 'spam', description: 'Deneme yasağı' }, boss.session), 200, 'cihaz yasağı');
    const [st, j] = await signIn(address(), phone(hw3));
    assert.equal(st, 403, JSON.stringify(j).slice(0, 200));
    const c = await got(card(a.user.id), 200, 'kart');
    assert.equal(c.devices[0].banned, true);
    await got(mark(a.user.id, d, false), 200, 'kaldır');
    assert.match((await got(mark(a.user.id, d, true), 409, 'yasaklıya işaret')).error, /yasaklı/);
  });

  test('işaret kalkınca açılmış hesaplar durur ve girer, yalnız yenisi açılmaz; kayıtlarda kim, ne zaman, hangi telefon', async () => {
    const before = await q('SELECT u.id FROM device_accounts a JOIN users u ON u.id = a.user_id WHERE a.device_id = $1 AND u.deleted_at IS NULL', [device]);
    assert.ok(before.length >= 2);
    assert.deepEqual(await got(mark(first.user.id, device, false, SUPER, 'Deneme bitti'), 200, 'kaldır'), { on: false });
    await got(mark(first.user.id, device, false, SUPER, 'Deneme bitti'), 409, 'ikinci kez');
    assert.ok(!(await got(list(), 200, 'liste')).devices.some((d) => d.id === device), 'işareti kalkan telefon listeden çıkar');
    const after = await q('SELECT u.id FROM device_accounts a JOIN users u ON u.id = a.user_id WHERE a.device_id = $1 AND u.deleted_at IS NULL', [device]);
    assert.equal(after.length, before.length, 'hiçbir hesap silinmedi');
    for (const { subject } of await q("SELECT i.subject FROM auth_identities i JOIN device_accounts a ON a.user_id = i.user_id JOIN users u ON u.id = i.user_id WHERE a.device_id = $1 AND u.deleted_at IS NULL AND i.provider = 'email'", [device]))
      await got(signIn(subject, phone(hw)), 200, 'eski hesap girer');
    const no = await got(signIn(address(), phone(hw)), 409, 'yeni hesap');
    assert.equal(no.method, 'email', 'herkese söylenen cümle');
    const log = await q("SELECT action, detail, device_id, target_user FROM sanction_audit_logs WHERE action LIKE 'crew_device%' AND device_id = $1 ORDER BY id", [device]);
    assert.deepEqual(log.map((l) => [l.action, l.detail.reason, l.detail.panelUser.email, l.target_user]), [
      ['crew_device_on', 'Yayıncı ekranı denemesi', SUPER.email, first.user.id],
      ['crew_device_off', 'Deneme bitti', SUPER.email, first.user.id],
    ]);
    const [row] = await q('SELECT * FROM crew_devices WHERE device_id = $1', [device]);
    assert.ok(row.given_at && row.ended_at && row.given_by && row.ended_by);
  });
});
