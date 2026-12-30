import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { shownPrice } from '@/lib/coin-shop-look';
import { toVip, vipNext } from '@/lib/vip-next';

const levels = [{ level: 1, xp: 100 }, { level: 2, xp: 300 }, { level: 3, xp: 1000 }];

describe('Jeton Yükle: VIP satırı', () => {
  test('kalan puan, bu yüklemeyle ulaşılan seviye (birkaç seviye birden de), en üst seviye', () => {
    assert.deepEqual(vipNext(levels, 0, 99), { kind: 'left', level: 1, points: 100 });
    assert.deepEqual(vipNext(levels, 0, 100), { kind: 'reach', level: 1 });
    assert.deepEqual(vipNext(levels, 250, 49), { kind: 'left', level: 2, points: 50 });
    assert.deepEqual(vipNext(levels, 250, 50), { kind: 'reach', level: 2 });
    assert.deepEqual(vipNext(levels, 250, 5000), { kind: 'reach', level: 3 });
    assert.deepEqual(vipNext(levels, 1000, 5000), { kind: 'top', level: 3 });
    assert.deepEqual(vipNext([], 0, 10), { kind: 'top', level: 0 });
  });
  test('sayının eki doğru; başka dilde ek yok', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30].map((n) => toVip(n, 'tr')), ["VIP 1'e", "VIP 2'ye", "VIP 3'e", "VIP 4'e", "VIP 5'e", "VIP 6'ya", "VIP 7'ye", "VIP 8'e", "VIP 9'a", "VIP 10'a", "VIP 15'e", "VIP 20'ye", "VIP 30'a"]);
    assert.equal(toVip(3, 'en'), 'VIP 3');
  });
});

describe('Jeton Yükle: iki sekmede aynı fiyat yazısı', () => {
  test('mağazanın lira fiyatı kart gibi yazılır; başka para birimi mağazanın yazdığı gibi kalır', () => {
    assert.equal(shownPrice('₺253,00'), '253 TL');
    assert.equal(shownPrice('₺1.897,50'), '1.897,50 TL');
    assert.equal(shownPrice('TRY 1,265.00'), '1.265 TL');
    assert.equal(shownPrice('₺12.650'), '12.650 TL');
    assert.equal(shownPrice('253,00 TL'), '253 TL');
    assert.equal(shownPrice('$5.99'), '$5.99');
    assert.equal(shownPrice('9,99 €'), '9,99 €');
    assert.equal(shownPrice('Ücretsiz'), 'Ücretsiz');
  });
});
