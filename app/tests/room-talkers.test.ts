/// <reference types="node" />
// Who is talking (lib/live/talkers, lib/live/room-bus): a ring moving must not count as a new list of people, or the
// whole room is drawn again each time someone starts or stops talking.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getLivePeers, getTalking, onTalking, reportPeers, reportRoomMeta, type LivePeer } from '@/lib/live/room-bus';
import { followRing, newTalkers } from '@/lib/live/talkers';
import { takeActivity } from '@/lib/room-activity-core';

const peer = (identity: string, speaking: boolean, seat: number | null = null): LivePeer => ({ identity, name: identity, seat, speaking, micOn: true });

test('konuşma: kişi listesi aynı kalır, yalnızca halkalar haber alır', () => {
  let rings = 0;
  const off = onTalking(() => rings++);
  reportPeers('oda-t', [peer('u1', false), peer('u2', false)]);
  const first = getLivePeers('oda-t');
  reportPeers('oda-t', [peer('u1', true), peer('u2', false)]);
  assert.equal(getLivePeers('oda-t'), first, 'konuşmak kişi listesini değiştirmez');
  assert.deepEqual(getTalking('oda-t'), { ids: ['u1'], me: false });
  assert.equal(rings, 1);
  reportPeers('oda-t', [peer('u1', true), peer('u2', false)]);
  assert.equal(rings, 1, 'aynı konuşan: haber yok');
  reportPeers('oda-t', [peer('u1', true), peer('u2', false)], true);
  assert.deepEqual(getTalking('oda-t'), { ids: ['u1'], me: true });
  assert.equal(rings, 2);
  // Someone sits down while talking: a new list, which carries the rings with it (the room reads both).
  reportPeers('oda-t', [peer('u1', true), peer('u2', true, 3)], true);
  assert.notEqual(getLivePeers('oda-t'), first);
  assert.deepEqual(getTalking('oda-t'), { ids: ['u1', 'u2'], me: true });
  assert.equal(rings, 2);
  // Another room, and no room: nobody talks there.
  assert.deepEqual(getTalking('oda-baska'), { ids: [], me: false });
  reportRoomMeta('oda-y', '{}');
  assert.deepEqual(getTalking('oda-y'), { ids: [], me: false });
  reportPeers(null, []);
  assert.deepEqual(getTalking('oda-t'), { ids: [], me: false });
  off();
});

test('konuşma süresi (oda sıralaması) yine sayılır', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  reportPeers('oda-s', [peer('u1', false)], true, 1);
  t.mock.timers.tick(7_000);
  reportPeers('oda-s', [peer('u1', false)], true, 1); // nothing changed
  t.mock.timers.tick(5_000);
  reportPeers('oda-s', [peer('u1', false)], false, 1); // only my own voice stopped
  t.mock.timers.tick(9_000);
  assert.equal(takeActivity('oda-s').talkSec, 12);
  reportPeers(null, []);
});

test('konuşanlar: aynı kişiler haber vermez, bırakan dinleyici çağrılmaz', () => {
  const t = newTalkers();
  let n = 0;
  const off = t.subscribe(() => n++);
  t.set(new Set());
  assert.equal(n, 0);
  t.set(new Set(['me', 'u1']));
  assert.equal(n, 1);
  assert.ok(t.has('me') && t.has('u1') && !t.has('u2'));
  t.set(new Set(['u1', 'me']));
  assert.equal(n, 1);
  t.set(new Set(['u2', 'me']));
  assert.equal(n, 2);
  assert.ok(!t.has('u1') && t.has('u2'));
  off();
  t.set(new Set());
  assert.equal(n, 2);
});

test('konuşanlar: başlayan ve bırakan her kişi bir kez söylenir (halkası telefonda açılıp kapanır)', () => {
  const told: string[] = [];
  const t = newTalkers((uid, on) => told.push(`${uid}:${on ? 1 : 0}`));
  t.set(new Set(['u1', 'me']));
  t.set(new Set(['me', 'u1'])); // the same people
  t.set(new Set(['u2', 'me']));
  t.set(new Set());
  assert.deepEqual(told, ['u1:1', 'me:1', 'u1:0', 'u2:1', 'u2:0', 'me:0']);
});

test('konuşma halkası: susunca hemen değil, 6 sn sessizlikten sonra kalkar; arada konuşmak koltuğu çizdirmez', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const talkers = newTalkers();
  let shown = false;
  const draws: boolean[] = [];
  const stop = followRing(talkers, 'u1', 6_000, () => shown, (v) => {
    shown = v;
    draws.push(v);
  });
  assert.deepEqual(draws, [], 'susan biri için halka çizilmez');
  talkers.set(new Set(['u1']));
  assert.deepEqual(draws, [true]);
  // Short pauses and others talking: nothing is drawn again.
  for (let i = 0; i < 5; i++) {
    talkers.set(new Set());
    t.mock.timers.tick(2_000);
    talkers.set(new Set(['u1', 'u2']));
    t.mock.timers.tick(3_000);
  }
  assert.deepEqual(draws, [true], 'kısa aralar koltuğu çizdirmez');
  talkers.set(new Set(['u2']));
  t.mock.timers.tick(5_999);
  assert.deepEqual(draws, [true]);
  t.mock.timers.tick(1);
  assert.deepEqual(draws, [true, false], '6 sn sessizlik: halka kalkar');
  // Talking again draws it once; leaving the seat (stop) ends the wait.
  talkers.set(new Set(['u1']));
  talkers.set(new Set());
  stop();
  t.mock.timers.tick(10_000);
  assert.deepEqual(draws, [true, false, true]);
});

test('konuşma halkası: koltuğa başka biri gelince eskisinin halkası kalmaz', () => {
  const talkers = newTalkers();
  talkers.set(new Set(['u1']));
  let shown = true; // u1's ring
  const stop = followRing(talkers, 'u2', 6_000, () => shown, (v) => (shown = v));
  assert.equal(shown, false);
  talkers.set(new Set(['u2']));
  assert.equal(shown, true);
  stop();
});
