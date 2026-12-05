// Cömertlik and Yankı thresholds come from one curve (levelCurve). These tests pin its shape: the anchors hold,
// every level asks for more than the last, the numbers stay readable, and the levels that open something stay
// within reach.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CHARM_MAX, CHARM_XP, charmLevelOf } from '@/data/charm';
import { WEALTH_MAX, WEALTH_XP, levelCurve, readablePoints, wealthLevelOf } from '@/data/wealth';

// The owners' tables (4 Dec 2026): Lv.0 at 0, every level above the last, the ends as they set them.
for (const [name, table, first, last] of [
  ['Cömertlik', WEALTH_XP, 110, 152_605_367],
  ['Yankı', CHARM_XP, 20, 117_320_756],
] as const) {
  describe(`${name} eşikleri`, () => {
    it('Lv.0–50, Lv.0 sıfırdan, uçlar sahiplerin tablosundaki gibi', () => {
      assert.equal(table.length, 51);
      assert.deepEqual([table[0], table[1], table[50]], [0, first, last]);
    });
    it('her seviye bir öncekinden fazla ister, tam sayı', () => {
      for (let l = 1; l <= 50; l++) assert.ok(table[l] > table[l - 1] && Number.isSafeInteger(table[l]), `Lv.${l}`);
    });
  });
}

describe('levelCurve', () => {
  it('readablePoints yuvarlar', () => {
    assert.equal(readablePoints(3), 5);
    assert.equal(readablePoints(37), 35);
    assert.equal(readablePoints(461), 460);
    assert.equal(readablePoints(1_745), 1_700);
    assert.equal(readablePoints(999.7), 1_000);
    assert.equal(readablePoints(1_455_000), 1_500_000);
  });
  it('iki çapa yeter, eğri başka uzunlukta da kurulur', () => {
    const c = levelCurve(20, 1_000_000, 10);
    assert.equal(c.length, 11);
    assert.equal(c[1], 20);
    assert.equal(c[10], 1_000_000);
  });
  it('seviye hesabı eşiklere oturur', () => {
    assert.equal(wealthLevelOf(0), 0);
    assert.equal(wealthLevelOf(WEALTH_XP[1] - 1), 0);
    assert.equal(wealthLevelOf(WEALTH_XP[1]), 1);
    assert.equal(wealthLevelOf(WEALTH_XP[2] - 1), 1);
    assert.equal(wealthLevelOf(WEALTH_XP[2]), 2);
    assert.equal(wealthLevelOf(1e12), WEALTH_MAX);
    assert.equal(charmLevelOf(CHARM_XP[6]), 6);
    assert.equal(charmLevelOf(1e12), CHARM_MAX);
  });
  it('açılan ayrıcalıklar ulaşılabilir kalır', () => {
    // Oyunlar Cömertlik Lv.6'da açılır: sahiplerin tablosunda ≈ 580 TL (1.000 jeton = 220 TL).
    assert.equal(WEALTH_XP[6], 2_635);
    // Yankı kazanç bonusu (Lv.6) bin elmasın altında başlar.
    assert.ok(CHARM_XP[6] <= 1_000);
  });
});
