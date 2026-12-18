// Elmas bozdurma alt sınırı (owners, 18 Dec 2026: "yayıncılar 10usd altında işlem yapamamalı"): a host's sale to a
// Jeton Noktası (jeton.mjs sell-diamonds) is at least Canlı ayarlar › sell_min_usd of diamonds at the live diamond value
// (catalog.mjs sellMinDiamonds), on a server with real money. Under it nothing moves and the host is told the minimum in
// USD and diamonds; the catalog gives the app the same minimum. 0 leaves only the 100-diamond floor.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

const stores = await fakeStores();
const h = startApi({ ...stores.env, ALLOW_TEST_TOPUP: '0', LOCK_DAYS_STORE: '0', AGENCY_JOBS: '0' });
const { call } = h;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j.error ?? ''}`);
  return j;
};
const ref = () => `m${rnd(8)}`;
const sell = (who, diamonds) => call('POST', '/api/jeton/sell-diamonds', { bank: bank.user.id, diamonds, ref: ref() }, who.session);
const diamondsOf = async (who) => (await ok(call('GET', '/api/me', null, who.session))).user.diamonds;
const exchange = async (who) => (await ok(call('GET', '/api/catalog', null, who.session))).exchange;
const sales = async () => Number((await h.sql.query("SELECT count(*) FROM coin_transfers WHERE kind = 'diamond_sale'")).rows[0].count);

let admin, bank, host;

describe('Elmas bozdurma alt sınırı', () => {
  test('hazırlık', async () => {
    admin = await h.account('Finans', 'admin');
    bank = await h.account('Jeton Noktası');
    await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, admin.session), 'banka');
    host = await h.account('Yayıncı');
    await h.sql.query("UPDATE users SET gender = 'Kadın', woman_verified_at = now(), created_at = now() - interval '60 days' WHERE id = $1", [host.user.id]);
    await h.credit(host.user.id, 100_000, { currency: 'diamond' });
  });

  test('varsayılan 10 USD: 10.000 elmasın altı bozdurulamaz, hiçbir şey kımıldamaz; katalog en azı verir', async () => {
    assert.deepEqual(
      (({ minDiamonds, sellMinDiamonds, sellMinUsd }) => ({ minDiamonds, sellMinDiamonds, sellMinUsd }))(await exchange(host)),
      { minDiamonds: 100, sellMinDiamonds: 10_000, sellMinUsd: 10 },
      'Çevir’in en azı değişmez',
    );
    for (const n of [100, 1_000, 9_999]) {
      const [st, j] = await sell(host, n);
      assert.equal(st, 400, String(n));
      assert.equal(j.error, 'En az 10 USD (10.000 elmas) bozdurulabilir');
    }
    assert.equal(await diamondsOf(host), 100_000);
    assert.equal(await sales(), 0);
    await ok(sell(host, 10_000), 'tam sınırda');
    assert.equal(await diamondsOf(host), 90_000);
  });

  test('panelden değişir: 20 USD ve 0 (yalnız 100 elmas alt sınırı)', async () => {
    await h.setLive({ sell_min_usd: 20 });
    assert.equal((await exchange(host)).sellMinDiamonds, 20_000);
    const [st, j] = await sell(host, 15_000);
    assert.deepEqual([st, j.error], [400, 'En az 20 USD (20.000 elmas) bozdurulabilir']);
    await ok(sell(host, 20_000), '20 USD');
    await h.setLive({ sell_min_usd: 0 });
    assert.deepEqual([(await exchange(host)).sellMinDiamonds, (await exchange(host)).sellMinUsd], [100, 0]);
    const [st2, j2] = await sell(host, 99);
    assert.deepEqual([st2, j2.error], [400, 'En az 100 elmas bozdurulabilir']);
    await ok(sell(host, 1_000), 'sınır kapalı');
    assert.equal(await diamondsOf(host), 69_000);
    await h.setLive({ sell_min_usd: null });
    assert.equal((await exchange(host)).sellMinDiamonds, 10_000, 'varsayılana döner');
  });

  test('ayar sınırları: eksi, kesirli ya da 1.000 USD üstü kaydedilmez', async () => {
    const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session));
    for (const v of [-1, 2.5, 1_001]) {
      const [st] = await call('POST', '/api/admin/live-settings', { changes: { sell_min_usd: v }, reason: 'Test', baseV: view.v, confirm: true }, admin.session);
      assert.equal(st, 400, String(v));
    }
  });
});
