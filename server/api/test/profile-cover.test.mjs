// Kapak resmi (PATCH /api/me coverUrl, migration 261): the wide picture at the top of a profile, set apart from the
// profile photo. None set: coverUrl null, and the app shows the profile photo there (as older apps always do).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PANEL_ROUTES } from '../panel.mjs';
import { rnd, startApi } from './harness.mjs';

const CDN = 'https://pub-covers.r2.dev';
const h = startApi({ S3_PUBLIC_URL: CDN, PUBLIC_URL: 'self' });
const { call, signUp } = h;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const served = (key) => `${h.base}/api/media/f/${key}`;

describe('Kapak resmi', () => {
  test('ayrı ayarlanır, profil fotoğrafından bağımsız; kaldırılınca null', async () => {
    const a = await signUp('Kapaklı');
    const viewer = await signUp('Bakan');
    const fresh = await ok(call('GET', `/api/user?id=${a.user.id}`, null, viewer.session), 'ilk');
    assert.equal(fresh.user.coverUrl, null, 'kapak yok: null (uygulama profil fotoğrafını gösterir)');

    const face = `avatar/${a.user.id}/${rnd(6)}.jpg`;
    const cover = `cover/${a.user.id}/${rnd(6)}.jpg`;
    await ok(call('PATCH', '/api/me', { avatarUrl: `${CDN}/${face}` }, a.session), 'fotoğraf');
    const me = await ok(call('PATCH', '/api/me', { coverUrl: `${CDN}/${cover}` }, a.session), 'kapak');
    assert.equal(me.user.coverUrl, served(cover), 'kendi cevabımda kapak');
    assert.equal(me.user.avatarUrl, served(face), 'profil fotoğrafı değişmedi');

    const seen = await ok(call('GET', `/api/user?id=${a.user.id}`, null, viewer.session), 'başkası');
    assert.equal(seen.user.coverUrl, served(cover));
    assert.equal(seen.user.avatarUrl, served(face));

    // A new profile photo leaves the cover as it is.
    const face2 = `avatar/${a.user.id}/${rnd(6)}.jpg`;
    const after = await ok(call('PATCH', '/api/me', { avatarUrl: `${CDN}/${face2}` }, a.session), 'yeni fotoğraf');
    assert.equal(after.user.coverUrl, served(cover));

    const off = await ok(call('PATCH', '/api/me', { coverUrl: null }, a.session), 'kaldır');
    assert.equal(off.user.coverUrl, null);
    assert.equal(off.user.avatarUrl, served(face2));
  });

  test('yalnız uygulamadan kapak olarak yüklenen kendi dosyası', async () => {
    const a = await signUp('Kapak Sahibi');
    const b = await signUp('Başkası');
    const refused = [
      ['http adresi', 'http://x.com/a.jpg'],
      ['dışarıdan adres', 'https://evil.example/a.jpg'],
      ['profil fotoğrafı dosyası', `${CDN}/avatar/${a.user.id}/${rnd(6)}.jpg`],
      ['albüm dosyası', `${CDN}/album/${a.user.id}/${rnd(6)}.jpg`],
      ['başkasının kapağı', `${CDN}/cover/${b.user.id}/${rnd(6)}.jpg`],
      ['sayı', 12],
    ];
    for (const [what, coverUrl] of refused) {
      const [st, j] = await call('PATCH', '/api/me', { coverUrl }, a.session);
      assert.equal(st, 400, what);
      assert.match(j.error, /kapak/i, what);
    }
    const now = await ok(call('GET', '/api/me', null, a.session), 'ben');
    assert.equal(now.user.coverUrl, null, 'reddedilen hiçbir şey yazılmadı');
  });

  test('hesap silinince kapak da gider', async () => {
    const a = await signUp('Silinecek');
    await ok(call('PATCH', '/api/me', { coverUrl: `${CDN}/cover/${a.user.id}/${rnd(6)}.jpg` }, a.session), 'kapak');
    await ok(call('DELETE', '/api/me', null, a.session), 'hesap silme');
    const r = await h.sql.query('SELECT cover_url FROM users WHERE id = $1', [a.user.id]);
    assert.equal(r.rows[0].cover_url, null);
  });
  test('yönetici fotoğrafı ya da kapağı kaldırır, denetime yazılır; üye yapamaz', async () => {
    const boss = await signUp('Resim Yöneticisi');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [boss.user.id]);
    const a = await signUp('Şikâyet Edilen Resim');
    const member = await signUp('Sıradan Üye');
    const face = `avatar/${a.user.id}/${rnd(6)}.jpg`;
    const cover = `cover/${a.user.id}/${rnd(6)}.jpg`;
    await ok(call('PATCH', '/api/me', { avatarUrl: `${CDN}/${face}`, coverUrl: `${CDN}/${cover}` }, a.session), 'resimler');

    for (const [m, p, body] of [['GET', `/api/admin/photos?user=${a.user.id}`, null], ['POST', '/api/admin/photos/clear', { user: a.user.id, which: 'cover' }]]) {
      const [st, j] = await call(m, p, body, member.session);
      assert.equal(st, 403, `üye: ${p}`);
      assert.match(j.error, /Yönetici/);
    }
    const seen = await ok(call('GET', `/api/admin/photos?user=${a.user.id}`, null, boss.session), 'bak');
    assert.deepEqual([seen.user.id, seen.avatarUrl, seen.coverUrl], [a.user.id, served(face), served(cover)]);
    assert.equal((await call('POST', '/api/admin/photos/clear', { user: a.user.id, which: 'album' }, boss.session))[0], 400, 'geçersiz tür');
    assert.equal((await call('POST', '/api/admin/photos/clear', { user: 'yok', which: 'cover' }, boss.session))[0], 400, 'geçersiz kişi');

    assert.deepEqual(await ok(call('POST', '/api/admin/photos/clear', { user: a.user.id, which: 'cover', reason: 'Uygunsuz' }, boss.session), 'kapak'), { cleared: true });
    let view = await ok(call('GET', `/api/user?id=${a.user.id}`, null, member.session), 'profil');
    assert.deepEqual([view.user.coverUrl, view.user.avatarUrl], [null, served(face)], 'kapak gitti, profil fotoğrafı kaldı (uygulama onu gösterir)');
    assert.deepEqual(await ok(call('POST', '/api/admin/photos/clear', { user: a.user.id, which: 'avatar' }, boss.session), 'fotoğraf'), { cleared: true });
    view = await ok(call('GET', `/api/user?id=${a.user.id}`, null, member.session), 'profil 2');
    assert.equal(view.user.avatarUrl, null);
    // Nothing left: answered, and still recorded.
    assert.deepEqual(await ok(call('POST', '/api/admin/photos/clear', { user: a.user.id, which: 'cover' }, boss.session), 'boşken'), { cleared: false });

    const audit = (await h.sql.query("SELECT actor, detail FROM audit_events WHERE action = 'photo.clear' AND target = $1 ORDER BY id", [a.user.id])).rows;
    assert.equal(audit.length, 3);
    assert.equal(audit[0].actor, boss.user.id);
    assert.deepEqual([audit[0].detail.which, audit[0].detail.reason, audit[0].detail.before.url, audit[0].detail.after], ['cover', 'Uygunsuz', `${CDN}/${cover}`, null]);
    assert.deepEqual([audit[1].detail.which, audit[1].detail.before.url], ['avatar', `${CDN}/${face}`]);
    assert.equal(audit[2].detail.before, null);

    // The person can put up a new one afterwards.
    await ok(call('PATCH', '/api/me', { coverUrl: `${CDN}/cover/${a.user.id}/${rnd(6)}.jpg` }, a.session), 'yeni kapak');
  });

  test('panel iki yolu çağırabilir', () => {
    for (const r of ['GET /api/admin/photos', 'POST /api/admin/photos/clear']) assert.ok(PANEL_ROUTES.has(r), r);
  });
});
