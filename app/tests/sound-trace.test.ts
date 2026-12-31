/// <reference types="node" />
// iPhone: the sound's changes while I am away with my mic on, handed to the server's log (lib/sound-trace, modules/
// similar-outside-call SoundTrace, server/api/sound-trace.mjs). It only looks: the mic and the room stay as they are.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';

register('./outside-call-hooks.mjs', import.meta.url);

const read = (f: string) => readFileSync(resolve(import.meta.dirname, '..', f), 'utf8');
const g = globalThis as unknown as { __os?: string; __native?: Record<string, unknown>; __reports: { text?: string }[]; __appState: (s: string) => void };
let tracing = false;
let starts = 0;
let tell: ((e: { at: number; what: string }) => void) | undefined;
g.__native = {
  SimilarOutsideCall: {
    trace: (on: boolean) => ((tracing = on), void (on && starts++)),
    addListener: (e: string, l: typeof tell) => (assert.equal(e, 'onSound'), (tell = l), { remove: () => (tell = undefined) }),
  },
};
g.__reports = [];
g.__os = 'ios';

const { AWAY_MIN_MS, TEXT_MAX, TRIPS_MAX, soundText, watchSoundTrace } = await import('@/lib/sound-trace');
const S = await import('@/lib/room-session');
// The server's own rule.
const TAKES = /^[\w .+-]+$/;

let publishing: boolean[] = [];
const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;
watchSoundTrace();
beforeEach(() => {
  g.__appState('active');
  S.resetSession();
  publishing = [];
  g.__reports.length = 0;
  S.setEngine({
    capabilities: { backgroundAudio: true },
    connect: () => {},
    disconnect: () => {},
    setPublishing: (on: boolean) => void publishing.push(on),
    setRoute: () => {},
    setPlaybackVolume: () => {},
    stats: () => ({ route: 'speaker', publishing: publishing.at(-1) }),
  } as unknown as Parameters<typeof S.setEngine>[0]);
  S.openRoom('r1', { title: 'Oda', cover: '' });
  S.engineEvent('r1', { type: 'connected' });
  S.reportRoomState('r1', { joined: true, seated: true });
});
afterEach(() => g.__appState('active'));

describe('iPhone ses izi', () => {
  test('mikrofon açıkken uygulamadan çıkınca bakılır, dönünce tek yazı gider; mikrofona dokunulmaz', () => {
    S.setMicWant(true);
    const before = publishing.length;
    g.__appState('background');
    assert.equal(tracing, true);
    const from = clock;
    tell!({ at: from + 10, what: 'other0 hint0 inMicrophoneBuiltIn' });
    tell!({ at: from + 3_200, what: 'hint1' });
    clock += AWAY_MIN_MS + 1_000;
    g.__appState('active');
    assert.equal(tracing, false);
    assert.equal(g.__reports.length, 1);
    assert.match(g.__reports[0].text!, /^\d\d\.\d\d\.\d\d \+0\.0 other0 hint0 inMicrophoneBuiltIn \+3\.2 hint1 \+5\.0 back$/);
    assert.match(g.__reports[0].text!, TAKES);
    assert.ok(publishing.slice(before).every((on) => on), 'mikrofon hiç kapanmaz');
  });

  test('mikrofon kapalıysa bakılmaz; kısa çıkışta yazı gitmez', () => {
    g.__appState('background');
    assert.equal(tracing, false);
    g.__appState('active');
    S.setMicWant(true);
    g.__appState('background');
    clock += AWAY_MIN_MS - 1;
    g.__appState('active');
    assert.equal(tracing, false);
    assert.equal(g.__reports.length, 0);
  });

  test('bir açılışta en çok TRIPS_MAX kez', () => {
    S.setMicWant(true);
    for (let i = 0; i < TRIPS_MAX + 3; i++) {
      g.__appState('background');
      clock += AWAY_MIN_MS;
      g.__appState('active');
    }
    assert.ok(g.__reports.length < TRIPS_MAX + 1);
    const n = starts;
    g.__appState('background');
    assert.equal(starts, n);
  });

  test('uzun yazı sığdırılır, sonu hep durur; yabancı harf çıkmaz', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ at: i * 1000, what: 'route8 inBluetoothHFP outBluetoothHFP=ö' }));
    const text = soundText(0, 500_000, many);
    assert.ok(text.length <= TEXT_MAX);
    assert.match(text, / more \+500\.0 back$/);
    assert.match(text, TAKES);
  });

  test('eski iPhone sürümünde ve Android’de hiçbir şey olmaz', () => {
    assert.match(read('modules/similar-outside-call/index.ts'), /if \(!native\?\.trace\) return undefined;/);
    assert.match(read('src/lib/sound-trace.ts'), /if \(Platform\.OS !== 'ios'\) return;/);
  });

  test('yalnız okur: ses ayarını değiştiren bir çağrı yok, cihaz adı alınmaz', () => {
    const src = read('modules/similar-outside-call/ios/SoundTrace.swift');
    assert.doesNotMatch(src, /setActive|setCategory|setMode|setPreferred|overrideOutput|portName|installTap/);
  });
});
