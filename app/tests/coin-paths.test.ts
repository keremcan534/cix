// Coins in the air (components/fx/coins, lib/coin-paths): the wallet's shower after a purchase stays inside its stage.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { coinPaths } from '@/lib/coin-paths';
import { makeRising } from '@/components/fx/rising';

describe('Uçan jetonlar', () => {
  test('jetonlar sahnenin içinde kalır', () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (const kind of ['fountain', 'rain'] as const) {
      const ps = coinPaths(60, kind, rnd);
      assert.equal(ps.length, 60);
      for (const p of ps) {
        assert.ok(p.x0 >= 0 && p.x0 <= 1 && p.x1 >= 0 && p.x1 <= 1, `${kind} x`);
        assert.ok(p.delay >= 0 && p.delay < 0.7, `${kind} delay`);
        assert.ok(p.rise >= 0 && p.rise <= 1);
        assert.ok(p.size >= 16 && p.size <= 32);
      }
    }
    assert.deepEqual(coinPaths(0, 'rain'), []);
  });
  test('patlama: jetonlar ortadan her yöne saçılır, hemen çıkar', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const ps = coinPaths(40, 'burst', rnd);
    assert.equal(ps.length, 40);
    const quarters = new Set<number>();
    for (const p of ps) {
      assert.equal(p.x0, 0.5, 'ortadan çıkar');
      assert.ok(p.delay >= 0 && p.delay < 0.1, 'hemen');
      assert.ok(p.dy !== undefined);
      const dx = p.x1 - 0.5;
      const dy = p.dy!;
      assert.ok(Math.hypot(dx, dy / 0.8) >= 0.55 - 1e-9, 'sahnenin kenarına kadar uçar');
      quarters.add((dx >= 0 ? 1 : 0) + (dy >= 0 ? 2 : 0));
    }
    assert.equal(quarters.size, 4, 'dört yöne de');
  });
  test('yükselen kıvılcımlar her telefonda aynı', () => {
    assert.deepEqual(makeRising(20), makeRising(20));
    assert.equal(makeRising(28).length, 28);
    for (const e of makeRising(50)) assert.ok(e.x >= 0 && e.x <= 1 && e.period > 0);
  });
});
