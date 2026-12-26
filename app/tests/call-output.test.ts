/// <reference types="node" />
// Where a 1v1 call sounds (lib/call-output, modules/similar-call-audio): a voice call starts at the ear, never on the
// speaker by itself (owners, 27 Dec 2026: "hoparlörden geldi, yanımda birileri olsa herkes duyacaktı"); the room's
// sound stays as it was.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { earPolicy, nearEar, needsSpeakerAgain, pressSpeaker, startOutput } from '@/lib/call-output';
import { IOS_AUDIO_POLICY } from '@/lib/ios-audio-policy';

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');

describe('Aramada sesin çıktığı yer', () => {
  test('sesli arama ahizeden, görüntülü arama hoparlörden başlar', () => {
    assert.equal(startOutput(false), 'ear');
    assert.equal(startOutput(true), 'open');
  });

  test('düğme: hoparlördeyse kapatır, değilse (ahize, kulaklık, Bluetooth) açar', () => {
    assert.equal(pressSpeaker('earpiece'), 'speaker');
    assert.equal(pressSpeaker('headset'), 'speaker');
    assert.equal(pressSpeaker('bluetooth'), 'speaker');
    assert.equal(pressSpeaker('speaker'), 'ear');
  });

  test('ekran yalnız sesli aramada ve ahizedeyken kararır', () => {
    assert.equal(nearEar(false, 'earpiece'), true);
    assert.equal(nearEar(true, 'earpiece'), false);
    for (const r of ['speaker', 'headset', 'bluetooth', null] as const) assert.equal(nearEar(false, r), false);
  });

  test('istenen hoparlör sistemce ahizeye dönerse yeniden açılır; kulaklık takılınca zorlanmaz', () => {
    assert.equal(needsSpeakerAgain('speaker', 'earpiece'), true);
    assert.equal(needsSpeakerAgain('speaker', 'headset'), false);
    assert.equal(needsSpeakerAgain('speaker', 'speaker'), false);
    assert.equal(needsSpeakerAgain('ear', 'earpiece'), false);
  });

  test('iPhone ahize kuralı odanınkinden yalnız hoparlör tercihiyle ayrılır; odanınki değişmez', () => {
    const ear = earPolicy();
    for (const k of ['recording', 'recordingWithoutVoiceProcessing', 'playout'] as const) {
      assert.ok(!ear[k].audioCategoryOptions.includes('defaultToSpeaker'));
      assert.deepEqual(ear[k].audioCategoryOptions, IOS_AUDIO_POLICY[k].audioCategoryOptions.filter((o) => o !== 'defaultToSpeaker'));
      assert.equal(ear[k].audioCategory, 'playAndRecord');
      assert.ok(IOS_AUDIO_POLICY[k].audioCategoryOptions.includes('defaultToSpeaker'));
    }
    // videoChat goes to the speaker by itself; voiceChat to the ear, with the same echo cancellation.
    assert.equal(ear.recording.audioMode, 'voiceChat');
    assert.equal(IOS_AUDIO_POLICY.recording.audioMode, 'videoChat');
    assert.equal(ear.deactivateOnStop, true);
  });

  test('arama başlarken ses açılmadan önce seçilir, bitince oda eskisine döner', () => {
    const src = read('src/lib/call-media.ts');
    const join = src.slice(src.indexOf('export async function joinCallMedia'), src.indexOf('type CameraTrack'));
    assert.ok(join.indexOf('setOutput(') > 0 && join.indexOf('setOutput(') < join.indexOf("holdAudio('call')"), 'önce ahize, sonra ses');
    const leave = src.slice(src.indexOf('export function leaveCallMedia'), src.indexOf('export function setCallMic'));
    assert.match(leave, /endOutput\(/);
  });

  test('görüşme ekranında hoparlör düğmesi var, sesli ve görüntülüde', () => {
    const src = read('src/components/call-stage.tsx');
    const line = src.split('\n').find((l) => l.includes('pressCallSpeaker')&& l.includes('<Ctrl'));
    assert.ok(line);
    assert.doesNotMatch(line, /\{video &&/);
  });

  test('yayın derlemesinde adları korunur (R8) ve iki telefonda da modül var', () => {
    const rules = read('plugins/with-android-release-build.js');
    assert.ok(rules.includes('-keep class com.livekit.reactnative.audio.AudioSwitchManager { *; }'));
    const cfg = JSON.parse(read('modules/similar-call-audio/expo-module.config.json'));
    assert.deepEqual([...cfg.platforms].sort(), ['android', 'apple']);
  });
});
