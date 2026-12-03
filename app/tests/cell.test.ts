// The room's small values (src/lib/cell): told once per change, safe while a listener leaves.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newCell } from '@/lib/cell';

test('bir değer değişince dinleyenlere bir kez haber verir', () => {
  const c = newCell<number[]>([]);
  let n = 0;
  const off = c.sub(() => (n += 1));
  c.set((l) => [...l, 1]);
  assert.deepEqual(c.get(), [1]);
  assert.equal(n, 1);
  c.set((l) => l);
  assert.equal(n, 1, 'aynı değer kimseyi uyandırmaz');
  off();
  c.set([]);
  assert.equal(n, 1);
});

test('haber verilirken ayrılan biri ötekileri atlatmaz', () => {
  const c = newCell(0);
  const got: string[] = [];
  const offA = c.sub(() => {
    got.push('a');
    offA();
  });
  c.sub(() => got.push('b'));
  c.set(1);
  c.set(2);
  assert.deepEqual(got, ['a', 'b', 'b']);
});
