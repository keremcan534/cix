// Kapak resmi (PATCH /api/me coverUrl, migration 261): the wide picture at the top of a profile, set apart from the
// profile photo. None set: coverUrl null, and the app shows the profile photo there (as older apps always do).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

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
});
