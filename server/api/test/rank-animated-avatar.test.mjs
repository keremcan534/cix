// Hareketli profil fotoğrafı (Rütbe, RANK_ANIMATED_AVATAR; rank-media.mjs, anim-media.mjs) against a real Postgres, a
// stand-in bucket and ffmpeg: a Vikont's video or GIF becomes a square, silent, looping animated WebP within the live
// limits, checked from its bytes; the still photo stays (older apps); others see the animated one only while the right
// applies (the Rütbe running, not suspended, not turned off); staff take it off like a photo; the source never stays.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { webpInfo } from '../anim-media.mjs';
import { TYPE, clip, hasFfmpeg } from './anim-sources.mjs';
import { rnd, startApi } from './harness.mjs';
import { CDN, bucketEnv, png, standInBucket } from './stand-in-bucket.mjs';

const S3_PORT = 26000 + (process.pid % 900);
const { stored } = standInBucket(S3_PORT);
const h = startApi({ ...bucketEnv(S3_PORT), RANK_MEDIA_SWEEP_MS: '300' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];
async function member(name, tier) {
  const u = await signUp(name);
  if (tier) {
    await h.credit(u.user.id, PRICE[tier - 1]);
    await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
  }
  return u;
}
/** A source in the bucket as the phone puts it (animsrc/<me>/…), and its address. */
function source(u, body = clip(), ext = 'mp4') {
  const key = `animsrc/${u.user.id}/${rnd(8)}.${ext}`;
  stored.set(key, { body, type: TYPE[ext] ?? 'video/mp4' });
  return { key, url: `${CDN}/${key}` };
}
const keyOf = (url) => url.slice(CDN.length + 1);
const served = (url) => url.replace(CDN, '');
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const set = (u, url) => call('POST', '/api/me/animated-avatar', { url }, u.session);
const profileOf = async (u, viewer) => (await ok(call('GET', `/api/user?id=${u.user.id}`, null, viewer.session), 'profil')).user;
const lookOf = async (u, viewer) => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüm')).looks[u.user.id];
/** The stored address of what others are shown: the profile's field, mapped back from the API's own address. */
const shownOf = async (u, viewer) => {
  const p = await profileOf(u, viewer);
  return p.avatarAnimUrl;
};

describe('Hareketli profil fotoğrafı', { skip: !hasFfmpeg && 'ffmpeg yok' }, () => {
  test('Vikont videosundan hareketli WebP; durağan fotoğraf kalır; başkaları görür; tekrar istek "replay"', async () => {
    const u = await member('Hareketli Vikont', 2);
    // A still photo first: it stays what older apps (avatarUrl) show.
    const still = `${CDN}/avatar/${u.user.id}/${rnd(6)}.png`;
    stored.set(keyOf(still), { body: png(64, 64), type: 'image/png' });
    await ok(call('PATCH', '/api/me', { avatarUrl: still }, u.session), 'foto');
    // The upload address: their Rütbe opens the kind.
    const up = await ok(call('POST', '/api/media/upload-url', { kind: 'animsrc', contentType: 'video/mp4', size: 100_000 }, u.session), 'adres');
    assert.match(up.publicUrl, /\/animsrc\//);
    const src = source(u);
    const v = await ok(set(u, src.url), 'hareketli');
    assert.equal(v.replay, false);
    assert.equal(v.shown, true);
    assert.deepEqual(v.limits, { maxSeconds: 5, maxKb: 3072, maxPx: 512 });
    assert.match(v.url, /\/animavatar\//);
    const file = stored.get(keyOf(v.url.replace(/^.*\/api\/media\/f\//, `${CDN}/`)));
    assert.ok(file, 'WebP depoda');
    const info = webpInfo(file.body);
    assert.equal(info.animated, true);
    assert.ok(info.frames >= 10, `kare sayısı ${info.frames}`);
    assert.deepEqual([info.width, info.height], [480, 480], 'kare, en çok 512 px');
    assert.ok(info.ms <= 5250 && info.ms >= 4000, `süre ${info.ms} ms`);
    assert.ok(file.body.length <= 3072 * 1024);
    assert.ok(await until(() => !stored.has(src.key)), 'kaynak silinir');

    const other = await signUp('Bakan Kişi');
    const p = await profileOf(u, other);
    assert.equal(p.avatarUrl.endsWith(served(still)), true, 'durağan fotoğraf aynı');
    assert.ok(p.avatarAnimUrl?.includes('/animavatar/'), 'profilde hareketli');
    assert.ok((await lookOf(u, other)).avatarAnimUrl?.includes('/animavatar/'), 'odada görünümde hareketli');
    // The same request again (its answer lost): done, nothing made twice.
    const again = await ok(set(u, src.url), 'tekrar');
    assert.deepEqual([again.replay, again.url], [true, v.url]);
    const audit = await q("SELECT detail FROM audit_events WHERE actor = $1 AND action = 'rank.animated_avatar'", [u.user.id]);
    assert.equal(audit.rowCount, 1);
    // A new one replaces it: the old file goes.
    const v2 = await ok(set(u, source(u, clip({ ext: 'gif', seconds: 3, w: 300, h: 200 }), 'gif').url), 'GIF');
    assert.notEqual(v2.url, v.url);
    assert.ok(await until(() => !stored.has(keyOf(v.url.replace(/^.*\/api\/media\/f\//, `${CDN}/`)))), 'eskisi silinir');
    assert.equal(webpInfo(stored.get(keyOf(v2.url.replace(/^.*\/api\/media\/f\//, `${CDN}/`))).body).width, 200);
  });

  test('ret: rütbesiz, Şövalye, video olmayan dosya, hareketsiz GIF, başkasının dosyası; yükleme adresi rütbe ister', async () => {
    const none = await member('Rütbesiz', 0);
    assert.equal((await call('POST', '/api/media/upload-url', { kind: 'animsrc', contentType: 'video/mp4', size: 1000 }, none.session))[0], 403);
    const s0 = source(none);
    const [st, j] = await set(none, s0.url);
    assert.deepEqual([st, j.code], [403, 'rank_required']);
    assert.match(j.error, /Vikont ve üzeri/);
    assert.ok(await until(() => !stored.has(s0.key)), 'reddedilen kaynak da silinir');
    const knight = await member('Şövalye', 1);
    assert.equal((await set(knight, source(knight).url))[1].code, 'rank_required');

    const u = await member('Ret Vikont', 2);
    const fake = source(u, png(200, 200));
    const [fst, fj] = await set(u, fake.url);
    assert.equal(fst, 400);
    assert.match(fj.error, /video ya da GIF değil/);
    assert.ok(await until(() => !stored.has(fake.key)));
    const [gst, gj] = await set(u, source(u, clip({ ext: 'gif', frames: 1, seconds: 1 }), 'gif').url);
    assert.deepEqual([gst, gj.code], [400, 'not_animated']);
    const [tst] = await set(u, source(u, clip({ w: 40, h: 40 })).url);
    assert.equal(tst, 400, 'çok küçük');
    const theirs = source(none);
    assert.equal((await set(u, theirs.url))[0], 400, 'başkasının dosyası');
    assert.equal((await set(u, `${CDN}/avatar/${u.user.id}/x.jpg`))[0], 400, 'başka tür');
    assert.equal((await q('SELECT avatar_anim_url FROM users WHERE id = $1', [u.user.id])).rows[0].avatar_anim_url, null);
  });

  test('kapatınca, askıya alınınca ve rütbe bitince başkaları durağan fotoğrafı görür; geri gelince yine görünür', async () => {
    const admin = await h.account(`Medya Yöneticisi ${rnd(3)}`, 'admin');
    const u = await member('Süreli Vikont', 2);
    const other = await signUp('İzleyen');
    await ok(set(u, source(u).url), 'hareketli');
    assert.ok(await shownOf(u, other));

    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_ANIMATED_AVATAR: false } }, u.session), 'kapat');
    assert.equal((await lookOf(u, other)).avatarAnimUrl, null, 'kapatınca odada görünmez');
    assert.ok(await until(async () => (await shownOf(u, other)) === null), 'profilde de');
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_ANIMATED_AVATAR: true } }, u.session), 'aç');
    assert.ok(await until(async () => !!(await shownOf(u, other))), 'açınca geri');

    await ok(call('POST', '/api/admin/ranks/suspend', { userId: u.user.id, reason: 'İnceleme' }, admin.session), 'askı');
    assert.equal((await lookOf(u, other)).avatarAnimUrl, null);
    assert.ok(await until(async () => (await shownOf(u, other)) === null), 'askıda görünmez');
    const mine = await ok(call('GET', '/api/me/animated-avatar', null, u.session), 'benim');
    assert.deepEqual([mine.shown, mine.right.status, !!mine.url], [false, 'suspended', true], 'dosya saklanır');
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: u.user.id, reason: 'Tamam' }, admin.session), 'askı kalktı');
    assert.ok(await until(async () => !!(await shownOf(u, other))), 'askı kalkınca geri');

    // A Rütbe that ends in a few seconds (given by staff): at its end others see the still photo, with nothing to wait for.
    const short = await signUp('Kısa Vikont');
    await q(
      `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, actor)
       VALUES ($1, 'noble-2', 'noble', 2, 0, now() - interval '1 day', now() + interval '15 seconds', 'admin', $2, $3)`,
      [short.user.id, `admin:${rnd(8)}`, admin.user.id],
    );
    await ok(set(short, source(short).url), 'kısa');
    assert.ok(await shownOf(short, other));
    const end = (await q("SELECT ends_at FROM entitlements WHERE user_id = $1 AND kind = 'noble'", [short.user.id])).rows[0].ends_at;
    assert.equal((await q('SELECT avatar_anim_until FROM users WHERE id = $1', [short.user.id])).rows[0].avatar_anim_until.getTime(), end.getTime(), 'bitişi rütbeninki');
    await new Promise((r) => setTimeout(r, Math.max(0, end.getTime() - Date.now()) + 50));
    assert.equal(await shownOf(short, other), null, 'rütbe bitince profilde yok');
    assert.equal((await lookOf(short, other)).avatarAnimUrl, null, 'odada da');
    // Renewed: shown again (the sweep moves its end to the new Rütbe's).
    await h.credit(short.user.id, PRICE[1]);
    await ok(call('POST', '/api/shop/buy', { sku: 'noble-2', price: PRICE[1], ref: rnd(8) }, short.session), 'yenile');
    assert.ok(await until(async () => !!(await shownOf(short, other))), 'yenileyince geri');
    // A Rütbe taken back (a store refund): hidden by the next look.
    await q("UPDATE entitlements SET revoked_at = now(), revoked_why = 'iade' WHERE user_id = $1 AND kind = 'noble' AND ends_at > now()", [short.user.id]);
    assert.equal((await lookOf(short, other)).avatarAnimUrl, null);
    assert.ok(await until(async () => (await shownOf(short, other)) === null), 'geri alınan rütbe');
    // Taking it off needs no Rütbe.
    const url = (await q('SELECT avatar_anim_url FROM users WHERE id = $1', [short.user.id])).rows[0].avatar_anim_url;
    assert.equal((await ok(call('POST', '/api/me/animated-avatar/remove', {}, short.session), 'kaldır')).removed, true);
    assert.ok(await until(() => !stored.has(keyOf(url))), 'dosya silinir');
  });

  test('yönetim kaldırır (denetim kaydı); panelin sınırları uygulanır; hesap silinince gider', async () => {
    const admin = await h.account(`Foto Yöneticisi ${rnd(3)}`, 'admin');
    const u = await member('Kaldırılan Vikont', 3);
    const v = await ok(set(u, source(u).url), 'hareketli');
    const seen = await ok(call('GET', `/api/admin/photos?user=${u.user.id}`, null, admin.session), 'bak');
    assert.ok(seen.animatedAvatarUrl?.includes('/animavatar/'));
    assert.equal((await ok(call('POST', '/api/admin/photos/clear', { user: u.user.id, which: 'animated', reason: 'Uygunsuz' }, admin.session), 'kaldır')).cleared, true);
    const a = (await q("SELECT detail FROM audit_events WHERE action = 'photo.clear' AND target = $1", [u.user.id])).rows[0].detail;
    assert.deepEqual([a.which, a.reason, !!a.before.url], ['animated', 'Uygunsuz', true]);
    assert.ok(await until(() => ![...stored.keys()].some((k) => k.startsWith(`animavatar/${u.user.id}/`))), 'dosya silinir');
    assert.equal((await ok(call('GET', '/api/me/animated-avatar', null, u.session), 'benim')).url, null);
    assert.ok(v.url);

    // The panel's limits: 128 px, 2 seconds.
    const s = await ok(call('GET', '/api/admin/ranks/privileges', null, admin.session), 'matris');
    const doc = structuredClone(s.doc);
    doc.privileges.RANK_ANIMATED_AVATAR.params = { maxSeconds: 2, maxKb: 1024, maxPx: 128 };
    await ok(call('POST', '/api/admin/ranks/privileges/save', { doc, rev: s.rev }, admin.session), 'kaydet');
    // Another process reads the matrix within its poll; this one read it on save.
    const small = await ok(set(u, source(u).url), 'küçük');
    assert.deepEqual(small.limits, { maxSeconds: 2, maxKb: 1024, maxPx: 128 });
    const info = webpInfo(stored.get(keyOf(small.url.replace(/^.*\/api\/media\/f\//, `${CDN}/`))).body);
    assert.deepEqual([info.width, info.height], [128, 128]);
    assert.ok(info.ms <= 2250, `süre ${info.ms}`);
    await ok(call('POST', '/api/admin/ranks/privileges/reset', { rev: s.rev + 1 }, admin.session), 'geri al');

    await ok(call('DELETE', '/api/me', {}, u.session), 'hesabı sil');
    assert.equal((await q('SELECT avatar_anim_url FROM users WHERE id = $1', [u.user.id])).rows[0].avatar_anim_url, null);
  });
});
