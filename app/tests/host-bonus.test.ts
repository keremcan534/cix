/// <reference types="node" />
// Yayıncı haftalık bonusu (owners, 24 Nov 2026): the tiers are the server's (server/api/host-bonus-rules.mjs), the
// tier is the highest one reached, and the server's answer is read defensively (lib/host-bonus).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { HOST_BONUS_MIN, HOST_BONUS_TIERS, bonusSteps, demoHostBonus, nextTierOf, parseHostBonus, tierOf } from '@/lib/host-bonus';
import * as server from '../../server/api/host-bonus-rules.mjs';

describe('Yayıncı haftalık bonusu', () => {
  test('baremler sunucununkiyle aynı (sahiplerin tablosu)', () => {
    assert.deepEqual(HOST_BONUS_TIERS, server.HOST_BONUS_TIERS);
    assert.equal(HOST_BONUS_MIN, server.HOST_BONUS_MIN, 'haftalık alt sınır');
    assert.equal(HOST_BONUS_TIERS.length, 12);
    assert.deepEqual(HOST_BONUS_TIERS.at(-1), { from: 5_000_000, bonus: 2_500_000 });
  });

  test('eşiği tamamlayamayan bir önceki baremin bonusunu alır', () => {
    const cases: [number, number][] = [
      [0, 0],
      [9_999, 0],
      [10_000, 5_000],
      [19_999, 5_000],
      [20_000, 10_000],
      [139_999, 50_000],
      [140_000, 70_000],
      [4_999_999, 1_000_000],
      [5_000_000, 2_500_000],
      [10_000_000, 2_500_000],
      [50_000_000, 2_500_000],
    ];
    for (const [earned, bonus] of cases) {
      assert.equal(tierOf(earned)?.bonus ?? 0, bonus, String(earned));
      assert.equal(server.tierOf(earned)?.bonus ?? 0, bonus, `sunucu ${earned}`);
    }
    assert.deepEqual(nextTierOf(25_000), { from: 40_000, bonus: 20_000, left: 15_000 });
    assert.equal(nextTierOf(5_000_000), null);
  });

  test('sunucunun cevabı okunur; bozuk cevap kartı gizler', () => {
    const ok = { on: true, week: '2026-11-23', eligible: true, kind: 'agency', earned: 25_000, tier: { from: 20_000, bonus: 10_000 }, next: { from: 40_000, bonus: 20_000, left: 15_000 }, tiers: [], last: { week: '2026-11-16', bonus: 5_000, earned: 12_000, reversed: false } };
    assert.deepEqual(parseHostBonus(ok), { on: true, eligible: true, kind: 'agency', earned: 25_000, min: 10_000, perUsd: 1_000, tiers: HOST_BONUS_TIERS, tier: { from: 20_000, bonus: 10_000 }, next: { from: 40_000, bonus: 20_000, left: 15_000 }, last: { week: '2026-11-16', bonus: 5_000, reversed: false } });
    assert.deepEqual(parseHostBonus({ ...ok, kind: 'management', tier: null, next: null, last: null }), { on: true, eligible: true, kind: 'management', earned: 25_000, min: 10_000, perUsd: 1_000, tiers: HOST_BONUS_TIERS, tier: null, next: null, last: null });
    const t = [{ from: 20_000, bonus: 1 }];
    const own = parseHostBonus({ ...ok, min: 20_000, perUsd: 500, tiers: [...t, { from: 'x' }] });
    assert.deepEqual([own?.min, own?.perUsd, own?.tiers], [20_000, 500, t], 'sunucunun tablosu, bozuk satır atlanır');
    for (const bad of [null, 'x', {}, { ...ok, on: 'evet' }, { ...ok, earned: -1 }, { ...ok, earned: 1.5 }, { ...ok, eligible: undefined }]) assert.equal(parseHostBonus(bad), null, JSON.stringify(bad));
    assert.equal(parseHostBonus({ ...ok, tier: { from: 'x' } })?.tier, null, 'bozuk barem yok sayılır');
  });

  test('demo kendi haftasını sayar', () => {
    assert.deepEqual(demoHostBonus(45_000, true, false), { on: true, eligible: true, kind: 'agency', earned: 45_000, min: 10_000, perUsd: 1_000, tiers: HOST_BONUS_TIERS, tier: { from: 40_000, bonus: 20_000 }, next: { from: 70_000, bonus: 35_000, left: 25_000 }, last: null });
    assert.deepEqual([demoHostBonus(45_000, false, true).eligible, demoHostBonus(45_000, false, true).kind], [true, 'management'], 'yönetim yayıncısı');
    assert.equal(demoHostBonus(45_000, false, false).eligible, false, 'ilk günlerinde, ajanssız');
  });
});

describe('Haftalık bonusun dolan çubuğu', () => {
  test('başta ilk beş barem, ilki dolmaya başlar', () => {
    const s = bonusSteps(2_500);
    assert.deepEqual(s.map((x) => x.from), [10_000, 20_000, 40_000, 70_000, 100_000]);
    assert.equal(s[0].fill, 0.25);
    assert.ok(s.every((x) => !x.reached && !x.current));
  });
  test('ulaşılan barem dolu ve parlak, sıradaki kısmen dolu, pencere ortada', () => {
    const s = bonusSteps(55_000);
    assert.deepEqual(s.map((x) => x.from), [20_000, 40_000, 70_000, 100_000, 140_000]);
    assert.deepEqual(s.map((x) => x.current), [false, true, false, false, false]);
    assert.deepEqual(s.map((x) => x.reached), [true, true, false, false, false]);
    assert.equal(s[2].fill, 0.5, '40.000 → 70.000 yarısı');
    assert.equal(s[3].fill, 0);
  });
  test('en üstte son beş barem, sonuncusu ulaşılan', () => {
    const s = bonusSteps(7_000_000);
    assert.equal(s.length, 5);
    assert.deepEqual(s.at(-1), { from: 5_000_000, bonus: 2_500_000, fill: 1, reached: true, current: true });
  });
  test('sunucunun baremleri kullanılır (kod içindekiler değil)', () => {
    const tiers = [{ from: 1_000, bonus: 100 }, { from: 3_000, bonus: 400 }];
    assert.deepEqual(bonusSteps(2_000, tiers).map((x) => [x.from, x.fill, x.current]), [[1_000, 1, true], [3_000, 0.5, false]]);
  });
});
