/// <reference types="node" />
// What ended or froze the app on Android phones in Dec 2026 (Play vitals; docs/DENETIM.md, 19 Aralık 2026), kept from
// coming back: the voice server's one-connection mode, screen changes piling up in the background, and a microphone
// that couldn't start. The native halves are read as text; they were measured on a virtual phone.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';
import { join, resolve } from 'node:path';

register('./mic-engine-hooks.mjs', import.meta.url);

const APP = resolve(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(APP, p), 'utf8');
const KT = 'modules/similar-room-service/android/src/main/java/expo/modules/similarroomservice/';

describe('ses sunucusuna iki bağlantı (tek bağlantı Android’de uygulamayı kapatıyordu)', () => {
  let given: Record<string, unknown> | undefined;
  before(async () => {
    const timer = globalThis.setInterval;
    globalThis.setInterval = ((f: () => void, ms: number) => timer(f, ms).unref()) as typeof setInterval;
    const me = { permissions: {}, attributes: {}, getTrackPublication: () => undefined, setAttributes: async () => {}, publishData: async () => {}, setMicrophoneEnabled: async () => {} };
    const r = { state: 'Disconnected', localParticipant: me, remoteParticipants: new Map(), on: () => r, prepareConnection: async () => {}, startAudio: async () => {}, connect: async () => void (r.state = 'Connected'), disconnect: async () => {} };
    (globalThis as unknown as { __newRoom: (o: Record<string, unknown>) => unknown }).__newRoom = (o) => ((given = o), r);
    const { createLiveKitEngine } = await import('@/lib/livekit-engine');
    const engine = createLiveKitEngine({ url: 'wss://x', getToken: async () => 't', attachAudio: false });
    engine.connect('1');
    await new Promise((done) => setTimeout(done, 5));
    engine.disconnect();
    globalThis.setInterval = timer;
  });

  test('oda iki bağlantıyla açılır', () => assert.equal(given?.singlePeerConnection, false));

  test('uygulamada ses odası açan her yer aynısını ister', () => {
    const files = readdirSync(join(APP, 'src'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
    const rooms = files.flatMap((f) => [...read(join('src', f)).matchAll(/new Room\([^)]*\)?/g)].map((m) => ({ f, made: m[0] })));
    assert.ok(rooms.length >= 2, 'oda ve görüşme');
    for (const { f, made } of rooms) assert.match(made, /\.\.\.TWO_CONNECTIONS/, f);
  });
});

describe('arka planda biriken ekran değişiklikleri (dönüşte donma, bellek taşması)', () => {
  const frames = read(`${KT}BackgroundFrames.kt`);
  const module = read(`${KT}SimilarRoomServiceModule.kt`);

  test('uygulama ekrandan çıkınca başlar; dönünce ve ekran kapanınca hemen durur', () => {
    // Called there and then: a stop posted for later could let a pause land on a visible screen.
    assert.match(module, /OnActivityEntersBackground \{\s*backgroundFrames\.start\(\)/);
    assert.match(module, /OnActivityEntersForeground \{\s*backgroundFrames\.stop\(\)/);
    assert.match(module, /OnActivityDestroys \{ backgroundFrames\.stop\(\) \}/);
  });

  test('ekran açıkken React Native’in çizimini asla durdurmaz', () => {
    // Every place that pauses it has just asked whether the app is on screen.
    assert.match(frames, /private fun turn\(\) \{[^}]*?if \(onScreen\(\)\) return stop\(\)\s+manager\(true\)/);
    assert.match(frames, /private fun counted\(\) \{\s+if \(!away\) return\s+if \(onScreen\(\)\) return stop\(\)/);
    assert.match(frames, /if \(left > 0 && !onScreen\(\)\) manager\(false\)/);
    assert.match(frames, /lifecycleState == LifecycleState\.RESUMED/);
    assert.equal(frames.match(/onHostPause\(\)/g)?.length, 1);
    assert.equal(frames.match(/manager\(false\)/g)?.length, 2);
  });

  test('oda sohbeti arka plandayken çizilmez (tests/cell.test.ts)', () => {
    assert.match(read('src/components/room/room-air.tsx'), /stillWhileAway\(feed, appAway, onAppChange\)/);
  });
});

describe('açılamayan mikrofon uygulamayı kapatmaz (Android 9 ve öncesi)', () => {
  test('oda ya da görüşme açılırken kurulur; okuyamazsa hiçbir şeye dokunmaz', () => {
    assert.match(read(`${KT}SimilarRoomServiceModule.kt`), /Function\("start"\) \{[^}]*?MicStartGuard\.install \{ sendEvent\("onMicFailed"/);
    const guard = read(`${KT}MicStartGuard.kt`);
    assert.match(guard, /"onWebRtcAudioRecordStartError" -> \{\s+started\.set\(false\)\s+failed\(\)/);
    assert.match(guard, /if \(listener\.get\(input\) != null\) return/);
    assert.match(guard, /catch \(e: Throwable\)/);
  });

  test('adıyla ulaştığı sınıfların hepsi yayın derlemesinde adını korur', () => {
    // The release build renames what no rule keeps: the first version of the guard looked for a renamed field, found
    // nothing and did nothing (seen on the virtual phone, 19 Dec 2026).
    const rules = read('plugins/with-android-release-build.js');
    assert.match(rules, /-keep class livekit\.org\.webrtc\.\*\* \{ \*; \}/);
    assert.match(rules, /-keep class com\.livekit\.reactnative\.LiveKitReactNative \{ \*; \}/);
    assert.deepEqual([...read(`${KT}MicStartGuard.kt`).matchAll(/Class\.forName\("([^"]+)"\)/g)].map((m) => m[1]), ['com.livekit.reactnative.LiveKitReactNative']);
  });
});
