// Rütbe Hediyeleri (the owners' Rütbe şartnamesi §15; custom-gifts.mjs, rank-privileges.mjs checkRankGift): an admin's
// own gift on the Rütbe shelf goes only from a Rütbe of its tier and above, still for its coins; the receiver needs no
// Rütbe; a tier-5 gift is the top tier's catalog. The check runs after the ref claim, so a retry of a gift that went
// through gets its replay even after the Rütbe ended. The Rütbe page offers the shelf only once a gift is on it. Older
// apps don't know the shelf (their catalog parser leaves the gift out).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ CUSTOM_GIFTS_POLL_MS: '200' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];
async function member(name, tier, coins = 0) {
  const u = await signUp(name);
  await h.credit(u.user.id, (tier ? PRICE[tier - 1] : 0) + coins || 1);
  if (tier) await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe');
  return u;
}
const coins = async (u) => (await ok(call('GET', '/api/me', null, u.session), 'ben')).user.coins;
const send = (u, to, giftId, price, ref = rnd(8)) => call('POST', '/api/gifts/send', { to: to.user.id, giftId, count: 1, price, place: 'profile', ref }, u.session);
const catalogGift = async (id) => (await ok(call('GET', '/api/catalog?gifts=2'), 'katalog')).gifts.find((g) => g.id === id);
/** A gift of the Rütbe shelf straight in the table (the panel's form needs an uploaded icon), then read by the API. */
async function rankGift(id, minRank, price = 100) {
  await q(
    `INSERT INTO custom_gifts (id, builtin, name, emoji, price, cat, min_svip, min_rank, sort, enabled, icon_url)
     VALUES ($1, false, $2, '👑', $3, 'rank', 0, $4, 1, true, 'https://pub-test.r2.dev/media/rank.png')`,
    [id, `Rütbe Hediyesi ${id}`, price, minRank],
  );
  for (let i = 0; i < 50 && !(await catalogGift(id)); i++) await sleep(100);
  assert.ok(await catalogGift(id), 'katalogda');
}

describe('Rütbe Hediyeleri', () => {
  test('raf boşken Rütbe sayfası satmaz; hediye eklenince açılır; katalog kademesini söyler', async () => {
    const u = await signUp('Raf Bakan');
    const matrix = async () => (await ok(call('GET', '/api/ranks/privilege-matrix', null, u.session), 'matris')).privileges;
    assert.equal((await matrix()).find((p) => p.key === 'RANK_EXCLUSIVE_GIFT').soon, true);
    await rankGift('a901', 3);
    assert.equal((await matrix()).find((p) => p.key === 'RANK_EXCLUSIVE_GIFT').soon, false);
    assert.equal((await matrix()).find((p) => p.key === 'RANK_EXCLUSIVE_GIFT_CATALOG').soon, true, 'Dük kataloğu ayrı');
    const g = await catalogGift('a901');
    assert.deepEqual([g.cat, g.minRank, g.price], ['rank', 3, 100]);
  });

  test('yalnız kademesi yeten gönderir, jetonla; alıcıya rütbe şartı yok; reddedilende jeton gitmez', async () => {
    await rankGift('a902', 3, 250);
    const to = await signUp('Rütbesiz Alıcı');
    const low = await member('Vikont Gönderen', 2, 1000);
    const none = await member('Rütbesiz Gönderen', 0, 1000);
    const kont = await member('Kont Gönderen', 3, 1000);
    for (const [who, label] of [[low, 'alt kademe'], [none, 'rütbesiz']]) {
      const before = await coins(who);
      const [st, j] = await send(who, to, 'a902', 250);
      assert.deepEqual([st, j.code], [403, 'rank_required'], label);
      assert.match(j.error, /Kont ve üzeri/);
      assert.equal(await coins(who), before, `${label}: jeton gitmedi`);
    }
    const before = await coins(kont);
    await ok(send(kont, to, 'a902', 250), 'Kont gönderir');
    assert.equal(await coins(kont), before - 250, 'rütbe hediyeyi ücretsiz yapmaz');
  });

  test('rütbe bitse de gerçekleşmiş hediyenin tekrarı ikinci kez ücret almaz', async () => {
    await rankGift('a903', 2, 300);
    const to = await signUp('Tekrar Alıcı');
    const u = await member('Biten Vikont', 2, 1000);
    const ref = rnd(8);
    await ok(send(u, to, 'a903', 300, ref), 'ilk gönderim');
    const after = await coins(u);
    const admin = await h.account(`Hediye Yöneticisi ${rnd(3)}`, 'admin');
    const e = (await q("SELECT id FROM entitlements WHERE user_id = $1 AND kind = 'noble'", [u.user.id])).rows[0];
    await ok(call('POST', '/api/admin/economy/revoke', { id: Number(e.id), reason: 'Deneme' }, admin.session), 'rütbeyi geri al');
    const [st, j] = await send(u, to, 'a903', 300, ref);
    assert.equal(st, 200, `tekrar: ${j.error}`);
    assert.equal(await coins(u), after, 'ikinci kez ücret yok');
    assert.equal((await send(u, to, 'a903', 300))[1].code, 'rank_required', 'yeni gönderim reddedilir');
  });

  test('5. kademe hediyesi Dük kataloğudur', async () => {
    await rankGift('a904', 5, 500);
    const to = await signUp('Dük Alıcı');
    const markiz = await member('Markiz Gönderen', 4, 1000);
    const duk = await member('Dük Gönderen', 5, 1000);
    assert.equal((await send(markiz, to, 'a904', 500))[1].code, 'rank_required');
    await ok(send(duk, to, 'a904', 500), 'Dük gönderir');
  });

  test('panel: rütbe rafı yalnız yöneticinin kendi hediyesinde, kademesiyle; taşınınca sınır kalkar', async () => {
    const admin = await h.account(`Raf Yöneticisi ${rnd(3)}`, 'admin');
    const tiers = (await ok(call('GET', '/api/admin/gifts', null, admin.session), 'hediyeler')).rankTiers;
    assert.deepEqual(tiers.map((t) => t.name), ['Şövalye', 'Vikont', 'Kont', 'Markiz', 'Dük']);
    for (const minRank of [undefined, 0, 9]) {
      const [st, j] = await call('POST', '/api/admin/gifts', { name: `Kademesiz ${rnd(2)}`, price: 10, cat: 'rank', minRank, icon: 'x' }, admin.session);
      assert.equal(st, 400, String(minRank));
      assert.match(j.error, /en düşük rütbe 1–5/);
    }
    assert.match((await call('POST', '/api/admin/gifts/update', { id: 'g6', cat: 'rank' }, admin.session))[1].error, /Rütbe kategorisine konmaz/);
    await rankGift('a905', 4);
    const moved = (await ok(call('POST', '/api/admin/gifts/update', { id: 'a905', minRank: 2 }, admin.session), 'kademe')).gift;
    assert.equal(moved.minRank, 2);
    const hot = (await ok(call('POST', '/api/admin/gifts/update', { id: 'a905', cat: 'hot' }, admin.session), 'Popüler')).gift;
    assert.deepEqual([hot.cat, hot.minRank], ['hot', 0]);
    await assert.rejects(q("UPDATE custom_gifts SET min_rank = 3 WHERE id = 'a905'"), /custom_gifts_rank_only_there/);
  });
});
