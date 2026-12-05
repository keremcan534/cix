// Plain Turkish number and letter writing (lib/fast-tr-core) writes exactly what the system does.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { decimalTr, isTr, lowerTr, plainLetters, upperTr, wholeTr } from '@/lib/fast-tr-core';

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

test('decimals come out as tr-TR writes them with the same fraction digits', () => {
  const some = [0, 1, 0.5, 1.5, 2.5, 0.125, 0.375, 1.005, 2.675, 1.255, 0.145, 0.285, 8.345, 0.1 + 0.2, 0.001, 0.004, 0.005, 0.0049, 0.00005, 0.000005, 1e-7, 9.9e-7, 1e-12, 0.999, 9.995, 99.995, 999.995, 99_999.995, 1234.5678, 1e14 + 0.5, 999_999_999_999_999];
  for (let i = 0; i < 4000; i++) some.push(i % 2 ? Math.random() * 10 ** ((i % 19) - 6) : Math.round(Math.random() * 10 ** (i % 10)) / 10 ** (i % 5));
  for (const n of some)
    for (const x of n ? [n, -n] : [n])
      for (const [min, max] of [[0, 0], [0, 1], [0, 2], [2, 2], [0, 4], [1, 3], [0, 5], [5, 5]]) {
        const sys = x.toLocaleString('tr-TR', { minimumFractionDigits: min, maximumFractionDigits: max });
        assert.equal(decimalTr(x, max, min), sys, `${x} ${min}-${max}`);
      }
});

test('decimals it does not write go to the system', () => {
  for (const n of [-0, NaN, Infinity, -Infinity, 1e15, -1e15, 1e21]) assert.equal(decimalTr(n, 2), null, String(n));
  assert.equal(decimalTr(5e-7, 6), null, 'a millionth shows with 6 decimals');
  for (const [max, min] of [[1, 2], [2, -1], [1.5, 0], [21, 0]]) assert.equal(decimalTr(1.25, max, min), null, `${min}-${max}`);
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
