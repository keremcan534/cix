// Çarşı'da süre paketleri (Güncelleme 8, madde 6; shop-items.mjs plansOf, 110): an item's other durations (7, 15, 30
// gün …), each with its own price, set in Yönetim › Mağaza. The catalog sends them to a new app; a buy names the days
// it showed and pays that package's price; an older app (no days) buys the main term as before.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { autoPlans, planPrice } from '../shop-plan-rules.mjs';

const h = startApi();
const { call } = h;
const rnd = () => Math.random().toString(36).slice(2, 10);
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
let admin;
const staff = async () => (admin ??= await h.account(`Mağaza ${rnd().slice(0, 4)}`, 'admin'));
const update = async (body) => call('POST', '/api/admin/shop/update', body, (await staff()).session);
const SKU = 'fr-neon';

describe('Çarşı süre paketleri', () => {
  test('panelden paket: kurallar; katalogda yalnız yeni uygulamaya; alım gösterilen günle', async () => {
    const items = (await ok(call('GET', '/api/admin/shop', null, (await staff()).session), 'panel')).items;
    const item = items.find((x) => x.id === SKU);
    assert.ok(item && item.days > 0, 'süreli bir çerçeve');
    assert.deepEqual(item.plans, []);
    // Two durations that aren't its main term (its main term may be 7 or 30 days).
    const [A, B] = [3, 10, 20, 45].filter((d) => d !== item.days);
    // Rules: at most 3, none twice (the main term counts), a price from 0 (free) up, within 365 days.
    for (const [plans, re] of [
      [[{ days: A, price: 10 }, { days: B, price: 10 }, { days: 60, price: 10 }, { days: 90, price: 10 }], /en fazla 3/],
      [[{ days: item.days, price: 10 }], /iki kez/],
      [[{ days: A, price: -1 }], /fiyatı/],
      [[{ days: 400, price: 10 }], /1–365/],
    ]) {
      const [st, j] = await update({ id: SKU, plans });
      assert.equal(st, 400, JSON.stringify(plans));
      assert.match(j.error, re);
    }
    const plans = [
      { days: B, price: Math.round(item.price * 0.6) + 1 },
      { days: A, price: Math.round(item.price * 0.35) + 1 },
    ];
    const saved = (await ok(update({ id: SKU, plans }), 'paket kaydı')).item;
    assert.deepEqual(saved.plans.map((p) => p.days), [A, B], 'günlerine göre sıralı');
    assert.ok(saved.changed.includes('plans'));
    const cat = (await ok(call('GET', '/api/catalog?shop=1'), 'katalog')).shop.items.find((x) => x.sku === SKU);
    assert.deepEqual(cat.plans, saved.plans);

    const u = await h.signUp('Paketli Alıcı');
    await h.credit(u.user.id, 100_000);
    const buy = (body) => call('POST', '/api/shop/buy', { sku: SKU, ref: rnd(), ...body }, u.session);
    const week = saved.plans[0];
    // The week at its own price; the week at the main price is a 409 and nothing moves.
    let [st, j] = await buy({ price: week.price - 1, days: A });
    assert.deepEqual([st, j.code], [409, 'price_changed'], 'gösterilen fiyat düşük');
    const before = (await ok(call('GET', '/api/me', null, u.session))).user.coins;
    assert.equal(before, 100_000, 'hiçbir şey düşmedi');
    j = await ok(buy({ price: week.price, days: A }), 'kısa paket');
    const after = (await ok(call('GET', '/api/me', null, u.session))).user.coins;
    assert.equal(before - after, week.price);
    const mine = j.economy.items.find((x) => x.sku === SKU);
    assert.ok(mine, 'çantada');
    // A package that isn't sold: the main term's days are asked for (409), nothing moves.
    [st, j] = await buy({ price: week.price, days: 45 });
    assert.equal(st, 409);
    // An older app sends no days: the main term at its price.
    await ok(buy({ price: item.price }), 'eski uygulama');
    assert.equal((await ok(call('GET', '/api/me', null, u.session))).user.coins, after - item.price);
    // Back to the app's values: the packages go too.
    await ok(call('POST', '/api/admin/shop/reset', { id: SKU }, (await staff()).session), 'orijinale dön');
    assert.equal((await ok(call('GET', '/api/catalog?shop=1'))).shop.items.find((x) => x.sku === SKU).plans, undefined);
  });

  test('otomatik paketler: 30 günlük ürün 7 ve 15 günle de satılır, fiyat ana fiyattan; panel paketi önce gelir; kapatılabilir', async () => {
    const S30 = 'fr-frost'; // Buz Kristali: 1.200 jeton, 30 gün
    const shop = async () => (await ok(call('GET', '/api/catalog?shop=1'), 'katalog')).shop.items;
    const item = (await shop()).find((x) => x.sku === S30);
    assert.equal(item.days, 30);
    assert.deepEqual(item.plans, [
      { days: 7, price: planPrice(item.price, 35) },
      { days: 15, price: planPrice(item.price, 60) },
    ]);
    assert.deepEqual(item.plans, [{ days: 7, price: 420 }, { days: 15, price: 720 }], '1.200 jetonun %35 ve %60');
    // Another term (7 days) and a permanent item get none.
    assert.equal((await shop()).find((x) => x.sku === SKU).plans, undefined, '7 günlük üründe yok');

    const u = await h.signUp('Haftalık Alıcı');
    await h.credit(u.user.id, 10_000);
    const buy = (body) => call('POST', '/api/shop/buy', { sku: S30, ref: rnd(), ...body }, u.session);
    const before = (await ok(call('GET', '/api/me', null, u.session))).user.coins;
    let j = await ok(buy({ price: 420, days: 7 }), '7 gün');
    assert.equal((await ok(call('GET', '/api/me', null, u.session))).user.coins, before - 420);
    const until = Date.parse(j.economy.items.find((x) => x.sku === S30).until);
    assert.ok(Math.abs(until - Date.now() - 7 * 86_400_000) < 120_000, '7 gün sonra biter');
    // The price the phone showed can't be below the package's (nothing moves).
    const [st, e] = await buy({ price: 700, days: 15 });
    assert.deepEqual([st, e.code], [409, 'price_changed']);

    // The owners' percentages (Canlı ayarlar › Çarşı süre paketleri).
    admin = await staff();
    const setLive = async (changes) => {
      const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
      await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Süre paketi testi', baseV: view.v, confirm: true }, admin.session), 'ayar kaydı');
    };
    await setLive({ shop_plan7_pct: 40, shop_plan15_pct: 70 });
    assert.deepEqual((await shop()).find((x) => x.sku === S30).plans, [{ days: 7, price: 480 }, { days: 15, price: 840 }]);
    j = await ok(buy({ price: 840, days: 15 }), '15 gün yeni yüzdeyle');
    // A package set by hand wins over the automatic ones.
    await ok(update({ id: S30, plans: [{ days: 10, price: 500 }] }), 'elle paket');
    assert.deepEqual((await shop()).find((x) => x.sku === S30).plans, [{ days: 10, price: 500 }]);
    await ok(call('POST', '/api/admin/shop/reset', { id: S30 }, admin.session), 'orijinale dön');
    // Off: the main term alone; a buy of 7 days is asked again (409), nothing moves.
    await setLive({ shop_auto_plans_on: 0 });
    assert.equal((await shop()).find((x) => x.sku === S30).plans, undefined);
    const [st2] = await buy({ price: 480, days: 7 });
    assert.equal(st2, 409);
    await setLive({ shop_auto_plans_on: 1, shop_plan7_pct: 35, shop_plan15_pct: 60 });
  });

  test('otomatik paket hesabı', () => {
    const on = { shopAutoPlansOn: 1, shopPlan7Pct: 35, shopPlan15Pct: 60 };
    assert.deepEqual(autoPlans({ price: 10_000, days: 30, kind: 'frame' }, on), [{ days: 7, price: 3_500 }, { days: 15, price: 6_000 }]);
    assert.deepEqual(autoPlans({ price: 99, days: 30, kind: 'entry' }, on), [{ days: 7, price: 35 }, { days: 15, price: 59 }], '100 altında 1 jetona yuvarlanır');
    assert.deepEqual(autoPlans({ price: 2, days: 30, kind: 'frame' }, on), [], 'bölünmeyecek kadar ucuz');
    assert.deepEqual(autoPlans({ price: 10_000, days: 7, kind: 'frame' }, on), [], 'başka süre');
    assert.deepEqual(autoPlans({ price: 10_000, days: null, kind: 'frame' }, on), [], 'kalıcı');
    assert.deepEqual(autoPlans({ price: 10_000, days: 30, kind: 'seat' }, on), [], 'koltuk rengi');
    assert.deepEqual(autoPlans({ price: 10_000, days: 30, kind: 'frame' }, { ...on, shopAutoPlansOn: 0 }), [], 'kapalı');
    assert.deepEqual(autoPlans({ price: 10_000, days: 30, kind: 'frame' }, { ...on, shopPlan7Pct: 70 }), [], '7 gün 15 günden pahalı olamaz');
  });
});
