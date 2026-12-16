// Rütbe Hediyeleri, the team's ten (rank-gift-seed.mjs): added once at start as an admin's gifts, off the shelves with
// the proposed prices, their pictures served by this server; staff put one on the shelf and price it in the panel, then
// it goes from its tier and above for its coins (a rank never makes it free), and the Rütbe page stops saying "Yakında".
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ CUSTOM_GIFTS_POLL_MS: '200', RANK_GIFTS: '1' });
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

describe('Rütbe Hediyeleri: ekibin 10 hediyesi', () => {
  test('bir kez eklenir, her biri denetim kaydıyla', async () => {
    let seed;
    for (let i = 0; i < 50 && !(seed = (await q("SELECT items FROM shop_seeds WHERE key = 'rank-gifts:1'")).rows[0]); i++) await sleep(100);
    assert.equal(seed.items.length, 10);
    const audits = (await q("SELECT detail FROM audit_events WHERE action = 'gift.create' AND actor IS NULL")).rows;
    assert.deepEqual(audits.map((a) => a.detail.gift).sort(), [...seed.items].sort());
  });

  test('ekibin 10 hediyesi: kapalı gelir, önerilen fiyatla; yönetim açınca rafa çıkar, jetonla gider', async () => {
    const seeded = (await q("SELECT id, name, price, min_rank, enabled, icon_url FROM custom_gifts WHERE icon_url LIKE '/api/fx/art/rank-gifts/%' ORDER BY sort")).rows;
    assert.deepEqual(
      seeded.map((g) => [g.name, g.price, g.min_rank]),
      [['Altın Gül', 99, 1], ['Şövalye Kalkanı', 499, 1], ['Gümüş Kılıç', 999, 2], ['Vikont Mührü', 1999, 2], ['Yıldız Asası', 4999, 3], ['Saray Feneri', 9999, 3], ['Markiz Yelpazesi', 19999, 4], ['Kristal Kale', 49999, 4], ['Dük Tacı', 99999, 5], ['Similar Hanedanı', 299999, 5]],
    );
    assert.ok(seeded.every((g) => g.enabled === false), 'hepsi kapalı');
    for (const g of seeded) {
      const buf = fs.readFileSync(path.join(import.meta.dirname, '..', 'art', 'rank-gifts', path.basename(g.icon_url)));
      assert.equal(buf.toString('latin1', 8, 12), 'WEBP', g.name);
      assert.equal((await fetch(`${h.base}${g.icon_url}`, { method: 'HEAD' })).status, 200, g.name);
    }
    const all = (await ok(call('GET', '/api/catalog?gifts=2'), 'katalog')).gifts;
    assert.ok(!seeded.some((g) => all.some((x) => x.id === g.id)), 'kapalıyken katalogda yok');
    const to = await signUp('Açılış Alıcısı');
    const sender = await member('Açılış Şövalyesi', 1, 1000);
    const rose = seeded[0];
    assert.equal((await send(sender, to, rose.id, 99))[0], 400, 'kapalıyken gönderilemez');

    const matrix = async () => (await ok(call('GET', '/api/ranks/privilege-matrix', null, to.session), 'matris')).privileges;
    const soon = async (key) => (await matrix()).find((p) => p.key === key).soon;
    assert.equal(await soon('RANK_EXCLUSIVE_GIFT'), true, 'raf boşken (hepsi kapalı) Yakında');

    const admin = await h.account(`Açan Yönetici ${rnd(3)}`, 'admin');
    const listed = (await ok(call('GET', '/api/admin/gifts', null, admin.session), 'panel')).gifts.find((g) => g.id === rose.id);
    assert.deepEqual([listed.cat, listed.minRank, listed.enabled, listed.icon], ['rank', 1, false, rose.icon_url]);
    await ok(call('POST', '/api/admin/gifts/update', { id: rose.id, enabled: true, price: 120 }, admin.session), 'aç ve fiyatla');
    for (let i = 0; i < 50 && !(await catalogGift(rose.id)); i++) await sleep(100);
    const g = await catalogGift(rose.id);
    assert.deepEqual([g.cat, g.minRank, g.price, g.custom], ['rank', 1, 120, true]);
    assert.ok(g.icon.endsWith(rose.icon_url), g.icon);
    const before = await coins(sender);
    assert.equal((await send(sender, to, rose.id, 99))[1].code, 'price_changed', 'gösterilen eski fiyat');
    await ok(send(sender, to, rose.id, 120), 'yeni fiyatla');
    assert.equal(await coins(sender), before - 120, 'rütbe ücretsiz yapmaz');
    assert.equal(await soon('RANK_EXCLUSIVE_GIFT'), false, 'ilki rafa çıkınca açılır');
    assert.equal(await soon('RANK_EXCLUSIVE_GIFT_CATALOG'), true, 'Dük kataloğu Dük hediyesi açılınca');
    const none = await member('Açılış Rütbesizi', 0, 1000);
    assert.equal((await send(none, to, rose.id, 120))[1].code, 'rank_required');
  });
});
