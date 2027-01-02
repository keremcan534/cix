// Telefonla giriş tanımla (owners, 1 Jan 2027: someone reset their phone and could not get back into an account opened with
// Google): the panel's Süper yönetici names a number on Kişi kartı; whoever proves that number with an SMS code within
// 7 days signs in to the account, and the number stays one of its ways in (admin.mjs, auth.mjs, phone-login.mjs).
// Made-up people and numbers only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { rnd, startApi } from './harness.mjs';

const KEY = 'k'.repeat(64);
const REVIEW_PHONE = '+905000000009';
const h = startApi({ PANEL_API_KEY: KEY, SMS_PROVIDER: 'log', PHONE_SIGN_IN: '1', OTP_IP_PER_HOUR: '1000', OTP_REVIEW_PHONE: REVIEW_PHONE, OTP_REVIEW_CODE: '135791', AGENCY_JOBS: '0' });
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const GRANT = '/api/admin/users/phone-login';
const SUPER = { id: 72, email: 'super@panel.test', name: 'Süper', role: 'super_admin', perms: ['app.users'] };
const OPS = { id: 71, email: 'ops@panel.test', name: 'Operasyon', role: 'operations_manager', perms: ['app.users'] };
async function panel(method, path, body, who = SUPER) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify(who)).toString('base64url') },
    body: body ? JSON.stringify(body) : undefined,
  });
  return [r.status, await r.json()];
}
const status = async (p, code, what) => {
  const [st, j] = await p;
  assert.equal(st, code, `${what}: ${JSON.stringify(j).slice(0, 300)}`);
  return j;
};
const phoneNo = () => `+90532${String(crypto.randomInt(0, 1e7)).padStart(7, '0')}`;
const handset = () => ({ installId: rnd(24), hardwareId: rnd(8), platform: 'android', model: 'Deneme 5', os: '14', app: '1.2.13' });
let lastIp = 0;
const from = () => ({ 'x-forwarded-for': `10.8.${lastIp >> 8}.${lastIp++ & 255}` });

/** Signs in with an SMS code to `phone` from a phone never seen before: [status, answer]. */
async function sms(phone, deviceInfo = handset()) {
  const headers = from();
  const at = h.logs.length;
  const j = await status(call('POST', '/api/auth/otp/start', { phone }, null, headers), 200, 'kod iste');
  const code = (await h.waitLog(new RegExp(`^otp \\${phone} \\d{6}$`), at)).split(' ')[2];
  await q("UPDATE otp_codes SET sent_at = sent_at - interval '2 minutes' WHERE target = $1", [phone]);
  return call('POST', '/api/auth/otp/verify', { phone, code, challenge: j.challenge, deviceInfo }, null, headers);
}
/** An account opened with Google, no number: what the person who reset their phone has. */
async function googler(name) {
  const p = await h.signUp(name);
  const email = `kisi${rnd(4)}@gmail.com`;
  await q("INSERT INTO auth_identities (provider, subject, user_id, email) VALUES ('google', $1, $2, $3)", [rnd(10), p.user.id, email]);
  return { id: p.user.id, session: p.session, email };
}
const give = (id, phone, who, reason = 'Telefonuna format atmış, Google hesabına giremiyor') => panel('POST', GRANT, { id, phone, reason }, who);
const cardOf = async (id, who) => (await status(panel('GET', `/api/admin/users/card?id=${id}`, null, who), 200, 'kart')).user;
const phoneOf = async (id) => (await q('SELECT phone FROM users WHERE id = $1', [id]))[0].phone;

describe('Telefonla giriş tanımla', () => {
  test('tanımlanan numaraya gelen kodla Google hesabına girilir, yeni hesap açılmaz; sonra da hep girilir', async () => {
    const p = await googler('Format Kişi');
    const phone = phoneNo();
    const r = await status(give(p.id, phone.replace('+90', '0')), 200, 'tanımla');
    assert.equal(r.phone, phone, 'numara tek biçimde');
    assert.ok(new Date(r.until) > new Date(Date.now() + 6.9 * 86_400_000), '7 gün');
    assert.equal(await phoneOf(p.id), null, 'kod girilmeden numara hesaba yazılmaz');
    const before = (await q('SELECT count(*)::int AS n FROM users'))[0].n;
    const v = await status(sms(phone), 200, 'kodla giriş');
    assert.equal(v.user.id, p.id);
    assert.equal(v.isNew, false);
    assert.equal(v.needsPassword, true, 'şifre belirlemesi istenir');
    assert.equal((await q('SELECT count(*)::int AS n FROM users'))[0].n, before, 'yeni hesap yok');
    assert.equal(await phoneOf(p.id), phone);
    await status(call('GET', '/api/me', null, p.session), 401, 'eski telefonun oturumu kapanır');
    // The days of the grant are over: the number was proved, it stays a way in.
    await q("UPDATE phone_logins SET expires_at = now() - interval '1 day' WHERE user_id = $1", [p.id]);
    assert.equal((await status(sms(phone), 200, 'ikinci giriş')).user.id, p.id);
    const card = await cardOf(p.id, SUPER);
    assert.deepEqual(card.phoneLogin, { on: true, phone: null, until: null });
  });

  test('hesabın kendi doğrulanmış numarası da yalnız tanımlanınca giriş yolu olur', async () => {
    const p = await googler('Rozet Kişi');
    const phone = phoneNo();
    await q('UPDATE users SET phone = $2 WHERE id = $1', [p.id, phone]);
    assert.match((await status(sms(phone), 409, 'tanımsız')).error, /Google/);
    await status(give(p.id, phone), 200, 'tanımla');
    assert.equal((await status(sms(phone), 200, 'kodla giriş')).user.id, p.id);
  });

  test('süresi dolan ve değiştirilen numara hesaba sokmaz', async () => {
    const p = await googler('Süre Kişi');
    const [old, late] = [phoneNo(), phoneNo()];
    await status(give(p.id, old), 200, 'ilk numara');
    await status(give(p.id, late), 200, 'yeni numara eskisinin yerine');
    assert.notEqual((await status(sms(old), 200, 'eski numara')).user.id, p.id);
    await q("UPDATE phone_logins SET expires_at = now() - interval '1 minute' WHERE user_id = $1", [p.id]);
    assert.equal((await cardOf(p.id, SUPER)).phoneLogin.on, false);
    assert.equal((await cardOf(p.id, SUPER)).phoneLogin.phone, null, 'süresi dolan kartta beklemez');
    assert.notEqual((await status(sms(late), 200, 'süresi dolan')).user.id, p.id);
    assert.equal(await phoneOf(p.id), null);
  });

  test('yasaklı hesap bu yolla açılmaz', async () => {
    const p = await googler('Yasaklı Kişi');
    const phone = phoneNo();
    await status(give(p.id, phone), 200, 'tanımla');
    const admin = await h.account('Yasak Yöneticisi', 'admin');
    await status(call('POST', '/api/admin/ban', { user: p.id, days: 3 }, admin.session), 200, 'yasak');
    const [st, j] = await sms(phone);
    assert.equal(st, 403, JSON.stringify(j));
  });

  test('yalnız Süper yönetici tanımlar; başkasının, inceleme ve geçersiz numara, gerekçesiz istek geçmez', async () => {
    const p = await googler('Yetki Kişi');
    const other = await googler('Öbür Kişi');
    const [taken, waiting] = [phoneNo(), phoneNo()];
    await q('UPDATE users SET phone = $2 WHERE id = $1', [other.id, taken]);
    await status(give(p.id, phoneNo(), OPS), 403, 'Operasyon yöneticisi');
    const admin = await h.account('Uygulama Yöneticisi', 'admin');
    await status(call('POST', GRANT, { id: p.id, phone: phoneNo(), reason: 'panel dışından' }, admin.session), 403, 'panel dışı');
    assert.match((await status(give(p.id, taken), 409, 'başka hesabın')).error, /başka bir hesa/);
    await status(give(other.id, waiting), 200, 'öbürüne');
    await status(give(p.id, waiting), 409, 'başkasını bekleyen numara');
    await status(give(p.id, REVIEW_PHONE), 400, 'inceleme numarası');
    await status(give(p.id, '12'), 400, 'geçersiz');
    await status(give(p.id, '+4915112345678'), 400, 'kod gitmeyen ülke');
    await status(give(p.id, phoneNo(), SUPER, 'a'), 400, 'gerekçe');
    assert.equal((await q('SELECT 1 FROM phone_logins WHERE user_id = $1', [p.id])).length, 0);
  });

  test('kayıt ve bildirim: gerekçe denetimde, numaranın tamamı değil; kişi haberdar olur', async () => {
    const p = await googler('Kayıt Kişi');
    const phone = phoneNo();
    await status(give(p.id, phone), 200, 'tanımla');
    const [log] = await q("SELECT detail FROM sanction_audit_logs WHERE action = 'phone_login_grant' AND target_user = $1", [p.id]);
    assert.equal(log.detail.reason, 'Telefonuna format atmış, Google hesabına giremiyor');
    assert.equal(log.detail.panelUser.email, SUPER.email);
    assert.ok(!JSON.stringify(log.detail).includes(phone.slice(3)), 'numara kayıtta tam yazmaz');
    const notes = await q("SELECT body FROM team_notices WHERE target = $1 AND category = 'security'", [p.id]);
    assert.equal(notes.length, 1);
    assert.ok(notes[0].body.includes(phone.slice(-2)) && !notes[0].body.includes(phone.slice(3)));
  });

  test('kart: Süper yönetici adresi ve numarayı tam görür, öbürleri gizli', async () => {
    const p = await googler('Kart Kişi');
    const phone = phoneNo();
    await status(give(p.id, phone), 200, 'tanımla');
    const full = await cardOf(p.id, SUPER);
    assert.deepEqual(full.signIn, ['google']);
    assert.deepEqual(full.signInWays, [{ way: 'google', address: p.email }]);
    assert.equal(full.phoneLogin.phone, phone);
    const some = await cardOf(p.id, OPS);
    assert.ok(!JSON.stringify(some).includes(p.email) && !JSON.stringify(some).includes(phone));
    assert.match(some.signInWays[0].address, /^ki•••.@gmail\.com$/);
    assert.match(some.phoneLogin.phone, /•••\d{2}$/);
  });

  test('hesap silinince tanım da silinir', async () => {
    const p = await googler('Silinen Kişi');
    await status(give(p.id, phoneNo()), 200, 'tanımla');
    await status(panel('POST', '/api/admin/users/delete', { id: p.id }), 200, 'sil');
    assert.equal((await q('SELECT 1 FROM phone_logins WHERE user_id = $1', [p.id])).length, 0);
  });
});
