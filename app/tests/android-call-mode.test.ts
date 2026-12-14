/// <reference types="node" />
// Android rooms stay in call mode (lib/android-call-mode, lib/webrtc-globals, modules/similar-room-service): echo in
// rooms, owners' report 14 Dec 2026.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { GUARD_MS, START_GAP_MS, guardCallMode, startDelay } from '@/lib/android-call-mode';

const APP = resolve(import.meta.dirname, '..');

describe('Android görüşme modu (yankı)', () => {
  test('ses oturumu son durdurmadan en az START_GAP_MS sonra başlar', () => {
    assert.equal(startDelay(10_000, 0), 0);
    assert.equal(startDelay(10_000, 9_900), START_GAP_MS - 100);
    assert.equal(startDelay(10_000, 9_000), 0);
    assert.equal(startDelay(10_000, 10_000, 500), 500);
  });

  test('bekçi yalnız Android’de, oda ya da görüşme sesi tutarken', () => {
    assert.equal(guardCallMode('android', 1), true);
    assert.equal(guardCallMode('android', 0), false);
    assert.equal(guardCallMode('ios', 1), false);
    assert.ok(GUARD_MS > 0 && GUARD_MS <= 5_000);
  });

  test('yerel modül: yalnız normal moddan görüşme moduna döner (telefon görüşmesine dokunmaz)', () => {
    const kt = readFileSync(resolve(APP, 'modules/similar-room-service/android/src/main/java/expo/modules/similarroomservice/SimilarRoomServiceModule.kt'), 'utf8');
    assert.match(kt, /Function\("callMode"\)/);
    assert.match(kt, /mode == AudioManager\.MODE_NORMAL/);
    assert.match(kt, /MODE_IN_COMMUNICATION/);
    assert.doesNotMatch(kt, /MODE_IN_CALL\b/);
  });

  test('webrtc-globals bekçiyi oda açılınca kurar, kapanınca kaldırır', () => {
    const src = readFileSync(resolve(APP, 'src/lib/webrtc-globals.ts'), 'utf8');
    assert.match(src, /restoreCallMode\(\)/);
    assert.match(src, /startDelay\(/);
    assert.match(src, /clearInterval\(guard\)/);
  });
});
