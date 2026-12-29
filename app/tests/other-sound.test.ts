/// <reference types="node" />
// A voice message while in a room: the room goes quiet and comes back by itself (lib/other-sound, lib/room-session
// audioFocus, modules/similar-room-service OtherSounds). Owners, 30 Dec 2026: "play'e bassak odayı sessize alsa, dinleme
// bitince odanın sesini açsa her şey normal devam etse".
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

register('./outside-call-hooks.mjs', import.meta.url);

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');

const ls = new Set<(e: { on: boolean }) => void>();
let watched = false;
const phone = (on: boolean) => ls.forEach((l) => l({ on }));
(globalThis as { __native?: unknown }).__native = {
  SimilarRoomService: {
    addListener: (e: string, l: (e: { on: boolean }) => void) => (assert.equal(e, 'onOtherSound'), ls.add(l), { remove: () => ls.delete(l) }),
    watchSounds: (on: boolean) => ((watched = on), true),
  },
};
const { watchSounds } = await import('@/lib/other-sound');
const S = await import('@/lib/room-session');

const s = () => S.getSession().session!;
let volumes: number[] = [];
let publishing = false;
let mutesAway = false;
let kept: boolean | undefined;
beforeEach(() => {
  S.resetSession();
  volumes = [];
  publishing = false;
  mutesAway = false;
  S.setEngine({
    capabilities: { backgroundAudio: true, get mutesAway() { return mutesAway; } },
    connect: () => {},
    disconnect: () => {},
    setPublishing: (on: boolean, keep?: boolean) => void ((publishing = on), (kept = keep)),
    setRoute: () => {},
    setPlaybackVolume: (v: number) => void volumes.push(v),
    stats: () => ({ route: 'speaker', publishing }),
  } as unknown as Parameters<typeof S.setEngine>[0]);
  S.openRoom('r1', { title: 'Oda', cover: '' });
  S.engineEvent('r1', { type: 'connected' });
});

/** On a mic that is on. */
function talk() {
  S.reportRoomState('r1', { joined: true, seated: true });
  S.setMicWant(true);
  assert.equal(publishing, true);
}

describe('odadayken sesli mesaj', () => {
  test('başlayınca oda susar, mikrofon durur; bitince ikisi de eski hâline döner', () => {
    talk();
    S.setPlaybackVolume(0.6);
    S.audioFocus(true, 'm1');
    assert.equal(volumes.at(-1), 0, 'oda duyulmaz');
    assert.equal(publishing, false, 'mesaj mikrofondan odaya gitmez');
    assert.equal(s().seated, true, 'yerinden inmez');
    S.audioFocus(false, 'm1');
    assert.equal(volumes.at(-1), 0.6, 'önceki düzeyiyle');
    assert.equal(publishing, true);
  });

  test('kapalı mikrofon ve kapalı oda sesi kapalı kalır', () => {
    S.reportRoomState('r1', { joined: true, seated: true });
    S.setRoomSound(false);
    S.audioFocus(true, 'm1');
    S.audioFocus(false, 'm1');
    assert.equal(publishing, false);
    assert.equal(volumes.at(-1), 0);
    assert.deepEqual([s().micWant, s().soundOff], [false, true]);
  });

  test('biri bitince öteki sürüyorsa oda susmaya devam eder', () => {
    S.audioFocus(true, 'm1');
    S.audioFocus(true);
    S.audioFocus(false, 'm1');
    assert.equal(volumes.at(-1), 0);
    S.audioFocus(false);
    assert.equal(volumes.at(-1), 1);
  });

  test('dinlerken arama gelirse arama kuralı geçerlidir; arama bitince mesaj sürüyorsa oda susar', () => {
    talk();
    S.audioFocus(true, 'm1');
    S.phoneCall(true);
    assert.equal(s().interruption, 'phone_call');
    S.audioFocus(false, 'm1');
    assert.equal(s().interruption, 'phone_call');
    S.audioFocus(true, 'm2');
    S.phoneCall(false);
    assert.equal(s().interruption, 'focus_loss');
    S.audioFocus(false, 'm2');
    assert.equal(publishing, true);
  });

  test('WhatsApp: yalnız oda açıkken dinlenir, oda kapanınca bırakılır', () => {
    const w = watchSounds();
    assert.equal(watched, false);
    w.start();
    w.start();
    assert.deepEqual([watched, ls.size], [true, 1]);
    phone(true);
    assert.equal(volumes.at(-1), 0);
    phone(false);
    assert.equal(volumes.at(-1), 1);
    phone(true);
    w.stop();
    assert.deepEqual([watched, ls.size], [false, 0]);
    assert.equal(s().interruption, null, 'bırakılınca oda sessiz kalmaz');
  });
});

describe('sesli mesajı çalan her yer ve odanın her sesi', () => {
  test('özel mesaj, aile ve ajans sohbeti, ses tanıtımı', () => {
    for (const f of ['dm-voice', 'family-chat-live', 'voice-intro']) assert.match(read(`src/components/${f}.tsx`), /useHushRoom\(st\.playing\)/, f);
  });

  test('odanın müziği, efektleri ve masası da susar', () => {
    assert.match(read('src/components/room/live-room.tsx'), /const quiet = soundOff .*'phone_call' .*'focus_loss';/);
  });

  test('Android: müzik ve video odayı susturmaz, çalan telefon da', () => {
    const src = read('modules/similar-room-service/android/src/main/java/expo/modules/similarroomservice/OtherSounds.kt');
    // Only a sound taken for a while, and only while it is really heard.
    assert.match(src, /AUDIOFOCUS_LOSS_TRANSIENT -> lent = true/);
    assert.match(src, /AUDIOFOCUS_LOSS -> \{\s+held = false\s+lent = false/);
    assert.match(src, /if \(lent && sounding\(\)\)/);
    assert.match(src, /SOUNDS = intArrayOf\(AudioAttributes\.USAGE_MEDIA, AudioAttributes\.USAGE_UNKNOWN\)/);
    // Taken again once that music has long been silent: the next message must be noticed too.
    assert.match(src, /if \(!sounding\(\)\) handler\.postDelayed\(take, QUIET_MS\)/);
    // Never taken from someone's music.
    assert.match(src, /!away \|\| held \|\| sounding\(\)\) return/);
  });
});

// Owners, 30 Dec 2026: "iphone'da whatsappdan mesaj atarken odadakiler de duyuyor"; the mic closes as I leave the app.
describe("iPhone'da uygulamadan çıkınca", () => {
  test('mikrofon susar, oda duyulmaya devam eder; dönünce mikrofon kendiliğinden açılır', () => {
    mutesAway = true;
    talk();
    S.setPlaybackVolume(0.6);
    S.onAppState('background');
    assert.deepEqual([publishing, kept, S.micBlock(s())], [false, true, 'background']);
    assert.equal(volumes.at(-1), 0.6, 'odayı duymaya devam eder');
    assert.deepEqual([s().seated, s().micWant, S.hearing(s())], [true, true, true]);
    S.onAppState('active');
    assert.equal(publishing, true);
  });

  test('kapalı mikrofon dönünce de kapalıdır, kaydı bırakılır', () => {
    mutesAway = true;
    talk();
    S.setMicWant(false);
    S.onAppState('background');
    assert.deepEqual([publishing, kept], [false, false]);
    S.onAppState('active');
    assert.equal(publishing, false);
  });

  test('dışarıdayken arama gelip biterse mikrofon ancak dönünce açılır', () => {
    mutesAway = true;
    talk();
    S.onAppState('background');
    S.phoneCall(true);
    assert.deepEqual([publishing, kept], [false, false]);
    S.phoneCall(false);
    assert.equal(publishing, false);
    S.onAppState('active');
    assert.equal(publishing, true);
  });

  test("Android'de arka planda konuşma sürer", () => {
    talk();
    S.onAppState('background');
    assert.equal(publishing, true);
  });
});
