/// <reference types="node" />
// VIP aylık değerlendirme as the app shows it (lib/vip-month): the owners' keep and next-level table follows the
// level points, the server's month is read defensively, the card says what the month needs.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SVIP_LEVELS } from '@/data/status';
import { demoVipMonth, keepTable, monthLines, movedExtension, parseVipMonth } from '@/lib/vip-month';

const levels = SVIP_LEVELS.map((l) => ({ level: l.level, xp: l.xp, name: `VIP ${l.level}`, keep: l.keep }));
const date = (iso: string) => iso.slice(0, 10);

describe('VIP aylık koruma (uygulama)', () => {
  test('koruma ve sonraki seviye tablosu sahiplerin tablosu', () => {
    const t = keepTable(levels);
    assert.deepEqual(
      t.map((r) => [r.level, r.keep, r.next]),
      [
        [1, 15_000, 37_500],
        [2, 37_500, 62_500],
        [3, 68_750, 75_000],
        [4, 100_000, 175_000],
        [5, 168_750, 375_000],
        [6, 300_000, 1_250_000],
        [7, 700_000, 3_000_000],
        [8, 1_500_000, 5_500_000],
        [9, 2_625_000, 9_500_000],
        [10, 4_000_000, null],
      ],
    );
  });

  test('sunucunun cevabı okunur; bozuk cevap kartı gizler', () => {
    const raw = { active: true, level: 2, periodLevel: 2, first: false, periodStart: '2026-12-01T00:00:00Z', evalAt: '2026-12-31T21:00:00.000Z', points: 10_000, keep: 37_500, kept: false, misses: 1, next: { level: 3, need: 62_500 }, extension: { offered: false, price: 0, days: 7, bought: false } };
    const m = parseVipMonth(raw);
    assert.ok(m);
    assert.deepEqual([m.level, m.keep, m.misses, m.next, m.extension?.days], [2, 37_500, 1, { level: 3, need: 62_500 }, 7]);
    for (const bad of [null, 'x', {}, { ...raw, active: 'yes' }, { ...raw, level: -1 }, { ...raw, points: 1.5 }]) assert.equal(parseVipMonth(bad), null, JSON.stringify(bad));
    const lines = monthLines(m, date);
    assert.match(lines[0], /VIP 2 seviyesini korumak için 2026-12-31 tarihine kadar 27\.500 puan daha yükle/);
    assert.match(lines[1], /bu ay da tutmazsa VIP statün tamamen sıfırlanır/);
    assert.match(lines[2], /VIP 3 için 62\.500 puan daha/);
  });

  test('ilk ay ve yükselen ay; demo ayı', () => {
    const first = parseVipMonth({ active: true, level: 1, periodLevel: 0, first: true, evalAt: '2026-12-31T21:00:00Z', points: 30_000, keep: 0, kept: true, misses: 0, next: { level: 2, need: 32_500 }, extension: null })!;
    assert.match(monthLines(first, date)[0], /ilk ay: bu ay değerlendirilmez/);
    const up = parseVipMonth({ active: true, level: 3, periodLevel: 2, first: false, evalAt: '2026-12-31T21:00:00Z', points: 62_500, keep: 37_500, kept: true, misses: 0, next: { level: 4, need: 75_000 }, extension: null })!;
    assert.match(monthLines(up, date)[0], /VIP 2 seviyesinden VIP 3 seviyesine yükseldin/);
    const demo = demoVipMonth(3, 130_000, levels);
    assert.deepEqual([demo.active, demo.keep, demo.next], [true, 68_750, { level: 4, need: 70_000 }]);
  });

  test('koruma döneminin fiyatı değişince (409 price_changed) kart yeni fiyatı ve günü alır; başka ret ya da bozuk cevap almaz', () => {
    const m = parseVipMonth({ active: true, level: 2, periodLevel: 2, first: false, evalAt: '2026-12-31T21:00:00Z', points: 10_000, keep: 37_500, kept: false, misses: 0, next: null, extension: { offered: true, price: 500, days: 7, bought: false } })!;
    const moved = movedExtension(m, { error: 'Fiyat değişti', code: 'price_changed', price: 750, days: 10 });
    assert.deepEqual(moved?.extension, { offered: true, price: 750, days: 10, bought: false });
    assert.equal(moved?.level, 2, 'ayın geri kalanı aynı');
    // Days missing or malformed: the days shown stay.
    assert.deepEqual(movedExtension(m, { code: 'price_changed', price: 750 })?.extension, { offered: true, price: 750, days: 7, bought: false });
    assert.deepEqual(movedExtension(m, { code: 'price_changed', price: 750, days: -1 })?.extension?.days, 7);
    for (const bad of [undefined, null, 'x', {}, { code: 'vip_extend_unavailable' }, { code: 'price_changed' }, { code: 'price_changed', price: '750' }, { code: 'price_changed', price: 0 }, { code: 'price_changed', price: 1.5 }])
      assert.equal(movedExtension(m, bad), null, JSON.stringify(bad));
    assert.equal(movedExtension(null, { code: 'price_changed', price: 750 }), null, 'ay okunmadan');
    assert.equal(movedExtension({ ...m, extension: null }, { code: 'price_changed', price: 750 }), null, 'teklif yok');
  });
});
