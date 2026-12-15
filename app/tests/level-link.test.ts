/// <reference types="node" />
// A tapped Cömertlik / Yankı badge opens the level screen on its tab (lib/level-link): mine on my progress, someone
// else's on their level. The badges on the profile, the Profil tab and the room's person card are the tappable ones.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { levelHref, linkedLevel } from '@/lib/level-link';

const SRC = resolve(import.meta.dirname, '../src');
const read = (p: string) => readFileSync(resolve(SRC, p), 'utf8');

describe('Seviye rozetine dokununca seviye ekranı', () => {
  test('kendi rozetim: ilgili sekme, seviye yok', () => {
    assert.equal(levelHref('wealth', 12, true), '/seviye');
    assert.equal(levelHref('charm', 7, true), '/seviye?tab=charm');
  });

  test('başkasının rozeti: onun seviyesiyle açılır', () => {
    assert.equal(levelHref('wealth', 12, false), '/seviye?lv=12');
    assert.equal(levelHref('charm', 7, false), '/seviye?tab=charm&lv=7');
  });

  test('seviye 0 ya da bozuksa yalnızca sekme', () => {
    assert.equal(levelHref('charm', 0, false), '/seviye?tab=charm');
    assert.equal(levelHref('wealth', null, false), '/seviye');
    assert.equal(levelHref('wealth', 2.5, false), '/seviye');
  });

  test('ekran bağlantıdaki seviyeyi tablonun içindeyse alır', () => {
    assert.equal(linkedLevel('12', 50), 12);
    assert.equal(linkedLevel(['3'], 50), 3);
    assert.equal(linkedLevel('50', 50), 50);
    for (const bad of [undefined, '', '0', '51', '-1', '1.5', 'abc', '1e3', '99999', 12]) assert.equal(linkedLevel(bad, 50), null, String(bad));
  });

  test('profil, Profil sekmesi ve kişi kartı rozetleri bağlı', () => {
    assert.match(read('app/kullanici/[id].tsx'), /<LevelChips[\s\S]*?link=\{isMe \? 'mine' : 'theirs'\}/);
    assert.match(read('app/(tabs)/profil.tsx'), /<LevelChips[^>]*link="mine"/);
    const card = read('components/room/person-card.tsx');
    assert.match(card, /<LevelLink key="charm" kind="charm" level=\{charm\} mine=\{isMe\} onOpen=\{onClose\}>/);
    assert.match(card, /<LevelLink key="wealth" kind="wealth" level=\{wealth\} mine=\{isMe\} onOpen=\{onClose\}>/);
    assert.match(read('app/seviye.tsx'), /linkedLevel\(/);
  });
});
