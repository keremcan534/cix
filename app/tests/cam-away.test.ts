/// <reference types="node" />
// The room camera while the app is away (lib/cam-away; owners, 1 Jan 2027: "odaya dönünce kamera kapanmamıştı", "WhatsApp
// sesli aramasında kamera açık kalsın, normal aramada da").
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { IOS_CAM_AWAY, camAwayOn, camStays, type CamAway } from '@/lib/cam-away';

const APP = resolve(import.meta.dirname, '..');
const base: CamAway = { supported: true, wanted: true, away: false, locked: false, outsideCall: false, live: true };
const stays = (x: Partial<CamAway>) => camStays({ ...base, ...x });
/** One change after another, each told what the camera did before it. */
const run = (...steps: Partial<CamAway>[]) => {
  let live = true;
  return steps.map((x) => (live = camStays({ ...base, ...x, live })));
};

describe('oda kamerası arka planda', () => {
  test('açık kamera uygulamadan çıkınca açık kalır', () => {
    assert.equal(stays({ away: true }), true);
  });

  test('kapalı kamera hiçbir durumda kendiliğinden açılmaz', () => {
    for (const away of [true, false]) for (const locked of [true, false]) for (const outsideCall of [true, false]) for (const live of [true, false]) {
      assert.equal(stays({ wanted: false, away, locked, outsideCall, live }), false);
    }
  });

  test('desteklemeyen telefonda ve eski yapıda bugünkü gibi: arka planda kapanır, dönüşte açılır', () => {
    assert.deepEqual(run({ supported: false, away: true }, { supported: false, away: true, outsideCall: true }, { supported: false }), [false, false, true]);
  });

  test('aramada açık kalır; kulakta kararan ya da aramada kilitlenen ekran kapatmaz', () => {
    assert.deepEqual(run({ away: true }, { away: true, outsideCall: true }, { away: true, outsideCall: true, locked: true }), [true, true, true]);
  });

  test('arama yokken kilitlenince kapanır, kilit açılınca geri gelir, uygulamaya dönülmese de', () => {
    assert.deepEqual(run({ away: true }, { away: true, locked: true }, { away: true }, {}), [true, false, true, true]);
  });

  test('arama ekran kilitliyken biterse kapanır', () => {
    assert.deepEqual(run({ away: true, outsideCall: true, locked: true }, { away: true, locked: true }), [true, false]);
  });

  test('kilitliyken kapanan kamera, kilit ekranından açılan aramayla açılmaz', () => {
    assert.deepEqual(run({ away: true, locked: true }, { away: true, locked: true, outsideCall: true }, { away: true, outsideCall: true }), [false, false, true]);
  });

  test('uygulama ekrandayken eski kilit bilgisi kamerayı tutmaz', () => {
    assert.equal(stays({ locked: true, live: false }), true);
  });

  test('aynı durum ikinci kez sorulunca cevap değişmez', () => {
    for (const away of [true, false]) for (const locked of [true, false]) for (const outsideCall of [true, false]) for (const live of [true, false]) {
      const once = stays({ away, locked, outsideCall, live });
      assert.equal(stays({ away, locked, outsideCall, live: once }), once);
    }
  });

  test('Android açık; iPhone kendi işine kadar kapalı; web yok', () => {
    assert.equal(camAwayOn('android'), true);
    assert.equal(camAwayOn('ios'), IOS_CAM_AWAY);
    assert.equal(camAwayOn('web'), false);
  });

  test('oda kamerayı bu kuralla açıp kapatır', () => {
    const room = readFileSync(resolve(APP, 'src/components/room/live-room.tsx'), 'utf8');
    assert.match(room, /const camWanted = real && full && camOn && camAllowed && !callActive;/);
    assert.match(room, /const camLive = useCamAway\(camWanted, session\?\.appState === 'background', session\?\.interruption === 'phone_call'\);/);
  });
});
