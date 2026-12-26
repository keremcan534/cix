// Yönetim › Mağaza: the app's own items edited in full (shop-items.mjs, 330; owners, 25 Dec 2026: "uygulamanın eski
// ürünleri için düzenle ve yeni ürün ekle eş değer değil, o yüzden düzenlenemiyor"). For every kind, what a new item is
// given an app's item takes too: a frame's picture, hole and motion, an entry effect's video, plate and icon, a bubble's
// and a wave's look and picture; the special IDs' card picture. A phone that asks (shoplooks=1) draws it; an older one,
// which would draw the compiled look, isn't sold it. Orijinaline dön brings the app's own back and removes the files.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { SHOP } from '../catalog.mjs';
import { convertArgs } from '../custom-gifts.mjs';
import { PLATE_DEFAULT } from '../shop-items.mjs';
import { startApi } from './harness.mjs';
import { bucketEnv, png, standInBucket } from './stand-in-bucket.mjs';

const PORT = 28000 + (process.pid % 900);
const { stored } = standInBucket(PORT);
const h = startApi({ ...bucketEnv(PORT), SHOP_ITEMS_POLL_MS: '200' });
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
};
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const NO_FFMPEG = spawnSync(FFMPEG, ['-version']).status === 0 && spawnSync(process.env.FFPROBE || 'ffprobe', ['-version']).status === 0 ? false : 'ffmpeg yok';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-looks-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
let admin;
const files = {};
async function upload(kind, body, type) {
  const up = await ok(call('POST', '/api/media/upload-url', { kind, contentType: type, size: body.length }, admin.session), `yükleme ${kind}`);
  assert.equal((await fetch(up.uploadUrl, { method: 'PUT', headers: up.headers, body })).status, 200);
  return up.publicUrl;
}
const picture = (px = 256) => upload('shopframe', png(px, px), 'image/png');
const clip = async () => ({ kind: 'stacked', url: await upload('giftvideo', fs.readFileSync(files.stacked), 'video/mp4') });
const post = (p, body) => call('POST', `/api/admin/shop${p}`, body, admin.session);
const save = async (id, body) => (await ok(post('/update', { id, ...body }), `kaydet ${id}`)).item;
const reset = async (id, fields) => (await ok(post('/reset', { id, ...(fields ? { fields } : {}) }), `orijinal ${id}`)).item;
const items = async () => (await ok(call('GET', '/api/admin/shop', null, admin.session))).items;
const catalog = (q = '&shoplooks=1') => ok(call('GET', `/api/catalog?shop=1&shopfree=1${q}`));
const phone = async (id) => (await catalog()).shop.items.find((x) => x.sku === id);
const oldPhone = async (id) => (await catalog('')).shop.items.find((x) => x.sku === id);
/** Whether the stored file behind an address is still there (removals run after the answer). */
const gone = async (url) => {
  const key = [...stored.keys()].find((k) => url.includes(k));
  for (let i = 0; i < 40 && key && stored.has(key); i++) await new Promise((r) => setTimeout(r, 50));
  return !key || !stored.has(key);
};
const BUBBLE = { colors: ['#112233', '#445566'], text: '#FFFFFF' };
const WAVE = { style: 'ring', colors: ['#FF0000'] };

describe('Mağaza: uygulamanın kendi eşyaları baştan sona düzenlenir', () => {
  before(async () => {
    admin = await h.account('Mağaza Yöneticisi', 'admin');
    if (NO_FFMPEG) return;
    const ff = (args) => assert.equal(spawnSync(FFMPEG, ['-hide_banner', '-v', 'error', '-y', ...args]).status, 0);
    const source = path.join(dir, 'g.webm');
    files.stacked = path.join(dir, 'g.mp4');
    ff(['-f', 'lavfi', '-i', "color=c=black@0:s=270x480:r=20:d=2,format=rgba,drawbox=x='20+t*40':y=140:w=120:h=200:color=gold@1:t=fill", '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '300k', source]);
    ff(convertArgs(source, files.stacked, 'vp9').slice(4));
  });

  test('her eski eşya, formdaki bütün alanlarıyla olduğu gibi kaydedilir (24 harften uzun adlar da)', async () => {
    const own = (await items()).filter((x) => x.builtin && !x.default);
    assert.ok(own.some((x) => x.name.length > 24), 'doğum günü eşyalarının adı uzun');
    const first = admin.session;
    for (const [i, x] of own.entries()) {
      // A new hand every 25 items: one may make 60 changes a minute.
      if (i % 25 === 0) admin.session = (await h.account(`Kayıt ${i}`, 'admin')).session;
      const { price, days } = x;
      const now = await save(x.id, { name: x.name, price, days: days ?? 0, ...(x.kind === 'seat' ? {} : { minVip: x.minVip }), enabled: x.enabled });
      assert.deepEqual([now.name, now.price, now.days], [x.name, price, days], x.id);
      await reset(x.id);
    }
    admin.session = first;
    await refused(post('/update', { id: 'bb-candy', name: 'Yirmi dört harften daha uzun bir ad' }), 400, /24/);
  });

  test('her eski çerçeve, giriş efekti, balon ve dalga yeni eklenenin aldığı görünümü alır (tek tek hepsi)', { skip: NO_FFMPEG }, async () => {
    const own = (await items()).filter((x) => x.builtin && ['frame', 'entry', 'bubble', 'wave'].includes(x.kind));
    const sold = [...SHOP.values()].filter((s) => ['frame', 'entry', 'bubble', 'wave'].includes(s.kind)).map((s) => s.sku);
    assert.deepEqual(own.map((x) => x.id).sort(), sold.sort(), 'uygulamanın her eşyası panelde');
    for (const x of own) {
      admin.session = (await h.account(`Yönetici ${x.id}`.slice(0, 24), 'admin')).session;
      if (x.kind === 'frame') {
        const art = await picture();
        const r = await save(x.id, { art, hole: 0.3, holeX: 0.5, holeY: 0.45 });
        assert.deepEqual([r.art.url, r.art.hole, r.art.at], [art, 0.3, { x: 0.5, y: 0.45 }], x.id);
        assert.equal((await phone(x.id)).art.url, `${art}?w=640`, x.id);
      } else if (x.kind === 'entry') {
        const r = await save(x.id, { video: await clip(), plate: { x: 0.5, y: 0.7, w: 0.5, size: 0.04, color: '#FFD700', bold: true }, icon: await picture() });
        assert.ok(r.video && r.icon && r.plate.y === 0.7, x.id);
        const p = await phone(x.id);
        assert.ok(p.video === true && p.plate && p.icon.url, x.id);
      } else {
        const look = x.kind === 'bubble' ? BUBBLE : WAVE;
        const r = await save(x.id, { look });
        assert.deepEqual(r.look.colors, look.colors, x.id);
        assert.deepEqual((await phone(x.id)).look.colors, look.colors, x.id);
      }
      const back = await reset(x.id);
      assert.deepEqual(back.changed, [], x.id);
      const p = await phone(x.id);
      assert.deepEqual([p.art, p.look, p.icon, p.video], [undefined, undefined, undefined, undefined], x.id);
    }
  });

  test('çerçeve: yeni resmi yeni telefonda çizilir, eski telefonda satılmaz; alanı ve hareketlisi resimden sonra; orijinaline dönünce dosyası gider', async () => {
    await refused(post('/update', { id: 'fr-neon', hole: 0.3 }), 400, /Önce çerçevenin yeni resmini/);
    const art = await picture();
    const r = await save('fr-neon', { art });
    assert.deepEqual([r.art.url, r.builtin, r.changed], [art, true, ['art']]);
    assert.match(r.original.pic, /^\/api\/fx\/art\/shop\/fr-neon\.webp/);
    assert.equal((await fetch(`${h.base}${r.original.pic}`)).status, 200);
    const [now, old] = [await phone('fr-neon'), await oldPhone('fr-neon')];
    assert.ok(now.art.url === `${art}?w=640` && !now.off);
    assert.ok(old.off === true && !old.art, 'eski telefon eski halini çizer: orada satılmaz');
    assert.equal((await save('fr-neon', { hole: 0.3 })).art.hole, 0.3);
    const next = await picture(300);
    assert.equal((await save('fr-neon', { art: next })).art.hole, 0.3, 'yeni resimde alan yerinde kalır');
    assert.ok(await gone(art), 'yerine geçilen resim silinir');
    await save('fr-neon', { price: 999 });
    const back = await reset('fr-neon', ['art']);
    assert.deepEqual([back.art, back.changed], [null, ['price']], 'yalnız görünüşü döner');
    assert.ok(await gone(next));
    const again = await oldPhone('fr-neon');
    assert.ok(!again.off && again.price === 999);
    await reset('fr-neon');
  });

  test('giriş efekti: videosu verilince isim plakası gelir; kodla çizilende video olmadan plaka olmaz; Ejderha’nın yeni videosu her telefonda oynar', { skip: NO_FFMPEG }, async () => {
    await refused(post('/update', { id: 'en-comet', plate: { ...PLATE_DEFAULT } }), 400, /önce videosunu/);
    await refused(post('/update', { id: 'en-comet', video: null }), 400, /Orijinaline dön/);
    const r = await save('en-comet', { video: await clip() });
    assert.deepEqual(r.plate, { ...PLATE_DEFAULT });
    const c = await catalog();
    const fx = c.fx.find((x) => x.kind === 'entry' && x.id === 'en-comet');
    const res = await fetch(`${h.base}${fx.url}`);
    assert.deepEqual([res.status, Buffer.from(await res.arrayBuffer()).length], [200, fx.bytes]);
    assert.equal((await oldPhone('en-comet')).off, true);
    await reset('en-comet');

    const before = (await catalog('')).fx.find((x) => x.kind === 'entry' && x.id === 'dragon');
    const plated = await save('en-dragon', { plate: { ...PLATE_DEFAULT, y: 0.6 } });
    assert.ok(plated.plate.y === 0.6 && !plated.video);
    assert.equal((await catalog()).fx.find((x) => x.id === 'en-dragon').bytes, before.bytes, 'videosu uygulamanınki, plakası yeni');
    await save('en-dragon', { video: await clip() });
    const old = await catalog('');
    assert.match(old.fx.find((x) => x.id === 'dragon').url, /\/api\/fx\/s\/en-dragon\.mp4/);
    assert.ok(!old.shop.items.find((x) => x.sku === 'en-dragon').off, 'eski telefonda da yeni hali oynar, satışta kalır');
    await reset('en-dragon');
    assert.deepEqual((await catalog('')).fx.find((x) => x.id === 'dragon'), before);
  });

  test('Özel ID ve Takma isim: kart resmi değişir, orijinaline döner; başka görünümü yok', async () => {
    for (const x of [...SHOP.values()].filter((s) => s.kind === 'specialId')) {
      const icon = await picture();
      const r = await save(x.sku, { icon });
      assert.deepEqual([r.icon.url, r.changed], [icon, ['icon']], x.sku);
      const p = await phone(x.sku);
      if (p) assert.equal(p.icon.url, `${icon}?w=640`);
      const o = await oldPhone(x.sku);
      if (o) assert.equal(o.icon, undefined);
      assert.equal((await reset(x.sku, ['icon'])).icon, null);
      assert.ok(await gone(icon));
    }
    await refused(post('/update', { id: 'nick-name', look: BUBBLE }), 400, /kart resmi/);
  });

  test('balonun ve dalganın görünümü bir bütün: look ya da art ile döner, resmi de gider', async () => {
    const art = await picture();
    const r = await save('bb-gold', { look: BUBBLE, art });
    assert.equal(r.art.url, art);
    assert.deepEqual(r.changed, ['look']);
    const back = await reset('bb-gold', ['look']);
    assert.deepEqual([back.look, back.art, back.changed], [null, null, []]);
    assert.ok(await gone(art));
  });
});
