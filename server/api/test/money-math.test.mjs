// Kuruş hesabı (money-math.mjs, docs/PARA_DENETIMI.md › Ödeme güvenliği): every conversion between diamonds, USD, TL
// and coins on integers, rounded once. The float sums before it came out a cent or a kuruş short on thousands of
// amounts (10.030 💎 was $10.02; 10,03 USD × 49,50 was 496,48 TL). Checked here against BigInt sums written out
// separately, over every amount in a wide range, and Şanslı hediye's return cap (lucky-rules.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { bankExchangeCoins, diamondValueTl, diamondValueUsd, exchangeCoins, payoutTl, tlOfCoins } from '../catalog.mjs';
import { DEFAULT_CONFIG, MAX_RETURN_PCT, ODDS_TOTAL, checkConfig, returnUnits } from '../lucky-rules.mjs';
import { hundredths, tlKurusOfUsd, usdCentsOf, usdCentsOfE4 } from '../money-math.mjs';

const B = BigInt;
/** Reference sums, written apart from money-math.mjs: floor and half up on BigInt. */
const floorDiv = (a, b) => Number(B(a) / B(b));
const halfUp = (a, b) => Number((2n * B(a) + B(b)) / (2n * B(b)));

describe('kuruş hesabı', () => {
  test('elmas → USD: her tutar aşağı yuvarlanan kuruşa tam iner (float hatası yok)', () => {
    assert.equal(diamondValueUsd(10_030), 10.03);
    assert.equal(diamondValueUsd(10_040), 10.04);
    assert.equal(diamondValueUsd(9_999, 1000), 9.99);
    let wrong = 0;
    for (const per of [1000, 1250, 999, 750, 5000])
      for (let d = 10_000; d <= 400_000; d += 1) if (usdCentsOf(d, per) !== floorDiv(d * 100, per) || Math.round(diamondValueUsd(d, per) * 100) !== floorDiv(d * 100, per)) wrong += 1;
    assert.equal(wrong, 0);
  });

  test('USD → TL: kurla çarpılıp kuruşa yarım yukarı bir kez yuvarlanır', () => {
    assert.equal(payoutTl(10.03, 49.5), 496.49);
    assert.equal(payoutTl(10.27, 49.5), 508.37);
    assert.equal(payoutTl(1000, 49), 49_000);
    let wrong = 0;
    for (const rate of [49, 49.5, 49.37, 50.62, 33.33, 99.99])
      for (let c = 1_000; c <= 300_000; c += 1) if (Math.round(payoutTl(c / 100, rate) * 100) !== halfUp(c * Math.round(rate * 100), 100)) wrong += 1;
    assert.equal(wrong, 0);
    assert.equal(tlKurusOfUsd(1003, 4950), 49_649);
  });

  test('elmasın TL değeri ve Jeton Noktası jetonu, Çevir ve jetonun TL değeri: tek yuvarlama', () => {
    assert.equal(diamondValueTl(10_075, 49), 493.68);
    for (let d = 10_000; d <= 200_000; d += 7) {
      assert.equal(Math.round(diamondValueTl(d, 49.37, 1000) * 100), halfUp(d * 4937, 1000), `${d} elmasın TL değeri`);
      assert.equal(exchangeCoins(d, 50.62, 220, 1000), floorDiv(B(d) * 5062n * 1000n, 1000n * 22000n), `${d} elmas Çevir`);
      assert.equal(bankExchangeCoins(d, 220, 49, 1000), floorDiv(B(d) * 4900n * 1000n * 10300n, 1000n * 22000n * 10000n), `${d} elmas → banka jetonu`);
    }
    assert.equal(tlOfCoins(50_000, 220), 11_000);
    assert.equal(tlOfCoins(1, 199.99), 0.2);
  });

  test('ajans kazancının USD karşılığı: kuruşa yarım yukarı (eksi tutarlarda +∞ yönüne), tam yarımda da', () => {
    // floor((2 × x × 100 + d) / 2d) with d = perUsd × 10.000: Math.round's rule, on integers.
    const ref = (x, per) => {
      const d = B(per) * 10_000n;
      const a = 2n * B(x) * 100n + d;
      const q = a / (2n * d);
      return Number(a % (2n * d) !== 0n && a < 0n ? q - 1n : q);
    };
    // 285 💎 is exactly 28,5 cents: the float sum (0.285 × 100 = 28.499…) gave 28.
    assert.equal(usdCentsOfE4(2_850_000, 1000), 29);
    assert.equal(usdCentsOfE4(-2_850_000, 1000), -28);
    for (let x = -3_000_000; x <= 3_000_000; x += 13) assert.equal(usdCentsOfE4(x, 1000), ref(x, 1000), String(x));
    for (let x = 0; x <= 3_000_000; x += 997) assert.equal(usdCentsOfE4(x, 1250), ref(x, 1250), String(x));
  });

  test('hatalı girdi hesaplanmaz: üç ondalık, eksi, sayı olmayan', () => {
    assert.equal(hundredths(49.37), 4937);
    assert.throws(() => hundredths(49.375), /iki ondalık/);
    assert.throws(() => hundredths(-1), /geçersiz/);
    assert.throws(() => hundredths(Number.NaN), /geçersiz/);
    assert.throws(() => payoutTl(10, 49.555), /iki ondalık/);
    assert.throws(() => usdCentsOf(10_000, 0), /sıfır/);
    assert.throws(() => usdCentsOf(-5, 1000), /geçersiz/);
    assert.throws(() => usdCentsOf(1.5, 1000), /geçersiz/);
  });
});

describe('Şanslı hediye: ortalama geri ödeme sınırı', () => {
  const g = DEFAULT_CONFIG.gifts[0];
  test('hazır paketler %75 civarı, sınır %95', () => {
    assert.equal(MAX_RETURN_PCT, 95);
    for (const x of DEFAULT_CONFIG.gifts) assert.ok(returnUnits(x, 10) * 100 <= 95 * ODDS_TOTAL, x.name);
    assert.equal(checkConfig(DEFAULT_CONFIG).gifts.length, 4);
  });
  test('her gönderimde yoktan para üreten tablo kaydedilemez', () => {
    // ×2 every time: 200 % of the price back in coins, plus 10 % in diamonds.
    const sure = [{ mult: 0, weight: 0 }, { mult: 2, weight: ODDS_TOTAL }];
    assert.throws(() => checkConfig({ ...DEFAULT_CONFIG, gifts: [{ ...g, tiers: sure }] }), /ortalama geri ödeme %210.*en çok %95/);
    // 86 % in prizes plus a 10 % share is 96 %: over the cap by the recipient's share alone.
    const close = [{ mult: 0, weight: 57_000 }, { mult: 2, weight: 43_000 }];
    assert.throws(() => checkConfig({ ...DEFAULT_CONFIG, gifts: [{ ...g, tiers: close }] }), /%96/);
    assert.ok(checkConfig({ ...DEFAULT_CONFIG, sharePct: 9, gifts: [{ ...g, tiers: close }] }));
  });
});
