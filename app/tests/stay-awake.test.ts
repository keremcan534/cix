/// <reference types="node" />
// A room must not fall asleep in the background (owners, 30 Dec 2026: "uygulamamız uyku moduna girmesin"): iPhone puts an
// app to sleep once its sound stops, and the voice engine stops it the moment the room's connection drops, before the app
// could connect again. lib/stay-awake keeps a silent sound going meanwhile.
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { LOOK_MS, createStayAwake } from '@/lib/stay-awake';

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');

describe('Oda arka planda uyumaz', () => {
  let playing = false;
  let plays = 0;
  let broken = false;
  const sound = {
    play: () => {
      plays++;
      if (broken) throw new Error('no');
      playing = true;
    },
    pause: () => void (playing = false),
    playing: () => playing,
  };
  beforeEach(() => {
    playing = false;
    plays = 0;
    broken = false;
    mock.timers.enable({ apis: ['setInterval'] });
  });
  afterEach(() => mock.timers.reset());

  test('oda açıkken arka plana geçince sessiz ses çalar, dönünce susar', () => {
    const a = createStayAwake(sound);
    a.set(true);
    assert.equal(playing, true);
    a.set(false);
    assert.equal(playing, false);
    mock.timers.tick(LOOK_MS * 5);
    assert.equal(playing, false, 'dönünce bir daha başlamaz');
  });

  test('bağlantı kopup telefon sesi durdurunca sessiz ses yeniden başlar', () => {
    const a = createStayAwake(sound);
    a.set(true);
    playing = false; // the voice engine closed the phone's audio session under it
    mock.timers.tick(LOOK_MS);
    assert.equal(playing, true);
  });

  test('çalarken yeniden başlatılmaz; iki kez istemek tek iştir', () => {
    const a = createStayAwake(sound);
    a.set(true);
    a.set(true);
    mock.timers.tick(LOOK_MS * 10);
    assert.equal(plays, 1);
  });

  test('telefon bir an izin vermezse uygulama çökmez, sonra yeniden dener', () => {
    broken = true;
    const a = createStayAwake(sound);
    a.set(true);
    mock.timers.tick(LOOK_MS);
    assert.equal(playing, false);
    broken = false;
    mock.timers.tick(LOOK_MS);
    assert.equal(playing, true);
  });

  test('yalnız iPhone, yalnız oda ya da arama açık ve uygulama arka plandayken; oda sesi ayarına dokunmaz', () => {
    const g = read('src/lib/webrtc-globals.ts');
    assert.match(g, /const stayAwake = \(\) => Platform\.OS === 'ios' && awakeForVoices\(AppState\.currentState === 'background' && voiceAudio\.held\(\) > 0\)/);
    assert.match(g.slice(g.indexOf('export async function holdAudio'), g.indexOf('async function startSession')), /stayAwake\(\)/);
    const release = g.slice(g.indexOf('export async function releaseAudio'));
    assert.ok(release.indexOf('stayAwake()') < release.indexOf("if (Platform.OS === 'ios') return"), 'oda kapanınca iPhone uyuyabilir');
    const mode = read('src/lib/audio-mode.ts');
    const awake = mode.slice(mode.indexOf('let awakeSound'));
    assert.match(awake, /sessiz\.wav/);
    assert.match(awake, /volume = 0/);
    assert.match(awake, /loop = true/);
    assert.doesNotMatch(awake, /setAudioModeAsync/);
  });

  test('sessiz.wav gerçekten sessiz', () => {
    const wav = readFileSync(resolve(APP, 'assets/sfx/sessiz.wav'));
    const data = wav.subarray(44);
    assert.ok(data.length >= 16_000);
    assert.ok(data.every((b) => b === 0));
  });

  test('Android: oda servisi, ekran kapalıyken Wi-Fi hattını da açık tutar ve bırakır', () => {
    const kt = read('modules/similar-room-service/android/src/main/java/expo/modules/similarroomservice/RoomAudioService.kt');
    assert.match(kt, /createWifiLock\(/);
    assert.match(kt, /wifi\?\.let \{ if \(it\.isHeld\) it\.release\(\) \}/);
  });
});
