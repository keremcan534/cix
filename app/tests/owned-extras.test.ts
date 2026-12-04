/// <reference types="node" />
// Sticker packs and mic effects I own in live mode (lib/owned-extras): what GET /api/economy `items` lists
// ({ sku: 'pack-<id>', kind: 'sticker' }, { sku: '<animation id>', kind: 'micfx' }), read without trusting it, and how
// the phone's lists follow it: a staff grant opens, a revoked or expired one closes, the app's free ones and a purchase
// still on its way stay.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { parseBag } from '@/lib/bag-core';
import { PENDING_MS, mergeOwned, ownedExtrasOf, sameSet } from '@/lib/owned-extras';

const NOW = Date.parse('2026-12-04T12:00:00.000Z');
const DAY = 86_400_000;

describe('Sunucudaki çıkartma paketleri ve mikrofon efektleri', () => {
  test('liste okunur; bozuk, bitmiş ve başka türden olan atlanır', () => {
    for (const raw of [undefined, null, 5, 'x', {}]) assert.equal(ownedExtrasOf(raw, NOW), null, String(raw));
    const got = ownedExtrasOf(
      [
        { sku: 'pack-hayvanlar', kind: 'sticker', until: null },
        { sku: 'pack-kalp', kind: 'sticker', until: NOW + 3 * DAY },
        { sku: 'pack-eski', kind: 'sticker', until: NOW - 1 },
        { sku: 'pack-', kind: 'sticker', until: null },
        { sku: 'pack-BÜYÜK', kind: 'sticker', until: null },
        { sku: 'hayvanlar', kind: 'sticker', until: null },
        { sku: 'an-mic-fire', kind: 'micfx', until: null },
        { sku: 'an-mic-star', kind: 'micfx', until: NOW + DAY },
        { sku: 'an-mic-old', kind: 'micfx', until: NOW },
        { sku: 'an-mic-bad', kind: 'micfx', until: 'yarın' },
        { sku: 'an-mic-none', kind: 'micfx' },
        { sku: 'fr-neon', kind: 'frame', until: null },
        { sku: 5, kind: 'micfx', until: null },
        null,
        'pack-x',
        { sku: 'pack-kalp', kind: 'sticker', until: null },
      ],
      NOW,
    );
    assert.deepEqual(got, { packs: ['hayvanlar', 'kalp'], micfx: ['an-mic-fire', 'an-mic-star'] });
    assert.deepEqual(ownedExtrasOf([], NOW), { packs: [], micfx: [] });
  });

  test('GET /api/economy cevabı Çantam üzerinden okunur (sunucunun saatiyle)', () => {
    const bag = parseBag({
      serverNow: new Date(NOW).toISOString(),
      items: [
        { sku: 'pack-kalp', kind: 'sticker', until: null, source: 'admin' },
        { sku: 'an-mic-fire', kind: 'micfx', until: new Date(NOW + DAY).toISOString(), source: 'admin' },
      ],
    });
    assert.ok(bag);
    assert.deepEqual(ownedExtrasOf(bag.items, bag.at), { packs: ['kalp'], micfx: ['an-mic-fire'] });
  });

  test('telefondaki liste sunucununki olur: hediye açılır, geri alınan kapanır', () => {
    const free = (id: string) => id === 'temel';
    const had = new Set(['temel', 'eski-satin', 'geri-alinan']);
    const next = mergeOwned(had, ['yetkili-hediyesi', 'eski-satin'], free, new Map(), NOW);
    assert.deepEqual([...next].sort(), ['eski-satin', 'temel', 'yetkili-hediyesi']);
    // A free one the phone doesn't hold isn't added (the store adds the app's own free packs itself).
    assert.deepEqual([...mergeOwned(new Set(), [], free, new Map(), NOW)], []);
  });

  test('cevabı gelmemiş satın alma açık kalır, süresi geçince kapanır', () => {
    const pending = new Map([
      ['yeni', NOW - 1000],
      ['unutulan', NOW - PENDING_MS - 1],
      ['saat-geri', NOW + 60_000],
    ]);
    const next = mergeOwned(new Set(['yeni', 'unutulan', 'saat-geri']), [], () => false, pending, NOW);
    assert.deepEqual([...next], ['yeni']);
  });

  test('aynı küme yeniden çizilmez', () => {
    assert.ok(sameSet(new Set(['a', 'b']), new Set(['b', 'a'])));
    assert.ok(!sameSet(new Set(['a']), new Set(['a', 'b'])));
    assert.ok(!sameSet(new Set(['a', 'c']), new Set(['a', 'b'])));
  });
});
