// The room's small values (src/lib/cell): told once per change, safe while a listener leaves.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newCell, stillWhileAway } from '@/lib/cell';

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

test('uygulama arka plandayken durur, dönünce güncel hâlini bir kez haber verir; değerin kendisi işlemeye devam eder', () => {
  const chat = newCell<string[]>(['a']);
  let away = false;
  const apps = new Set<() => void>();
  const go = (to: boolean) => ((away = to), apps.forEach((l) => l()));
  const shown = stillWhileAway(chat, () => away, (l) => (apps.add(l), () => apps.delete(l)));
  let told = 0;
  const off = shown.sub(() => (told += 1));
  chat.set((l) => [...l, 'b']);
  assert.deepEqual([shown.get(), told], [['a', 'b'], 1]);

  go(true);
  const still = shown.get();
  chat.set((l) => [...l, 'c']);
  chat.set((l) => [...l, 'd']);
  assert.equal(shown.get(), still, 'aynı değer: hiçbir şey çizilmez');
  assert.equal(told, 1, 'arka planda kimse uyanmaz');
  assert.deepEqual(chat.get(), ['a', 'b', 'c', 'd'], 'satırlar kaybolmaz');

  go(false);
  assert.equal(told, 2, 'dönüşte bir kez');
  assert.deepEqual(shown.get(), ['a', 'b', 'c', 'd']);
  chat.set((l) => [...l, 'e']);
  assert.deepEqual([shown.get().length, told], [5, 3]);

  off();
  go(true);
  go(false);
  chat.set([]);
  assert.equal(told, 3);
  assert.equal(apps.size, 0);
});
