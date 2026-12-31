// Cinsiyeti ve adı değiştir (owners, 21 Dec 2026: an account opened as Kadın by mistake; a nonsense or offensive name):
// the app takes the gender once (PATCH /api/me), the panel corrects it (admin.mjs POST /api/admin/users/gender) with a
// reason, audited, refused while the account is an agency streamer or has a withdrawal waiting; GET tells the panel
// what a change does. The name: POST /api/admin/users/name, the same way. Staff correct neither their own account nor one of
// their rank or above; the panel's Süper yönetici corrects anyone's, their own too (owner, 31 Dec 2026).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { startApi } from './harness.mjs';

const KEY = 'k'.repeat(64);
const h = startApi({ PANEL_API_KEY: KEY, TZ: 'UTC' });
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const rnd = (n) => crypto.randomBytes(n).toString('hex');
const status = async (p, code, what) => {
  const [st, j] = await p;
  assert.equal(st, code, `${what}: ${JSON.stringify(j).slice(0, 300)}`);
  return j;
};
const OPS = { id: 61, email: 'ops@panel.test', name: 'Operasyon', role: 'operations_manager', perms: ['app.users'] };
const SUPER = { id: 62, email: 'super@panel.test', name: 'Süper', role: 'super_admin', perms: ['app.users'] };
const user = (who) => Buffer.from(JSON.stringify(who)).toString('base64url');
async function panel(method, path, body, who) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': user(who) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return [r.status, await r.json()];
}
const GENDER = '/api/admin/users/gender';
const NAME = '/api/admin/users/name';
const woman = async (name) => {
  const p = await h.signUp(name);
  await status(call('PATCH', '/api/me', { gender: 'Kadın' }, p.session), 200, 'kadın seçti');
  return p;
};
const genderOf = async (id) => (await q('SELECT gender FROM users WHERE id = $1', [id]))[0].gender;
const logs = async (action, id) => q('SELECT actor_role, detail FROM sanction_audit_logs WHERE action = $1 AND target_user = $2', [action, id]);

describe('Cinsiyeti değiştir', () => {
  test('uygulamada kilit kalır; panel gerekçeyle Erkek yapar, denetimde eski ve yeni, kişi yeni cinsiyeti görür', async () => {
    const p = await woman('Cinsiyet Kişi');
    const locked = await status(call('PATCH', '/api/me', { gender: 'Erkek' }, p.session), 409, 'uygulamada ikinci seçim');
    assert.match(locked.error, /bir kez seçilir/);
    await h.credit(p.user.id, 1500, { currency: 'diamond' });
    await q("INSERT INTO auto_templates (user_id, no, body) VALUES ($1, 1, 'Merhaba')", [p.user.id]);

    const look = await status(panel('GET', `${GENDER}?id=${p.user.id}`, null, OPS), 200, 'önizleme');
    assert.equal(look.gender, 'Kadın');
    assert.equal(look.to, 'Erkek');
    assert.deepEqual(look.blocks, []);
    assert.ok(look.notes.some((n) => /elması kalır/.test(n)), 'elmas uyarısı');
    assert.ok(look.notes.some((n) => /otomatik mesaj şablonu/.test(n)), 'şablon uyarısı');

    const r = await status(panel('POST', GENDER, { id: p.user.id, gender: 'Erkek', reason: '  Yanlışlıkla   kadın seçmiş ' }, OPS), 200, 'değiştir');
    assert.deepEqual(r, { gender: 'Erkek', before: 'Kadın' });
    assert.equal(await genderOf(p.user.id), 'Erkek');
    const [log] = await logs('gender_fix', p.user.id);
    assert.equal(log.detail.before, 'Kadın');
    assert.equal(log.detail.after, 'Erkek');
    assert.equal(log.detail.reason, 'Yanlışlıkla kadın seçmiş');
    assert.equal(log.detail.panelUser.email, OPS.email);
    assert.ok(log.detail.notes.length > 0, 'uyarılar kayıtta');
    const me = await status(call('GET', '/api/me', null, p.session), 200, 'me');
    assert.equal(me.user.gender, 'Erkek');
    // Diamonds and templates are untouched.
    assert.equal(Number((await q('SELECT diamonds FROM users WHERE id = $1', [p.user.id]))[0].diamonds), 1500);
    assert.equal((await q('SELECT 1 FROM auto_templates WHERE user_id = $1', [p.user.id])).length, 1);
    // And back: Kadın, the other way.
    const back = await status(panel('GET', `${GENDER}?id=${p.user.id}`, null, OPS), 200, 'geri önizleme');
    assert.equal(back.to, 'Kadın');
    await status(panel('POST', GENDER, { id: p.user.id, gender: 'Kadın', reason: 'Yanlış değiştirildi' }, OPS), 200, 'geri');
    assert.equal(await genderOf(p.user.id), 'Kadın');
  });

  test('ajans yayıncısı ve bekleyen para çekme engeller; gerekçe, aynı cinsiyet, silinmiş hesap reddedilir', async () => {
    const p = await woman('Cinsiyet Yayıncı');
    const [ag] = await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, 'Kıyı Ajans', 1, 'approved') RETURNING id", [`G${rnd(3).toUpperCase()}`]);
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [p.user.id, ag.id]);
    const body = (b) => ({ id: p.user.id, gender: 'Erkek', reason: 'Yanlış seçmiş', ...b });
    const look = await status(panel('GET', `${GENDER}?id=${p.user.id}`, null, OPS), 200, 'önizleme');
    assert.match(look.blocks.join(' '), /Kıyı Ajans/);
    const no = await status(panel('POST', GENDER, body(), OPS), 409, 'ajans yayıncısı');
    assert.match(no.error, /ajans yayıncısı olamaz/);
    await q('UPDATE agency_streamers SET ended_at = now() WHERE streamer_id = $1', [p.user.id]);
    await q("INSERT INTO withdrawals (user_id, diamonds, usd, method, holder, account, ref) VALUES ($1, 1000, 1, 'other', 'Ada Yılmaz', 'hesap 12345', $2)", [p.user.id, rnd(6)]);
    const wait = await status(panel('POST', GENDER, body(), OPS), 409, 'bekleyen para çekme');
    assert.match(wait.error, /para çekme/);
    // Gone again (no diamonds were taken for it, so the money checks would flag a decided one).
    await q('DELETE FROM withdrawals WHERE user_id = $1', [p.user.id]);

    await status(panel('POST', GENDER, body({ gender: 'Belirsiz' }), OPS), 400, 'geçersiz cinsiyet');
    await status(panel('POST', GENDER, body({ reason: '' }), OPS), 400, 'gerekçesiz');
    await status(panel('POST', GENDER, body({ reason: 'abc' }), OPS), 400, 'kısa gerekçe');
    await status(panel('POST', GENDER, body({ gender: 'Kadın' }), OPS), 400, 'zaten Kadın');
    await status(panel('POST', GENDER, body({ id: '00000000-0000-4000-8000-000000000000' }), OPS), 404, 'bilinmeyen');
    assert.equal(await genderOf(p.user.id), 'Kadın', 'hiçbiri değiştirmedi');
    assert.equal((await logs('gender_fix', p.user.id)).length, 0);
    await status(panel('POST', GENDER, body(), OPS), 200, 'engeller kalktı');

    const gone = await woman('Cinsiyet Silinen');
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.user.id]);
    await status(panel('POST', GENDER, { id: gone.user.id, gender: 'Erkek', reason: 'Yanlış seçmiş' }, OPS), 404, 'silinmiş hesap');
    await status(panel('GET', `${GENDER}?id=${gone.user.id}`, null, OPS), 404, 'silinmiş önizleme');
  });

  test('yalnız yönetici; alt yetki kendi hesabını, seviyesini ve üstünü değiştiremez', async () => {
    const p = await woman('Cinsiyet Yetki');
    const mod = await h.account('Cinsiyet Moderatör', 'moderator');
    const admin = await h.account('Cinsiyet Yönetici', 'admin');
    const body = (id) => ({ id, gender: 'Erkek', reason: 'Yanlış seçmiş' });
    await status(call('POST', GENDER, body(p.user.id), p.session), 403, 'üye');
    await status(call('POST', GENDER, body(p.user.id), mod.session), 403, 'uygulamadaki moderatör');
    await status(call('GET', `${GENDER}?id=${p.user.id}`, null, mod.session), 403, 'moderatör önizleme');
    await status(panel('POST', GENDER, body(p.user.id), { ...OPS, appUsers: [p.user.id] }), 409, 'kendi hesabı');
    await status(panel('POST', GENDER, body(mod.user.id), { ...OPS, role: 'moderator' }), 403, 'moderatör moderatöre');
    const other = await h.account('Cinsiyet Yönetici İki', 'admin');
    await status(panel('POST', GENDER, body(other.user.id), OPS), 403, 'operasyon yöneticiye');
    await status(call('POST', GENDER, body(other.user.id), admin.session), 403, 'panel dışında yönetici yöneticiye');
    await status(call('POST', GENDER, body(admin.user.id), admin.session), 409, 'panel dışında kendisi');
    await status(call('POST', GENDER, body(p.user.id), admin.session), 200, 'yönetici');
  });
});

describe('Adı değiştir', () => {
  test('gerekçeyle değişir, denetimde eski ve yeni; kurallar ve yetki', async () => {
    const p = await h.signUp('Saçma Ad');
    const r = await status(panel('POST', NAME, { id: p.user.id, name: '  Ayşe   Yılmaz ', reason: 'Uygunsuz ad yazmış' }, OPS), 200, 'değiştir');
    assert.deepEqual(r, { name: 'Ayşe Yılmaz', before: 'Saçma Ad' });
    const me = await status(call('GET', '/api/me', null, p.session), 200, 'me');
    assert.equal(me.user.name, 'Ayşe Yılmaz');
    const [log] = await logs('name_fix', p.user.id);
    assert.equal(log.detail.before, 'Saçma Ad');
    assert.equal(log.detail.after, 'Ayşe Yılmaz');
    assert.equal(log.detail.reason, 'Uygunsuz ad yazmış');
    assert.equal(log.detail.panelUser.email, OPS.email);

    const body = (b) => ({ id: p.user.id, name: 'Yeni Ad', reason: 'Uygunsuz ad', ...b });
    await status(panel('POST', NAME, body({ name: '' }), OPS), 400, 'boş ad');
    await status(panel('POST', NAME, body({ name: 'x'.repeat(41) }), OPS), 400, 'uzun ad');
    await status(panel('POST', NAME, body({ reason: 'ab' }), OPS), 400, 'kısa gerekçe');
    await status(panel('POST', NAME, body({ name: 'Ayşe Yılmaz' }), OPS), 400, 'aynı ad');
    await status(call('POST', NAME, body(), p.session), 403, 'üye');
    await status(panel('POST', NAME, body(), { ...OPS, appUsers: [p.user.id] }), 409, 'kendi hesabı');
    const gone = await h.signUp('Silinen Ad');
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.user.id]);
    await status(panel('POST', NAME, { ...body(), id: gone.user.id }, OPS), 404, 'silinmiş hesap');
    assert.equal((await logs('name_fix', p.user.id)).length, 1, 'reddedilenler kayıt yazmadı');
  });
});

describe('Süper yönetici', () => {
  test('cinsiyeti ve adı herkeste değiştirir: başka Süper yönetici ve kendi hesabı; engeller ve kayıt aynı', async () => {
    const mine = await h.account('Süper Kendi', 'admin');
    const other = await h.account('Süper Öteki', 'admin');
    await q("UPDATE users SET gender = 'Kadın' WHERE id = ANY($1)", [[mine.user.id, other.user.id]]);
    const me = { ...SUPER, appUsers: [mine.user.id] };
    // What the change itself forbids holds for them too: an agency streamer can't become a man.
    const [ag] = await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, 'Süper Ajans', 1, 'approved') RETURNING id", [`G${rnd(3).toUpperCase()}`]);
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [other.user.id, ag.id]);
    const no = await status(panel('POST', GENDER, { id: other.user.id, gender: 'Erkek', reason: 'Yanlış seçmiş' }, me), 409, 'ajans yayıncısı');
    assert.match(no.error, /ajans yayıncısı olamaz/);
    await q('UPDATE agency_streamers SET ended_at = now() WHERE streamer_id = $1', [other.user.id]);
    for (const [who, p] of [['kendisi', mine], ['başka yönetici', other]]) {
      await status(panel('POST', GENDER, { id: p.user.id, gender: 'Erkek', reason: '' }, me), 400, `cinsiyet gerekçesiz: ${who}`);
      await status(panel('POST', GENDER, { id: p.user.id, gender: 'Erkek', reason: 'Yanlış seçmiş' }, me), 200, `cinsiyet: ${who}`);
      assert.equal(await genderOf(p.user.id), 'Erkek');
      await status(panel('POST', NAME, { id: p.user.id, name: 'Düzeltilen Ad', reason: 'Uygunsuz ad' }, OPS), 403, `operasyon ad: ${who}`);
      await status(panel('POST', NAME, { id: p.user.id, name: 'Düzeltilen Ad', reason: 'Uygunsuz ad' }, me), 200, `ad: ${who}`);
      for (const action of ['gender_fix', 'name_fix']) {
        const l = await logs(action, p.user.id);
        assert.equal(l.length, 1);
        assert.equal(l[0].detail.panelUser.email, SUPER.email);
      }
    }
  });
});
