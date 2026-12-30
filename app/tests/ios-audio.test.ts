/// <reference types="node" />
// iPhone's voice audio (lib/ios-audio-policy, lib/webrtc-globals, app.json): the room keeps sounding and my mic keeps
// sending in the background (UIBackgroundModes audio), and the session is 'playAndRecord' from the start so the room's
// first mic isn't silent (no category switch while the room plays). Owners' report, 13 Dec 2026.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { IOS_AUDIO_POLICY, backgroundAudioNow, ownSoundsMaySetMode, voiceAudio } from '@/lib/ios-audio-policy';

const APP = resolve(import.meta.dirname, '..');

describe('iPhone ses oturumu', () => {
  test('arka planda ses izni: Info.plist UIBackgroundModes audio', () => {
    const app = JSON.parse(readFileSync(resolve(APP, 'app.json'), 'utf8')).expo;
    assert.ok(app.ios.infoPlist.UIBackgroundModes.includes('audio'));
    // Android keeps its own room service; expo-audio's media-playback service stays off there.
    const audio = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-audio')[1];
    assert.equal(audio.enableBackgroundPlayback, false);
  });

  test('dinlerken de konuşurken de playAndRecord: ilk mik açılışında kategori değişmez', () => {
    const all = [IOS_AUDIO_POLICY.playout, IOS_AUDIO_POLICY.recording, IOS_AUDIO_POLICY.recordingWithoutVoiceProcessing];
    for (const c of all) {
      assert.equal(c.audioCategory, 'playAndRecord');
      // Mixed with our own sounds and other apps', on the speaker.
      assert.ok(c.audioCategoryOptions.includes('mixWithOthers'));
      assert.ok(c.audioCategoryOptions.includes('defaultToSpeaker'));
    }
    assert.equal(IOS_AUDIO_POLICY.recording.audioMode, 'videoChat', 'yankı giderme açık');
    assert.equal(IOS_AUDIO_POLICY.recordingWithoutVoiceProcessing.audioMode, 'default', 'oda sesi kısılmaz');
    assert.ok(IOS_AUDIO_POLICY.recording.audioCategoryOptions.includes('allowBluetooth'), 'kulaklık mikrofonu');
    assert.ok(!IOS_AUDIO_POLICY.playout.audioCategoryOptions.includes('allowBluetooth'), 'dinlerken kulaklık müzik kalitesinde');
    assert.equal(IOS_AUDIO_POLICY.deactivateOnStop, true);
  });

  test('arka planda devam: iPhone oda/arama açıkken, Android servis çalışırken', () => {
    assert.equal(backgroundAudioNow('ios', 1, false), true);
    assert.equal(backgroundAudioNow('ios', 0, false), false);
    assert.equal(backgroundAudioNow('android', 1, false), false);
    assert.equal(backgroundAudioNow('android', 1, true), true);
  });

  test('oda ve arama sesi tutar; ikisi de bırakınca boşalır', () => {
    assert.equal(voiceAudio.hold('room'), 1);
    assert.equal(voiceAudio.hold('call'), 2);
    assert.equal(voiceAudio.release('room'), 1);
    assert.equal(voiceAudio.release('room'), -1, 'tutmayan bırakamaz');
    assert.equal(voiceAudio.release('call'), 0);
    assert.equal(voiceAudio.held(), 0);
  });

  test("okey masası: oda açıkken iPhone'da masa sesleri ses oturumuna dokunmaz", () => {
    assert.equal(ownSoundsMaySetMode('ios', 1, false), false, 'oda/arama açık');
    assert.equal(ownSoundsMaySetMode('ios', 1, true), false);
    assert.equal(ownSoundsMaySetMode('ios', 0, true), true, 'oda dışında her ilk seste, eskisi gibi');
    assert.equal(ownSoundsMaySetMode('android', 0, false), true, 'Android: açılışta bir kez');
    assert.equal(ownSoundsMaySetMode('android', 1, true), false);
    // The table's sounds go through it (lib/table-sound → mixWithVoices), never straight to expo-audio's mode.
    const src = readFileSync(resolve(APP, 'src/lib/table-sound.ts'), 'utf8');
    assert.match(src, /mixWithVoices\(\)/);
    assert.doesNotMatch(src, /setAudioModeAsync/);
  });

  test('masa/giriş sesleri bitince iPhone ses oturumu kapanmaz: oda sesi kesilmez', () => {
    // expo-audio turns the whole session off when a player ends, unless a keepAudioSessionActive player is held.
    const mode = readFileSync(resolve(APP, 'src/lib/audio-mode.ts'), 'utf8');
    assert.match(mode, /export function keepSessionForVoices\(\)[\s\S]*Platform\.OS !== 'ios' \|\| keeper/);
    assert.match(mode, /keepAudioSessionActive: true/);
    assert.doesNotMatch(mode, /keeper\.(remove|release|pause)\(/, 'hiç bırakılmaz');
    // Taken with the first room or call on iPhone.
    const globals = readFileSync(resolve(APP, 'src/lib/webrtc-globals.ts'), 'utf8');
    const hold = globals.slice(globals.indexOf('export async function holdAudio'), globals.indexOf('export async function releaseAudio'));
    assert.match(hold, /else \{\s*keepSessionForVoices\(\)/);
  });
});
