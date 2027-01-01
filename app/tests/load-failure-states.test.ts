// Screens that wait for a server read must not say "yükleniyor" for ever when the read fails (no connection): they
// show what is missing and "Tekrar dene" (owners, 17 Dec 2026: Çantam and Rütbe Ayrıcalıklarım stayed on their
// loading line offline; Jeton Yükle's package notice was dark ink on the night background). A read of the source, as
// button-layout.test.ts does, since these states only show on a phone without a server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');

test('focusStore tells a failed read apart from one still on its way', () => {
  const s = src('lib/live/focus-store.ts');
  assert.match(s, /function useFailed\(/);
  assert.match(s, /\.catch\(\(\) => setFailed\(/);
  // A new read clears it, so "Tekrar dene" shows the loading line again.
  assert.match(s, /reading \?\?= \(async \(\) => \{\s*setFailed\(null\);/);
});

test('Çantam shows the failure with Tekrar dene, not Yükleniyor… for ever', () => {
  const s = src('app/canta.tsx');
  assert.match(s, /useBagFailed\(/);
  assert.match(s, /useBackpackFailed\(/);
  assert.match(s, /waiting && failed \? \(\s*<LoadError/);
});

test('Rütbe Ayrıcalıklarım shows the failure with Tekrar dene', () => {
  const s = src('app/rutbe-ayricaliklarim.tsx');
  assert.match(s, /useMyRankFailed\(/);
  assert.match(s, /!rank && failed \?/);
  assert.match(s, /refreshRank\(\)/);
});

test('Jeton Yükle: an unreachable package list can be tried again and its notice reads on the night background', () => {
  const s = src('app/cuzdan.tsx');
  assert.match(s, /shop\.status === 'offline' \? \(\s*<LoadError[^>]*onRetry=\{\(\) => \(void openShop\(\), void refreshCardStore\(\)\)\}/);
  assert.match(s, /shopNotice: \{ color: NIGHT\.dim/);
});

test('Sıralama: a failed board has Tekrar dene', () => {
  const s = src('app/siralama.tsx');
  assert.match(s, /\{rankError && \(\s*<Pressable onPress=\{retry\}/);
});
