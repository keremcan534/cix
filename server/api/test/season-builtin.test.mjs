// Sezonluk with the app's own (old) items (owners, 25 Dec 2026: "sezonluk sekmesine de bak, orada da düzenle çalışsın"):
// the page's list has their picture or colours and what was changed; an old item in a season takes a new look, phones
// that ask (shoplooks=1) get it under its season, and going back leaves whether it is on sale as it was.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { bucketEnv, png, standInBucket } from './stand-in-bucket.mjs';

const PORT = 27000 + (process.pid % 900);
standInBucket(PORT);
const h = startApi({ ...bucketEnv(PORT), SHOP_ITEMS_POLL_MS: '200' });
const { call, signUp } = h;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};

describe('Sezonluk: uygulamanın kendi ürünleri', () => {
  let admin;
  const post = (path, body) => ok(call('POST', path, body, admin.session), path);
  const view = () => ok(call('GET', '/api/admin/calendar', null, admin.session), 'takvim');
  const row = async (id) => {
    const { choices: c } = await view();
    return [...c.gifts, ...c.shop, ...c.roombg].find((x) => x.id === id);
  };
  const phone = async (id, q = '&shoplooks=1') => (await ok(call('GET', `/api/catalog?shop=1&shopfree=1${q}`))).shop.items.find((x) => x.sku === id);
  const upload = async () => {
    const body = png(256, 256);
    const up = await ok(call('POST', '/api/media/upload-url', { kind: 'shopframe', contentType: 'image/png', size: body.length }, admin.session), 'yükleme');
    assert.equal((await fetch(up.uploadUrl, { method: 'PUT', headers: up.headers, body })).status, 200);
    return up.publicUrl;
  };

  test('listede her eski ürünün uygulamadaki resmi ya da rengi var; değiştirilen yazar', async () => {
    admin = await signUp('Sezon Yöneticisi');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const { choices: c } = await view();
    const old = c.shop.filter((x) => x.builtin && x.kind !== 'sticker');
    assert.ok(old.length > 40);
    assert.deepEqual(old.filter((x) => !x.pic && !x.look).map((x) => x.id), []);
    assert.ok(old.every((x) => Array.isArray(x.changed)));
    assert.match(c.gifts.find((x) => x.id === 'g1').icon, /art\/gifts\/g1\.webp$/);
    await post('/api/admin/gifts/update', { id: 'g1', price: 11 });
    assert.deepEqual((await row('g1')).changed, ['price']);
  });

  test('sezondaki eski çerçeve ve balon baştan sona düzenlenir; telefona sezonuyla ve yeni haliyle gider', async () => {
    const ev = (await view()).events[0];
    await post('/api/admin/calendar/items/add', { id: ev.id, year: ev.year, items: [{ kind: 'shop', id: 'fr-neon' }, { kind: 'shop', id: 'bb-galaxy' }] });
    const look = { colors: ['#112233', '#445566'], text: '#FFFFFF' };
    await post('/api/admin/shop/update', { id: 'bb-galaxy', look, price: 321, soon: true });
    await post('/api/admin/shop/update', { id: 'fr-neon', art: await upload(), hole: 0.3, soon: true });
    assert.deepEqual((await row('bb-galaxy')).look, look);
    const frame = await row('fr-neon');
    assert.ok(frame.pic && !/art\/shop/.test(frame.pic), 'yeni resmi');
    assert.ok(frame.changed.includes('art') && frame.changed.includes('soon'));
    await h.setLive({ calendar_on: 1 });
    await new Promise((r) => setTimeout(r, 1500));
    const b = await phone('bb-galaxy');
    assert.deepEqual([b.look, b.price, b.season?.name], [look, 321, ev.name]);
    assert.ok((await phone('fr-neon')).art, 'çerçevenin yeni resmi');
  });

  test('Sezonluk’tan orijinaline dönünce satış durumu kalır', async () => {
    await post('/api/admin/shop/reset', { id: 'bb-galaxy', fields: ['look', 'price'] });
    const b = await row('bb-galaxy');
    assert.deepEqual([b.changed, b.soon, b.look.colors[0]], [['soon'], true, '#312E81']);
  });
});
