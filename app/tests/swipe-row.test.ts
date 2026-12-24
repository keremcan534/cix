/// <reference types="node" />
// iPhone's swipe to delete (components/swipe-row, owners, 24 Dec 2026: "ios'a özel kaydırarak silme"), and the sheet
// that opens from another sheet's row there (lib/sheet-gap useSheetBeside).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { SWIPE_WIDTH as W, swipeAt, swipeOpens } from '@/lib/swipe-row-core';

const src = (f: string) => readFileSync(resolve(import.meta.dirname, '..', 'src', f), 'utf8');

describe('iPhone: kaydırarak silme', () => {
  test('satır sola açılır, sağa taşmaz, düğmeden öteye zor gider', () => {
    assert.equal(swipeAt(false, -40), -40);
    assert.equal(swipeAt(false, 40), 0);
    assert.equal(swipeAt(true, 30), -W + 30);
    assert.equal(swipeAt(false, -W - 40), -W - 10);
  });

  test('yarıyı geçince ya da hızlı kaydırınca açık kalır, geri kaydırınca kapanır', () => {
    assert.equal(swipeOpens(false, -W / 2 - 1, 0), true);
    assert.equal(swipeOpens(false, -W / 2 + 1, 0), false);
    assert.equal(swipeOpens(false, -20, -1), true);
    assert.equal(swipeOpens(true, 20, 1), false);
    assert.equal(swipeOpens(true, W / 2 + 1, 0), false);
    assert.equal(swipeOpens(true, 5, 0), true);
  });

  test('yalnız iPhone’da; kaydırmak tek başına silmez, düğmeye basılır', () => {
    const row = src('components/swipe-row.tsx');
    assert.match(row, /if \(!IOS \|\| !label \|\| !onAction\) return <>\{children\}<\/>;/);
    assert.doesNotMatch(row.slice(row.indexOf('PanResponder.create'), row.indexOf('return { x, close, pan }')), /onAction/);
  });

  test('oda yöneticileri, DJ’ler, giriş yasakları ve sohbetler kaydırılır', () => {
    const room = src('components/room/live-room.tsx');
    for (const l of ['Yöneticilikten al', 'DJ’likten al', 'Yasağı kaldır']) assert.ok(room.includes(`{ label: '${l}', onPress: `), l);
    assert.match(src('app/(tabs)/mesajlar.tsx'), /<SwipeRow label=\{choosing \? undefined : 'Sil'\} onAction=\{remove\}>/);
  });

  test('kişiye dokununca açılan pencere, ayarların geri açılmasıyla çakışmaz', () => {
    const room = src('components/room/live-room.tsx');
    assert.match(room, /= useSheetBeside</);
    assert.doesNotMatch(room, /setSheet\(null\), backToMenu\(\)/);
  });
});
