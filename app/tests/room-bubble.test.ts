import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ASK_AGAIN_MS, DEFAULT_PREF, activityRoomOfPath, bubbleCover, bubbleMic, parsePref, shouldAsk } from '@/lib/room-bubble-rules';

test('the saved setting: on by default, anything damaged is the default', () => {
  assert.deepEqual(parsePref(null), DEFAULT_PREF);
  assert.deepEqual(parsePref('not json'), DEFAULT_PREF);
  assert.deepEqual(parsePref('null'), DEFAULT_PREF);
  assert.deepEqual(parsePref('{"on":"yes","askedAt":-4}'), DEFAULT_PREF);
  assert.deepEqual(parsePref('{"on":false,"askedAt":123}'), { on: false, askedAt: 123 });
});

test('the permission is asked once a week at most, only when it can matter', () => {
  const now = 1_800_000_000_000;
  const base = { supported: true, on: true, granted: false, askedAt: 0, now };
  assert.equal(shouldAsk(base), true);
  assert.equal(shouldAsk({ ...base, supported: false }), false, 'iPhone, web, an older build');
  assert.equal(shouldAsk({ ...base, on: false }), false, 'the user turned the bubble off');
  assert.equal(shouldAsk({ ...base, granted: true }), false);
  assert.equal(shouldAsk({ ...base, askedAt: now - 60_000 }), false, 'just said "Şimdi değil"');
  assert.equal(shouldAsk({ ...base, askedAt: now - ASK_AGAIN_MS + 1 }), false);
  assert.equal(shouldAsk({ ...base, askedAt: now - ASK_AGAIN_MS }), true);
  assert.equal(shouldAsk({ ...base, askedAt: now + 3_600_000 }), true, 'a clock set back never silences it for good');
});

test('the mic the bubble shows', () => {
  assert.equal(bubbleMic({ seated: false, micWant: true }, true), 'none');
  assert.equal(bubbleMic({ seated: true, micWant: true }, true), 'on');
  assert.equal(bubbleMic({ seated: true, micWant: true }, false), 'off', 'wanted but not sending (blocked) is not shown as on');
  assert.equal(bubbleMic({ seated: true, micWant: false }, true), 'off');
});

test('only a web cover goes to the bubble', () => {
  assert.equal(bubbleCover('https://x.test/a.jpg'), 'https://x.test/a.jpg');
  assert.equal(bubbleCover('file:///data/a.jpg'), null);
  assert.equal(bubbleCover(''), null);
  assert.equal(bubbleCover(undefined), null);
});

test('a tap on the iPhone Live Activity names its room; nothing else does', () => {
  const id = '0f8e2c1a-1234-4abc-9def-0123456789ab';
  assert.equal(activityRoomOfPath(`similarclub://oda-balon/${id}`), id);
  assert.equal(activityRoomOfPath(`/oda-balon/${id}`), id);
  assert.equal(activityRoomOfPath(`oda-balon/${id}/`), id);
  assert.equal(activityRoomOfPath(`similarclub://oda/${id}`), null);
  assert.equal(activityRoomOfPath('similarclub://k/ABC123'), null);
  assert.equal(activityRoomOfPath('similarclub://oda-balon/'), null);
  assert.equal(activityRoomOfPath('similarclub://oda-balon/a b'), null);
  assert.equal(activityRoomOfPath('https://evil.test/oda-balon/x'), null);
});
