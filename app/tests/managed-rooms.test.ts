import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseManaged } from '@/lib/managed-rooms';

const room = (o: Record<string, unknown> = {}) => ({ id: 'r1', title: 'Gece', owner: { id: 'u1', name: 'Sahip', avatarUrl: null }, closed: false, listeners: 7, mine: 'admin', ...o });

test('parseManaged reads rows and drops malformed ones', () => {
  assert.deepEqual(parseManaged(null), []);
  assert.deepEqual(parseManaged({ rooms: 'x' }), []);
  const list = parseManaged({ rooms: [room(), null, { title: 'no id' }, room({ id: 'r2', closed: true }), room(), room({ id: 'r3', paused: true, canOpen: true, mine: 'super', listeners: 4 })] });
  assert.deepEqual(
    list.map((r) => [r.id, r.mine, r.paused, r.canOpen, r.listeners]),
    [
      ['r1', 'admin', false, false, 7],
      ['r3', 'super', true, true, 0],
    ],
  );
  assert.equal(list[0].ownerName, 'Sahip');
});

test('only a resting room can be opened, and only a resting one carries a reason', () => {
  const [open, shut, no] = parseManaged({
    rooms: [room({ id: 'a', canOpen: true, why: 'x' }), room({ id: 'b', paused: true, canOpen: true }), room({ id: 'c', paused: true, why: ' Oda sahibinin hesabı askıda; oda şu an açılamaz ' })],
  });
  assert.deepEqual([open.canOpen, open.why], [false, null]);
  assert.deepEqual([shut.canOpen, shut.why], [true, null]);
  assert.deepEqual([no.canOpen, no.why], [false, 'Oda sahibinin hesabı askıda; oda şu an açılamaz']);
});
