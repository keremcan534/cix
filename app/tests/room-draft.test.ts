/// <reference types="node" />
// The room chat's line (lib/room-draft): the field, the @ names and the send button follow it, the room doesn't.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newDraft } from '@/lib/room-draft';
import { insertMention } from '@/lib/room-mention';

test('yazılan satır: harf, emoji, bahsetme ve gönderince boşalma; aynı yazı haber vermez', () => {
  const d = newDraft();
  let n = 0;
  const off = d.subscribe(() => n++);
  assert.equal(d.get(), '');
  d.set('');
  assert.equal(n, 0);
  d.set('selam');
  d.set((x) => x + '🎉');
  assert.equal(d.get(), 'selam🎉');
  d.set((x) => insertMention(x, 'Ayşe'));
  assert.equal(d.get(), 'selam🎉 @Ayşe ');
  assert.equal(n, 3);
  d.set('');
  assert.equal(d.get(), '');
  assert.equal(n, 4);
  off();
  d.set('a');
  assert.equal(n, 4);
});
