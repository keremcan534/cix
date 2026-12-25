// Hediye kutusu raf sırası (owners, 13 Dec 2026): Sezonluk, Muzip'ten hemen sonra; Ayrıcalık (18 Dec 2026) Sezonluk'tan
// hemen önce, eski VIP ve Rütbe raflarının yerinde. Kategoriler (25 Dec 2026): sıra, ad ve görünme panelden gelir.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { GIFTS } from '@/data/mock';
import { SHELVES, parseGiftCategories, shelfOfGift, shelfTabs } from '@/lib/gift-shelves';
import { parseLiveCatalog, parseSavedLiveCatalog } from '@/lib/live/catalog-live';

const keys = (c?: { id: string; name?: string }[]) => shelfTabs(c).map((s) => s.key);
const APP = ['hot', 'couple', 'family', 'gameplay', 'privilege', 'rank'].map((id) => ({ id }));
const OWN_ORDER = ['global', 'hot', 'lucky', 'couple', 'family', 'gameplay', 'ayricalik', 'season', 'fav', 'bag'];

test('Ayrıcalık Sezonluk’tan hemen önce, VIP ve Rütbe rafları onun içinde', () => {
  assert.deepEqual(SHELVES.map((s) => s.key), OWN_ORDER);
});

test('Kategoriler: eski sunucuda ve dokunulmamış panelde sekmeler bugünkü sırayla, aynı adla', () => {
  assert.deepEqual(keys(undefined), OWN_ORDER);
  assert.deepEqual(shelfTabs(APP), SHELVES);
});

test('Kategoriler: yenisi araya girer, adı değişen yeni adıyla, gizlenen yok; Şanslı hep Popüler’in ardında', () => {
  const tabs = shelfTabs([{ id: 'k3', name: 'Kış' }, { id: 'hot' }, { id: 'rank' }, { id: 'gameplay', name: 'Şaka' }, { id: 'privilege' }]);
  assert.deepEqual(tabs.map((s) => s.label), ['Global', 'Kış', 'Popüler', 'Şanslı', 'Ayrıcalık', 'Şaka', 'Sezonluk', 'Favoriler', 'Çantam']);
  assert.ok(!keys([{ id: 'hot' }, { id: 'couple' }]).includes('ayricalik'), 'VIP de Rütbe de gizli: Ayrıcalık yok');
  assert.ok(keys([{ id: 'couple' }]).includes('hot'), 'sayfanın açıldığı raf hep var');
});

test('Kategoriler: bozuk satır atılır; hiç okunmazsa eski düzen', () => {
  assert.deepEqual(parseGiftCategories([{ id: 'hot' }, { id: 'hot' }, { id: 'k2' }, { id: 'k2', name: '  Kış  ' }, { id: 'zzz', name: 'x' }, null, 7]), [{ id: 'hot' }, { id: 'k2', name: 'Kış' }]);
  assert.equal(parseGiftCategories([]), undefined);
  assert.equal(parseGiftCategories('hot'), undefined);
});

test('Kategoriler: hediye taşındığı sekmede; listede olmayan kategorideki hediye kendi rafında; telefonda saklanan kopya aynı', () => {
  const [a, b, c] = GIFTS.filter((g) => (g.cat ?? 'hot') === 'hot').slice(0, 3);
  const row = (g: typeof a, x = {}) => ({ id: g.id, name: g.name, emoji: g.emoji, price: g.price, cat: 'hot', ...x });
  const live = parseLiveCatalog({ v: 3, giftsFormat: 2, gifts: [row(a, { category: 'k1' }), row(b), row(c, { category: 'k9' })], giftCategories: [{ id: 'hot' }, { id: 'k1', name: 'Kış' }] });
  assert.deepEqual([a, b, c].map((g) => shelfOfGift(g, live)), ['k1', 'hot', 'hot']);
  const back = parseSavedLiveCatalog(JSON.stringify({ ...live, fetchedAt: 5 }))!.catalog;
  assert.deepEqual([back.giftCategories, back.giftShelves], [live.giftCategories, live.giftShelves]);
  const old = parseSavedLiveCatalog(JSON.stringify({ ...live, giftCategories: undefined, fetchedAt: 5 }))!;
  assert.equal(old.fetchedAt, 0, 'kategorilerden önceki kopya hemen yenilenir');
});
