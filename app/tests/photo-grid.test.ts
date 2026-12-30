// Fotoğraf ızgarası (sahip, 30 Aralık 2026: "bu tasarımın içine ilk sıraya kamera simgesi koy, açılışa 2 farklı seçenek
// getirme"): a photo button opens the photos at once, the camera before them. lib/photo-grid says how on this phone,
// which tiles stand in which order, and what a cut photo keeps.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { accessOf, coverSize, cutOf, gridTiles, gridWay } from '@/lib/photo-grid';

const photos = [{ id: 'a' }, { id: 'b' }];
const kinds = (t: { kind: string }[]) => t.map((x) => x.kind);

describe('Bu telefonda nasıl açılır', () => {
  test('iPhone kendi ızgaramızı gösterir', () => assert.equal(gridWay({ os: 'ios', version: 18, embedded: false }), 'own'));
  test('Android 12 ve altı kendi ızgaramızı gösterir: izni uygulamada zaten var', () => {
    assert.equal(gridWay({ os: 'android', version: 32, embedded: false }), 'own');
  });
  test('gömülü seçicisi olan Android onu gösterir', () => assert.equal(gridWay({ os: 'android', version: 36, embedded: true }), 'phone'));
  test('gömülü seçicisi olmayan Android 13+ fotoğraf izni istemez, galeriyi açan kare gösterir', () => {
    assert.equal(gridWay({ os: 'android', version: 33, embedded: false }), 'tiles');
  });
  test('tarayıcı kendi penceresini doğrudan açar', () => assert.equal(gridWay({ os: 'web', version: 0, embedded: false }), 'direct'));
});

describe('İzin', () => {
  test('tam, seçili fotoğraflar, yok', () => {
    assert.equal(accessOf({ granted: true, accessPrivileges: 'all' }), 'all');
    assert.equal(accessOf({ granted: true }), 'all'); // Android says no more than this
    assert.equal(accessOf({ granted: true, accessPrivileges: 'limited' }), 'limited');
    assert.equal(accessOf({ granted: false, accessPrivileges: 'none' }), 'none');
  });
});

describe('Karelerin sırası', () => {
  test('ilk kare her durumda kamera', () => {
    for (const access of ['asking', 'all', 'limited', 'none'] as const) assert.equal(gridTiles({ access, photos })[0].kind, 'camera', access);
  });
  test('tam izinde kameradan sonra yalnız fotoğraflar', () => assert.deepEqual(kinds(gridTiles({ access: 'all', photos })), ['camera', 'photo', 'photo']));
  test('yalnız seçili fotoğraflara izin varsa sonda "Daha fazla seç"', () => {
    assert.deepEqual(kinds(gridTiles({ access: 'limited', photos })), ['camera', 'photo', 'photo', 'more']);
  });
  test('izin yoksa telefonun galerisini açan kare; eldeki fotoğraf gösterilmez', () => {
    assert.deepEqual(kinds(gridTiles({ access: 'none', photos })), ['camera', 'gallery']);
  });
  test('izin sorulurken yalnız kamera: galeri karesi bir an görünüp kaybolmaz', () => {
    assert.deepEqual(kinds(gridTiles({ access: 'asking', photos: [] })), ['camera']);
  });
  test('yarım kalan fotoğraf kameradan hemen sonra', () => {
    assert.deepEqual(kinds(gridTiles({ access: 'all', photos, left: true })), ['camera', 'left', 'photo', 'photo']);
  });
  test('aynı fotoğraf iki sayfada gelirse bir kez', () => {
    assert.deepEqual(kinds(gridTiles({ access: 'all', photos: [...photos, { id: 'b' }] })), ['camera', 'photo', 'photo']);
  });
});

describe('Kırpma', () => {
  const photo = { width: 4000, height: 3000 };
  const frame = { width: 300, height: 300 };

  test('fotoğraf çerçeveyi boşluk bırakmadan doldurur', () => {
    assert.deepEqual(coverSize(photo, frame), { width: 400, height: 300 });
    assert.deepEqual(coverSize({ width: 3000, height: 4000 }, frame), { width: 300, height: 400 });
  });
  test('dokunulmadıysa ortası kesilir', () => {
    assert.deepEqual(cutOf(photo, frame, 1, { x: 0, y: 0 }), { originX: 500, originY: 0, width: 3000, height: 3000 });
  });
  test('sağa çekilince solu, sola çekilince sağı kalır', () => {
    assert.equal(cutOf(photo, frame, 1, { x: 50, y: 0 }).originX, 0);
    assert.equal(cutOf(photo, frame, 1, { x: -50, y: 0 }).originX, 1000);
  });
  test('iki kat büyütülünce yarısı kadar yer kesilir, oran korunur', () => {
    assert.deepEqual(cutOf(photo, frame, 2, { x: 0, y: 0 }), { originX: 1250, originY: 750, width: 1500, height: 1500 });
  });
  test('kesilen yer hiçbir zaman fotoğrafın dışına taşmaz', () => {
    for (const p of [{ width: 1999, height: 1501 }, { width: 333, height: 1001 }])
      for (const f of [{ width: 343, height: 193 }, { width: 301, height: 301 }, { width: 202, height: 360 }])
        for (const scale of [1, 1.37, 4])
          for (const x of [-9999, 0.4, 9999]) {
            const c = cutOf(p, f, scale, { x, y: -x });
            assert.ok(c.originX >= 0 && c.originY >= 0 && c.originX + c.width <= p.width && c.originY + c.height <= p.height, JSON.stringify([p, f, scale, x, c]));
            assert.ok(c.width > 0 && c.height > 0);
          }
  });
});
