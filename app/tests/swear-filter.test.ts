/// <reference types="node" />
// The swear filter (lib/swear-filter) is the server's (server/api/swear-filter.mjs): a room's chat never reaches the
// server, so the app refuses it. A list or a rule changed on one side only fails here.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { contactRefusal, messageRefusal, onContactRefusal } from '@/lib/contact-filter';
import { hasProfanity } from '@/lib/profile-rules';
import * as app from '@/lib/swear-filter';
// @ts-ignore: the server's module has no types.
import * as server from '../../server/api/swear-filter.mjs';

const at = (p: string) => resolve(import.meta.dirname, p);
const { refused, fine } = JSON.parse(readFileSync(at('../../server/api/test/swear-filter-corpus.json'), 'utf8')) as { refused: string[]; fine: string[] };

describe('Küfür filtresi', () => {
  test('listeler sunucuyla aynı', () => {
    assert.deepEqual(app.SWEARS, server.SWEARS);
    assert.deepEqual(app.FINE, server.FINE);
    assert.deepEqual(app.SWEAR_PHRASES, server.SWEAR_PHRASES);
    assert.equal(app.SWEAR_MESSAGE, server.SWEAR_MESSAGE);
  });

  test('ortak örneklerde uygulama ve sunucu aynı karar', () => {
    for (const t of refused) assert.deepEqual([app.checkSwear(t), server.checkSwear(t)], [false, false], t);
    for (const t of fine) assert.deepEqual([app.checkSwear(t), server.checkSwear(t)], [true, true], t);
  });

  test('sohbet ve alanlar: reddedilir ama sayılmaz (otomatik susturma yok)', () => {
    let counted = 0;
    const off = onContactRefusal(() => counted++);
    assert.equal(messageRefusal('room:x', 'yarak', 'room.chat'), app.SWEAR_MESSAGE);
    assert.equal(messageRefusal('dm:x', 'am', 'dm'), app.SWEAR_MESSAGE);
    assert.equal(contactRefusal(['Güzel oda', 'siktir'], 'room.title'), app.SWEAR_MESSAGE);
    assert.equal(messageRefusal('room:x', 'merhaba, akşam görüşürüz', 'room.chat'), null);
    assert.equal(hasProfanity('yarak'), true);
    assert.equal(counted, 0);
    off();
  });

  test('oda: eski uygulamadan gelen küfürlü satır ve soru gösterilmez', () => {
    const room = readFileSync(at('../src/components/room/live-room.tsx'), 'utf8');
    assert.equal(room.match(/!checkSwear\(msg\.text\)/g)?.length, 2);
  });
});
