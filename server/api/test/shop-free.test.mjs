// A free item in Yönetim › Mağaza (price 0, owners 4 Dec 2026: "ücretli veya ücretsiz her şeyi yapabilmeliyiz"). Every
// app before 5 Dec 2026 reads a 0 in the shop's list as malformed (app/src/lib/shop-live-core.ts: an item, a duration
// or a seat color priced 0, the default seat color aside) and drops it, and with it the item on whoever has it. The
// catalog sends a 0 only to a phone that shows it as free (shopfree=1); an older one gets a free item or seat color as
// 1 coin and off the shelf (drawn, not sold) and no free duration. The newer app takes a free one at 0: nothing moves.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const listed = async (q, sku) => (await ok(call('GET', `/api/catalog?shop=1${q}`), 'katalog')).shop.items.find((x) => x.sku === sku);

describe('Mağazada ücretsiz eşya', () => {
  test('yeni uygulamaya 0 gider; eski uygulamaya 1 jeton ve satış dışı (sahibinde çizilir), ücretsiz süre paketi gitmez', async () => {
    const admin = await h.account('Ücretsiz Yönetici', 'admin');
    const shop = (body, what) => ok(call('POST', '/api/admin/shop', body, admin.session), what);
    const bubble = (await shop({ kind: 'bubble', name: `Bedava Balon ${rnd(2)}`, price: 0, days: 30, look: { colors: ['#0f172a', '#1e3a8a'] } }, 'balon')).item;
    const seat = (await shop({ kind: 'seat', name: `Bedava Renk ${rnd(2)}`, price: 0, days: 0, look: { color: '#3A5F8C' } }, 'renk')).item;
    const week = (await shop({ kind: 'bubble', name: `Haftası Bedava ${rnd(2)}`, price: 500, days: 30, plans: [{ days: 7, price: 0 }, { days: 15, price: 300 }], look: { colors: ['#14532d', '#166534'] } }, 'paketli')).item;

    // An older app (no shopfree): what its parser keeps.
    const oldBubble = await listed('', bubble.id);
    assert.deepEqual([oldBubble.price, oldBubble.off, oldBubble.days, oldBubble.look.colors], [1, true, 30, ['#0F172A', '#1E3A8A']], 'balon çizilir, satılmaz');
    const oldSeat = await listed('', seat.id);
    assert.deepEqual([oldSeat.price, oldSeat.off, oldSeat.default, oldSeat.look.color], [1, true, undefined, '#3A5F8C'], 'renk çizilir, satılmaz');
    const oldWeek = await listed('', week.id);
    assert.deepEqual([oldWeek.price, oldWeek.off, oldWeek.plans], [500, undefined, [{ days: 15, price: 300 }]], 'ücretsiz süre paketi gitmez');
    const standart = await listed('', 'standart');
    assert.deepEqual([standart.price, standart.default, standart.off], [0, true, undefined], 'varsayılan renk her zamanki gibi');

    // A newer app: as it is.
    const newBubble = await listed('&shopfree=1', bubble.id);
    assert.deepEqual([newBubble.price, newBubble.off], [0, undefined]);
    const newSeat = await listed('&shopfree=1', seat.id);
    assert.deepEqual([newSeat.price, newSeat.off], [0, undefined]);
    assert.deepEqual((await listed('&shopfree=1', week.id)).plans, [{ days: 7, price: 0 }, { days: 15, price: 300 }]);
  });

  test('yeni uygulama ücretsizi 0 jetonla alır: para hareket etmez, eşya ve renk gelir', async () => {
    const admin = await h.account('Ücretsiz Satıcı', 'admin');
    const u = await h.account('Bedavacı');
    const shop = (body, what) => ok(call('POST', '/api/admin/shop', body, admin.session), what);
    const bubble = (await shop({ kind: 'bubble', name: `Hediye Balon ${rnd(2)}`, price: 0, days: 30, look: { colors: ['#312e81', '#4338ca'] } }, 'balon')).item;
    const week = (await shop({ kind: 'bubble', name: `Deneme Balon ${rnd(2)}`, price: 500, days: 30, plans: [{ days: 7, price: 0 }], look: { colors: ['#7c2d12', '#9a3412'] } }, 'paketli')).item;
    const seat = (await shop({ kind: 'seat', name: `Hediye Renk ${rnd(2)}`, price: 0, days: 0, look: { color: '#2D7A4E' } }, 'renk')).item;
    const room = (await ok(call('POST', '/api/rooms', { title: `Bedava ${rnd(2)}` }, u.session), 'oda')).room.id;

    const refs = [rnd(6), rnd(6), rnd(6)];
    await ok(call('POST', '/api/shop/buy', { sku: bubble.id, price: 0, days: 30, ref: refs[0] }, u.session), 'ücretsiz balon');
    await ok(call('POST', '/api/shop/buy', { sku: week.id, price: 0, days: 7, ref: refs[1] }, u.session), 'ücretsiz hafta');
    const r = await ok(call('POST', '/api/rooms/seat-color', { room, color: seat.id, price: 0, days: 0, ref: refs[2] }, u.session), 'ücretsiz renk');
    assert.deepEqual([r.price, r.owned.includes(seat.id), r.color], [0, true, seat.id]);

    const coins = Number((await h.sql.query('SELECT coins FROM users WHERE id = $1', [u.user.id])).rows[0].coins);
    assert.equal(coins, 0, 'jeton düşmez');
    const moved = await h.sql.query("SELECT count(*)::int AS n FROM ledger WHERE user_id = $1 AND ref = ANY($2::text[])", [u.user.id, refs]);
    assert.equal(moved.rows[0].n, 0, 'para kaydı yok');
    const got = await h.sql.query('SELECT sku FROM entitlements WHERE user_id = $1 AND revoked_at IS NULL', [u.user.id]);
    assert.deepEqual(got.rows.map((x) => x.sku).sort(), [bubble.id, week.id].sort(), 'iki balon da geldi');
  });
});
