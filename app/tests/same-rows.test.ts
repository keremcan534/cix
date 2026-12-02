/// <reference types="node" />
// Lists read again and again (lib/live/same-rows): a row that hasn't changed keeps its object, a list that hasn't
// changed keeps itself, and the Patron's end shifting a little between reads is no change.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Room } from '@/data/mock';
import { UNTIL_SLACK_MS, keepRows, sameRoom, sameRow } from '@/lib/live/same-rows';

const row = (id: string, n = 0) => ({ id, n });

test('değişmeyen satır ve liste aynı nesne kalır', () => {
  const was = [row('a'), row('b')];
  assert.equal(keepRows(was, [row('a'), row('b')], sameRow), was);
  const next = keepRows(was, [row('a'), row('b', 1)], sameRow);
  assert.notEqual(next, was);
  assert.equal(next[0], was[0]);
  assert.deepEqual(next[1], row('b', 1));
});

test('sıra, eklenen ve çıkan satır listeyi değiştirir, satırları değil', () => {
  const was = [row('a'), row('b')];
  const turned = keepRows(was, [row('b'), row('a')], sameRow);
  assert.deepEqual(turned, [row('b'), row('a')]);
  assert.equal(turned[0], was[1]);
  assert.deepEqual(keepRows(was, [row('a')], sameRow), [row('a')]);
  assert.deepEqual(keepRows(was, [row('a'), row('b'), row('c')], sameRow).length, 3);
  assert.deepEqual(keepRows([], [], sameRow), []);
});

test('Patron süresinin okumalar arasındaki küçük kayması değişiklik sayılmaz', () => {
  const room = (until: number | null, spent = 100) => ({ id: 'r', title: 'Oda', bossInfo: { mode: 'auto', until, spent, minCoins: 1, minutes: 5, holdSeconds: 5 } }) as unknown as Room;
  assert.equal(sameRoom(room(1_000_000), room(1_000_000 + UNTIL_SLACK_MS)), true);
  assert.equal(sameRoom(room(1_000_000), room(1_000_001 + UNTIL_SLACK_MS)), false);
  assert.equal(sameRoom(room(1_000_000), room(1_000_500, 101)), false, 'başka alan değişti');
  assert.equal(sameRoom(room(1_000_000), room(null)), false, 'Patron kalktı');
  assert.equal(sameRoom(room(null), room(null)), true);
  // The kept row keeps its own end, so small shifts don't add up unseen.
  const was = [room(1_000_000)];
  const once = keepRows(was, [room(1_000_000 + UNTIL_SLACK_MS)], sameRoom);
  assert.equal(once, was);
  assert.notEqual(keepRows(once, [room(1_000_000 + 2 * UNTIL_SLACK_MS)], sameRoom), was);
});
