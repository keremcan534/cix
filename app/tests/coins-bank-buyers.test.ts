// Coins Bank's sale (owners, 29 Nov 2026): the people who wrote to it, filtered by name or 12-digit ID, each with their
// ID and when they wrote, so a bank with many messages finds the right person (lib/coins-bank).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { filterBuyers, spacedNo, transferLine, wroteAgo } from '@/lib/coins-bank';

const BUYERS = [
  { id: 'a', name: 'Ayşe Yılmaz', publicNo: '100579259012' },
  { id: 'b', name: 'İrem', publicNo: '200000000001' },
  { id: 'c', name: 'Burak', publicNo: null },
];

test('ada ya da ID’ye göre süzer; boşken herkes', () => {
  assert.deepEqual(filterBuyers(BUYERS, '').map((b) => b.id), ['a', 'b', 'c']);
  assert.deepEqual(filterBuyers(BUYERS, 'ayşe').map((b) => b.id), ['a']);
  assert.deepEqual(filterBuyers(BUYERS, 'irem').map((b) => b.id), ['b'], 'Türkçe büyük İ');
  assert.deepEqual(filterBuyers(BUYERS, '1005 7925').map((b) => b.id), ['a'], 'boşluklu ID');
  assert.deepEqual(filterBuyers(BUYERS, '0001').map((b) => b.id), ['b']);
  assert.deepEqual(filterBuyers(BUYERS, '999').map((b) => b.id), []);
});

test('ID dörtlü gruplarla; bozuksa boş', () => {
  assert.equal(spacedNo('100579259012'), '1005 7925 9012');
  assert.equal(spacedNo('123'), '');
  assert.equal(spacedNo(null), '');
});

test('ne zaman yazdı', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  assert.equal(wroteAgo('2026-11-29T11:59:40Z', now), 'az önce yazdı');
  assert.equal(wroteAgo('2026-11-29T11:55:00Z', now), '5 dk önce yazdı');
  assert.equal(wroteAgo('2026-11-29T09:00:00Z', now), '3 sa önce yazdı');
  assert.equal(wroteAgo('2026-11-27T12:00:00Z', now), '2 gün önce yazdı');
  assert.equal(wroteAgo(null, now), '');
  assert.equal(wroteAgo('bozuk', now), '');
});

test('elmas bozdurma bankaya elmas olarak gelir (eski kayıtlar jeton)', () => {
  const t = { kind: 'diamond_sale', from: { id: 'host', name: 'Ada' }, to: { id: 'bank', name: 'Banka' }, coins: 0, diamonds: 1000, valueTl: 49, paymentRef: '' } as const;
  assert.deepEqual(transferLine(t, 'bank'), { title: 'Elmas bozdurma', detail: 'Ada · 49,00 TL · Gelir › Çevir ile jetona çevir', amount: '+1.000 elmas', incoming: true });
  assert.equal(transferLine({ ...t, coins: 1500 }, 'bank').amount, '+1.500 jeton', 'eski kayıt');
  assert.equal(transferLine(t, 'host').amount, '-1.000 elmas');
});
