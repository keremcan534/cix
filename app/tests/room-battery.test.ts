/// <reference types="node" />
// Android: the phone's battery saving may stop a room in the background (owners, 30 Dec 2026: "android içinde böyle
// olmalı"). lib/room-battery-rules decides when the user is told about the phone's own setting: only after it cost a room.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { ASK_AGAIN_MS, BEAT_MS, LOST_MS, askBattery, frozenFor, lostAwayFor, type Lost } from '@/lib/room-battery-rules';

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');
const NOW = 5_000_000_000;

describe('Android pil kısıtlaması', () => {
  test('oda arka planda kopuk kaldığı süre ölçülür; ekrandaki kopma sayılmaz', () => {
    let l: Lost = { since: null, longest: 0 };
    l = lostAwayFor(l, { away: false, lost: true }, 0);
    l = lostAwayFor(l, { away: false, lost: false }, 60_000);
    assert.equal(l.longest, 0);
    l = lostAwayFor(l, { away: true, lost: true }, 100_000);
    l = lostAwayFor(l, { away: true, lost: true }, 110_000);
    l = lostAwayFor(l, { away: true, lost: false }, 130_000);
    assert.deepEqual(l, { since: null, longest: 30_000 });
    l = lostAwayFor(l, { away: true, lost: true }, 140_000);
    l = lostAwayFor(l, { away: false, lost: true }, 145_000);
    assert.equal(l.longest, 30_000, 'en uzunu kalır');
  });

  test('telefon uygulamayı dondurduysa kopma ancak dönüşte görülür: atmayan süre sayılır', () => {
    assert.equal(frozenFor(0, BEAT_MS), 0, 'zamanında atan nabız donma değildir');
    assert.equal(frozenFor(0, BEAT_MS + 60_000), 60_000);
  });

  test('yalnız kısıtlama varken, oda gerçekten kopuk kaldıysa ve haftada en çok bir kez sorulur', () => {
    const base = { saving: true, longest: LOST_MS, askedAt: 0, now: NOW };
    assert.equal(askBattery(base), true);
    assert.equal(askBattery({ ...base, saving: false }), false, 'kısıtlama yok');
    assert.equal(askBattery({ ...base, longest: LOST_MS - 1 }), false, 'kısa kopma');
    assert.equal(askBattery({ ...base, askedAt: NOW - ASK_AGAIN_MS + 1 }), false);
    assert.equal(askBattery({ ...base, askedAt: NOW - ASK_AGAIN_MS }), true);
  });

  test('ayar sayfası telefonun kendisinindir; Google Play izni eklenmez', () => {
    const kt = 'modules/similar-room-service/android/src/main/';
    const m = read(kt + 'java/expo/modules/similarroomservice/SimilarRoomServiceModule.kt');
    assert.match(m, /isIgnoringBatteryOptimizations/);
    assert.match(m, /ACTION_APPLICATION_DETAILS_SETTINGS/);
    for (const f of ['app.json', kt + 'AndroidManifest.xml']) assert.doesNotMatch(read(f), /REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);
  });

  test('uyanık tutma 6 saatte bitmez, oda sürdükçe yenilenir; oda kapanınca durur', () => {
    const s = read('modules/similar-room-service/android/src/main/java/expo/modules/similarroomservice/RoomAudioService.kt');
    assert.match(s, /main\.postDelayed\(this, WAKE_AGAIN_MS\)/);
    assert.match(s.slice(s.indexOf('override fun onDestroy')), /main\.removeCallbacks\(wakeAgain\)/);
  });
});
