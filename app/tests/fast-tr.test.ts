// Plain Turkish number and letter writing (lib/fast-tr-core) writes exactly what the system does.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { isTr, lowerTr, plainLetters, upperTr, wholeTr } from '@/lib/fast-tr-core';

test('whole numbers come out as tr-TR writes them', () => {
  const some = [0, 1, 9, 10, 99, 100, 999, 1000, 1001, 9999, 10_000, 99_999, 100_000, 249_999, 999_999, 1_000_000, 12_345_678, 987_654_321, 1_000_000_000, 2 ** 31, Number.MAX_SAFE_INTEGER];
  for (let i = 0; i < 5000; i++) some.push(Math.floor(Math.random() * 10 ** (1 + (i % 15))));
  for (const n of some) {
    assert.equal(wholeTr(n), n.toLocaleString('tr-TR'), String(n));
    if (n) assert.equal(wholeTr(-n), (-n).toLocaleString('tr-TR'), String(-n));
  }
});

test('what it does not write goes to the system', () => {
  for (const n of [1.5, -0, NaN, Infinity, -Infinity, 2 ** 53, 1e21]) assert.equal(wholeTr(n), null, String(n));
});

test('letters come out as tr-TR writes them', () => {
  const words = ['istanbul', 'İSTANBUL', 'IĞDIR', 'ığdır', 'Şişli Çöğür ÜÖĞİ', 'kiıIİ', 'straße', 'Ayşe 🌹 naïve', '', 'a1-B2', 'Привет мир', 'ΑΣ ΣΑΣ'];
  for (const w of words) {
    assert.equal(upperTr(w), w.toLocaleUpperCase('tr-TR'), w);
    assert.equal(lowerTr(w), w.toLocaleLowerCase('tr-TR'), w);
    assert.equal(plainLetters(w), true, w);
  }
  assert.equal(plainLetters('I\u0307stanbul'), false);
});

test('only Turkish is taken over', () => {
  assert.ok(isTr('tr-TR') && isTr('tr'));
  for (const l of [undefined, 'en-US', 'de', ['tr-TR'], null]) assert.equal(isTr(l), false);
});

test('the root layout puts it in before anything is drawn', () => {
  const layout = readFileSync(resolve(import.meta.dirname, '../src/app/_layout.tsx'), 'utf8');
  assert.match(layout, /^import '@\/lib\/fast-tr';/m);
});
