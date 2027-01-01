// Yakındakiler by the phone's approximate location (nearby.mjs, docs/YAKINDAKILER.md): what is kept, what others see and
// never see, how often a cell may change, and that an older app's answers stay as they were.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { kmBetween } from '../city-coords.mjs';
import { CELL_DEG, MOVES_A_DAY, cellOf, nearKm } from '../nearby-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', MOMENT_CHARM: '0', PRIVACY_PERKS: '0', ACCOUNT_DELETE_DAYS: '7' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
// Kadıköy; about 5, 28 and 90 km from it; Ankara.
const KADIKOY = [40.99, 29.03];
const BESIKTAS = [41.04, 29.01];
const GEBZE = [40.8, 29.43];
const IZMIT = [40.77, 29.92];
const ANKARA = [39.93, 32.86];
const send = (a, [lat, lon]) => call('POST', '/api/me/nearby/location', { lat, lon }, a.session);
async function person(name, { gender = 'Kadın', city, at } = {}) {
  const a = await signUp(name);
  await h.sql.query('UPDATE users SET gender = $2, city = $3 WHERE id = $1', [a.user.id, gender, city ?? null]);
  if (at) await ok(send(a, at), `${name} konumu`);
  return a;
}
/** `who`: only these of the list, in its order (there is no limit by default, so the other tests' people are on it too). */
const near = async (a, who) => {
  const j = await ok(call('GET', '/api/discover?list=near', null, a.session), 'yakındakiler');
  return who ? { ...j, users: j.users.filter((u) => who.some((w) => w.user.id === u.id)) } : j;
};
const row = async (a) => (await h.sql.query('SELECT * FROM user_nearby WHERE user_id = $1', [a.user.id])).rows[0];
const noPlace = (j, what) => assert.ok(!/"(lat|lon|latitude|longitude|km_exact)"/.test(JSON.stringify(j)), `${what}: koordinat yok`);

describe('Alan ve yuvarlama', () => {
  test('alanın ortası kendisini verir, gerçek yerden en çok birkaç km uzaktadır', () => {
    for (const [lat, lon] of [KADIKOY, ANKARA, [0, 0], [-33.9, 151.2], [59.99, -0.01], [84.9, 179.9]]) {
      const c = cellOf(lat, lon);
      assert.deepEqual(cellOf(c.lat, c.lon), c, `${lat},${lon}`);
      assert.ok(kmBetween({ lat, lon }, c) < 4.2, `${lat},${lon}`);
    }
    // Two places in one cell are one place.
    const c = cellOf(...KADIKOY);
    assert.deepEqual(cellOf(c.lat + CELL_DEG * 0.4, c.lon - CELL_DEG * 0.4), c);
    for (const bad of [[null, 29], ['41', '29'], [NaN, 29], [91, 29], [41, 190], [Infinity, 0], [undefined, undefined]]) assert.equal(cellOf(...bad), null, String(bad));
  });
  test('uzaklık bir sonraki 10a çıkar, hiç 10dan az yazmaz', () => {
    for (const [km, shown] of [[0, 10], [9.9, 10], [10, 10], [10.1, 20], [38, 40], [100, 100], [101, 150], [351, 400]]) assert.equal(nearKm(km), shown, String(km));
  });
});

describe('Yakındakiler', () => {
  test('yakından uzağa, 50 km sonrası aynı şehirden ("50 km içi") sonra ve sınırsız; koordinat hiç çıkmaz', async () => {
    const me = await person('Bakan', { gender: 'Erkek', city: 'İstanbul', at: KADIKOY });
    const close = await person('Yakın', { city: 'Bursa', at: BESIKTAS });
    const mid = await person('Orta', { at: GEBZE });
    const far = await person('Uzak', { at: IZMIT });
    const out = await person('Ankaralı', { city: 'İstanbul', at: ANKARA });
    const baku = await person('Bakülü', { city: 'Bakı', at: [40.41, 49.87] });
    const town = await person('Konumsuz', { city: 'Kadıköy, istanbul' });
    const other = await person('Başka şehir', { city: 'İzmir' });
    const man = await person('Erkek', { gender: 'Erkek', at: KADIKOY });
    const j = await near(me);
    noPlace(j, 'liste');
    assert.equal(j.located, true);
    const ids = j.users.map((u) => u.id);
    assert.deepEqual(ids, [close, mid, town, far, out, baku].map((a) => a.user.id));
    assert.deepEqual(j.users.slice(4).map((u) => u.near), [{ km: 350 }, { km: 1800 }]);
    assert.deepEqual(j.users[0].near, { km: 10 });
    assert.ok(j.users[1].near.km > 30 && j.users[1].near.km <= 50, String(j.users[1].near.km));
    assert.equal(j.users[2].near, undefined);
    assert.equal(j.users[2].distance.sameCity, true);
    assert.ok(j.users[3].near.km > 50 && j.users[3].near.km <= 100, String(j.users[3].near.km));
    for (const x of [other, man, me]) assert.ok(!ids.includes(x.user.id));
    // The same distance on the profile and in Anlar; the old field stays the cities'.
    const p = (await ok(call('GET', `/api/user?id=${close.user.id}`, null, me.session), 'profil')).user;
    noPlace(p, 'profil');
    assert.deepEqual(p.near, { km: 10 });
    assert.deepEqual(p.distance, { km: 90, sameCity: false });
    assert.equal((await ok(call('GET', `/api/user?id=${me.user.id}`, null, me.session), 'ben')).user.near, undefined);
    await ok(call('POST', '/api/moments', { text: 'Günaydın herkese', ref: rnd(10) }, close.session), 'an');
    const feed = await ok(call('GET', '/api/moments?tab=recent', null, me.session), 'anlar');
    noPlace(feed, 'anlar');
    assert.deepEqual(feed.moments.find((m) => m.author.id === close.user.id).author.near, { km: 10 });
    // An older app's lists don't change shape beyond the added field.
    const home = await ok(call('GET', '/api/discover', null, me.session), 'keşfet');
    assert.equal(home.located, undefined);
    assert.deepEqual(home.users.find((u) => u.id === close.user.id).distance, { km: 90, sameCity: false });
  });

  test('konumum yoksa şehrim, şehrim de yoksa boş; konumunu bilmediğime uzaklık yazılmaz', async () => {
    const her = await person('Ordulu', { city: 'Ordu', at: [40.98, 37.88] });
    const me = await person('Şehirli', { gender: 'Erkek', city: 'ordu' });
    const j = await near(me);
    assert.equal(j.located, false);
    assert.deepEqual(j.users.map((u) => u.id), [her.user.id]);
    assert.equal(j.users[0].near, undefined);
    const none = await person('Hiçbiri', { gender: 'Erkek' });
    assert.deepEqual((await near(none)).users, []);
  });

  test('Uzaklığımı gizle: konumu kimse için kullanılmaz, yalnız şehri; herkese açık bir ayar', async () => {
    const me = await person('Gizleyene bakan', { gender: 'Erkek', city: 'Van', at: [38.49, 43.38] });
    const her = await person('Gizleyen', { city: 'Van', at: [38.49, 43.38] });
    const her2 = await person('Gizleyen şehirsiz', { at: [38.49, 43.38] });
    assert.equal((await near(me, [her, her2])).users.length, 2);
    for (const a of [her, her2]) assert.deepEqual(await ok(call('PATCH', '/api/me/nearby', { hidden: true }, a.session), 'gizle'), { hidden: true, located: true });
    const j = await near(me, [her, her2]);
    assert.deepEqual(j.users.map((u) => u.id), [her.user.id], 'şehri olan aynı şehirden çıkar, olmayan hiç');
    assert.equal(j.users[0].near, undefined);
    assert.equal((await ok(call('GET', `/api/user?id=${her2.user.id}`, null, me.session), 'profil')).user.near, undefined);
    // It still works for them.
    assert.deepEqual((await near(her, [me])).users.map((u) => u.id), [me.user.id]);
    for (const bad of [{}, { hidden: 1 }, { hidden: 'true' }]) assert.equal((await call('PATCH', '/api/me/nearby', bad, her.session))[0], 400);
  });

  test('engel ve gizli profil: ne listede ne uzaklıkta', async () => {
    const AT = [37.0, 35.32];
    const me = await person('Engelli bakan', { gender: 'Erkek', at: AT });
    const [a, b, shy, gone] = [await person('Engelleyen', { at: AT }), await person('Engellenen', { at: AT }), await person('Gizli profil', { at: AT }), await person('Silinen', { at: AT })];
    const all = [a, b, shy, gone];
    assert.equal((await near(me, all)).users.length, 4);
    await ok(call('POST', '/api/block', { to: me.user.id }, a.session), 'engel');
    await ok(call('POST', '/api/block', { to: b.user.id }, me.session), 'engel');
    await ok(call('PATCH', '/api/me/privacy', { profilePublic: false }, shy.session), 'profil gizli');
    await h.sql.query('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.user.id]);
    assert.deepEqual((await near(me, all)).users, []);
    for (const x of [b, shy]) assert.equal((await ok(call('GET', `/api/user?id=${x.user.id}`, null, me.session), 'profil')).user.near, undefined);
    await ok(call('POST', '/api/follow', { to: me.user.id }, shy.session), 'takip');
    assert.deepEqual((await near(me, all)).users.map((u) => u.id), [shy.user.id], 'takip ettiği kişi görür');
  });

  test('çevrim içi olan aynı uzaklıkta önce; çevrim içi olduğunu gizleyen öne geçmez', async () => {
    const AT = [38.42, 27.14];
    const me = await person('Sıraya bakan', { gender: 'Erkek', at: AT });
    const off = await person('Çevrim dışı', { at: AT });
    const secret = await person('Gizli çevrim içi', { at: AT });
    const on = await person('Çevrim içi', { at: AT });
    await ok(call('PATCH', '/api/me/privacy', { showOnline: false }, secret.session), 'gizle');
    await h.sql.query("UPDATE sessions SET last_seen_at = now() - interval '2 hours' WHERE user_id = $1", [off.user.id]);
    assert.equal((await near(me)).users[0].id, on.user.id);
  });
});

describe('Ne saklanır', () => {
  test('gönderilen ne olursa olsun yalnız alanın ortası; silinince ve 7 günde boşalır', async () => {
    const a = await person('Saklanan', { gender: 'Erkek', at: [41.0123456, 28.9765432] });
    const r = await row(a);
    assert.deepEqual({ lat: r.lat, lon: r.lon }, cellOf(41.0123456, 28.9765432));
    assert.notEqual(r.lat, 41.0123456);
    for (const bad of [{}, { lat: 'a', lon: 1 }, { lat: 200, lon: 1 }, { lat: null, lon: null }]) assert.equal((await call('POST', '/api/me/nearby/location', bad, a.session))[0], 400);
    const [st, copy] = await call('GET', '/api/me/export', null, a.session);
    assert.equal(st, 200);
    assert.ok(JSON.stringify(copy).includes(String(r.lat)), 'veri kopyasında kendi alanım');
    await h.sql.query("UPDATE user_nearby SET located_at = now() - interval '8 days' WHERE user_id = $1", [a.user.id]);
    assert.deepEqual(await ok(call('GET', '/api/me/nearby', null, a.session), 'durum'), { hidden: false, located: false });
    assert.equal((await near(a)).located, false, 'eski konum kullanılmaz');
    await ok(send(a, [41.0123456, 28.9765432]), 'yeniden');
    assert.deepEqual(await ok(call('DELETE', '/api/me/nearby/location', null, a.session), 'sil'), { hidden: false, located: false });
    assert.equal((await row(a)).lat, null);
  });

  test('yer değiştirme sınırlı: çabuk ve çok sayıda olan sayılmaz, silmek saymayı baştan başlatmaz', async () => {
    const a = await person('Gezen', { gender: 'Erkek', at: KADIKOY });
    const first = cellOf(...KADIKOY);
    assert.deepEqual(await ok(send(a, KADIKOY), 'aynı yer'), { hidden: false, located: true });
    assert.equal((await ok(send(a, ANKARA), 'hemen başka yer')).kept, true);
    assert.equal((await row(a)).lat, first.lat);
    await ok(call('DELETE', '/api/me/nearby/location', null, a.session), 'sil');
    // Turned off and on again: no wait, but it is one of the day's.
    assert.deepEqual(await ok(send(a, ANKARA), 'silip hemen'), { hidden: false, located: true });
    assert.equal((await row(a)).moves, 2);
    assert.equal((await ok(send(a, GEBZE), 'yine hemen')).kept, true);
    // Time is moved back a little within the same day where the test runs, whatever the hour is.
    const later = () => h.sql.query("UPDATE user_nearby SET moved_at = now() - interval '16 minutes' WHERE user_id = $1", [a.user.id]);
    await later();
    assert.equal((await ok(send(a, ANKARA), 'sonra')).located, true);
    await h.sql.query('UPDATE user_nearby SET moves = $2 WHERE user_id = $1', [a.user.id, MOVES_A_DAY]);
    await later();
    const same = (await h.sql.query('SELECT moved_at::date = now()::date AS same FROM user_nearby WHERE user_id = $1', [a.user.id])).rows[0].same;
    if (same) {
      assert.equal((await ok(send(a, GEBZE), 'günün sınırı')).kept, true);
      await ok(call('DELETE', '/api/me/nearby/location', null, a.session), 'sil');
      assert.deepEqual(await ok(send(a, GEBZE), 'silmek sınırı açmaz'), { hidden: false, located: false, kept: true });
    }
    await h.sql.query("UPDATE user_nearby SET moved_at = now() - interval '1 day' WHERE user_id = $1", [a.user.id]);
    assert.equal((await ok(send(a, GEBZE), 'ertesi gün')).kept, undefined);
    assert.equal((await row(a)).moves, 1);
  });

  test('aynı anda iki gönderim: tek satır, bir yer', async () => {
    const a = await person('İkili', { gender: 'Erkek' });
    const r = await Promise.all([KADIKOY, ANKARA, KADIKOY, ANKARA].map((x) => send(a, x)));
    assert.ok(r.every(([st]) => st === 200), JSON.stringify(r));
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM user_nearby WHERE user_id = $1', [a.user.id])).rows[0].n, 1);
    assert.equal((await row(a)).moves, 1);
  });

  test('hesap silinirken konum hemen gider, beklemenin sonunu beklemez', async () => {
    const a = await person('Ayrılan', { gender: 'Erkek', at: KADIKOY });
    const [st, j] = await call('DELETE', '/api/me', null, a.session);
    assert.equal(st, 200, JSON.stringify(j));
    assert.equal((await row(a))?.lat ?? null, null);
    assert.equal((await send(a, KADIKOY))[0], 401);
  });
});

describe('Panel', () => {
  test('uzaklık sınırı değişir; kapanınca konum alınmaz, liste ve uzaklık şehre döner, silmek açık kalır', async () => {
    const AT = [39.75, 37.02];
    const me = await person('Kapalı bakan', { gender: 'Erkek', city: 'Sivas', at: AT });
    const her = await person('Sivaslı', { city: 'Sivas', at: AT });
    const away = await person('Biraz uzak', { at: [39.75, 37.6] });
    const boss = await signUp('Yönetici');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [boss.user.id]);
    const save = async (changes) => {
      const { v } = await ok(call('GET', '/api/admin/live-settings', null, boss.session), 'ayarlar');
      return ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Yakındakiler denemesi', baseV: v, confirm: true }, boss.session), 'kaydet');
    };
    const ids = async () => (await near(me)).users.map((u) => u.id);
    assert.deepEqual((await near(me, [her, away])).users.map((u) => u.id), [her.user.id, away.user.id]);
    await save({ nearby_max_km: 100 });
    assert.deepEqual(await ids(), [her.user.id, away.user.id]);
    await save({ nearby_max_km: 20 });
    assert.deepEqual(await ids(), [her.user.id]);
    await save({ nearby_max_km: null, features_off: ['nearby'] });
    const j = await near(me);
    assert.equal(j.located, false);
    assert.deepEqual(j.users.map((u) => [u.id, u.near]), [[her.user.id, undefined]]);
    assert.equal((await send(me, AT))[0], 503);
    assert.equal((await ok(call('DELETE', '/api/me/nearby/location', null, me.session), 'sil')).located, false);
    await save({ features_off: null });
  });
});
