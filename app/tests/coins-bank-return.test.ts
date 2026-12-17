// Elmas bozdurma iadesi (Dec 2026): a Coins Bank sees who sold it diamonds (name and ID) and gives a mistaken sale back;
// both sides' İşlemlerim say so (lib/coins-bank transferLine, personLabel).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { personLabel, transferLine } from '@/lib/coins-bank';

const sale = { kind: 'diamond_sale', from: { id: 'host', name: 'Ada', publicNo: '10057925' }, to: { id: 'bank', name: 'Banka' }, coins: 0, diamonds: 1000, valueTl: 49, paymentRef: '' } as const;

test('satıcı adıyla ve ID’siyle görünür; numarası yoksa yalnız adı', () => {
  assert.equal(personLabel(sale.from, 'Yayıncı'), 'Ada (ID 1005 7925)');
  assert.equal(personLabel({ name: 'İrem', publicNo: '200000000001' }, 'Yayıncı'), 'İrem (ID 200000000001)');
  assert.equal(personLabel({ name: 'Burak', publicNo: null }, 'Yayıncı'), 'Burak');
  assert.equal(personLabel(null, 'Silinmiş hesap'), 'Silinmiş hesap');
  assert.equal(transferLine(sale, 'bank').detail, 'Ada (ID 1005 7925) · 49,00 TL · Gelir › Çevir ile jetona çevir');
});

test('iade edilen bozdurma iki tarafta da söylenir', () => {
  assert.equal(transferLine({ ...sale, returnedBy: 9 }, 'bank').detail, 'Ada (ID 1005 7925) · 49,00 TL · İade edildi');
  assert.equal(transferLine({ ...sale, returnedBy: 9 }, 'host').detail, 'Banka · 49,00 TL · İade edildi');
  const back = { ...sale, kind: 'diamond_sale_reverse', from: { id: 'bank', name: 'Banka' }, to: { id: 'host', name: 'Ada', publicNo: '10057925' } } as const;
  assert.deepEqual(transferLine(back, 'bank'), { title: 'Bozdurma iade edildi', detail: 'Ada (ID 1005 7925) · 49,00 TL', amount: '-1.000 elmas', incoming: false });
  assert.deepEqual(transferLine(back, 'host'), { title: 'Bozdurma iadesi', detail: 'Banka elmaslarını geri yükledi', amount: '+1.000 elmas', incoming: true });
});
