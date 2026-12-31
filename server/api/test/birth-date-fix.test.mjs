// Doğum tarihini düzelt (owners, 18 Dec 2026: streamers can't change their age, nor could the owners): the app still
// takes the birth date once (PATCH /api/me), the panel corrects it (admin.mjs POST /api/admin/users/birth-date) with
// the app's own checks, a reason, and the old and new date in the audit log; a staff account only from higher up,
// except by a Süper yönetici, who corrects anyone's, another Süper yönetici's and their own too (owner, 31 Dec 2026).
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

  test('yalnız yönetici; alt yetki kendi hesabını, seviyesini ve üstünü düzeltemez', async () => {
    const p = await h.signUp('Doğum Yetki');
    const mod = await h.account('Doğum Moderatör', 'moderator');
    const admin = await h.account('Doğum Yönetici İki', 'admin');
    const body = (id) => ({ id, birthDate: yearsAgo(26), reason: 'Kimlikte başka yıl' });
    await status(call('POST', FIX, body(p.user.id), p.session), 403, 'üye');
    await status(call('POST', FIX, body(p.user.id), mod.session), 403, 'uygulamadaki moderatör');
    // One of the panel user's own app accounts: someone else corrects it.
    await status(panel(FIX, body(p.user.id), { ...OPS, appUsers: [p.user.id] }), 409, 'kendi hesabı');
    // A moderator's account: an Operasyon yöneticisi is above, a Moderatör panel user is not.
    await status(panel(FIX, body(mod.user.id), { ...OPS, role: 'moderator' }), 403, 'moderatör moderatöre');
    await status(panel(FIX, body(mod.user.id), OPS), 200, 'operasyon moderatöre');
    // An app admin's account is a Süper yönetici's: nobody below one, theirs or not.
    await status(panel(FIX, body(admin.user.id), OPS), 403, 'operasyon yöneticiye');
    await status(panel(FIX, body(admin.user.id), { ...OPS, role: 'moderator' }), 403, 'moderatör yöneticiye');
    await status(panel(FIX, body(admin.user.id), { ...OPS, appUsers: [admin.user.id] }), 409, 'operasyonun kendi yönetici hesabı');
    // A panel role made in Panel kullanıcıları counts as a Moderatör; one sent without a role too.
    await status(panel(FIX, body(admin.user.id), { ...OPS, role: 'ozel_rol' }), 403, 'özel rol yöneticiye');
    await status(panel(FIX, body(admin.user.id), { ...OPS, role: undefined }), 403, 'rolsüz yöneticiye');
    const [row] = await q('SELECT birth_date FROM users WHERE id = $1', [admin.user.id]);
    assert.equal(row.birth_date, null, 'hiçbiri değiştirmedi');
  });

  test('Süper yönetici herkeste düzeltir: başka Süper yönetici ve kendi hesabı; öteki kurallar aynı', async () => {
    const mine = await h.account('Doğum Süper Kendi', 'admin');
    const other = await h.account('Doğum Süper Öteki', 'admin');
    const plain = await h.signUp('Doğum Süper Üye Hesabı');
    const me = { ...SUPER, appUsers: [mine.user.id, plain.user.id] };
    const body = (id, years = 26) => ({ id, birthDate: yearsAgo(years), reason: 'Kimlikte başka yıl' });
    await status(panel(FIX, body(other.user.id), me), 200, 'başka Süper yönetici');
    // The app account the panel knows as theirs, whatever its role, and the same account when the panel doesn't.
    await status(panel(FIX, body(mine.user.id), me), 200, 'kendi yönetici hesabı');
    await status(panel(FIX, body(plain.user.id), me), 200, 'kendi üye hesabı');
    await status(panel(FIX, body(mine.user.id, 27), SUPER), 200, 'panele bağlanmamış kendi hesabı');
    // The app's own Yönetim: an admin there is a Süper yönetici too.
    await status(call('POST', FIX, body(other.user.id, 28), mine.session), 200, 'uygulamada başka yönetici');
    const r = await status(call('POST', FIX, body(mine.user.id, 28), mine.session), 200, 'uygulamada kendisi');
    assert.equal(r.before, yearsAgo(27));
    // Age, reason and the audit log hold for them as for anyone.
    await status(panel(FIX, body(mine.user.id, 17), me), 403, '18 yaş altı');
    await status(panel(FIX, { ...body(mine.user.id, 30), reason: '' }, me), 400, 'gerekçesiz');
    await status(panel(FIX, body(mine.user.id, 28), me), 400, 'zaten bu');
    const logs = await q("SELECT detail FROM sanction_audit_logs WHERE action = 'birth_date_fix' AND target_user = $1", [mine.user.id]);
    assert.equal(logs.length, 3, 'her düzeltme kayıtta');
    assert.ok(logs.some((l) => l.detail.panelUser?.email === SUPER.email && l.detail.after === yearsAgo(26) && l.detail.reason === 'Kimlikte başka yıl'));
  });

  test('cinsiyet ve ad düzeltmenin yetki kuralı değişmedi', async () => {
    const mine = await h.account('Doğum Komşu Kendi', 'admin');
    const other = await h.account('Doğum Komşu Öteki', 'admin');
    const me = { ...SUPER, appUsers: [mine.user.id] };
    for (const [path, b] of [['/api/admin/users/gender', { gender: 'Erkek' }], ['/api/admin/users/name', { name: 'Yeni Ad' }]]) {
      await status(panel(path, { id: mine.user.id, reason: 'Yanlış girilmiş', ...b }, me), 409, `${path} kendisi`);
      await status(panel(path, { id: other.user.id, reason: 'Yanlış girilmiş', ...b }, me), 403, `${path} başka yönetici`);
    }
  });
});
