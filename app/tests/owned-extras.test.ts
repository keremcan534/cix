/// <reference types="node" />
// Sticker packs and mic effects I own in live mode (lib/owned-extras): what GET /api/economy `items` lists
// ({ sku: 'pack-<id>', kind: 'sticker' }, { sku: '<animation id>', kind: 'micfx' }), read without trusting it, and how
// the phone's lists follow it: a staff grant opens, a revoked or expired one closes, the app's free ones and a purchase
// still on its way stay.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { parseBag } from '@/lib/bag-core';
import { PENDING_MS, dropSettled, mergeOwned, ownedCosmeticsOf, ownedExtrasOf, sameSet, wornGone, type Pending } from '@/lib/owned-extras';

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
    const pending = new Map<string, Pending>([
      ['yeni', { since: NOW - 1000 }],
      ['unutulan', { since: NOW - PENDING_MS - 1 }],
      ['saat-geri', { since: NOW + 60_000 }],
    ]);
    const next = mergeOwned(new Set(['yeni', 'unutulan', 'saat-geri']), [], () => false, pending, NOW);
    assert.deepEqual([...next], ['yeni']);
  });

  test('cevaptan önce başlamış okuma yeni alınanı kapatmaz; sonra başlayan karar verir', () => {
    // Bought at NOW, the answer came at NOW + 2 s. A read asked at NOW - 500 ms (the panel opening) comes back after
    // the answer and doesn't list it: it stays open. The read asked after the answer decides.
    const pending = new Map<string, Pending>([['yeni', { since: NOW, settled: NOW + 2000 }]]);
    const had = new Set(['yeni']);
    dropSettled(pending, NOW - 500);
    assert.ok(pending.has('yeni'));
    assert.deepEqual([...mergeOwned(had, [], () => false, pending, NOW + 2100)], ['yeni']);
    // Not settled yet: no read drops it.
    const waiting = new Map<string, Pending>([['bekleyen', { since: NOW }]]);
    dropSettled(waiting, NOW + 60_000);
    assert.ok(waiting.has('bekleyen'));
    // The read asked after the answer: listed stays open; refused (not listed) closes.
    const listed = new Map(pending);
    dropSettled(listed, NOW + 2000);
    assert.equal(listed.size, 0);
    assert.deepEqual([...mergeOwned(had, ['yeni'], () => false, listed, NOW + 2500)], ['yeni']);
    const refused = new Map<string, Pending>([['yeni', { since: NOW, settled: NOW + 2000 }]]);
    dropSettled(refused, NOW + 3000);
    assert.deepEqual([...mergeOwned(had, [], () => false, refused, NOW + 3500)], []);
  });

  // The report of 20 Dec 2026: "çantasında süresi bitmiş ürünler çarşı'da kullan diye kalıyor kişi tekrar satın alamıyor".
  const KINDS = new Set(['frame', 'entry', 'ride', 'bubble', 'wave', 'specialId']);
  const special = (id: string) => id.startsWith('id-');

  test('Çarşı: süresi biten her türden eşya telefonun listesinden düşer, süren ve süresiz kalır', () => {
    const ended = ['frame', 'entry', 'ride', 'bubble', 'wave'].map((kind) => ({ sku: `bitti-${kind}`, kind, until: NOW }));
    const items = [
      ...ended,
      { sku: 'fr-suren', kind: 'frame', until: NOW + 1 },
      { sku: 'fr-kalici', kind: 'frame', until: null },
      { sku: 'bozuk', kind: 'frame', until: 'yarın' },
      { sku: 'tarihsiz', kind: 'frame' },
      { sku: 'pack-kalp', kind: 'sticker', until: null },
      null,
    ];
    const listed = ownedCosmeticsOf(items, NOW, KINDS);
    assert.deepEqual(listed, ['fr-suren', 'fr-kalici']);
    // The server leaves an ended one out of its list; the phone had it from before. An old special ID stays.
    const had = new Set([...ended.map((x) => x.sku), 'fr-suren', 'fr-kalici', 'id-777']);
    assert.deepEqual([...mergeOwned(had, listed, special, new Map(), NOW)].sort(), ['fr-kalici', 'fr-suren', 'id-777']);
    assert.deepEqual(ownedCosmeticsOf(undefined, NOW, KINDS), []);
  });

  test('Çarşı: yeniden satın alınan, eski bir okuma gelse de sahip kalır', () => {
    const pending = new Map<string, Pending>([['fr-neon', { since: NOW, settled: NOW + 1000 }]]);
    dropSettled(pending, NOW - 200);
    assert.ok(mergeOwned(new Set(['fr-neon']), [], special, pending, NOW + 1200).has('fr-neon'));
  });

  test('takılıyken süresi biten çıkar; süren, kalıcı ve bakılmayan yuva kalır', () => {
    const worn = { frame: 'fr-bitti', wave: 'wv-suren', entry: undefined, specialId: 'id-777' };
    assert.deepEqual(wornGone(worn, new Set(['wv-suren']), (k) => k === 'specialId'), [['frame', 'fr-bitti']]);
    assert.deepEqual(wornGone({}, new Set(), () => false), []);
  });

  test('aynı küme yeniden çizilmez', () => {
    assert.ok(sameSet(new Set(['a', 'b']), new Set(['b', 'a'])));
    assert.ok(!sameSet(new Set(['a']), new Set(['a', 'b'])));
    assert.ok(!sameSet(new Set(['a', 'c']), new Set(['a', 'b'])));
  });
});
