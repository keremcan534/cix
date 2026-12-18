// Doğum tarihini düzelt (owners, 18 Dec 2026: streamers can't change their age, nor could the owners): the app still
// takes the birth date once (PATCH /api/me), the panel corrects it (admin.mjs POST /api/admin/users/birth-date) with
// the app's own checks, a reason, and the old and new date in the audit log; a staff account only from higher up.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const KEY = 'k'.repeat(64);
// On UTC like the server's container: PATCH /api/me compares the date it reads back in UTC.
const h = startApi({ PANEL_API_KEY: KEY, TZ: 'UTC' });
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const status = async (p, code, what) => {
  const [st, j] = await p;
  assert.equal(st, code, `${what}: ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const OPS = { id: 51, email: 'ops@panel.test', name: 'Operasyon', role: 'operations_manager', perms: ['app.users'] };
const SUPER = { id: 52, email: 'super@panel.test', name: 'Süper', role: 'super_admin', perms: ['app.users'] };
const user = (who) => Buffer.from(JSON.stringify(who)).toString('base64url');
async function panel(path, body, who) {
  const r = await fetch(h.base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': user(who) }, body: JSON.stringify(body) });
  return [r.status, await r.json()];
}
/** A birth date `years` years and a few days ago, 'YYYY-MM-DD'. */
const yearsAgo = (years) => {
  const d = new Date(Date.now() - 10 * 86_400_000);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
};
const FIX = '/api/admin/users/birth-date';

describe('Doğum tarihini düzelt', () => {
  test('uygulamada kilit kalır; panel gerekçeyle düzeltir, kişi yeni yaşı görür, denetimde eski ve yeni tarih', async () => {
    const p = await h.signUp('Doğum Kişi');
    const first = yearsAgo(25);
    await status(call('PATCH', '/api/me', { birthDate: first }, p.session), 200, 'ilk giriş');
    // The app's one-time lock is unchanged.
    const locked = await status(call('PATCH', '/api/me', { birthDate: yearsAgo(30) }, p.session), 409, 'ikinci giriş');
    assert.match(locked.error, /bir kez girilir/);

    const fixed = yearsAgo(30);
    const r = await status(panel(FIX, { id: p.user.id, birthDate: fixed, reason: '  Kimlikte   başka yıl yazıyor ' }, OPS), 200, 'düzeltme');
    assert.deepEqual(r, { birthDate: fixed, age: 30, before: first });
    const me = await status(call('GET', '/api/me', null, p.session), 200, 'me');
    assert.equal(me.user.age, 30, 'kişinin uygulaması yeni yaşı okur');
    const [log] = await q("SELECT actor, actor_role, detail FROM sanction_audit_logs WHERE action = 'birth_date_fix' AND target_user = $1", [p.user.id]);
    assert.equal(log.detail.before, first);
    assert.equal(log.detail.after, fixed);
    assert.equal(log.detail.reason, 'Kimlikte başka yıl yazıyor');
    assert.equal(log.detail.panelUser.email, OPS.email, 'panel kullanıcısı kayıtta');
    // The card shows it too.
    const admin = await h.account('Doğum Yöneticisi', 'admin');
    const card = await status(call('GET', `/api/admin/users/card?id=${p.user.id}`, null, admin.session), 200, 'kart');
    assert.equal(card.user.birthDate, fixed);
    assert.equal(card.user.age, 30);
    // Still locked in the app after the fix: the new date stands, another one is refused.
    await status(call('PATCH', '/api/me', { birthDate: fixed }, p.session), 200, 'aynı tarih');
    await status(call('PATCH', '/api/me', { birthDate: first }, p.session), 409, 'yine kilitli');
  });

  test('aynı doğrulamalar ve gerekçe zorunlu', async () => {
    const p = await h.signUp('Doğum Kontrol');
    const ok = yearsAgo(22);
    await status(call('PATCH', '/api/me', { birthDate: ok }, p.session), 200, 'ilk giriş');
    const body = (b) => ({ id: p.user.id, birthDate: yearsAgo(28), reason: 'Yanlış girmiş', ...b });
    await status(panel(FIX, body({ birthDate: '12.03.1999' }), OPS), 400, 'biçim');
    await status(panel(FIX, body({ birthDate: '1999-02-30x' }), OPS), 400, 'bozuk');
    await status(panel(FIX, body({ birthDate: yearsAgo(17) }), OPS), 403, '18 yaş altı');
    await status(panel(FIX, body({ birthDate: yearsAgo(101) }), OPS), 400, '100 yaş üstü');
    await status(panel(FIX, body({ reason: '' }), OPS), 400, 'gerekçesiz');
    await status(panel(FIX, body({ reason: 'abc' }), OPS), 400, 'kısa gerekçe');
    await status(panel(FIX, body({ reason: 'x'.repeat(301) }), OPS), 400, 'uzun gerekçe');
    await status(panel(FIX, body({ birthDate: ok }), OPS), 400, 'zaten bu');
    await status(panel(FIX, body({ id: '00000000-0000-4000-8000-000000000000' }), OPS), 404, 'bilinmeyen');
    const [row] = await q("SELECT to_char(birth_date, 'YYYY-MM-DD') AS d FROM users WHERE id = $1", [p.user.id]);
    assert.equal(row.d, ok, 'hiçbiri değiştirmedi');
    assert.equal((await q("SELECT 1 FROM sanction_audit_logs WHERE action = 'birth_date_fix' AND target_user = $1", [p.user.id])).length, 0);
    // A person who never entered one gets it from the panel too.
    const none = await h.signUp('Doğum Boş');
    const r = await status(panel(FIX, { id: none.user.id, birthDate: ok, reason: 'Destekten istedi' }, OPS), 200, 'boştan');
    assert.equal(r.before, null);
  });

  test('yalnız yönetici; kendi hesabı yok; yetkili hesabı yalnız üstten', async () => {
    const p = await h.signUp('Doğum Yetki');
    const mod = await h.account('Doğum Moderatör', 'moderator');
    const admin = await h.account('Doğum Yönetici İki', 'admin');
    const body = (id) => ({ id, birthDate: yearsAgo(26), reason: 'Kimlikte başka yıl' });
    await status(call('POST', FIX, body(p.user.id), p.session), 403, 'üye');
    await status(call('POST', FIX, body(p.user.id), mod.session), 403, 'uygulamadaki moderatör');
    // One of the panel user's own app accounts: someone else corrects it.
    await status(panel(FIX, body(p.user.id), { ...OPS, appUsers: [p.user.id] }), 409, 'kendi hesabı');
    await status(call('POST', FIX, body(admin.user.id), admin.session), 409, 'uygulamada kendisi');
    // A moderator's account: an Operasyon yöneticisi is above, a Moderatör panel user is not.
    await status(panel(FIX, body(mod.user.id), { ...OPS, role: 'moderator' }), 403, 'moderatör moderatöre');
    await status(panel(FIX, body(mod.user.id), OPS), 200, 'operasyon moderatöre');
    // An app admin's: nobody here, not even the Süper yönetici.
    const other = await h.account('Doğum Yönetici Üç', 'admin');
    await status(panel(FIX, body(other.user.id), SUPER), 403, 'yönetici hesabı');
    await status(call('POST', FIX, body(other.user.id), admin.session), 403, 'yönetici yöneticiye');
  });
});
