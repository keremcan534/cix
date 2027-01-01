/// <reference types="node" />
// An outside call (phone, WhatsApp…) from the phone's own word to the room and the server (lib/outside-call,
// lib/live/room-activity, modules/similar-room-service OutsideCalls, modules/similar-outside-call). What it does to the mic
// is in tests/room-session.test.ts. Owners, 27 Dec 2026.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

register('./outside-call-hooks.mjs', import.meta.url);

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');
type G = { __os?: string; __native?: Record<string, unknown>; __reports: Record<string, unknown>[]; __appState: (s: string) => void };
const g = globalThis as unknown as G;

/** The phone's module: `call(on)` is what it tells; `on` whether it is watched. */
function phone(event: string, watch: string) {
  const ls = new Set<(e: { on: boolean; why?: string }) => void>();
  const p: { on: boolean; looks: number; denied: number; call: (on: boolean) => void; module: Record<string, unknown> } = {
    on: false,
    looks: 0,
    denied: 0,
    call: (on: boolean) => ls.forEach((l) => l({ on, ...(event === 'onOutsideCall' ? { why: 'mode 3 mics 7' } : null) })),
    module: {
      addListener: (e: string, l: (e: { on: boolean }) => void) => (assert.equal(e, event), ls.add(l), { remove: () => ls.delete(l) }),
      [watch]: (on: boolean): boolean => ((p.on = on), true),
      notCall: (): boolean => (p.denied++, true),
      look: (): void => void p.looks++,
    },
  };
  return p;
}
const android = phone('onOutsideCall', 'watchCalls');
const ios = phone('onCall', 'watch');
g.__native = { SimilarRoomService: android.module, SimilarOutsideCall: ios.module };
g.__reports = [];

const { notOnCall, watchOutsideCalls } = await import('@/lib/outside-call');
const { startRoomActivity, stopRoomActivity, tellNotOnCall } = await import('@/lib/live/room-activity');
const S = await import('@/lib/room-session');

describe('aramayı telefon söyler (lib/outside-call)', () => {
  afterEach(() => delete g.__os);

  for (const [os, p] of [['android', android], ['ios', ios]] as const) {
    test(`${os}: yalnız oda açıkken dinlenir, her değişiklik bir kez söylenir`, () => {
      g.__os = os;
      const told: boolean[] = [];
      const calls = watchOutsideCalls((on) => told.push(on));
      assert.equal(p.on, false);
      calls.start();
      calls.start();
      assert.equal(p.on, true);
      p.call(false);
      p.call(true);
      p.call(true);
      p.call(false);
      p.call(true);
      assert.deepEqual(told, [true, false, true]);
      calls.stop();
      assert.equal(p.on, false);
      assert.deepEqual(told, [true, false, true, false], 'oda kapanınca arama odanın işi değil');
      p.call(true);
      assert.equal(told.length, 4);
    });
  }

  test('iPhone uygulamayı uyutmuş olabilir: dönüşte yeniden sorulur', () => {
    g.__os = 'ios';
    const calls = watchOutsideCalls(() => {});
    calls.start();
    const before = ios.looks;
    g.__appState('background');
    g.__appState('active');
    assert.equal(ios.looks, before + 1);
    calls.stop();
  });

  // 30 Dec 2026: another app held the mic, the room took it for a call and stayed silent with the user in it.
  for (const [os, p] of [['android', android], ['ios', ios]] as const) {
    test(`${os}: "Aramada değilim" odayı açar; aynı kayıt yeniden arama sayılmaz, yeni arama sayılır`, () => {
      g.__os = os;
      const told: boolean[] = [];
      const calls = watchOutsideCalls((on) => told.push(on));
      calls.start();
      assert.equal(notOnCall(), undefined);
      assert.deepEqual(told, [], 'arama yokken bir şey yapmaz');
      p.call(true);
      assert.equal(notOnCall(), os === 'android' ? 'android mode 3 mics 7' : 'ios', 'neyin arama sanıldığını söyler');
      assert.deepEqual(told, [true, false]);
      if (os === 'android') {
        assert.equal(p.denied, 1, 'hangi kaydın sayılmayacağını telefon modülü tutar');
      } else {
        g.__appState('active');
        p.call(true);
        assert.deepEqual(told, [true, false], 'dönüşte yine sorulur, aynı arama');
      }
      p.call(false);
      p.call(true);
      assert.deepEqual(told, [true, false, true]);
      calls.stop();
      notOnCall();
      assert.deepEqual(told, [true, false, true, false]);
    });
  }

  test('odadan çıkıp girince "Aramada değilim" unutulur', () => {
    g.__os = 'ios';
    const told: boolean[] = [];
    const calls = watchOutsideCalls((on) => told.push(on));
    calls.start();
    ios.call(true);
    notOnCall();
    calls.stop();
    calls.start();
    ios.call(true);
    assert.deepEqual(told, [true, false, true]);
    calls.stop();
  });

  test('eski derlemede ve webde hiçbir şey olmaz', () => {
    const was = g.__native;
    g.__os = 'web';
    const calls = watchOutsideCalls(() => assert.fail());
    calls.start();
    calls.stop();
    g.__native = was;
  });
});

describe('sunucuya söylenir (lib/live/room-activity)', () => {
  const last = () => g.__reports.at(-1)!;
  beforeEach(() => {
    S.resetSession();
    startRoomActivity();
    S.openRoom('r1', { title: 'Oda', cover: '' });
    S.engineEvent('r1', { type: 'connected' });
    g.__reports.length = 0;
  });
  afterEach(() => {
    stopRoomActivity();
    S.resetSession();
  });

  test('arama açılınca ve bitince hemen, birer kez', () => {
    S.phoneCall(true);
    assert.equal(g.__reports.length, 1);
    assert.deepEqual([last().room, last().onCall], ['r1', true]);
    S.phoneCall(true);
    assert.equal(g.__reports.length, 1);
    S.phoneCall(false);
    assert.equal(g.__reports.length, 2);
    assert.deepEqual([last().onCall, last().idleSec], [false, 0], 'bitişi dokunuş sayılır');
  });

  test('"Aramada değilim": neyin arama sanıldığı sunucuya bir kez gider', () => {
    tellNotOnCall('android mode 3 mics 7');
    assert.equal(g.__reports.length, 1);
    assert.deepEqual([last().room, last().onCall, last().notCall], ['r1', false, 'android mode 3 mics 7']);
  });

  test('aramada bağlantı koparsa da söylenir; aramasız kopukken söylenmez', () => {
    S.engineEvent('r1', { type: 'lost' });
    g.__appState('background');
    assert.equal(g.__reports.length, 0);
    S.phoneCall(true);
    assert.equal(last().onCall, true);
    g.__appState('active');
  });

  test('aramadayken odadan çıkılırsa yeri tutulmasın diye söylenir', () => {
    S.phoneCall(true);
    S.endRoom('left');
    assert.deepEqual([last().room, last().onCall], ['r1', false]);
  });
});

describe('dış arama: yerel modüller', () => {
  const kt = 'modules/similar-room-service/android/src/main/java/expo/modules/similarroomservice/';

  test('Android: yanıtlanan arama MODE_IN_CALL, çalan değil; yeni izin yok', () => {
    const src = read(`${kt}OutsideCalls.kt`);
    assert.match(src, /AudioManager\.MODE_IN_CALL/);
    assert.doesNotMatch(src, /== AudioManager\.MODE_RINGTONE/);
    // Our own recording, the phone's own sound sent to the room and a voice note are no call.
    assert.match(src, /clientAudioSource != MediaRecorder\.AudioSource\.REMOTE_SUBMIX && it\.clientAudioSessionId !in ours/);
    assert.match(src, /catch \(e: Throwable\) \{[\s\S]*?false\s*\}/);
    for (const f of ['app.json', 'modules/similar-room-service/android/src/main/AndroidManifest.xml']) assert.doesNotMatch(read(f).replace(/"blockedPermissions": \[[^\]]*\]/, ''), /READ_PHONE_STATE|READ_CALL_LOG|ANSWER_PHONE_CALLS/);
    assert.match(read(`${kt}SimilarRoomServiceModule.kt`), /outsideCalls\?\.stop\(\)\s+outsideCalls = null/);
  });

  test('Android: arka planda sesli sohbeti olan oyun arama sayılmaz (28 Aralık 2026: oda susuyor, mikrofon kapanıyordu)', () => {
    const src = read(`${kt}OutsideCalls.kt`);
    // A call hushes music and games; a game plays its own sound beside its mic. Only while our app is away: on screen the
    // sounds are our own.
    assert.match(src, /USAGE_GAME, AudioAttributes\.USAGE_MEDIA, AudioAttributes\.USAGE_UNKNOWN/);
    assert.match(src, /away && otherSound\(\)/);
    // The room's own music plays on in the background: it is no game, and a call answered over it is still a call.
    assert.match(src, /playing > \(if \(ownMusic\) 1 else 0\)/);
    // What was already told as a call stays one, whatever plays during it.
    assert.match(src, /if \(id in told\) return false/);
    const module = read(`${kt}SimilarRoomServiceModule.kt`);
    assert.match(module, /OnActivityEntersBackground \{[^}]*away\(true\)/);
    assert.match(module, /OnActivityEntersForeground \{[^}]*away\(false\)/);
    assert.match(module, /Function\("ownMusic"\)/);
    assert.match(read('src/components/room/room-music.tsx'), /tellOwnMusic\(sounding\)/);
  });

  // Owners, 30 Dec 2026: "aktif pencere kontrolü alır".
  test('Android: ekrandaki uygulama mikrofonu alır: başka uygulamanın kaydı yalnız arka plandayken aramadır', () => {
    const src = read(`${kt}OutsideCalls.kt`);
    assert.match(src, /val calls = if \(!away\) emptyList\(\) else others\.filterNot/);
    assert.match(src, /if \(!on && last\) settle\(\) else look\(\)/, 'dönünce beklemeden');
    // The phone's own call goes on over the app on screen; "Aramada değilim" is for a mode left on without one.
    assert.match(src, /val call = phoneCall\(\) \|\| appCall\(\)/);
    assert.match(src, /if \(!on\) phoneDenied = false/);
    assert.match(read(`${kt}SimilarRoomServiceModule.kt`), /Function\("notCall"\)/);
    assert.match(read('src/components/room/session-ui.tsx'), /const why = notOnCall\(\);[\s\S]*?tellNotOnCall\(why\)/);
  });

  test('Android: aramadan sonra oda, önceki ses düzeyi ve hoparlörüyle döner', () => {
    const calls = read(`${kt}OutsideCalls.kt`);
    assert.match(calls, /if \(call\) sound\.keep\(\) else sound\.giveBack\(\)/);
    const src = read(`${kt}RoomSound.kt`);
    // Read only while the room has the phone's sound, and never during the call or before it was given back.
    assert.match(src, /kept != null \|\| audio\.mode != AudioManager\.MODE_IN_COMMUNICATION\) return/);
    assert.match(src, /was\.speaker && !speaker\(\) && !headset\(\)/);
    assert.match(src, /setStreamVolume\(STREAM, was\.volume, 0\)/);
  });

  test('Android: arama bitince önce odanın ses kipi döner, mikrofon sonra açılır', () => {
    // The guard looks only every 2 s: a mic opened before it started in the phone's normal mode.
    assert.match(read('src/lib/voice-setup.ts'), /watchOutsideCalls\(\(on\) => \{\s*if \(!on\) checkCallMode\(\);\s*phoneCall\(on\);\s*\}\)/);
  });

  test('arama sürerken odanın hiçbir sesi duyulmaz: müzik, efektler, masa, ekran videosu', () => {
    const room = read('src/components/room/live-room.tsx');
    assert.match(room, /const quiet = soundOff \|\| session\?\.interruption === 'phone_call' \|\| session\?\.interruption === 'focus_loss';/);
    assert.match(room, /const fxMuted = quiet \|\| !settings\.giftSounds \|\| callActive;/);
    assert.match(room, /musicEnabled && !callActive && !quiet, musicVolume/);
    assert.match(room, /hush=\{quiet \|\| callActive/);
    assert.match(room, /soundOff=\{quiet\}/);
  });

  test('iPhone: yanıtlanan ve bitmeyen arama', () => {
    const src = read('modules/similar-outside-call/ios/SimilarOutsideCallModule.swift');
    assert.match(src, /hasConnected && !\$0\.hasEnded/);
    assert.deepEqual(JSON.parse(read('modules/similar-outside-call/expo-module.config.json')).platforms, ['apple']);
    assert.equal(existsSync(resolve(APP, 'modules/similar-outside-call/ios/SimilarOutsideCall.podspec')), true);
  });

  test('oda açık olduğu sürece dinlenir, bağlantı koptuğunda da (lib/voice-setup)', () => {
    const src = read('src/lib/voice-setup.ts');
    assert.match(src, /watchSession\(\(\) => \{[\s\S]*?status !== 'ended'\) calls\.start\(\);\s+else calls\.stop\(\);/);
    assert.match(src, /onRoomClosed: \(\) => releaseAudio\('room'\)/);
  });
});
