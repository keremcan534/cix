// Yönetim › Hediyeler › Kategoriler (custom-gifts.mjs, 330; owners, 25 Dec 2026): the team makes categories in the gift
// sheet, says whether the app shows each, orders and renames them, takes one away, and moves gifts between them, one or
// many. A phone that asks (giftcats=1) gets the categories; an older one keeps each gift on its own shelf.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { bucketEnv, png, standInBucket } from './stand-in-bucket.mjs';

const PORT = 27000 + (process.pid % 900);
standInBucket(PORT);
const h = startApi({ ...bucketEnv(PORT), CUSTOM_GIFTS_POLL_MS: '200' });
const { call } = h;
let admin;
let user;
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j.error}`);
  if (re) assert.match(j.error, re);
};
const post = (path, body, who = admin) => call('POST', `/api/admin/gifts${path}`, body, who.session);
const panel = () => ok(call('GET', '/api/admin/gifts?builtin=1', null, admin.session));
const catalog = (q = '?gifts=2&family=1&giftcats=1') => ok(call('GET', `/api/catalog${q}`));
const has = (c, id) => c.gifts.some((g) => g.id === id);
const giftIn = (c, id) => c.gifts.find((g) => g.id === id);
async function addGift(name, more = {}) {
  const body = png(256, 256);
  const up = await ok(call('POST', '/api/media/upload-url', { kind: 'gifticon', contentType: 'image/png', size: body.length }, admin.session));
  assert.equal((await fetch(up.uploadUrl, { method: 'PUT', headers: up.headers, body })).status, 200);
  return (await ok(post('', { name, emoji: '🎁', price: 50, icon: up.publicUrl, enabled: true, ...(more.category ? {} : { cat: 'hot' }), ...more }))).gift;
}
const newCategory = async (name, more = {}) => ok(post('/categories', { name, ...more }));

describe('Hediye kategorileri', () => {
  before(async () => {
    admin = await h.account('Kategori Yöneticisi', 'admin');
    user = await h.account('Kategori Üyesi');
  });

  test('yalnız yönetici; ilk hali uygulamanın altı kategorisi', async () => {
    for (const [path, body] of [['/categories', { name: 'Kış' }], ['/categories/update', { id: 'hot', name: 'X' }], ['/categories/order', { ids: [] }], ['/categories/delete', { id: 'k1' }], ['/move', { ids: ['g1'], category: 'couple' }]])
      assert.equal((await post(path, body, user))[0], 403, path);
    const p = await panel();
    assert.deepEqual(p.categories.map((c) => [c.id, c.name, c.visible]), [
      ['hot', 'Popüler', true],
      ['couple', 'Çift', true],
      ['family', 'Aile ve Dost', true],
      ['gameplay', 'Muzip', true],
      ['privilege', 'VIP', true],
      ['rank', 'Rütbe', true],
    ]);
    assert.equal(p.categories.reduce((n, c) => n + c.gifts, 0), p.gifts.filter((g) => !g.season).length);
    assert.equal((await catalog('?gifts=2')).giftCategories, undefined, 'istemeyen telefona gitmez');
  });

  test('yeni kategori VIP ve Rütbe’den önce durur; aynı ad, sekme adı ve kısa ad reddedilir', async () => {
    const r = await newCategory('Kış  Masalı');
    assert.match(r.id, /^k\d+$/);
    assert.deepEqual(r.categories.map((c) => c.id), ['hot', 'couple', 'family', 'gameplay', r.id, 'privilege', 'rank']);
    assert.equal(r.categories[4].name, 'Kış Masalı');
    assert.equal(r.categories[4].gifts, 0);
    await refused(post('/categories', { name: 'KIŞ MASALI' }), 409, /zaten var/);
    await refused(post('/categories', { name: 'popüler' }), 409, /zaten var/);
    await refused(post('/categories', { name: 'Çantam' }), 409, /sekmenin adı/);
    await refused(post('/categories', { name: 'K' }), 400);
    await refused(post('/categories', { name: 'Kategori adı çok uzun olursa' }), 400);
    const c = await catalog();
    assert.deepEqual(c.giftCategories.find((x) => x.id === r.id), { id: r.id, name: 'Kış Masalı' });
    assert.deepEqual(c.giftCategories.find((x) => x.id === 'hot'), { id: 'hot' }, 'uygulamanınkinin adını telefon kendi dilinde yazar');
  });

  test('hediyeler tek tek ya da toplu taşınır; taşınamayan nedeniyle kalır; eski telefonda rafı aynı', async () => {
    const id = (await newCategory('Toplu Taşıma')).id;
    const before = await catalog();
    const apps = (await panel()).gifts.filter((g) => g.builtin && g.cat === 'hot' && !g.season).slice(0, 2).map((g) => g.id);
    const mine = await addGift('Taşınan Hediye');
    const vip = await addGift('Kilitli Hediye', { cat: 'privilege', minSvip: 3 });
    const bond = (await panel()).gifts.find((g) => g.id.startsWith('bag-'));
    const r = await ok(post('/move', { ids: [...apps, mine.id, vip.id, ...(bond ? [bond.id] : [])], category: id }));
    assert.equal(r.moved, 3);
    assert.ok(r.stayed.some((x) => x.id === vip.id && /Düzenle/.test(x.why)));
    if (bond) assert.ok(r.stayed.some((x) => x.id === bond.id));
    assert.equal(r.categories.find((c) => c.id === id).gifts, 3);
    const c = await catalog();
    assert.ok(c.v > before.v, 'telefonlar yeniden okur');
    for (const g of [mine.id]) assert.equal(giftIn(c, g).category, id);
    const old = await catalog('?gifts=2&family=1');
    assert.equal(giftIn(old, mine.id).cat, 'hot');
    assert.equal(giftIn(old, mine.id).category, undefined);
    // Geri: uygulamanın kategorisine.
    const back = await ok(post('/move', { ids: [mine.id, apps[0]], category: 'couple' }));
    assert.equal(back.moved, 2);
    assert.equal(back.gifts.find((g) => g.id === mine.id).category, 'couple');
    assert.equal(back.gifts.find((g) => g.id === mine.id).cat, 'couple');
    assert.equal((await ok(post('/move', { ids: [mine.id], category: 'couple' }))).moved, 0, 'zaten orada');
    await refused(post('/move', { ids: [mine.id], category: 'rank' }), 400, /Düzenle/);
    await refused(post('/move', { ids: [mine.id], category: 'k999999' }), 404);
    await refused(post('/move', { ids: [], category: id }), 400);
    await ok(post('/reset', { id: apps[1] }));
    assert.equal((await panel()).gifts.find((g) => g.id === apps[1]).category, 'hot', 'orijinaline dönen kendi kategorisine döner');
  });

  test('Düzenle ve Yeni hediye de kategoriyi seçer; VIP’e geçince seviye ister', async () => {
    const id = (await newCategory('Düzenleme')).id;
    const g = await addGift('Kategorili Doğan', { category: id });
    assert.deepEqual([g.category, g.cat], [id, 'hot']);
    const moved = (await ok(post('/update', { id: g.id, category: 'couple', cat: 'couple' }))).gift;
    assert.deepEqual([moved.category, moved.cat], ['couple', 'couple']);
    const own = (await ok(post('/update', { id: g.id, category: id }))).gift;
    assert.deepEqual([own.category, own.cat], [id, 'couple'], 'kuralları kaldığı rafın');
    // Kategorileri bilmeyen eski panel yalnız rafı yollar.
    assert.equal((await ok(post('/update', { id: g.id, cat: 'hot' }))).gift.category, 'hot');
    await ok(post('/update', { id: g.id, category: id }));
    assert.equal((await ok(post('/update', { id: g.id, price: 60 }))).gift.category, id, 'fiyat değişince yerinde kalır');
    await refused(post('/update', { id: g.id, category: 'k999999' }), 404);
    const vip = (await ok(post('/update', { id: g.id, category: 'privilege', minSvip: 2 }))).gift;
    assert.deepEqual([vip.category, vip.cat, vip.minSvip], ['privilege', 'privilege', 2]);
    await refused(post('/update', { id: g.id, category: id }), 400, /kilidini/);
  });

  test('gizli kategorinin hediyeleri hiçbir telefonda rafta durmaz, çantada çizilir; açılınca aynı hediyeler döner', async () => {
    const id = (await newCategory('Gizlenecek')).id;
    const g = await addGift('Gizlenen Hediye', { category: id });
    assert.ok(has(await catalog(), g.id));
    const hidden = await ok(post('/categories/update', { id, visible: false }));
    assert.equal(hidden.categories.find((c) => c.id === id).visible, false);
    assert.equal(hidden.gifts.find((x) => x.id === g.id).enabled, true, 'hediyenin kendi ayarı değişmez');
    for (const q of [undefined, '?gifts=2', '']) assert.ok(!has(await catalog(q), g.id), q);
    const c = await catalog();
    assert.ok(!c.giftCategories.some((x) => x.id === id));
    assert.ok(c.bagGifts.some((x) => x.id === g.id), 'çantası olan görür');
    await ok(post('/categories/update', { id, visible: true }));
    assert.ok(has(await catalog(), g.id));
    await refused(post('/categories/update', { id: 'hot', visible: false }), 400, /Popüler/);
    await ok(post('/categories/update', { id: 'couple', visible: false }));
    assert.ok(!(await catalog()).gifts.some((x) => x.cat === 'couple' && !x.season && !x.category));
    await ok(post('/categories/update', { id: 'couple', visible: true }));
  });

  test('ad değişir ve uygulamanınki eski adına döner; sıra değişir; eksik sıra reddedilir', async () => {
    const r = await ok(post('/categories/update', { id: 'gameplay', name: 'Şakalar' }));
    assert.deepEqual(r.categories.filter((c) => c.id === 'gameplay').map((c) => [c.name, c.original]), [['Şakalar', 'Muzip']]);
    assert.equal((await catalog()).giftCategories.find((c) => c.id === 'gameplay').name, 'Şakalar');
    await ok(post('/categories/update', { id: 'gameplay', name: 'Muzip' }));
    assert.deepEqual((await catalog()).giftCategories.find((c) => c.id === 'gameplay'), { id: 'gameplay' });
    await refused(post('/categories/update', { id: 'rank', name: 'Unvan' }), 400, /Ayrıcalık/);
    await refused(post('/categories/update', { id: 'gameplay' }), 400, /Değişiklik/);
    const ids = r.categories.map((c) => c.id);
    const turned = [...ids].reverse();
    assert.deepEqual((await ok(post('/categories/order', { ids: turned }))).categories.map((c) => c.id), turned);
    assert.deepEqual((await catalog()).giftCategories.map((c) => c.id), turned);
    await refused(post('/categories/order', { ids: ids.slice(1) }), 409, /yenileyip/);
    await ok(post('/categories/order', { ids }));
  });

  test('silinen kategorinin hediyeleri kendi raflarına döner; uygulamanınki silinmez; adı yeniden kullanılır; hepsi kayıtta', async () => {
    const id = (await newCategory('Silinecek')).id;
    const g = await addGift('Kalan Hediye', { category: id });
    const v = (await catalog()).v;
    const r = await ok(post('/categories/delete', { id }));
    assert.equal(r.moved, 1);
    assert.ok(!r.categories.some((c) => c.id === id));
    assert.equal(r.gifts.find((x) => x.id === g.id).category, 'hot');
    const c = await catalog();
    assert.ok(c.v > v && has(c, g.id) && !giftIn(c, g.id).category);
    await refused(post('/categories/delete', { id }), 404);
    await refused(post('/categories/delete', { id: 'couple' }), 400, /gizleyin/);
    await newCategory('Silinecek');
    const { rows } = await h.sql.query("SELECT DISTINCT action FROM audit_events WHERE action LIKE 'gift.category%' OR action = 'gift.move' ORDER BY 1");
    assert.deepEqual(rows.map((x) => x.action), ['gift.category_create', 'gift.category_delete', 'gift.category_order', 'gift.category_update', 'gift.move']);
  });
});
