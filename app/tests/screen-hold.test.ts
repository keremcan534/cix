/// <reference types="node" />
// The screen stays on in a room, on both phones (owners, 11 and 30 Dec 2026). Android rebuilds the app's window while the
// app is away and the new window had no "stay on" flag; on iPhone anything in the app may turn it off. lib/screen-hold
// says it again and again while somebody holds the screen.
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { AGAIN_MS, createScreenHold } from '@/lib/screen-hold';

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');

describe('Odadayken ekran kapanmaz', () => {
  let lit = false;
  let active = true;
  let first = 0;
  const hold = () => createScreenHold({ set: (on, again) => { lit = on; if (on && !again) first++; }, active: () => active });
  beforeEach(() => {
    lit = false;
    active = true;
    first = 0;
    mock.timers.enable({ apis: ['setInterval'] });
  });
  afterEach(() => mock.timers.reset());

  test('odaya girince açık kalır, çıkınca telefonun kendi süresi geçerli olur', () => {
    const h = hold();
    h.hold('oda');
    assert.equal(lit, true);
    h.release('oda');
    assert.equal(lit, false);
    lit = false;
    mock.timers.tick(AGAIN_MS * 3);
    assert.equal(lit, false, 'çıktıktan sonra yeniden açılmaz');
  });

  test('telefon ayarı kaldırırsa kendiliğinden geri gelir', () => {
    const h = hold();
    h.hold('oda');
    lit = false; // a rebuilt window, or something else in the app turned it off
    mock.timers.tick(AGAIN_MS);
    assert.equal(lit, true);
    assert.equal(first, 1, 'yalnız ilk sefer yeni istek sayılır');
  });

  test('uygulamaya dönünce beklemeden geri gelir; arka plandayken uğraşmaz', () => {
    const h = hold();
    h.hold('oda');
    lit = false;
    active = false;
    mock.timers.tick(AGAIN_MS * 2);
    assert.equal(lit, false);
    active = true;
    h.look();
    assert.equal(lit, true);
  });

  test('odadayken mesajlara girip çıkmak ekranı kapatmaz', () => {
    const h = hold();
    h.hold('oda');
    h.hold('mesajlar');
    h.release('mesajlar');
    assert.equal(lit, true);
    h.release('oda');
    assert.equal(lit, false);
  });

  test('telefonların en kısa ekran süresinden (15 sn) önce yeniden bakılır', () => {
    assert.ok(AGAIN_MS <= 5_000);
  });

  test('oda bu yolu kullanır; ayar iki telefonda da uygulamanın kendi parçasından verilir', () => {
    assert.match(read('src/components/room/live-room.tsx'), /useKeepScreenOn\('oda'\)/);
    assert.doesNotMatch(read('src/components/room/live-room.tsx'), /expo-keep-awake/);
    assert.match(read('modules/similar-call-audio/ios/SimilarCallAudioModule.swift'), /Function\("keepScreen"\)[\s\S]{0,200}isIdleTimerDisabled = on/);
    const kt = read('modules/similar-call-audio/android/src/main/java/expo/modules/similarcallaudio/SimilarCallAudioModule.kt');
    assert.match(kt, /Function\("keepScreen"\)[\s\S]{0,400}FLAG_KEEP_SCREEN_ON/);
  });
});
