// Hareketli halkalar (anim-waves.mjs): at start the server adds the owners' 30 moving voice waves (13 Dec 2026) as the
// team's own waves, on the shelf at 2000 coins, for good, first on the wave shelf in their order, each file in the
// storage. The phone gets the style Hareketli halka with its moving picture and its turns; the panel changes them like any
// wave. Once: a restart adds nothing again, and one staff deleted stays deleted.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { startApi } from './harness.mjs';
import { CDN, bucketEnv, standInBucket } from './stand-in-bucket.mjs';

const DIR = path.join(import.meta.dirname, '..', 'anim-waves');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const PORT = 27000 + ((process.pid + 450) % 900);
const bucket = standInBucket(PORT);
const h = startApi({ ...bucketEnv(PORT), ANIM_WAVES: '1', SHOP_ITEMS_POLL_MS: '200' });
const { call } = h;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (text, args) => h.sql.query(text, args);
async function waitFor(fn, what, ms = 90_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`zaman aşımı: ${what}`);
    await sleep(250);
  }
}
const added = async () => (await q("SELECT count(*)::int AS n FROM shop_seeds WHERE key LIKE 'anim-wave:%'")).rows[0].n;
const rows = async () => (await q("SELECT * FROM shop_items WHERE kind = 'wave' AND NOT builtin AND deleted_at IS NULL AND look->>'style' = 'anim' ORDER BY sort")).rows;

describe('Hareketli halkalar: 30 hareketli ses dalgası', () => {
  test('dosyalar: 30 hareketli, saydam, kare WebP; adlar benzersiz; renk ve dönüş geçerli', () => {
    assert.equal(MANIFEST.length, 30);
    assert.equal(new Set(MANIFEST.map((w) => w.name.toLocaleLowerCase('tr'))).size, 30, 'adlar benzersiz');
    for (const w of MANIFEST) {
      const buf = fs.readFileSync(path.join(DIR, w.file));
      assert.equal(buf.toString('latin1', 8, 12), 'WEBP', w.file);
      assert.equal(buf.toString('latin1', 12, 16), 'VP8X', w.file);
      assert.ok(buf[20] & 0x02, `${w.file} hareketli`);
      assert.ok(buf[20] & 0x10, `${w.file} saydam`);
      const width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
      const height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
      assert.ok(width === height && width >= 128 && width <= 512, `${w.file} ${width}×${height}`);
      assert.ok(buf.length <= 3 * 1024 * 1024, `${w.file} en çok 3 MB`);
      assert.match(w.color, /^#[0-9A-F]{6}$/);
      assert.ok(Number.isFinite(w.spin) && Math.abs(w.spin) <= 30);
      assert.ok(w.name.length >= 2 && w.name.length <= 24, w.name);
    }
  });

  test('açılışta eklenir: rafta, 2000 jeton, süresiz, rafın başında sırayla; dosyası depoda', async () => {
    await waitFor(async () => (await added()) === 30, 'hareketli halkalar eklenmedi');
    const items = await rows();
    assert.deepEqual(items.map((x) => x.name), MANIFEST.map((w) => w.name), 'sırayla');
    for (const [i, x] of items.entries()) {
      const w = MANIFEST[i];
      assert.equal(x.enabled, true);
      assert.equal(x.price, 2000);
      assert.equal(x.days, 0);
      assert.equal(x.min_vip, 0);
      assert.deepEqual(x.look, { style: 'anim', colors: [w.color], spin: w.spin });
      assert.ok(x.art_url.startsWith(`${CDN}/shopframe/`) && x.art_url.endsWith('.webp'));
      assert.ok(bucket.stored.has(x.art_url.slice(CDN.length + 1)), `depoda yok: ${x.art_url}`);
      assert.equal(x.art_px, 288);
    }
    const others = (await q("SELECT min(sort) AS s FROM shop_items WHERE kind = 'wave' AND NOT builtin AND deleted_at IS NULL AND coalesce(look->>'style', '') <> 'anim'")).rows[0].s;
    if (others !== null) assert.ok(items.at(-1).sort < others, 'öteki dalgaların üstünde');
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'shop.create' AND detail->>'why' LIKE '%30 hareketli ses dalgası%'")).rows[0].n, 30);
  });

  test('telefonun kataloğunda: Hareketli halka stili, rengi, dönüşü ve resmi; satın alınır ve takılır', async () => {
    const u = await h.signUp('Hareketli Halkacı');
    const cat = await ok(call('GET', '/api/catalog?shop=1', null, u.session), 'katalog');
    const first = cat.shop.items.find((x) => x.kind === 'wave' && x.name === MANIFEST[0].name);
    assert.ok(first, 'katalogda');
    assert.equal(first.price, 2000);
    assert.equal(first.look.style, 'anim');
    assert.deepEqual(first.look.colors, [MANIFEST[0].color]);
    assert.equal(first.look.spin, MANIFEST[0].spin);
    assert.ok(first.look.art?.url.endsWith('.webp'));
    await h.credit(u.user.id, 5000);
    await ok(call('POST', '/api/shop/buy', { sku: first.sku, price: 2000, ref: `anim-${Date.now()}` }, u.session), 'satın al');
    const eco = await ok(call('GET', '/api/economy', null, u.session), 'ekonomi');
    assert.ok(eco.items.some((x) => x.sku === first.sku), 'çantada');
  });

  test('panelden değişir: dönüş ve renk; dönüşü söylemeyen görünüş dönüşü korur; resimsiz kaydedilmez', async () => {
    const admin = await h.account('Halka Yöneticisi', 'admin');
    const [x] = await rows();
    const patch = (body) => call('POST', '/api/admin/shop/update', { id: x.id, ...body }, admin.session);
    await ok(patch({ look: { style: 'anim', colors: ['#112233'], spin: -8.5 } }), 'dönüş');
    let now = (await q('SELECT look, art_url FROM shop_items WHERE id = $1', [x.id])).rows[0];
    assert.deepEqual(now.look, { style: 'anim', colors: ['#112233'], spin: -8.5 });
    assert.equal(now.art_url, x.art_url, 'resim yerinde');
    await ok(patch({ look: { style: 'anim', colors: ['#445566'] } }), 'renk');
    now = (await q('SELECT look FROM shop_items WHERE id = $1', [x.id])).rows[0];
    assert.equal(now.look.spin, -8.5, 'dönüş korunur');
    for (const spin of [31, 0.25, 'hızlı']) {
      const [st] = await patch({ look: { style: 'anim', colors: ['#445566'], spin } });
      assert.equal(st, 400, `dönüş ${spin}`);
    }
    const [st, j] = await patch({ look: { style: 'anim', colors: ['#445566'] }, art: null });
    assert.equal(st, 400);
    assert.match(j.error, /hareketli WebP/i);
    // Another style: its picture must go with it.
    const [st2] = await patch({ look: { style: 'ring', colors: ['#445566'] } });
    assert.equal(st2, 400);
    await ok(patch({ look: { style: 'ring', colors: ['#445566'] }, art: null }), 'düz halka');
  });

  test('yeniden başlayınca bir şey eklenmez; silinen geri gelmez', async () => {
    const [x] = await rows();
    await q('UPDATE shop_items SET deleted_at = now() WHERE id = $1', [x.id]);
    await h.restart();
    await sleep(2000);
    assert.equal(await added(), 30);
    assert.equal((await q('SELECT count(*)::int AS n FROM shop_items WHERE id = $1 AND deleted_at IS NULL', [x.id])).rows[0].n, 0);
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'shop.create' AND detail->>'why' LIKE '%30 hareketli ses dalgası%'")).rows[0].n, 30);
  });
});
