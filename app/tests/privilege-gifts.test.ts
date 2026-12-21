// Ayrıcalık rafı (owners, 18 Dec 2026): VIP ve Rütbe hediyeleri tek rafta, açık olanlar önde (lib/privilege-gifts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Gift } from '@/data/mock';
import { PRIVILEGE_CATS, isPrivilegeGift, offeredGifts, offeredInSmall, privilegeOpen, privilegeShelf, privilegesOf } from '@/lib/privilege-gifts';

const G = (id: string, x: Partial<Gift>): Gift => ({ id, name: id, emoji: '🎁', price: 100, ...x }) as Gift;
const gifts = [
  G('hot', { cat: 'hot' }),
  G('v5', { cat: 'privilege', minSvip: 5, price: 50 }),
  G('v2', { cat: 'privilege', minSvip: 2, price: 900 }),
  G('r3', { cat: 'rank', minRank: 3, price: 10 }),
  G('r1', { cat: 'rank', minRank: 1, price: 500 }),
  G('hotVip', { cat: 'hot', minSvip: 1 }),
];

test('VIP ve Rütbe kategorileri Ayrıcalık’ta; bir seviye isteyen başka raftaki hediye de', () => {
  assert.deepEqual([...PRIVILEGE_CATS], ['privilege', 'rank']);
  assert.deepEqual(gifts.filter(isPrivilegeGift).map((g) => g.id), ['v5', 'v2', 'r3', 'r1', 'hotVip']);
});

test('açık olanlar önde, kilitliler arkada; kaynak sırası ve seviye ile', () => {
  const hold = { svipLevel: 2, nobleTier: 1 };
  assert.deepEqual(privilegeShelf(gifts, hold).map((g) => g.id), ['hotVip', 'v2', 'r1', 'v5', 'r3']);
  // Fiyat sıralaması açık/kilitli ayrımını bozmaz.
  assert.deepEqual(privilegeShelf(gifts, hold, 'asc').map((g) => g.id), ['hotVip', 'r1', 'v2', 'r3', 'v5']);
});

test('rozet bilgisi: hangi ayrıcalık, hangi seviye, açık mı', () => {
  const hold = { svipLevel: 0, nobleTier: 3 };
  assert.deepEqual(privilegesOf(gifts[3], hold).map((p) => [p.source.key, p.level, p.open]), [['rank', 3, true]]);
  assert.deepEqual(privilegesOf(gifts[1], hold).map((p) => [p.source.key, p.level, p.open]), [['vip', 5, false]]);
  assert.equal(privilegeOpen(gifts[0], hold), true);
  // İkisini birden isteyen: iki rozet, ikisi de açık olmalı.
  const both = G('b', { cat: 'rank', minRank: 2, minSvip: 3 });
  assert.deepEqual(privilegesOf(both, hold).map((p) => p.source.key), ['vip', 'rank']);
  assert.equal(privilegeOpen(both, hold), false);
  assert.equal(privilegeOpen(both, { svipLevel: 3, nobleTier: 2 }), true);
});

test('raf herkese görünür; ayrıcalığı olmayanda hediyeler pasif, hakkı olanda açık (21 Ara 2026)', () => {
  const none = { svipLevel: 0, nobleTier: 0, sub: false };
  for (const hold of [none, { ...none, svipLevel: 1 }, { ...none, nobleTier: 1 }, { ...none, sub: true }]) assert.equal(offeredGifts(gifts, hold).length, gifts.length);
  // Hakkı olmayan görür ama gönderemez (gift-sheet isLocked); hakkı olan gönderir.
  assert.ok(offeredGifts(gifts, none).filter(isPrivilegeGift).every((g) => !privilegeOpen(g, none)));
  assert.equal(privilegeOpen(gifts.find((g) => g.id === 'v2')!, { ...none, svipLevel: 2 }), true);
  // Küçük paneller rütbe kilidi çizmez: rütbe hediyesi yalnız açılmışsa; VIP hediyeleri kilitli çizilir.
  assert.deepEqual(offeredInSmall(gifts, { ...none, nobleTier: 1 }).map((g) => g.id), ['hot', 'v5', 'v2', 'r1', 'hotVip']);
  assert.deepEqual(offeredInSmall(gifts, none).map((g) => g.id), ['hot', 'v5', 'v2', 'hotVip']);
});
