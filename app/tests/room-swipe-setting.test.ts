/// <reference types="node" />
// "Kaydırarak oda değiştirme" (owners, 28 Dec 2026): Efektler ve ses turns the swipe between rooms off for this person
// on this phone. On at first, so nobody's room changes until they choose.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';

import { stageSwipes } from '@/lib/room-picks';
import { withDefaults } from '@/lib/saved-state';

const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');
const room = src('components/room/live-room.tsx');
const store = src('store.tsx');

describe('Kaydırarak oda değiştirme', () => {
  test('açıkken kaydırma oda değiştirir, kapalıyken sahne kaydırmayı hiç almaz', () => {
    assert.equal(stageSwipes({ on: true, busy: false }), true);
    assert.equal(stageSwipes({ on: false, busy: false }), false);
  });
  test('yazarken ve emoji paneli açıkken, açık olsa da oda değişmez', () => {
    assert.equal(stageSwipes({ on: true, busy: true }), false);
    assert.equal(stageSwipes({ on: false, busy: true }), false);
  });
  test('oda, sahnenin kaydırmasını yalnız bu ayardan geçirir', () => {
    assert.match(room, /onSwipe=\{stageSwipes\(\{ on: settings\.roomSwipe, busy: typing \|\| emojiOpen \}\) \? switchRoom : undefined\}/);
    assert.equal(room.match(/\bswitchRoom\b/g)?.length, 2, 'oda değiştirmenin tek yolu bu kaydırma');
  });
  test('ilk değer açık; ayardan önceki kayıt da açık gelir, kapatanın seçimi uygulama açılınca durur', () => {
    const first = /const defaults: Settings = \{[\s\S]*?\broomSwipe: (true|false),[\s\S]*?\n {4}\};/.exec(store)?.[1];
    assert.equal(first, 'true');
    const defaults = { seatReactions: true, roomSwipe: first === 'true' };
    assert.equal(withDefaults(defaults, { seatReactions: false }).roomSwipe, true);
    assert.equal(withDefaults(defaults, JSON.parse(JSON.stringify({ roomSwipe: false }))).roomSwipe, false);
  });
  test('Efektler ve ses’te, Oda başlığı altında; "Tüm efektleri kapat" ona dokunmaz', () => {
    const sheet = src('components/room/community.tsx').split('export function EffectsSheet')[1].split('// --- Moderation')[0];
    const oda = sheet.split('<Text style={styles.label}>Oda</Text>')[1].split('<Text style={styles.label}>')[0];
    const row = /<SoundToggle [^>]*k="roomSwipe"[^>]*\/>/.exec(oda)?.[0];
    assert.ok(row, 'satır Oda başlığının altında değil');
    assert.match(row, /label="Kaydırarak oda değiştirme"/);
    assert.doesNotMatch(row, /\boff=/);
  });
});
