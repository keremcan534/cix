// Satış tahmini (coin-forecast.mjs): only the past says it, too little data says nothing, and it is tried on made-up
// buyers who come back when their balance runs down.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { HORIZONS, NEED, daysNeeded, forecast } from '../coin-forecast.mjs';

const DAY = 864e5;
const HOUR = 36e5;
const START = Date.parse('2026-12-05T00:00:00+03:00');

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** People whose coins run down by the hour and who buy again near their own low level; new ones come, some stop. */
function world(seed, { days, ahead = 8, first = 60, daily = 6 }) {
  const r = seeded(seed);
  const spread = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
  const end = START + (days + ahead) * DAY;
  const buys = [];
  const people = new Map();
  const join = (at) => {
    const user = `k${people.size}`;
    const burn = Math.exp(5 + spread() * 0.8) * (r() < 0.03 ? 12 : 1);
    const pack = [250, 500, 1000, 2500, 5000, 10_000][Math.max(0, Math.min(5, Math.floor(Math.log2(burn / 60) + spread() * 0.7)))];
    const low = r() * 80;
    const stops = at + (r() < 0.35 ? r() * 6 : 30 + r() * 60) * DAY;
    let coins = low;
    const line = [[at, 0]];
    for (let t = at + r() * 0.5 * DAY; t < Math.min(end, stops); t += HOUR) {
      const h = (t / HOUR + 3) % 24;
      const busy = h >= 18 || h < 2 ? 2.4 : h < 10 ? 0.15 : 0.9;
      coins = Math.max(0, coins - ((burn * busy) / 24) * (0.4 + 1.2 * r()));
      if (coins <= low && r() < 0.12 * busy) {
        const n = pack * (r() < 0.2 ? 2 : 1);
        buys.push({ user, at: t, coins: n, tl: n * 0.22, before: Math.round(coins) });
        coins += n;
      }
      line.push([t, coins]);
    }
    people.set(user, { line, burn, stops });
  };
  for (let i = 0; i < first; i++) join(START + r() * DAY);
  for (let d = 1; d < days + ahead; d++) for (let i = Math.round(daily * (0.5 + r())); i > 0; i--) join(START + (d + r()) * DAY);
  buys.sort((a, b) => a.at - b.at);
  const at = (now) => ({
    now,
    start: START,
    buys: buys.filter((b) => b.at <= now),
    stateAt(user, i) {
      const t = now - i * DAY;
      const p = people.get(user);
      const last = p.line.findLast((x) => x[0] <= t) ?? [0, 0];
      const on = t < p.stops;
      return { balance: last[1], burn: on ? p.burn : 0, live: on && last[0] > t - 2 * DAY };
    },
  });
  return { now: START + days * DAY, buys, at };
}

describe('Satış tahmini', () => {
  test('veri yetersizse sayı yok, neyin eksik olduğu var', async () => {
    assert.deepEqual(HORIZONS.map(daysNeeded), [21, 22, 23, 27]);
    const w = world(1, { days: 23 });
    const r = await forecast(w.at(w.now));
    assert.deepEqual(r.map((x) => x.ok), [true, true, true, false]);
    const week = r[3];
    assert.deepEqual([week.coins, week.tl, week.parts, week.tests, week.past], [null, null, null, null, []]);
    assert.deepEqual(week.need, [{ what: 'days', have: 23, need: 27 }]);
    // Enough days but hardly any sale: nothing for anyone.
    const few = await forecast({ now: w.now, start: START, buys: [{ user: 'a', at: START + DAY, coins: 100, tl: 22, before: 0 }], stateAt: () => ({ balance: 0, burn: 0, live: false }) });
    assert.ok(few.every((x) => !x.ok && x.coins === null && x.tl === null));
    assert.deepEqual(few[0].need, [{ what: 'buys', have: 1, need: NEED.buys }, { what: 'payers', have: 1, need: NEED.payers }, { what: 'repeats', have: 0, need: NEED.repeats }]);
    assert.ok((await forecast({ now: START - 1, start: START, buys: [], stateAt: () => null })).every((x) => !x.ok));
    // Everyone bought long ago and nothing sold while it could be tried.
    const old = Array.from({ length: 60 }, (_, i) => ({ user: `k${i % 12}`, at: START + i * HOUR, coins: 100, tl: 22, before: 0 }));
    const quiet = await forecast({ now: START + 60 * DAY, start: START, buys: old, stateAt: () => ({ balance: 0, burn: 0, live: false }) });
    assert.deepEqual(quiet.map((x) => [x.ok, x.need[0].what]), HORIZONS.map(() => [false, 'tested']));
  });

  test('geçmiş sınaması yalnız o ana kadarkini bilir: o gün sorulsa aynı tahmin çıkardı', async () => {
    const w = world(2, { days: 40 });
    const now = await forecast(w.at(w.now));
    for (const back of [3, 7, 9]) {
      const then = await forecast(w.at(w.now - back * DAY));
      for (const [k, d] of [1, 2, 3].entries()) {
        const past = now[k].past.at(-1 - (back - d));
        assert.equal(Date.parse(past.at), w.now - back * DAY);
        const { mid, lo, hi } = past.coins;
        assert.deepEqual({ mid, lo, hi }, then[k].coins, `${back} gün önce, ${d * 24} saat`);
        assert.equal(past.coins.sold, w.buys.filter((b) => b.at > w.now - back * DAY && b.at <= w.now - (back - d) * DAY).reduce((s, b) => s + b.coins, 0));
      }
    }
    // The same data gives the same answer: nothing in it is drawn by chance.
    assert.deepEqual(await forecast(w.at(w.now)), now);
  });

  test('alışkanlığı olan alıcılarda düz ortalamadan iyi; gelecek aralığın içinde kalıyor; parçalar toplamı tutar', async () => {
    const sum = HORIZONS.map(() => ({ error: 0, plain: 0, inside: 0 }));
    const N = 12;
    for (let seed = 1; seed <= N; seed++) {
      const w = world(seed, { days: 45 });
      const r = await forecast(w.at(w.now));
      r.forEach((x, k) => {
        assert.ok(x.ok);
        assert.ok(x.coins.lo >= 0 && x.coins.lo < x.coins.mid && x.coins.mid < x.coins.hi);
        const parts = Object.values(x.parts).reduce((s, p) => s + p.coins, 0);
        assert.ok(Math.abs(parts - x.coins.mid) <= 3, `${parts} ${x.coins.mid}`);
        assert.ok(Math.abs(x.tl.mid - x.coins.mid * 0.22) < 1);
        assert.equal(x.tests.n, Math.min(30, 45 - NEED.train - x.hours / 24 + 1));
        assert.equal(x.past.length, x.tests.n);
        sum[k].error += x.tests.coins.error;
        sum[k].plain += x.tests.coins.plain;
        const real = w.buys.filter((b) => b.at > w.now && b.at <= w.now + x.hours * HOUR).reduce((s, b) => s + b.coins, 0);
        sum[k].inside += real >= x.coins.lo && real <= x.coins.hi ? 1 : 0;
      });
    }
    for (const [k, s] of sum.entries()) {
      if (k < 3) assert.ok(s.error < s.plain * 0.95, `${HORIZONS[k]} saat: ${JSON.stringify(s)}`);
      assert.ok(s.inside >= N * 0.7, `${HORIZONS[k]} saat aralığı: ${s.inside} / ${N}`);
    }
  });
});
