/// <reference types="node" />
// Ajanstan ayrılma: fee typing, the shortfall and the note rule (lib/agency-leave-view).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { checkNote, feeText, parseFee, shortBy } from '@/lib/agency-leave-view';

describe('Ajanstan ayrılma', () => {
  test('ücret tam sayı ve en az 1', () => {
    assert.equal(parseFee('250'), 250);
    assert.equal(parseFee(' 1.500 '), 1500);
    assert.equal(parseFee('0'), null);
    assert.equal(parseFee('12,5'), null);
    assert.equal(parseFee('-3'), null);
    assert.equal(parseFee(''), null);
    assert.equal(parseFee('abc'), null);
  });
  test('eksik elmas', () => {
    assert.equal(shortBy(500, 320), 180);
    assert.equal(shortBy(500, 500), 0);
    assert.equal(shortBy(500, 900), 0);
    assert.equal(shortBy(500, -40), 500);
  });
  test('not 3–300', () => {
    assert.deepEqual(checkNote('  '), { note: null });
    assert.ok('error' in checkNote('ab'));
    assert.deepEqual(checkNote(' merhaba '), { note: 'merhaba' });
    assert.ok('error' in checkNote('x'.repeat(301)));
  });
  test('ücret yazısı', () => {
    assert.match(feeText(1500), /elmas$/);
  });
});
