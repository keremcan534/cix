/// <reference types="node" />
// Yakındakiler by the phone's approximate place (docs/YAKINDAKILER.md): the phone rounds as the server does, nothing is
// read or sent without the permission, turning it off deletes what the server kept, and the build asks only for the
// approximate place.
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { cityDistanceText, shownDistance } from '@/lib/live/distances';
import { RESEND_MS, createNearby, type PlacePermission } from '@/lib/live/nearby-core';
import { cellOf } from '@/lib/near-cell';
// Plain JavaScript module of the server; TypeScript reads it through allowJs.
import { cellOf as serverCell } from '../../server/api/nearby-rules.mjs';

const APP = resolve(import.meta.dirname, '..');
const KADIKOY = { lat: 40.9903, lon: 29.0275 };

describe('Konum telefonda yuvarlanır', () => {
  test('telefonun ve sunucunun hesabı aynı', () => {
    for (let lat = -85; lat <= 85; lat += 7.313) for (let lon = -180; lon <= 180; lon += 11.717) assert.deepEqual(cellOf(lat, lon), serverCell(lat, lon), `${lat} ${lon}`);
    for (const [a, b] of [[Number.NaN, 1], ['41', 29], [null, null], [91, 0]]) assert.equal(cellOf(a, b), null);
  });
  test('gönderilen, bulunduğun yer değil, alanın ortası; komşu sokak aynı alanı verir', () => {
    const c = cellOf(KADIKOY.lat, KADIKOY.lon)!;
    assert.notDeepEqual(c, KADIKOY);
    assert.deepEqual(cellOf(KADIKOY.lat + 0.002, KADIKOY.lon + 0.002), c);
    assert.deepEqual(cellOf(c.lat, c.lon), c);
  });
});

describe('Uzaklık yazısı', () => {
  test('telefona göre olan öne geçer, 10 km altı hep "10 km içi"', () => {
    const city = { km: 0, sameCity: true };
    assert.equal(cityDistanceText(shownDistance(city, { km: 10 })), '10 km içi');
    assert.equal(cityDistanceText(shownDistance(city, { km: 40 })), '40 km');
    assert.equal(cityDistanceText(shownDistance(null, { km: 20 })), '20 km');
    assert.equal(cityDistanceText(shownDistance(city)), 'Aynı şehir');
    assert.equal(cityDistanceText(shownDistance({ km: 10, sameCity: false })), '10 km', 'şehirler arası 10 km eskisi gibi');
    assert.equal(cityDistanceText(shownDistance(null)), null);
  });
});

function setup(o: { permission?: PlacePermission; answer?: PlacePermission; place?: typeof KADIKOY | null; fail?: boolean } = {}) {
  const s = { permission: o.permission ?? 'ask', me: 'A' as string | null, mark: null as string | null, sent: [] as unknown[], forgotten: 0, asked: 0, read: 0, now: 1e6, fail: !!o.fail };
  const n = createNearby({
    phone: {
      permission: async () => s.permission,
      ask: async () => (s.asked++, (s.permission = o.answer ?? 'granted')),
      cell: async () => (s.read++, o.place === null ? null : cellOf(KADIKOY.lat, KADIKOY.lon)),
    },
    server: {
      send: async (c) => {
        if (s.fail) throw new Error('yok');
        s.sent.push(c);
        return { located: true };
      },
      forget: async () => {
        if (s.fail) throw new Error('yok');
        s.forgotten++;
      },
    },
    mark: { get: async () => s.mark, set: async (id) => void (s.mark = id) },
    me: () => s.me,
    now: () => s.now,
  });
  return { s, n };
}

describe('Yakındakiler açılınca', () => {
  test('izin yoksa kendiliğinden sormaz, konumu okumaz, bir şey göndermez', async () => {
    const { s, n } = setup();
    assert.equal(await n.open(), false);
    assert.equal(n.place(), 'ask');
    assert.deepEqual([s.asked, s.read, s.sent.length], [0, 0, 0]);
  });
  test('"Devam et": sorar, verilince yalnız alanın ortasını gönderir; yarım saat dolmadan yeniden göndermez', async () => {
    const { s, n } = setup();
    assert.equal(await n.ask(), true);
    assert.equal(n.place(), 'on');
    assert.deepEqual(s.sent, [cellOf(KADIKOY.lat, KADIKOY.lon)]);
    assert.equal(await n.open(), false);
    assert.equal(s.sent.length, 1);
    s.now += RESEND_MS;
    assert.equal(await n.open(), true);
    assert.equal(s.sent.length, 2);
  });
  test('izin verilmezse şehre göre; bir daha sorulamıyorsa telefonun ayarları', async () => {
    const { s, n } = setup({ answer: 'denied' });
    assert.equal(await n.ask(), false);
    assert.equal(n.place(), 'denied');
    assert.equal(s.sent.length, 0);
  });
  // Seen on Android: closing the question brings the app to the front, and that look read the permission from before the
  // answer; "Konumu aç" then did nothing the first time.
  test('soru kapanırken uygulamanın öne gelmesi cevabın üstüne yazmaz', async () => {
    const { s, n } = setup({ answer: 'denied' });
    const answer = n.ask();
    s.permission = 'ask';
    const back = n.open();
    assert.equal(await answer, false);
    assert.equal(await back, false);
    assert.equal(n.place(), 'denied');
    s.permission = 'granted';
    assert.equal(await n.open(), true, 'cevaptan sonra yine bakılır');
  });
  test('telefonun konumu kapalıysa ya da sunucu cevap vermezse "bulunamadı"', async () => {
    const off = setup({ permission: 'granted', place: null });
    await off.n.open();
    assert.equal(off.n.place(), 'none');
    const down = setup({ permission: 'granted', fail: true });
    await down.n.open();
    assert.equal(down.n.place(), 'none');
    assert.equal(down.s.mark, 'A', 'cevabı kaybolan istek de silinecekler arasında');
  });
  test('arada hesap değişirse önceki hesabın sonucu yazılmaz', async () => {
    const { s, n } = setup({ permission: 'granted' });
    const going = n.open();
    s.me = 'B';
    n.reset();
    assert.equal(await going, false);
    assert.equal(s.sent.length, 0);
    assert.equal(n.place(), 'finding');
  });
});

describe('Kapatınca silinir', () => {
  test('ayar kapanınca, izin geri alınınca siler; açıkken dokunmaz; gönderilmemişse istek yok', async () => {
    const { s, n } = setup({ permission: 'granted' });
    await n.keep(false);
    assert.equal(s.forgotten, 0);
    await n.open();
    await n.keep(true);
    assert.equal(s.forgotten, 0);
    await n.keep(false);
    assert.deepEqual([s.forgotten, s.mark], [1, null]);
    await n.open();
    s.permission = 'denied';
    await n.keep(true);
    assert.equal(s.forgotten, 2);
  });
  test('silme isteği geçmezse unutulmaz, sonraki sefer yeniden denenir', async () => {
    const { s, n } = setup({ permission: 'granted' });
    await n.open();
    s.fail = true;
    await assert.rejects(n.keep(false));
    assert.equal(s.mark, 'A');
    s.fail = false;
    await n.keep(false);
    assert.deepEqual([s.forgotten, s.mark], [1, null]);
  });
});

describe('Derleme yalnız yaklaşık konum ister', () => {
  const app = JSON.parse(readFileSync(resolve(APP, 'app.json'), 'utf8')).expo;
  const names = app.plugins.map((p: string | [string]) => (Array.isArray(p) ? p[0] : p));
  test('iPhone: yaklaşık varsayılan, arka plan ve tam konum isteği yok; izin sözleri üç dilde', () => {
    const o = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-location')[1];
    assert.equal(o.isIosReducedAccuracyByDefault, true);
    assert.equal(o.locationFullAccuracyPermission, false);
    assert.ok(!o.isIosBackgroundLocationEnabled && !o.isAndroidBackgroundLocationEnabled && !o.isAndroidForegroundServiceEnabled);
    assert.ok(!(app.ios.infoPlist?.UIBackgroundModes ?? []).includes('location'));
    for (const l of ['tr', 'en', 'az']) {
      const w = JSON.parse(readFileSync(resolve(APP, `i18n/native/${l}.json`), 'utf8')).ios;
      for (const k of ['NSLocationWhenInUseUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription', 'NSLocationAlwaysUsageDescription']) assert.ok(w[k]?.length > 40, `${l} ${k}`);
    }
  });
  test('Android: tam konum, arka plan ve konum servisleri pakete girmez', async () => {
    assert.ok(names.indexOf('./plugins/with-coarse-location') > names.indexOf('expo-location'));
    const withCoarse = createRequire(import.meta.url)(resolve(APP, 'plugins/with-coarse-location.js'));
    const c = withCoarse({ name: 'x', slug: 'x', android: { permissions: [] } });
    const manifest = { manifest: { $: {}, 'uses-permission': [], application: [{ $: { 'android:name': '.MainApplication' } }] } };
    const out = (await c.mods.android.manifest({ ...c, modRequest: { nextMod: async (x: unknown) => x }, modResults: manifest })).modResults.manifest;
    const removed = (xs: { $: Record<string, string> }[]) => xs.filter((x) => x.$['tools:node'] === 'remove').map((x) => x.$['android:name']);
    assert.ok(removed(out['uses-permission']).includes('android.permission.ACCESS_FINE_LOCATION'));
    assert.ok(!removed(out['uses-permission']).includes('android.permission.ACCESS_COARSE_LOCATION'));
    // The names are the library's own: a rename there would bring the services back.
    const lib = readFileSync(resolve(APP, 'node_modules/expo-location/android/src/main/AndroidManifest.xml'), 'utf8');
    const services = [...lib.matchAll(/<service[^>]*android:name="([^"]+)"/g)].map((m) => (m[1].startsWith('.') ? `expo.modules.location${m[1]}` : m[1]));
    assert.deepEqual(removed(out.application[0].service).sort(), services.sort());
  });
});
