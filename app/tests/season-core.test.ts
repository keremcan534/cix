// Sezonluk (lib/season-core): the catalog's `season` on gifts and shop items, and the groups the shelf draws.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bySeason, parseSeason, parseSeasonGifts } from '@/lib/season-core';
import { mergeShop, parseLiveShop } from '@/lib/shop-live-core';

test('season: a valid one, the rest left out', () => {
  assert.deepEqual(parseSeason({ key: 'burc-koc', name: ' Koç Burcu ' }), { key: 'burc-koc', name: 'Koç Burcu' });
  assert.equal(parseSeason({ key: 'Burc Koc', name: 'x' }), null);
  assert.equal(parseSeason({ key: 'burc-koc', name: '' }), null);
  assert.equal(parseSeason(null), null);
  assert.deepEqual(parseSeasonGifts([{ id: 'c1', season: { key: 'burc-koc', name: 'Koç Burcu' } }, { id: 'c2' }, { id: '??', season: { key: 'a', name: 'b' } }]), { c1: { key: 'burc-koc', name: 'Koç Burcu' } });
});

test('bySeason: groups in the order seasons first come, unseasoned left out', () => {
  const items = [
    { id: 'a', s: { key: 'burc-koc', name: 'Koç' } },
    { id: 'b', s: null },
    { id: 'c', s: { key: 'burc-boga', name: 'Boğa' } },
    { id: 'd', s: { key: 'burc-koc', name: 'Koç' } },
  ];
  const g = bySeason(items, (x) => x.s);
  assert.deepEqual(g.map((x) => [x.season.key, x.items.map((i) => i.id)]), [['burc-koc', ['a', 'd']], ['burc-boga', ['c']]]);
});

test('shop: an admin item keeps its season through to the cosmetic', () => {
  const shop = parseLiveShop({ items: [{ sku: 'sf101', kind: 'frame', name: 'Koç Çerçevesi', price: 299, days: 30, minVip: 0, soon: true, season: { key: 'burc-koc', name: 'Koç Burcu' }, art: { url: 'https://example.com/api/media/f/shopframe/u1/koc.png', hole: 0.28 } }] });
  assert.deepEqual(shop?.items[0].season, { key: 'burc-koc', name: 'Koç Burcu' });
  const merged = mergeShop([], shop);
  assert.deepEqual(merged.find((c) => c.id === 'sf101')?.season, { key: 'burc-koc', name: 'Koç Burcu' });
  assert.equal(merged.find((c) => c.id === 'sf101')?.soon, true);
});
