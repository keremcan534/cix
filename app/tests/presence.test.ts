/// <reference types="node" />
// Mesajlar's online status from the server (lib/presence): what a conversation's user or a thread's `peer` says is
// read defensively (an older server or a malformed answer changes nothing), "Son görülme" only when shown, and the
// screens redraw only when someone's status really changed.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { forgetPresence, notePresence, parsePresence, presenceFields } from '@/lib/presence';

describe('parsePresence', () => {
  test('a newer server: online and last seen', () => {
    assert.deepEqual(parsePresence({ id: 'x', name: 'A', online: true, lastSeenAt: null }), { online: true, lastSeenAt: null });
    assert.deepEqual(parsePresence({ online: false, lastSeenAt: '2026-12-04T10:00:00.000Z' }), { online: false, lastSeenAt: '2026-12-04T10:00:00.000Z' });
    // Online has no last seen even if one came along.
    assert.deepEqual(parsePresence({ online: true, lastSeenAt: '2026-12-04T10:00:00.000Z' }), { online: true, lastSeenAt: null });
  });

  test('an older server or a malformed answer: nothing (what was known stays)', () => {
    for (const x of [undefined, null, 'online', 7, [], { id: 'x', name: 'A', avatarUrl: null }, { online: 'true' }, { online: 1 }]) assert.equal(parsePresence(x), null, JSON.stringify(x));
    // A broken date is no last seen, never a crash.
    assert.deepEqual(parsePresence({ online: false, lastSeenAt: 'dün' }), { online: false, lastSeenAt: null });
    assert.deepEqual(parsePresence({ online: false, lastSeenAt: 42 }), { online: false, lastSeenAt: null });
  });
});

describe('presenceFields', () => {
  const now = new Date('2026-12-04T12:00:00.000Z');
  test('"Son görülme" as text, none when hidden or online', () => {
    assert.deepEqual(presenceFields({ online: false, lastSeenAt: '2026-12-04T11:30:00.000Z' }, now), { online: false, lastSeen: '30 dk önce' });
    assert.deepEqual(presenceFields({ online: false, lastSeenAt: null }, now), { online: false, lastSeen: undefined });
    assert.deepEqual(presenceFields({ online: true, lastSeenAt: null }, now), { online: true, lastSeen: undefined });
  });
});

describe('notePresence', () => {
  test('a change redraws, the same status again does not', () => {
    forgetPresence();
    assert.equal(notePresence('u1', { online: true, lastSeenAt: null }), true);
    assert.equal(notePresence('u1', { online: true, lastSeenAt: null }), false);
    assert.equal(notePresence('u2', { online: true, lastSeenAt: null }), true);
    assert.equal(notePresence('u1', { online: false, lastSeenAt: '2026-12-04T11:30:00.000Z' }), true);
    assert.equal(notePresence('u1', { online: false, lastSeenAt: '2026-12-04T11:30:00.000Z' }), false);
    forgetPresence();
    assert.equal(notePresence('u1', { online: false, lastSeenAt: '2026-12-04T11:30:00.000Z' }), true);
  });
});
