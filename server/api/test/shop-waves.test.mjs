// The owners' 18 voice waves (28 Nov 2026; shop-items.mjs OWNER_WAVES, ownerShopWaves), added once at start as the
// team's own waves (SHOP_OWNER_WAVES on here; every other test's shop starts as the app's): for good, no VIP level, first
// on the wave shelf cheapest first, each audited; four in the styles every APK draws, fourteen only the new APK's. Sold
// and worn like any of the team's, changed and deleted from the panel, and never added again (shop_seeds), not even
// after a restart or once one is deleted.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { OWNER_WAVES, WAVE_STYLES } from '../shop-items.mjs';
import { startApi } from './harness.mjs';

const h = startApi({ SHOP_OWNER_WAVES: '1' });
const { call, signUp } = h;
const NAMES = OWNER_WAVES.map(([name]) => name);
const rnd = () => Math.random().toString(36).slice(2, 12);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const shelf = async () => (await ok(call('GET', '/api/catalog?shop=1'), 'katalog')).shop.items;
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
};
let admin;
const panel = async () => (await ok(call('GET', '/api/admin/shop', null, admin.session), 'panel')).items;
const post = (p, body) => call('POST', `/api/admin/shop${p}`, body, admin.session);
/** The panel's rows of the owners' waves (an app's frame or entry effect may share a name). */
const ownerWaves = async () => (await panel()).filter((x) => x.kind === 'wave' && !x.builtin && NAMES.includes(x.name));

describe('Çarşı: sahiplerin 18 ses dalgası', () => {
  test('açılışta bir kez eklenir: ekibin dalgaları gibi, süresiz, rafın başında ucuzdan pahalıya; telefon görünüşüyle alır', async () => {
    admin = await h.account('Dalga Yöneticisi', 'admin');
    const waves = await waitFor(async () => {
      const w = (await shelf()).filter((x) => x.kind === 'wave');
      return w.length >= NAMES.length ? w : null;
    });
    assert.ok(waves, '18 dalga rafta');
    assert.deepEqual(waves.slice(0, NAMES.length).map((x) => x.name), NAMES, 'rafın başında, sırayla');
    assert.ok(waves.slice(NAMES.length).every((x) => x.builtin), 'uygulamanın dalgaları sonra');
    for (const [i, [name, style, colors, price]] of OWNER_WAVES.entries()) {
      const x = waves[i];
      assert.match(x.sku, /^sw[0-9]+$/);
      assert.deepEqual(x, { sku: x.sku, kind: 'wave', name, price, days: null, minVip: 0, look: { style, colors } }, name);
      const [lo, hi] = WAVE_STYLES[style].colors;
      assert.ok(colors.length >= lo && colors.length <= hi, name);
    }
    assert.deepEqual(
      OWNER_WAVES.map(([, , , price]) => price),
      OWNER_WAVES.map(([, , , price]) => price).sort((a, b) => a - b),
      'ucuzdan pahalıya',
    );
    assert.equal(OWNER_WAVES.filter(([, style]) => !WAVE_STYLES[style].newApp).length, 4, 'dördü her APK’da');
    const items = await ownerWaves();
    assert.equal(items.length, NAMES.length);
    for (const x of items) assert.deepEqual([x.enabled, x.owners, x.art, x.days, x.minVip], [true, 0, null, null, 0], x.name);
    const audit = (await h.sql.query("SELECT actor, detail FROM audit_events WHERE action = 'shop.create' AND detail->>'why' LIKE '%18 yeni ses dalgası%' ORDER BY id")).rows;
    assert.deepEqual(audit.map((r) => r.detail.item), waves.slice(0, NAMES.length).map((x) => x.sku));
    assert.ok(audit.every((r) => r.actor === null && r.detail.after.kind === 'wave' && /18 yeni ses dalgası/.test(r.detail.why)));
    const seed = (await h.sql.query('SELECT key, items FROM shop_seeds')).rows;
    assert.deepEqual(seed, [{ key: 'waves-2026-11', items: waves.slice(0, NAMES.length).map((x) => x.sku) }]);
  });

  test('satılır, takılır, başkası görür; panel değiştirir ve siler; yeniden açılışta tekrar eklenmez', async () => {
    const items = await ownerWaves();
    const ekolayzir = items.find((x) => x.name === 'Ekolayzır');
    const buyer = await signUp('Ekolayzır Alan');
    await ok(call('POST', '/api/wallet/test-topup', { amount: 10_000, ref: `t-${rnd()}` }, buyer.session), 'yükleme');
    await ok(call('POST', '/api/shop/buy', { sku: ekolayzir.id, price: ekolayzir.price, days: 0, ref: `b-${rnd()}` }, buyer.session), 'süresiz alır');
    await ok(call('POST', '/api/shop/equip', { slot: 'wave', sku: ekolayzir.id }, buyer.session), 'takar');
    const bob = await signUp('Ekolayzıra Bakan');
    assert.equal((await ok(call('GET', `/api/looks?ids=${buyer.user.id}`, null, bob.session), 'görünüm')).looks[buyer.user.id].wave, ekolayzir.id);

    const elektrik = items.find((x) => x.name === 'Elektrik');
    const changed = (await ok(post('/update', { id: elektrik.id, price: 6000, look: { style: 'flame', colors: ['#ff3b30', '#ffd60a'] } }), 'değiştir')).item;
    assert.deepEqual([changed.price, changed.look], [6000, { style: 'flame', colors: ['#FF3B30', '#FFD60A'] }]);
    const gone = items.find((x) => x.name === 'Ateş Böceği').id;
    await ok(post('/delete', { id: gone }), 'sil');

    // A restart (a deploy) adds nothing again: not the deleted one, not a second copy.
    await h.restart();
    const after = (await shelf()).filter((x) => x.kind === 'wave' && !x.builtin);
    assert.equal(after.length, NAMES.length - 1);
    assert.equal(after.find((x) => x.sku === gone), undefined);
    assert.equal(after.find((x) => x.name === 'Elektrik').price, 6000, 'panelin değişikliği kalır');
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM shop_seeds')).rows[0].n, 1);
    // Since 4 Dec 2026 one somebody has is deleted too: bought for good, all it cost goes back.
    assert.deepEqual((await ok(post('/delete', { id: ekolayzir.id }), 'sahipliyken sil')).refunded, { people: 1, coins: ekolayzir.price, rooms: 0 });
  });
});
