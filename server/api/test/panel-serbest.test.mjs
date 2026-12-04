// Panelde sınır yok (owners, 4 Dec 2026: "satışta veya satışta değil ücretli veya ücretsiz her şeyi yapabilmeliyiz"):
// a gift priced 0 is sent free a few a day and moves no money; an item people own can be deleted, each owner given back
// its unused part; a level reward is changed in place; a family piece and an emoji pack's Sahne setting are changeable.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { BOND_GIFTS, GIFTS, GIFTS_PAUSED, GIFTS_SOON } from '../catalog.mjs';
import { GUARD_CARD } from '../guard-rules.mjs';
import { startApi } from './harness.mjs';

const h = startApi({ SHOP_ITEMS_POLL_MS: '200' });
const { call } = h;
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
const rnd = () => Math.random().toString(36).slice(2, 12);
const coins = async (who) => (await ok(call('GET', '/api/me', null, who.session), 'ben')).user.coins;
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
};
const plain = [...GIFTS.values()].find((g) => !BOND_GIFTS.has(g.id) && g.id !== GUARD_CARD && !GIFTS_SOON?.has?.(g.id) && !GIFTS_PAUSED?.has?.(g.id) && !g.minSvip && g.cat === 'hot');

describe('panelde sınır yok', () => {
  test('ücretsiz hediye: fiyat 0, para hareket etmez, günde sınırlı, eski uygulama görmez', async () => {
    const admin = await h.account('Hediye Yöneticisi', 'admin');
    const a = await h.account('Cömert');
    const b = await h.account('Alıcı');
    await refused(call('POST', '/api/admin/gifts/update', { id: 'bag-kanka', price: 0 }, admin.session), 400, /ücretsiz olamaz/);
    await ok(call('POST', '/api/admin/gifts/update', { id: plain.id, price: 0 }, admin.session), 'fiyat 0');
    await h.setLive({ free_gift_daily: 2 });

    const listed = async (q) => (await ok(call('GET', `/api/catalog?gifts=2${q}`, null, a.session), 'katalog')).gifts.find((g) => g.id === plain.id);
    assert.equal(await waitFor(async () => (await listed('&free=1'))?.price === 0), true, 'yeni uygulama ücretsiz görür');
    assert.equal(await listed(''), undefined, 'eski uygulama görmez');

    assert.equal(await coins(a), 0);
    const send = (ref = rnd()) => call('POST', '/api/gifts/send', { to: b.user.id, giftId: plain.id, count: 1, price: 0, place: 'profile', ref }, a.session);
    const first = await ok(send(), 'ilk');
    assert.equal(first.total, 0);
    await ok(send(), 'ikinci');
    await refused(send(), 429, /en çok 2 ücretsiz/);
    // An older app (no price) is asked to update; a phone showing the old price hears it is free now.
    await refused(call('POST', '/api/gifts/send', { to: b.user.id, giftId: plain.id, count: 1, place: 'profile', ref: rnd() }, a.session), 409);
    const moved = await refused(call('POST', '/api/gifts/send', { to: b.user.id, giftId: plain.id, count: 1, price: plain.price, place: 'profile', ref: rnd() }, a.session), 409, /ücretsiz/);
    assert.equal(moved.price, 0);

    const legs = await h.sql.query("SELECT count(*)::int AS n FROM ledger l JOIN gift_events g ON l.ref IN (g.ref, g.ref || '-in') WHERE g.gift_id = $1", [plain.id]);
    assert.equal(legs.rows[0].n, 0, 'ücretsiz hediyenin para kaydı yok');
    assert.equal(await coins(a), 0);
    await ok(call('POST', '/api/admin/gifts/reset', { id: plain.id, fields: ['price'] }, admin.session), 'geri');
  });

  test('sahibi olan eşya silinir: kalan kısmı jeton olarak iade, bildirim', async () => {
    const admin = await h.account('Mağaza Yöneticisi', 'admin');
    const u = await h.account('Alan');
    await h.credit(u.user.id, 1_000);
    const item = (await ok(call('POST', '/api/admin/shop', { kind: 'bubble', name: `İade Balonu ${rnd().slice(0, 4)}`, price: 300, days: 30, look: { colors: ['#0f172a', '#1e3a8a'] } }, admin.session), 'balon')).item;
    await waitFor(async () => (await ok(call('GET', '/api/catalog?shop=1', null, u.session))).shop.items.some((x) => x.sku === item.id));
    await ok(call('POST', '/api/shop/buy', { sku: item.id, price: 300, days: 30, ref: `b-${rnd()}` }, u.session), 'al');
    assert.equal(await coins(u), 700);

    const del = await ok(call('POST', '/api/admin/shop/delete', { id: item.id }, admin.session), 'sil');
    assert.equal(del.refunded.people, 1);
    assert.ok(del.refunded.coins >= 299 && del.refunded.coins <= 300, `iade ${del.refunded.coins}`);
    assert.equal(await coins(u), 700 + del.refunded.coins);
    const mine = await h.sql.query("SELECT revoked_why FROM entitlements WHERE user_id = $1 AND sku = $2", [u.user.id, item.id]);
    assert.deepEqual(mine.rows, [{ revoked_why: 'iade' }]);
    const note = await waitFor(async () => (await h.sql.query("SELECT body FROM team_notices WHERE target = $1 AND ref = $2", [u.user.id, `itemdel:${item.id}`])).rows[0]);
    assert.match(note.body, /iade edildi/);
    // Twice: nothing more.
    await refused(call('POST', '/api/admin/shop/delete', { id: item.id }, admin.session), 404);
    assert.equal(await coins(u), 700 + del.refunded.coins);
  });

  test('seviye ödülü yerinde değişir; Sahne ayarı sonradan değişir; aile parçası silinir', async () => {
    const admin = await h.account('Ödül Yöneticisi', 'admin');
    const rule = (await ok(call('POST', '/api/admin/level-rewards', { system: 'wealth', level: 2, sku: 'bb-candy' }, admin.session), 'ödül')).rule;
    const upd = (await ok(call('POST', '/api/admin/level-rewards/update', { id: rule.id, days: 3, level: 3 }, admin.session), 'değiştir')).rule;
    assert.deepEqual([upd.id, upd.level, upd.days], [rule.id, 3, 3]);
    await refused(call('POST', '/api/admin/level-rewards/update', { id: rule.id, days: 3 }, admin.session), 400, /Değişiklik yok/);

    const pack = (await ok(call('POST', '/api/admin/emoji/packs', { name: `Sahne ${rnd().slice(0, 4)}`, price: 0, minVip: 0 }, admin.session), 'paket')).pack;
    await ok(call('POST', '/api/admin/emoji/packs/update', { id: pack.id, stage: true }, admin.session), 'Sahne aç');
    await ok(call('POST', '/api/admin/emoji/packs/update', { id: pack.id, stage: false }, admin.session), 'Sahne kapa');

    const items = (await ok(call('GET', '/api/admin/families/items', null, admin.session), 'parçalar')).items;
    const piece = items[0];
    const del = await ok(call('POST', '/api/admin/families/items/delete', { item: piece.id }, admin.session), 'parça sil');
    assert.equal(del.deleted, true);
    const after = (await ok(call('GET', '/api/admin/families/items', null, admin.session), 'parçalar')).items;
    assert.equal(after.some((x) => x.id === piece.id), false);
    await refused(call('POST', '/api/admin/families/items/delete', { item: piece.id }, admin.session), 404);
  });
});
