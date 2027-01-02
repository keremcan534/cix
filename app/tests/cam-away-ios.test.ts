/// <reference types="node" />
// The room camera behind the app on iPhone (lib/cam-away-ios, modules/similar-beauty CameraAway.swift): what the phone's
// module says, turned into the shared rule's `held` and `locked`, and the picture held back while iOS keeps the camera.
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

import { camAwayOn, camStays } from '@/lib/cam-away';
import { createCameraHold } from '@/lib/camera-hold';

register('./outside-call-hooks.mjs', import.meta.url);

type Away = { window?: string; locked?: boolean; taken?: boolean };
const phone = {
  ok: true,
  armed: [] as boolean[],
  allowed: [] as boolean[],
  say: (_: Away) => {},
  listeners: 0,
};
const g = globalThis as unknown as { __native: Record<string, unknown> };
g.__native = {
  SimilarCameraAway: {
    supported: () => phone.ok,
    allow: (on: boolean) => void phone.allowed.push(on),
    arm: (on: boolean) => void phone.armed.push(on),
    addListener: (_: string, l: (e: Away) => void) => {
      phone.say = l;
      phone.listeners++;
      return { remove: () => void phone.listeners-- };
    },
  },
};
const { watchIosCamera } = await import('@/lib/cam-away-ios');
const { createSimulatedEngine } = await import('@/lib/audio-engine');
const { setEngine } = await import('@/lib/room-session');

const taken: boolean[] = [];
setEngine({ ...createSimulatedEngine(() => true), setCameraTaken: (on: boolean) => void taken.push(on) });

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');

beforeEach(() => {
  phone.ok = true;
  phone.armed = [];
  taken.length = 0;
});

/** What the watch tells, and my camera by the shared rule with the app away. */
const watch = () => {
  const told: { held: boolean; locked: boolean }[] = [];
  const stop = watchIosCamera((now) => void told.push(now));
  const on = (x: { away?: boolean; outsideCall?: boolean } = {}) => {
    const last = told.at(-1) ?? { held: false, locked: false };
    return camStays({ supported: last.held, locked: last.locked, wanted: true, away: true, outsideCall: false, live: true, ...x });
  };
  return { told, stop, on };
};

describe('iPhone: oda kamerası arka planda', () => {
  test('pencere açılınca ve açılana kadar kamera açık', () => {
    const w = watch();
    assert.deepEqual(phone.armed, [true], 'pencere uygulamadan çıkmadan önce hazırlanır');
    assert.equal(w.on(), true);
    phone.say({ window: 'open' });
    assert.equal(w.on(), true);
    w.stop();
    assert.deepEqual(phone.armed, [true, false]);
    assert.equal(phone.listeners, 0);
  });

  test('pencere kapatılınca dışarıdayken kapanır, odaya dönünce kişinin seçimi geri gelir', () => {
    const w = watch();
    phone.say({ window: 'open' });
    phone.say({ window: 'closed' });
    assert.equal(w.on(), false);
    assert.equal(w.on({ away: false }), true);
    phone.say({ window: 'none' });
    assert.equal(w.on(), true, 'bir sonraki çıkışta yine açık');
    w.stop();
  });

  test('iOS pencere açmazsa bugünkü gibi kapanır', () => {
    const w = watch();
    phone.say({ window: 'refused' });
    assert.equal(w.on(), false);
    w.stop();
  });

  test('kilitlenince kapanır, aramada kapanmaz', () => {
    const w = watch();
    phone.say({ window: 'open', locked: true });
    assert.equal(w.on(), false);
    assert.equal(w.on({ outsideCall: true }), true);
    w.stop();
  });

  test('kamerayı başka uygulama alınca kamera istenmeye devam eder, yalnız görüntü durur', () => {
    const w = watch();
    phone.say({ window: 'open', taken: true });
    assert.equal(w.on(), true, 'kapatılırsa iOS geri vermez');
    phone.say({ window: 'open', taken: false });
    phone.say({ window: 'open', taken: true });
    w.stop();
    assert.deepEqual(taken, [true, false, true, false], 'bırakınca tutulan görüntü kalmaz');
  });

  test('desteklemeyen iPhone: pencere yok, hiçbir şey söylenmez', () => {
    phone.ok = false;
    const w = watch();
    assert.deepEqual(w.told, []);
    assert.deepEqual(phone.armed, []);
    assert.equal(w.on(), false);
    w.stop();
  });

  test('uygulama iPhone’da açık, iOS’un iki şartı app.json ve modülde', () => {
    assert.equal(camAwayOn('ios'), true);
    const ios = JSON.parse(read('app.json')).expo.ios;
    assert.deepEqual(ios.infoPlist.UIBackgroundModes, ['audio', 'voip', 'screen-capture']);
    const swift = read('modules/similar-beauty/ios/CameraAway.swift');
    assert.match(swift, /isPictureInPictureSupported\(\) && AVCaptureSession\(\)\.isMultitaskingCameraAccessSupported/);
    assert.deepEqual(JSON.parse(read('modules/similar-beauty/expo-module.config.json')).apple.modules, ['SimilarBeautyModule', 'CameraAwayModule']);
  });

  test('yalnız oda kamerası arkada çalışabilir; arama ve stüdyo kamerası bugünkü gibi', async () => {
    const fx = read('src/lib/camera-effects.ts');
    assert.match(fx, /allowCameraAway\(!callNames && !ownCamera\)/);
  });
});

describe('iOS kamerayı alınca görüntü tutulur', () => {
  const track = () => {
    const t = { calls: [] as string[], pauseUpstream: async () => void t.calls.push('dur'), resumeUpstream: async () => void t.calls.push('git') };
    return t;
  };

  test('durur ve geri gelir; aynı söz iki kez söylenmez', () => {
    const t = track();
    const hold = createCameraHold(() => t, () => {});
    hold.set(true);
    hold.set(true);
    hold.set(false);
    hold.set(false);
    assert.deepEqual(t.calls, ['dur', 'git']);
  });

  test('o sırada yeniden yayınlanan kamera da tutulur; tutulmuyorken dokunulmaz', () => {
    let t = track();
    const hold = createCameraHold(() => t, () => {});
    hold.again();
    assert.deepEqual(t.calls, []);
    hold.set(true);
    t = track();
    hold.again();
    assert.deepEqual(t.calls, ['dur']);
  });

  test('kamera yokken ve hata olunca oda düşmez', async () => {
    const none = createCameraHold(() => undefined, () => assert.fail('hata yok'));
    none.set(true);
    none.set(false);
    const errors: unknown[] = [];
    const bad = createCameraHold(() => ({ pauseUpstream: () => Promise.reject(new Error('x')), resumeUpstream: async () => {} }), (e) => void errors.push(e));
    bad.set(true);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(errors.length, 1);
  });
});
