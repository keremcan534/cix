// Dinamik oda sıralaması on the phone (lib/room-activity-core): the seconds I spoke, my chat lines and the time since my
// last touch, reported for the room they happened in and counted again from zero after each report.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { noteChat, noteSpeaking, noteTouch, takeActivity } from '@/lib/room-activity-core';

test('konuşma saniyesi, sohbet ve dokunuştan beri geçen süre', () => {
  const t0 = 1_000_000;
  noteTouch(t0);
  noteSpeaking('oda-1', true, t0);
  noteSpeaking('oda-1', false, t0 + 12_000);
  noteSpeaking('oda-1', true, t0 + 20_000);
  noteChat();
  noteChat();
  // Still speaking at the report: counted up to now, and on from now.
  assert.deepEqual(takeActivity('oda-1', t0 + 25_000), { talkSec: 17, chats: 2, idleSec: 25 });
  noteSpeaking('oda-1', false, t0 + 30_000);
  assert.deepEqual(takeActivity('oda-1', t0 + 60_000), { talkSec: 5, chats: 0, idleSec: 60 });
});

test('başka odanın konuşması bu odaya yazılmaz', () => {
  const t0 = 2_000_000;
  noteSpeaking('oda-2', true, t0);
  noteSpeaking('oda-2', false, t0 + 40_000);
  noteChat();
  assert.deepEqual(takeActivity('oda-3', t0 + 41_000).talkSec, 0);
  // Leaving the room (no room) drops what was counted.
  noteSpeaking('oda-2', true, t0);
  noteSpeaking(null, false, t0 + 10_000);
  assert.equal(takeActivity('oda-2', t0 + 11_000).talkSec, 0);
});
