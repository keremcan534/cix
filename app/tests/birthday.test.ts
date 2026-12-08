/// <reference types="node" />
// Doğum günü (server/api/birthday.mjs): the birthday frame and bubble are only given, never on the Mağaza's shelf; each
// has its art; the room's arrival line says it's their birthday; a look packet carries `birthday` only when true.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SHOP_BUBBLES } from '@/data/bubbles';
import { COSMETICS } from '@/data/catalog';
import { FRAME_ART_SIZES } from '@/data/frame-art';
import { mergeShop } from '@/lib/shop-live-core';
import { parseServerLook } from '@/lib/live/room-bus';
import { birthdayArrivalLine } from '@/lib/room-entrance';

const IDS = ['fr-dogum-kadin', 'fr-dogum-erkek', 'bb-dogum-kadin', 'bb-dogum-erkek'];

test('doğum günü eşyaları yalnız verilir: rafta değil, sanatı var', () => {
  for (const id of IDS) {
    const c = COSMETICS.find((x) => x.id === id);
    assert.ok(c, id);
    assert.equal(c.gift, true, id);
    assert.equal(c.days, 1, id);
    if (c.kind === 'frame') assert.ok(FRAME_ART_SIZES[id], id);
    else assert.ok(SHOP_BUBBLES[id], id);
  }
  // The server's list keeps them off the shelf; the merged list keeps `gift`, so Mağaza leaves them out.
  const merged = mergeShop(COSMETICS, {
    items: IDS.map((sku) => ({ sku, kind: sku.startsWith('fr') ? 'frame' : 'bubble', name: 'X', price: 1, days: 1, minVip: 0, builtin: true, off: true })),
    seats: [],
  } as never);
  for (const id of IDS) {
    const c = merged.find((x) => x.id === id);
    assert.equal(c?.gift, true, id);
    assert.equal(c?.retired, true, id);
  }
});

test('odaya giriş satırı: doğum günü yazılır, Rütbe karşılaması korunur', () => {
  assert.equal(birthdayArrivalLine('Ada'), '🎂 Ada odaya girdi · Bugün doğum günü! 🎉');
  assert.equal(birthdayArrivalLine('Ada', '🛡️ Kont Ada aramıza katıldı'), '🛡️ Kont Ada aramıza katıldı · 🎂 Bugün doğum günü!');
});

test('görünüm paketi: birthday yalnız true olduğunda gelir', () => {
  const user = '0b5c1f7e-8a3d-4c2b-9f10-2d6e7a1b3c4d';
  const base = { frame: null, entry: null, ride: null, bubble: null, specialId: null, micfx: null, noble: null, vipLevel: 0 };
  assert.equal(parseServerLook({ type: 'look', user, look: { ...base, birthday: true } })?.look.birthday, true);
  assert.equal(parseServerLook({ type: 'look', user, look: { ...base, birthday: 'evet' } })?.look.birthday, undefined);
  assert.equal(parseServerLook({ type: 'look', user, look: base })?.look.birthday, undefined);
});
