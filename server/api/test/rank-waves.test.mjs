// Rütbe mikrofon efektleri (rank-waves.mjs): at start the server adds the five tiers' own moving voice waves (owners,
// 17 Dec 2026) as the team's waves off the shelf, and links each to its tier of "Rütbeye özel mikrofon efekti" where
// nothing was linked. A tier member wears theirs in the wave slot where they wear no wave or mic effect of their own; a
// phone gets the picture though it isn't sold. Once: a restart adds nothing, and what staff change stays.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { rnd, startApi } from './harness.mjs';
import { CDN, bucketEnv, standInBucket } from './stand-in-bucket.mjs';

const DIR = path.join(import.meta.dirname, '..', 'rank-waves');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const PORT = 27000 + ((process.pid + 610) % 900);
const bucket = standInBucket(PORT);
const h = startApi({ ...bucketEnv(PORT), RANK_WAVES: '1', SHOP_ITEMS_POLL_MS: '200', SHOP_HELD_MS: '200' });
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
const added = async () => (await q("SELECT count(*)::int AS n FROM shop_seeds WHERE key LIKE 'rank-wave:%'")).rows[0].n;
const items = async () => {
  const r = await q("SELECT s.key, i.* FROM shop_seeds s JOIN shop_items i ON i.id = s.items[1] WHERE s.key LIKE 'rank-wave:%' ORDER BY s.key");
  return r.rows;
};
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];
async function member(name, tier) {
  const u = await h.signUp(name);
  await h.credit(u.user.id, PRICE[tier - 1]);
  await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
  return u;
}
let admin;
const adminOf = async () => (admin ??= await h.account(`Dalga Yöneticisi ${rnd(3)}`, 'admin'));
const view = async () => ok(call('GET', '/api/admin/ranks/items', null, (await adminOf()).session), 'kademe eşyaları');
const lookOf = async (viewer, u) => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüm')).looks[u.user.id];

describe('Rütbe mikrofon efektleri: kademelerin 5 hareketli dalgası', () => {
  test('dosyalar: 5 hareketli, saydam, kare WebP; kademe 1–5; adlar benzersiz', () => {
    assert.equal(MANIFEST.length, 5);
    assert.deepEqual(MANIFEST.map((w) => w.tier), [1, 2, 3, 4, 5]);
    assert.equal(new Set(MANIFEST.map((w) => w.name.toLocaleLowerCase('tr'))).size, 5);
    for (const w of MANIFEST) {
      const buf = fs.readFileSync(path.join(DIR, w.file));
      assert.equal(buf.toString('latin1', 12, 16), 'VP8X', w.file);
      assert.ok(buf[20] & 0x02, `${w.file} hareketli`);
      assert.ok(buf[20] & 0x10, `${w.file} saydam`);
      const width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
      const height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
      assert.ok(width === height && width === 288, `${w.file} ${width}×${height}`);
      assert.ok(buf.length <= 3 * 1024 * 1024, `${w.file} en çok 3 MB`);
      assert.match(w.color, /^#[0-9A-F]{6}$/);
    }
  });

  test('açılışta eklenir: raf dışı, kademesine bağlı; panelde Giyilen adıyla', async () => {
    await waitFor(async () => (await added()) === 5, 'rütbe dalgaları eklenmedi');
    const rows = await items();
    const byFile = new Map(rows.map((x) => [x.key, x]));
    for (const w of MANIFEST) {
      const x = byFile.get(`rank-wave:${path.basename(w.file, '.webp')}`);
      assert.ok(x, w.file);
      assert.equal(x.name, w.name);
      assert.equal(x.enabled, false, 'satılmaz');
      assert.deepEqual(x.look, { style: 'anim', colors: [w.color], spin: w.spin });
      assert.ok(bucket.stored.has(x.art_url.slice(CDN.length + 1)), 'depoda');
      assert.equal(x.art_px, 288);
    }
    const right = (await view()).rights.find((r) => r.key === 'RANK_MIC_EFFECT');
    assert.equal(right.ready, true);
    assert.deepEqual(right.tiers.map((t) => t.wornName), MANIFEST.map((w) => w.name));
    assert.deepEqual(right.tiers.map((t) => t.name), MANIFEST.map((w) => w.name));
    // The panel's list for a tier's mic effect has the waves too.
    const { choices } = await view();
    assert.ok(choices.some((c) => c.kind === 'micfx' && c.name === MANIFEST[4].name));
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'ranks.item' AND detail->>'why' LIKE '%rütbeye özel 5%'")).rows[0].n, 5);
  });

  test('Kont dalgasını giyer; telefonun kataloğunda resmiyle (satılmaz); kendi efekti ve dalgası önce gelir', async () => {
    const v = await h.signUp('Dalga Bakan');
    const kont = await member('Dalgalı Kont', 3);
    const kontWave = (await items()).find((x) => x.name === MANIFEST[2].name);
    let look = await lookOf(v, kont);
    assert.equal(look.wave, kontWave.id);
    assert.equal(look.micfx, null);
    const cat = await waitFor(async () => {
      const c = await ok(call('GET', '/api/catalog?shop=1', null, v.session), 'katalog');
      return c.shop.items.find((x) => x.sku === kontWave.id) ? c : null;
    }, 'katalogda yok');
    const it = cat.shop.items.find((x) => x.sku === kontWave.id);
    assert.equal(it.off, true, 'satışta değil');
    assert.equal(it.look.style, 'anim');
    assert.ok(it.look.art?.url.endsWith('.webp'));
    await h.credit(v.user.id, 5000);
    const [st] = await call('POST', '/api/shop/buy', { sku: kontWave.id, price: 2000, ref: rnd(8) }, v.session);
    assert.notEqual(st, 200, 'satın alınmaz');

    // Their own mic effect: no Rütbe wave.
    await ok(call('POST', '/api/shop/equip', { slot: 'micfx', sku: 'an-mic-wave' }, kont.session), 'efekt tak');
    look = await lookOf(v, kont);
    assert.equal(look.micfx, 'an-mic-wave');
    assert.equal(look.wave, null);
    await ok(call('POST', '/api/shop/equip', { slot: 'micfx', sku: null }, kont.session), 'efekt çıkar');
    assert.equal((await lookOf(v, kont)).wave, kontWave.id);
    // Turned off in Rütbe Ayrıcalıklarım: none.
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_MIC_EFFECT: false } }, kont.session), 'kapat');
    assert.equal((await lookOf(v, kont)).wave, null);
  });

  test('yeniden başlayınca bir şey eklenmez; panelde değiştirilen bağ kalır', async () => {
    const a = await adminOf();
    await ok(call('POST', '/api/admin/ranks/items/save', { key: 'RANK_MIC_EFFECT', tier: 1, sku: null }, a.session), 'bağı kaldır');
    await h.restart();
    await sleep(2000);
    assert.equal(await added(), 5);
    assert.equal((await q("SELECT count(*)::int AS n FROM rank_items WHERE privilege = 'RANK_MIC_EFFECT' AND tier = 1")).rows[0].n, 0, 'kaldırılan geri gelmez');
    assert.equal((await q("SELECT count(*)::int AS n FROM shop_items WHERE kind = 'wave' AND name = ANY($1)", [MANIFEST.map((w) => w.name)])).rows[0].n, 5);
  });
});
