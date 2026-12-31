/// <reference types="node" />
// Which screens stay dark in the light theme (components/fx/dark-routes): the live room always; a call and Hemen
// Tanış only while calls exist. Without calls they show the "Yakında" placeholder, which follows the theme like
// /eslesme (gorsel-22 g).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { isDarkRoute } from '@/components/fx/dark-routes';

describe('Koyu ekranlar', () => {
  test('oda, ajans ve sıralama ekranları her zaman koyu', () => {
    for (const calls of [true, false]) {
      assert.equal(isDarkRoute('siralama', calls), true);
      assert.equal(isDarkRoute('oda/[id]', calls), true);
      assert.equal(isDarkRoute('ajans', calls), true);
      assert.equal(isDarkRoute('ajans/basvuru', calls), true);
      assert.equal(isDarkRoute('asistan', calls), true);
    }
  });

  test('arama ve Hemen Tanış yalnızca aramalar açıkken koyu; kapalıyken "Yakında" temayı izler', () => {
    assert.equal(isDarkRoute('tanis', true), true);
    assert.equal(isDarkRoute('arama/[id]', true), true);
    assert.equal(isDarkRoute('jeton-hazir', true), true);
    assert.equal(isDarkRoute('tanis', false), false);
    assert.equal(isDarkRoute('arama/[id]', false), false);
  });

  // tonedSheet is the fixed dark palette: on a screen that follows the light theme its white words vanish on white cards.
  test('sabit koyu renkle çizilen her ekran koyu açılır', () => {
    const dir = resolve(import.meta.dirname, '../src/app');
    const screens = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .map((f) => f.replaceAll('\\', '/'))
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('_layout.tsx') && /= tonedSheet\(/.test(readFileSync(resolve(dir, f), 'utf8')));
    assert.ok(screens.includes('asistan.tsx'), 'taranan ekranlar');
    for (const f of screens) assert.equal(isDarkRoute(f.replace(/\.tsx$/, '').replace(/\/index$/, ''), true), true, f);
  });

  test('diğer ekranlar temayı izler; benzer adlar karışmaz', () => {
    for (const name of ['eslesme', 'ayarlar', 'odalar', 'tanisma', 'aramalar', 'giris/profil']) assert.equal(isDarkRoute(name, true), false, name);
  });
});
