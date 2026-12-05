// Deleting an admin's item while people buy it (shop-items.mjs POST /api/admin/shop/delete, emoji.mjs packs/delete):
// a purchase holds the item's row once the buyer's account is locked (economy.mjs buyInTx, room-seat-color.mjs) and the
// delete locks that row before it looks for owners, so every purchase is either refunded with the others or refused
// with nothing taken; nobody keeps coins spent on an item that is gone, and one staff take back meanwhile is left to
// them (economy.mjs refundOwners). A connection of this test holds one owner's
// account to stop a delete half way, while it holds the item, or a buyer's coins to stop a purchase after its checks;
// the shop's and the packs' copies in memory are read rarely here, as another process's lags behind a delete for a
// moment.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ SHOP_ITEMS_POLL_MS: '600000', EMOJI_POLL_MS: '600000' });
const { call } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const coins = async (u) => Number((await q('SELECT coins FROM users WHERE id = $1', [u.user.id]))[0].coins);
const live = async (sku) => Number((await q('SELECT count(*) AS n FROM entitlements WHERE sku = $1 AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now())', [sku]))[0].n);
const liveSeats = async (color) => Number((await q('SELECT count(*) AS n FROM room_seat_colors WHERE color = $1 AND (ends_at IS NULL OR ends_at > now())', [color]))[0].n);
const person = async (name, amount = 1000) => {
  const u = await h.account(name);
  await h.credit(u.user.id, amount);
  return u;
};

/** Until a statement of the API matching `re` waits for a lock (the delete at an owner's account). */
async function waitingOn(re) {
  for (let i = 0; i < 250; i++) {
    const r = await q("SELECT query FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
    if (r.some((x) => re.test(x.query))) return true;
    await sleep(20);
  }
  return false;
}
/**
 * Runs `during` while this test holds `who`'s account, with the delete `del` (a request) already waiting at it; then
 * lets go. Returns the delete's answer and what `during` started (requests, answered once the delete is through).
 */
async function midDelete(who, del, during) {
  const c = await h.sql.connect();
  let started = [];
  let answer;
  try {
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [who.user.id]);
    answer = del();
    assert.ok(await waitingOn(/FROM users WHERE id = ANY/), 'silme sahiplerin hesabında bekliyor');
    started = during();
    // What answers at once (a refusal) does so now; what waits for an account the delete holds waits.
    await sleep(300);
  } finally {
    await c.query('COMMIT');
    c.release();
  }
  return { del: await answer, late: await Promise.all(started) };
}

describe('Eşya silinirken satın alma', () => {
  test('mağaza eşyası: silme sürerken alınamaz, silinmeden önce alınan iade edilir, silinenin parasını ödeyen kalmaz', async () => {
    const admin = await h.account('Mağaza Yöneticisi', 'admin');
    const s = await person('Bekleten');
    const a = await person('Eski Sahip');
    const n = await person('Yeni Alıcı');
    const item = (await ok(call('POST', '/api/admin/shop', { kind: 'bubble', name: `Yarış Balonu ${rnd(2)}`, price: 300, days: 30, look: { colors: ['#0f172a', '#1e3a8a'] } }, admin.session), 'balon')).item;
    const buy = (u) => call('POST', '/api/shop/buy', { sku: item.id, price: 300, days: 30, ref: rnd(6) }, u.session);
    await ok(buy(s), 'bekleten alır');
    await ok(buy(a), 'sahip alır');

    // While the delete holds the item and waits for an owner's account: someone new buys it, an owner buys more days.
    const { del, late } = await midDelete(s, () => call('POST', '/api/admin/shop/delete', { id: item.id }, admin.session), () => [buy(n), buy(a)]);
    assert.equal(del[0], 200, del[1].error);
    assert.deepEqual([del[1].refunded.people, del[1].refunded.rooms], [2, 0]);
    for (const [st, j] of late) {
      assert.equal(st, 409, `silinirken alım reddedilir: ${st} ${j.error}`);
      assert.match(j.error, /güncelleniyor|artık satışta değil/);
    }
    assert.equal(await live(item.id), 0, 'silinen eşya kimsede kalmaz');
    assert.equal(await coins(n), 1000, 'yeni alıcıdan jeton düşmez');
    const back = (await q("SELECT user_id, amount FROM ledger WHERE currency = 'coin' AND ref LIKE 'itemdel:%' AND user_id = ANY($1::uuid[])", [[s.user.id, a.user.id]])).map((x) => Number(x.amount));
    assert.equal(back.length, 2, 'iki sahip iade alır');
    assert.equal(await coins(a), 700 + Number((await q("SELECT amount FROM ledger WHERE currency = 'coin' AND ref LIKE 'itemdel:%' AND user_id = $1", [a.user.id]))[0].amount), 'sahibin ikinci alımı da tutmaz');
  });

  test('silme başladığında süren alım beklenir, o da iade edilir', async () => {
    const admin = await h.account('Süren Alım Yöneticisi', 'admin');
    const u = await person('Ödeme Anındaki');
    const item = (await ok(call('POST', '/api/admin/shop', { kind: 'bubble', name: `Süren Balon ${rnd(2)}`, price: 300, days: 0, look: { colors: ['#312e81', '#4338ca'] } }, admin.session), 'balon')).item;
    // The buyer's coins held here: the purchase has passed its checks (and holds the item) and waits to take them.
    const c = await h.sql.connect();
    let buying;
    let del;
    let waited = false;
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM coin_lots WHERE user_id = $1 FOR UPDATE', [u.user.id]);
      buying = call('POST', '/api/shop/buy', { sku: item.id, price: 300, days: 0, ref: rnd(6) }, u.session);
      assert.ok(await waitingOn(/FROM coin_lots WHERE user_id/), 'alım jetonu almayı bekliyor');
      del = call('POST', '/api/admin/shop/delete', { id: item.id }, admin.session);
      waited = await waitingOn(/FROM shop_items WHERE id/);
    } finally {
      await c.query('COMMIT');
      c.release();
    }
    await ok(buying, 'süren alım tamamlanır');
    const d = await ok(del, 'silme');
    assert.deepEqual([d.refunded.people, d.refunded.coins], [1, 300], 'süren alım da iade edilir');
    assert.equal(await live(item.id), 0, 'silinen eşya kimsede kalmaz');
    assert.equal(await coins(u), 1000, 'ödediği geri döner');
    assert.ok(waited, 'silme süren alımı bekledi');
  });

  test('silme sürerken yönetimin geri aldığı eşya silmeyi bozmaz, ona iade yapılmaz', async () => {
    const admin = await h.account('Geri Alan Yönetici', 'admin');
    // The delete locks the owners in id order: held at the first one, it hasn't reached the second.
    const [first, second] = (await Promise.all([person('İlk Sahip'), person('İkinci Sahip')])).sort((x, y) => (x.user.id < y.user.id ? -1 : 1));
    const item = (await ok(call('POST', '/api/admin/shop', { kind: 'bubble', name: `Geri Balon ${rnd(2)}`, price: 300, days: 0, look: { colors: ['#3f1d38', '#7c2d12'] } }, admin.session), 'balon')).item;
    for (const u of [first, second]) await ok(call('POST', '/api/shop/buy', { sku: item.id, price: 300, days: 0, ref: rnd(6) }, u.session), 'alır');
    const [e] = await q('SELECT id FROM entitlements WHERE user_id = $1 AND sku = $2', [second.user.id, item.id]);

    const revoke = () => [call('POST', '/api/admin/economy/revoke', { id: Number(e.id), reason: 'Yanlış verildi' }, admin.session)];
    const { del, late } = await midDelete(first, () => call('POST', '/api/admin/shop/delete', { id: item.id }, admin.session), revoke);
    assert.equal(late[0][0], 200, `geri alma: ${late[0][1].error}`);
    assert.equal(del[0], 200, del[1].error);
    assert.deepEqual([del[1].refunded.people, del[1].refunded.coins], [1, 300], 'yalnız elinde kalan iade edilir');
    assert.equal((await q('SELECT revoked_why FROM entitlements WHERE id = $1', [e.id]))[0].revoked_why, 'destek', 'yönetimin geri alması yerinde');
    assert.equal(await coins(second), 700, 'geri alınana iade yok');
    assert.equal(await coins(first), 1000, 'elinde olan iadesini alır');
  });

  test('koltuk rengi: silme sürerken başka oda alamaz; ödeyip rengi kaybeden olmaz', async () => {
    const admin = await h.account('Renk Yöneticisi', 'admin');
    const r1 = await person('Birinci Oda Sahibi');
    const r2 = await person('İkinci Oda Sahibi');
    const roomOf = async (u) => (await ok(call('POST', '/api/rooms', { title: `Renk ${rnd(2)}` }, u.session), 'oda')).room.id;
    const room1 = await roomOf(r1);
    const room2 = await roomOf(r2);
    const color = (await ok(call('POST', '/api/admin/shop', { kind: 'seat', name: `Yarış Rengi ${rnd(2)}`, price: 500, days: 0, look: { color: '#3A5F8C' } }, admin.session), 'renk')).item;
    const buy = (u, room) => call('POST', '/api/rooms/seat-color', { room, color: color.id, price: 500, days: 0, ref: rnd(6) }, u.session);
    await ok(buy(r1, room1), 'birinci oda alır');

    const { del, late } = await midDelete(r1, () => call('POST', '/api/admin/shop/delete', { id: color.id }, admin.session), () => [buy(r2, room2)]);
    assert.equal(del[0], 200, del[1].error);
    assert.deepEqual([del[1].refunded.people, del[1].refunded.coins, del[1].refunded.rooms], [1, 500, 1]);
    const [[st, j]] = late;
    assert.equal(st, 409, `silinirken alım reddedilir: ${st} ${j.error}`);
    assert.equal(await coins(r2), 1000, 'ikinci odadan jeton düşmez');
    assert.equal(await coins(r1), 1000, 'birinci oda iadesini alır');
    assert.equal(await liveSeats(color.id), 0, 'silinen renk hiçbir odada kalmaz');
  });

  test('başka bir sürecin sildiği eşya, renk ve paket: bellekteki liste eski olsa da satılmaz', async () => {
    const admin = await h.account('Paket Yöneticisi', 'admin');
    const u = await person('Geç Kalan', 2000);
    const room = (await ok(call('POST', '/api/rooms', { title: `Eski ${rnd(2)}` }, u.session), 'oda')).room.id;
    const item = (await ok(call('POST', '/api/admin/shop', { kind: 'bubble', name: `Eski Balon ${rnd(2)}`, price: 200, days: 0, look: { colors: ['#14532d', '#166534'] } }, admin.session), 'balon')).item;
    const color = (await ok(call('POST', '/api/admin/shop', { kind: 'seat', name: `Eski Renk ${rnd(2)}`, price: 300, days: 0, look: { color: '#7A4E2D' } }, admin.session), 'renk')).item;
    const pack = (await ok(call('POST', '/api/admin/emoji/packs', { name: `Eski Paket ${rnd(2)}`, price: 120 }, admin.session), 'paket')).pack;
    // Deleted by another process (nobody had them): this one's copy still lists them for a while.
    await q('UPDATE shop_items SET deleted_at = now() WHERE id = ANY($1::text[])', [[item.id, color.id]]);
    await q('UPDATE emoji_packs SET deleted_at = now(), enabled = false WHERE id = $1', [pack.id]);
    const c = await ok(call('GET', '/api/catalog?shop=1&emoji=1'), 'katalog');
    assert.ok(c.shop.items.some((x) => x.sku === item.id) && c.shop.items.some((x) => x.sku === color.id), 'bellekteki liste eski');
    assert.ok(c.emoji.packs.some((p) => p.id === pack.id), 'bellekteki paketler eski');

    const [st1, j1] = await call('POST', '/api/shop/buy', { sku: item.id, price: 200, days: 0, ref: rnd(6) }, u.session);
    assert.equal(st1, 409, `silinmiş eşya: ${st1} ${j1.error}`);
    assert.match(j1.error, /artık satışta değil/);
    const [st2, j2] = await call('POST', '/api/rooms/seat-color', { room, color: color.id, price: 300, days: 0, ref: rnd(6) }, u.session);
    assert.equal(st2, 400, `silinmiş renk: ${st2} ${j2.error}`);
    assert.match(j2.error, /artık satılmıyor/);
    const [st3, j3] = await call('POST', '/api/shop/buy', { sku: `pack-${pack.id}`, price: 120, ref: rnd(6) }, u.session);
    assert.equal(st3, 409, `silinmiş paket: ${st3} ${j3.error}`);
    assert.equal(await coins(u), 2000, 'jeton düşmez');
    assert.deepEqual([await live(item.id), await live(`pack-${pack.id}`), await liveSeats(color.id)], [0, 0, 0]);
  });
});
