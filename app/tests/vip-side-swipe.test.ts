// VIP ekranında sağa/sola kaydırma (owners, 18 Dec 2026): sayfanın her yerinde bir önceki/sonraki seviye.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { isSideMove, sideSwipeStep, snapIndex, stepIndex } from '@/lib/vip-screen';

test('yalnız belirgin yatay hareket alınır; dikey kaydırma sayfada kalır', () => {
  assert.equal(isSideMove(40, 5), true);
  assert.equal(isSideMove(40, 30), false);
  assert.equal(isSideMove(10, 0), false);
  assert.equal(isSideMove(-50, 10), true);
});

test('sola kaydırma sonraki, sağa önceki seviye; kısa ve yavaş olan hiçbir şey yapmaz', () => {
  assert.equal(sideSwipeStep(-80, 0), 1);
  assert.equal(sideSwipeStep(80, 0), -1);
  assert.equal(sideSwipeStep(-30, -0.9), 1);
  assert.equal(sideSwipeStep(30, 0.1), null);
  assert.equal(stepIndex(0, -1, 10), 0);
  assert.equal(stepIndex(9, 1, 10), 9);
  assert.equal(stepIndex(3, 1, 10), 4);
  assert.equal(snapIndex(330, 300, 10), 1);
});

test('VIP sayfası kaydırmayı dinler; kart şeridi dışarıdan seçilen seviyeye gider, noktalar kaydırırken izler', () => {
  const vip = readFileSync(new URL('../src/app/vip.tsx', import.meta.url), 'utf8');
  assert.match(vip, /new SideSwipe\(\)/);
  assert.match(vip, /\{\.\.\.swipe\.pan\.panHandlers\}/);
  const hero = readFileSync(new URL('../src/components/vip/vip-hero.tsx', import.meta.url), 'utf8');
  // Native'de de onScroll: noktalar parmak hareket ederken güncellenir.
  assert.match(hero, /onScroll=\{onScroll\}/);
  assert.match(hero, /if \(shown\.current === index\) return;/);
  // Kendi kaydığı sırada geçtiği kartlar seçilmez (yoksa seviye geri atlar).
  assert.match(hero, /if \(sliding\.current !== null\) \{/);
});
