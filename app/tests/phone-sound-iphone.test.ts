/// <reference types="node" />
// Telefon sesi on the iPhone (modules/similar-phone-sound/ios; owners, 1 Jan 2027: "ios da telefondan çal özelliği yok"):
// iOS 27's ScreenCaptureKit gives the phone's sound, the room itself is left out of it, and it joins the mic's track
// after everything that cleans the voice. What needs a real iPhone is in docs/TELEFON_SESI.md.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { ASK, NOTES, STEPS, createPhoneSound, endText } from '@/lib/live/phone-sound';

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8').replace(/\r\n/g, '\n');
const ios = (f: string) => read(`modules/similar-phone-sound/ios/${f}`);
/** Without the comments, so a rule is found in the code and not in the words about it. */
const code = (f: string) => ios(f).replace(/\/\/.*$/gm, '');

const COMPILER = [process.env.CXX, 'c++', 'g++', 'clang++'].find((c) => c && spawnSync(c, ['--version']).status === 0);

describe('telefon sesi, iPhone: ses', () => {
  test('sesin mikrofona karışması (gerçek parça çalıştırılır)', { skip: !COMPILER && !process.env.CI ? 'C++ derleyicisi yok' : false }, () => {
    assert.ok(COMPILER, 'CI’da derleyici bulunmalı');
    const dir = mkdtempSync(join(process.env.TEST_TMP ?? tmpdir(), 'phone-mix-'));
    try {
      const exe = join(dir, 'phone-mix.exe');
      execFileSync(COMPILER, ['-std=c++17', '-O2', '-Wall', '-Werror', resolve(APP, 'tests/native/phone-mix.cpp'), '-o', exe, ...(process.env.CXXFLAGS?.split(' ') ?? [])]);
      assert.equal(spawnSync(exe).status, 0, 'tests/native/phone-mix.cpp içindeki numaralı kural tutmadı');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('müzik, sesin bütün temizlenmesinden sonra karışır; kapalıyken mikrofonun yolunda bir şey yok', () => {
    const mix = code('SPPhoneMix.mm');
    assert.match(mix, /addCapturePostProcessor:self/);
    assert.match(mix, /removeCapturePostProcessor:self/);
    // Put in only once the sound flows, taken out with it.
    const capture = code('PhoneCapture.swift');
    assert.ok(capture.indexOf('startCapture') < capture.indexOf('SPPhoneMix.shared.attach()'));
    assert.match(capture, /SPPhoneMix\.shared\.letGo\(\)/);
    assert.match(mix, /if \(!_running && _voice\)/, '“Sesim de gitsin” kapalıyken biten yayın, mikrofon kapanana dek sesi tutar');
  });

  test('odanın ses ayarlarına dokunmaz', () => {
    for (const f of ['PhoneCapture.swift', 'SimilarPhoneSoundModule.swift', 'SPPhoneMix.mm']) {
      assert.doesNotMatch(code(f), /setCategory|setActive|setMode|overrideOutput|VoiceProcessing|captureMicrophone|\.microphone\b/, f);
    }
  });
});

describe('telefon sesi, iPhone: odadakiler kendilerini duymaz', () => {
  test('kendi sesimiz dışarıda bırakılır, bu yüzden yalnız iOS 27.2 ve üstünde açılır', () => {
    const capture = code('PhoneCapture.swift');
    assert.match(capture, /\.excludesCurrentProcessAudio = true/);
    // 27.0 and 27.1 have the setting, but it did nothing there: the room would hear itself.
    const all = capture + code('SimilarPhoneSoundModule.swift');
    const versions = [...all.matchAll(/iOS (\d+(?:\.\d+)?), \*/g)].map((m) => m[1]);
    assert.ok(versions.length >= 2);
    assert.deepEqual([...new Set(versions)], ['27.2']);
  });

  test('eski iPhone’da uygulama açılır: çerçeve zayıf bağlanır', () => {
    assert.match(ios('SimilarPhoneSound.podspec'), /s\.weak_frameworks = 'ScreenCaptureKit'/);
    assert.match(ios('SimilarPhoneSound.podspec'), /'livekit-react-native'/);
  });
});

describe('telefon sesi, iPhone: uygulama', () => {
  test('modül iki platformda; arka planda sürmesi için gereken izinler yazılı', () => {
    const config = JSON.parse(read('modules/similar-phone-sound/expo-module.config.json'));
    assert.deepEqual([...config.platforms].sort(), ['android', 'apple']);
    assert.deepEqual(config.apple.modules, ['SimilarPhoneSoundModule']);
    const plist = JSON.parse(read('app.json')).expo.ios.infoPlist;
    // Without it iOS stops the capture when another app is opened (SCStreamError missingBackgroundMode).
    assert.deepEqual(plist.UIBackgroundModes, ['audio', 'voip', 'screen-capture']);
    assert.ok(plist.NSScreenCaptureUsageDescription.length > 20);
  });

  test('iki telefonun modülü aynı şeyleri söyler', () => {
    const swift = ios('SimilarPhoneSoundModule.swift');
    const kotlin = read('modules/similar-phone-sound/android/src/main/java/expo/modules/similarphonesound/SimilarPhoneSoundModule.kt');
    const names = (s: string) => [...s.matchAll(/(?:Async)?Function\("(\w+)"\)/g)].map((m) => m[1]).sort();
    assert.deepEqual(names(swift), names(kotlin));
    assert.match(swift, /Events\("onStop"\)/);
  });

  test('yazılar telefona göre: iPhone’da Android, Chrome ve bildirim geçmez; sayfa aynı boyda', async () => {
    for (const x of [...STEPS.ios, ...NOTES.ios, ASK.ios]) assert.doesNotMatch(x, /Android|Chrome|bildirim/);
    assert.match(STEPS.android[0], /Android/);
    assert.match(STEPS.ios[0], /iPhone/);
    assert.match(ASK.ios, /iPhone/);
    assert.match(ASK.android, /Android/);
    assert.equal(STEPS.ios.length, STEPS.android.length);
    assert.equal(NOTES.ios.length, NOTES.android.length);
    const state = { ...createPhoneSound({ engine: { onState() {} }, phone: { onEnd() {} }, onPlace() {} } as never).state(), ended: 'system' as const };
    assert.match(endText(state)[0], /Android/);
    assert.doesNotMatch(endText(state, true)[0], /Android/);
    assert.match(endText(state, true)[0], /iPhone/);
  });
});
