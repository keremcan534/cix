// Ücretsiz hediye ve ücretsiz eşya (owners, 4 Dec 2026): a free send or buy writes no ledger row, so the ref claim
// (core.mjs claimRef) can't see it. A retry of one that went through (its answer lost, the phone sends the same ref) is
// found by its own row right after the ref claim, ahead of every check that can change since (the day's cap, a hide,
// the price, "Zaten sahipsin"): it gets its replay, and nothing is written twice.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { BOND_GIFTS, GIFTS, GIFTS_PAUSED, GIFTS_SOON } from '../catalog.mjs';
import { GUARD_CARD } from '../guard-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ SHOP_ITEMS_POLL_MS: '200' });
const { call } = h;
const q = async (sql, args = []) => (await h.sql.query(sql, args)).rows;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j.error}`);
  if (re) assert.match(j.error, re);
  return j;
};
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
};
const plain = [...GIFTS.values()].find((g) => !BOND_GIFTS.has(g.id) && g.id !== GUARD_CARD && !GIFTS_SOON?.has?.(g.id) && !GIFTS_PAUSED?.has?.(g.id) && !g.minSvip && g.cat === 'hot');

describe('ücretsiz gönderim ve alımın tekrarı', () => {
  test('ücretsiz hediye: gitmiş gönderimin tekrarı günlük sınırda, gizlenince ve fiyat değişince de tekrarını alır', async () => {
    const admin = await h.account('Hediye Yöneticisi', 'admin');
    const a = await h.account('Cömert');
    const b = await h.account('Alıcı');
    await ok(call('POST', '/api/admin/gifts/update', { id: plain.id, price: 0 }, admin.session), 'fiyat 0');
    await h.setLive({ free_gift_daily: 2 });
    const listed = async () => (await ok(call('GET', '/api/catalog?gifts=2&free=1', null, a.session), 'katalog')).gifts.find((g) => g.id === plain.id);
    assert.equal(await waitFor(async () => (await listed())?.price === 0), true, 'ücretsiz görünür');

    const send = (ref) => call('POST', '/api/gifts/send', { to: b.user.id, giftId: plain.id, count: 1, price: 0, place: 'profile', ref }, a.session);
    const first = rnd(8);
    const last = rnd(8);
    assert.equal((await ok(send(first), 'ilk')).replay, false);
    // Two copies of the day's last free gift at once: one sends, the other is its replay.
    const both = await Promise.all([ok(send(last), 'günün son ücretsizi'), ok(send(last), 'aynı anda kopyası')]);
    assert.deepEqual(both.map((x) => x.replay).sort(), [false, true]);
    await refused(send(rnd(8)), 429, /en çok 2 ücretsiz/);

    // The answer of the day's last free gift was lost: the same ref is that gift's replay, not "en çok 2".
    const again = await ok(send(last), 'sınırdaki gönderimin tekrarı');
    assert.deepEqual([again.replay, again.total], [true, 0]);

    // Hidden in Canlı ayarlar since: a retry still gets its replay (a new send is refused).
    await h.setLive({ gifts_hidden: [plain.id] });
    try {
      assert.equal((await ok(send(first), 'gizlendikten sonra tekrar')).replay, true);
      await refused(send(rnd(8)), 400, /artık yok/);
    } finally {
      await h.setLive({ gifts_hidden: null });
    }

    // Priced again since: the retry of the free send (it showed 0) is still its replay, never a price_changed.
    await ok(call('POST', '/api/admin/gifts/reset', { id: plain.id, fields: ['price'] }, admin.session), 'fiyat geri');
    const priced = await ok(send(first), 'fiyat değiştikten sonra tekrar');
    assert.deepEqual([priced.replay, priced.total], [true, 0]);

    const rows = await q('SELECT ref, total FROM gift_events WHERE sender = $1 ORDER BY id', [a.user.id]);
    assert.deepEqual(rows.map((x) => [x.ref, Number(x.total)]), [[first, 0], [last, 0]], 'her gönderim bir kez');
    assert.equal((await q('SELECT count(*)::int AS n FROM ledger WHERE user_id = ANY($1::uuid[])', [[a.user.id, b.user.id]]))[0].n, 0, 'para kaydı yok');
  });

  test('ücretsiz eşya: alınmış olanın tekrarı "Zaten sahipsin" değil, tekrarını alır; süreli olan iki kez uzamaz', async () => {
    const admin = await h.account('Mağaza Yöneticisi', 'admin');
    const u = await h.account('Alan');
    const make = async (days) =>
      (await ok(call('POST', '/api/admin/shop', { kind: 'bubble', name: `Bedava Balon ${rnd(2)}`, price: 0, days, look: { colors: ['#0f172a', '#1e3a8a'] } }, admin.session), 'balon')).item;
    const forGood = await make(0);
    const timed = await make(30);
    const sold = async (sku) => (await ok(call('GET', '/api/catalog?shop=1', null, u.session), 'katalog')).shop.items.some((x) => x.sku === sku);
    assert.equal(await waitFor(async () => (await sold(forGood.id)) && (await sold(timed.id))), true, 'satışta');

    const buy = (sku, days, ref, price = 0) => call('POST', '/api/shop/buy', { sku, price, days, ref }, u.session);
    const p = `b-${rnd(6)}`;
    const t = `b-${rnd(6)}`;
    assert.equal((await ok(buy(forGood.id, 0, p), 'süresiz al')).replay, false);
    assert.equal((await ok(buy(timed.id, 30, t), 'süreli al')).replay, false);
    const ends = (await q('SELECT ends_at FROM entitlements WHERE user_id = $1 AND sku = $2', [u.user.id, timed.id]))[0].ends_at;

    // The answers were lost: the same refs are those buys' replays.
    const againP = await ok(buy(forGood.id, 0, p), 'süresizin tekrarı');
    assert.equal(againP.replay, true);
    assert.ok(againP.economy.items.some((x) => x.sku === forGood.id));
    assert.equal((await ok(buy(timed.id, 30, t), 'sürelinin tekrarı')).replay, true);
    // A new buy of the one for good is still refused.
    await refused(buy(forGood.id, 0, `b-${rnd(6)}`), 409, /Zaten sahipsin/);

    // Priced since: the retry (it showed 0) is still its replay, not a price_changed.
    await ok(call('POST', '/api/admin/shop/update', { id: forGood.id, price: 50 }, admin.session), 'fiyat');
    assert.equal(await waitFor(async () => (await ok(call('GET', '/api/catalog?shop=1', null, u.session))).shop.items.find((x) => x.sku === forGood.id)?.price === 50), true);
    assert.equal((await ok(buy(forGood.id, 0, p), 'fiyat değiştikten sonra tekrar')).replay, true);

    const rows = await q('SELECT sku, ref, ends_at FROM entitlements WHERE user_id = $1 ORDER BY id', [u.user.id]);
    assert.deepEqual(rows.map((x) => [x.sku, x.ref]), [[forGood.id, p], [timed.id, t]], 'her alım bir kez');
    assert.equal(rows[1].ends_at.getTime(), ends.getTime(), 'süreli eşya uzamadı');
    assert.equal((await q('SELECT count(*)::int AS n FROM ledger WHERE user_id = $1', [u.user.id]))[0].n, 0, 'para kaydı yok');
  });
});
