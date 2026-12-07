/// <reference types="node" />
// Ajans ekranlarındaki USD (lib/agency-net usdOf): sunucunun elmas değeri (GET /api/catalog exchange.diamondsPerUsd,
// Canlı ayarlar › diamonds_per_usd), yoksa uygulamanınki (1.000 elmas = 1 USD). Yayıncılar listesinin paylaşılan
// tablosu (CSV / Haftalık Rapor) ekrandaki değerle aynı USD'yi yazar; örnek veri de aynı değeri kullanır. Ajans
// rakamları sistemin yavaş sayı yazımına gitmez (lib/fast-tr-core), sonuç birebir aynı kalır.
import { register } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, { data: ['react-native', 'expo-router'] });

const { RULES } = await import('@/data/rules');
const { fmtD, fmtPct, fmtScore, fmtUsd, usdOf } = await import('@/lib/agency-net');
const { noteLiveRate } = await import('@/lib/live/catalog-live');
const demo = await import('@/data/agency-net-demo');

const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');

describe('Ajans ekranları: elmasın USD karşılığı', () => {
  test('uygulamanın değeri 1.000; sunucu başka değer verince ekran onu kullanır', () => {
    assert.equal(usdOf(50_000), 50);
    assert.equal(fmtUsd(usdOf(50_000)), '$50,00');
    // Staff set 1.250 in Canlı ayarlar: the payout card shows what the server will record (agency-lib usdOf).
    noteLiveRate(RULES.usdTry, undefined, 1_250);
    try {
      assert.equal(usdOf(50_000), 40);
      assert.equal(fmtUsd(usdOf(50_000)), '$40,00');
    } finally {
      noteLiveRate(RULES.usdTry, undefined, RULES.diamondsPerUsd);
    }
    assert.equal(usdOf(50_000), 50);
  });

  test('Yayıncılar tablosu (CSV / E-posta / Haftalık Rapor) ekrandaki değeri alır', () => {
    const office = src('app/ajans/ofis.tsx');
    const calls = office.match(/earningsCsv\((?:[^()]|\([^()]*\))*\)/g) ?? [];
    assert.ok(calls.length >= 2, 'CSV / E-posta ve Haftalık Rapor');
    for (const c of calls) assert.match(c, /^earningsCsv\([\w.]+, liveRules\(\)\.diamondsPerUsd\)$/, c);
  });

  test('ajans dosyalarında eski sabit oran (5.000) yok', () => {
    for (const f of ['lib/agency-net.ts', 'lib/agency-export.ts', 'data/agency-net-demo.ts', 'app/ajans/ofis.tsx', 'app/ajans/merkez.tsx'])
      assert.doesNotMatch(src(f), /\/ ?5_?000\b|5000 diamonds|DIAMONDS_PER_USD = /, f);
  });

  test('örnek veri aynı değeri kullanır', () => {
    const per = RULES.diamondsPerUsd;
    const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.006, `${what}: ${a} ≠ ${b}`);
    const o = demo.demoOverview('demo-top');
    near(o.earnings!.usd.month, o.earnings!.month / per, 'ay');
    for (const s of demo.demoStreamers('demo-top', 'direct')) near(s.usd30, s.diamonds30 / per, s.name);
    for (const p of demo.demoPayouts('demo-top').payouts) near(p.usd, p.amount / per, `ödeme ${p.id}`);
    for (const p of demo.demoAdminPayouts()) near(p.usd, p.amount / per, `merkez ödeme ${p.id}`);
    const a = demo.demoAdminOverview();
    near(a.usd.base30, a.base30 / per, 'merkez hacim');
  });
});

describe('Ajans rakamları: hızlı Türkçe yazım', () => {
  const values = [0, 1, 7, 12.5, 99.994, 99.995, 99.999, 100, 100.5, 101.4999, 999.5, 1000, 1234.5678, 12_500, 250_000.25, 1_000_000, 0.004, 0.005, 0.125, 1.005, 2.675, 0.1 + 0.2, 1e14 + 0.5];
  for (let i = 0; i < 3000; i++) values.push(Math.round(Math.random() * 10 ** (i % 9)) / [1, 10, 100, 1000, 10_000][i % 5]);
  const all = [...values, ...values.filter((v) => v !== 0).map((v) => -v)];

  test('sistemin yazdığının aynısı', () => {
    for (const v of all) {
      assert.equal(fmtD(v), v.toLocaleString('tr-TR', { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 }), `fmtD ${v}`);
      assert.equal(fmtUsd(v), `$${v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, `fmtUsd ${v}`);
      assert.equal(fmtPct(v / 1000), `%${((v / 1000) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`, `fmtPct ${v}`);
      assert.equal(fmtScore(v), v.toLocaleString('tr-TR', { maximumFractionDigits: 1 }), `fmtScore ${v}`);
    }
    for (const f of [fmtD, fmtUsd, fmtPct, fmtScore]) {
      assert.equal(f(null), '—');
      assert.equal(f(undefined), '—');
    }
  });

  test('bir yayıncı satırı sistemin yavaş sayı yazımına gitmez (telefonda çağrı başına ~1 ms)', () => {
    const own = Number.prototype.toLocaleString;
    let slow = 0;
    Number.prototype.toLocaleString = function (this: number, ...args: Parameters<typeof own>) {
      if (args[1] !== undefined) slow++;
      return own.apply(this, args);
    };
    try {
      for (const v of all) {
        fmtD(v);
        fmtUsd(usdOf(v));
        fmtPct(v / 1000);
        fmtScore(v);
      }
    } finally {
      Number.prototype.toLocaleString = own;
    }
    assert.equal(slow, 0);
  });
});
