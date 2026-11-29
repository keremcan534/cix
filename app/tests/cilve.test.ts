// Cilveli Mod (lib/cilve): the server's answer read defensively, the short value under a mic, and the server's
// packets for it and Sohbeti temizle (lib/live/room-bus), which a phone can't send.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CILVE_OFF, cilveLeaders, cilveText, parseCilve } from '@/lib/cilve';
import { isServerChatClear, isServerCilve, parseSignal } from '@/lib/live/room-bus';

test('parseCilve: açık, kapalı, bozuk cevap', () => {
  assert.deepEqual(parseCilve({ on: true, values: { a: 120, b: 0, c: -5, d: 1.5, e: '9' }, pk: true, now: 'x' }), { on: true, values: { a: 120 }, pk: true });
  assert.deepEqual(parseCilve({ on: false, values: { a: 120 }, pk: true }), CILVE_OFF);
  assert.deepEqual(parseCilve({ on: true, values: [1, 2] }), { on: true, values: {}, pk: false });
  assert.equal(parseCilve(null), null);
  assert.equal(parseCilve({ values: {} }), null);
  assert.equal(parseCilve('on'), null);
  // My own server id becomes 'me'.
  assert.deepEqual(parseCilve({ on: true, values: { s1: 10 } }, (id) => (id === 's1' ? 'me' : id))?.values, { me: 10 });
});

test('cilveText: kısa yazım', () => {
  assert.equal(cilveText(0), '0');
  assert.equal(cilveText(-3), '0');
  assert.equal(cilveText(950), '950');
  assert.equal(cilveText(1_250), '1,2B');
  assert.equal(cilveText(12_500), '12,5B');
  assert.equal(cilveText(250_000), '250B');
  assert.equal(cilveText(1_250_000), '1,2M');
});

test('sunucu paketleri: cilve ve sohbet temizleme; bir telefon gönderemez', () => {
  assert.equal(isServerCilve({ type: 'cilve' }), true);
  assert.equal(isServerChatClear({ type: 'chatClear', by: 'x' }), true);
  assert.equal(isServerCilve({ type: 'chatClear' }), false);
  assert.equal(isServerChatClear(null), false);
  // From a phone the same shapes are not a signal at all.
  assert.equal(parseSignal({ type: 'chatClear' }), null);
  assert.equal(parseSignal({ t: 'chatClear' }), null);
});

test('taç: mikrofondakilerden cilvesi en yüksek olan; eşitlikte ikisi; kimse yoksa yok', () => {
  assert.deepEqual([...cilveLeaders({ a: 300, b: 900, c: 50, d: 5000 }, ['a', null, 'b', 'c'])], ['b'], 'mikrofonda olmayan d sayılmaz');
  assert.deepEqual([...cilveLeaders({ a: 400, b: 400 }, ['a', 'b'])].sort(), ['a', 'b']);
  assert.equal(cilveLeaders({}, ['a', 'b']).size, 0, 'hediye yokken taç yok');
  assert.equal(cilveLeaders({ a: 10 }, [null, null]).size, 0);
});
