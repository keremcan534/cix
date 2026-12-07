// Mağaza › Oda arka planı (room-bgs.mjs, 205): the rooms' backgrounds from the panel. The app's own change (name,
// price, days, level, on sale, order, picture) and go back to the app's values; the admins add their own with a picture
// checked from its bytes; a deleted paid background is taken back from everyone who has it and each one's unused part
// refunded (on lots like the ones that paid, one ledger row each, ref roombg:<entitlement>:iade). What phones see:
// the catalog's roomBgs (?roombg=1) and the room settings with bgs=2; an older app sees only the app's own with a term
// and is told to update for anything it could not have shown.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ROOM_BGS, ROOM_COVERS } from '../catalog.mjs';
import { rnd, startApi } from './harness.mjs';
import { bucketEnv, png, standInBucket } from './stand-in-bucket.mjs';

const PORT = 27000 + (process.pid % 900);
const { stored } = standInBucket(PORT);
const h = startApi({ ...bucketEnv(PORT), ROOM_BGS_POLL_MS: '200' });
const { call, signUp } = h;
const q = async (s, p) => (await h.sql.query(s, p)).rows;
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
const tall = png(720, 1080, { alpha: false });
const square = png(600, 600, { alpha: false });
async function upload(who, body, type = 'image/png') {
  const up = await ok(call('POST', '/api/media/upload-url', { kind: 'roombgart', contentType: type, size: body.length }, who.session), 'yükleme adresi');
  assert.equal((await fetch(up.uploadUrl, { method: 'PUT', headers: up.headers, body })).status, 200);
  return up.publicUrl;
}
const keyOfUrl = (url) => decodeURIComponent(new URL(url).pathname).split('/roombgart/').pop();
const inBucket = (url) => [...stored.keys()].some((k) => k.endsWith(keyOfUrl(url)));
/** Files leave the bucket just after the answer: waits until `url` is gone (false) or 3 s pass. */
async function stillThere(url) {
  for (let i = 0; i < 60 && inBucket(url); i++) await new Promise((r) => setTimeout(r, 50));
  return inBucket(url);
}

let admin;
const panel = async () => (await ok(call('GET', '/api/admin/room-bgs', null, admin.session), 'panel')).items;
const itemOf = async (id) => (await panel()).find((x) => x.id === id);
const catalog = async (flag = '&roombg=1') => (await ok(call('GET', `/api/catalog?gifts=2${flag}`), 'katalog'));
const coins = async (u) => (await ok(call('GET', '/api/me', null, u.session), 'ben')).user.coins;
async function owner(name, amount = 20_000) {
  const u = await signUp(name);
  const room = (await ok(call('POST', '/api/rooms', { title: `Arka ${rnd(2)}` }, u.session), 'oda')).room.id;
  if (amount) await h.credit(u.user.id, amount);
  return { ...u, room };
}
const decor = async (u, full = true) => (await ok(call('GET', `/api/rooms/decor?room=${u.room}${full ? '&bgs=2' : ''}`, null, u.session), 'süsleme')).decor;
const buy = (u, body) => call('POST', '/api/rooms/decor/buy', { room: u.room, ref: rnd(8), ...body }, u.session);

describe('Mağaza › Oda arka planı', () => {
  test('liste: uygulamanın kendi arka planları, yalnız yönetici görür ve değiştirir', async () => {
    admin = await h.account('Arka Plan Yöneticisi', 'admin');
    const user = await h.account('Meraklı');
    const items = await panel();
    assert.deepEqual(
      items.map((x) => x.id),
      [...ROOM_COVERS.map((c) => c.id), ...ROOM_BGS.keys()],
    );
    const bg1 = items.find((x) => x.id === 'bg1');
    assert.deepEqual([bg1.section, bg1.name, bg1.minLevel, bg1.builtin, bg1.sale, bg1.changed], ['free', ROOM_COVERS[0].name, ROOM_COVERS[0].minLevel, true, true, []]);
    const yildiz = items.find((x) => x.id === 'rb-yildiz');
    assert.deepEqual([yildiz.section, yildiz.price, yildiz.days, yildiz.sale, yildiz.holders], ['paid', 600, 30, false, 0]);
    // Not staff: every route refused, and the picture upload too.
    for (const [m, p, b] of [
      ['GET', '/api/admin/room-bgs'],
      ['POST', '/api/admin/room-bgs', { section: 'paid', name: 'Kaçak', price: 1 }],
      ['POST', '/api/admin/room-bgs/update', { id: 'rb-yildiz', price: 1 }],
      ['POST', '/api/admin/room-bgs/reset', { id: 'rb-yildiz' }],
      ['POST', '/api/admin/room-bgs/delete', { id: 'rb-yildiz' }],
      ['POST', '/api/admin/room-bgs/order', { section: 'free', ids: [] }],
      ['POST', '/api/media/upload-url', { kind: 'roombgart', contentType: 'image/png', size: 100 }],
    ])
      await refused(call(m, p, b, user.session), 403);
    assert.equal((await q('SELECT count(*)::int AS n FROM room_bgs WHERE NOT builtin'))[0].n, 0);
  });

  test('ekleme: görsel baytlarından denetlenir, ad tekil, bölüm kuralları; denetim kaydı', async () => {
    const art = await upload(admin, tall);
    await refused(call('POST', '/api/admin/room-bgs', { section: 'paid', name: 'Görselsiz', price: 500, days: 0 }, admin.session), 400, /görsel/i);
    await refused(call('POST', '/api/admin/room-bgs', { section: 'paid', name: ROOM_COVERS[0].name, price: 500, art }, admin.session), 409);
    await refused(call('POST', '/api/admin/room-bgs', { section: 'free', name: 'Fiyatlı Bedava', price: 100, art }, admin.session), 400);
    await refused(call('POST', '/api/admin/room-bgs', { section: 'paid', name: 'Pahalı', price: 10_000_001, art }, admin.session), 400);
    await refused(call('POST', '/api/admin/room-bgs', { section: 'paid', name: 'Uzun', price: 10, days: 366, art }, admin.session), 400);
    await refused(call('POST', '/api/admin/room-bgs', { section: 'vip', name: 'Bölümsüz', art }, admin.session), 400);
    const flat = await upload(admin, square);
    await refused(call('POST', '/api/admin/room-bgs', { section: 'paid', name: 'Kare', price: 10, art: flat }, admin.session), 400, /dikey/);

    const v0 = (await catalog()).v;
    const made = (await ok(call('POST', '/api/admin/room-bgs', { section: 'paid', name: 'Mor  Sahne', price: 500, days: 0, art }, admin.session), 'ekle')).item;
    assert.match(made.id, /^rbg\d+$/);
    assert.deepEqual([made.name, made.price, made.days, made.sale, made.builtin, made.art.w, made.art.h], ['Mor Sahne', 500, null, true, false, 720, 1080]);
    const free = (await ok(call('POST', '/api/admin/room-bgs', { section: 'free', name: 'Orman', minLevel: 1, art: await upload(admin, tall) }, admin.session), 'ücretsiz ekle')).item;
    assert.deepEqual([free.section, free.minLevel, free.price, free.days], ['free', 1, 0, null]);
    const gift = (await ok(call('POST', '/api/admin/room-bgs', { section: 'paid', name: 'Hediye Sahne', price: 0, days: 30, art: await upload(admin, tall) }, admin.session), 'bedava ekle')).item;
    assert.equal(gift.price, 0);
    await refused(call('POST', '/api/admin/room-bgs', { section: 'paid', name: 'mor sahne', price: 1, art: await upload(admin, tall) }, admin.session), 409);

    const audit = await q("SELECT detail FROM audit_events WHERE action = 'room_bg.create' ORDER BY id");
    assert.equal(audit.length, 3);
    assert.equal(audit[0].detail.item, made.id);
    assert.equal(audit[0].detail.after.price, 500);

    // The catalog: every background with its picture, `v` moved; without the flag there is no list.
    const c = await catalog();
    assert.ok(c.v > v0, 'katalog sürümü büyüdü');
    const own = c.roomBgs.items.find((x) => x.id === made.id);
    assert.deepEqual(own, { id: made.id, section: 'paid', name: 'Mor Sahne', price: 500, days: null, onSale: true, url: art });
    assert.equal(c.roomBgs.items.find((x) => x.id === 'bg1').builtin, true);
    assert.equal((await catalog('')).roomBgs, undefined);
  });

  test('uygulamanın kendisi: değişir, satışa açılır, sıra değişir, orijinaline döner', async () => {
    const it = (await ok(call('POST', '/api/admin/room-bgs/update', { id: 'rb-yildiz', name: 'Yıldız Gecesi', price: 700, sale: true }, admin.session), 'değiştir')).item;
    assert.deepEqual([it.name, it.price, it.days, it.sale, it.changed.sort()], ['Yıldız Gecesi', 700, 30, true, ['name', 'price', 'sale']]);
    await refused(call('POST', '/api/admin/room-bgs/update', { id: 'rb-yildiz', minLevel: 3 }, admin.session), 400);
    await refused(call('POST', '/api/admin/room-bgs/update', { id: 'bg2', price: 3 }, admin.session), 400);
    await refused(call('POST', '/api/admin/room-bgs/update', { id: 'rb-yok', price: 3 }, admin.session), 404);
    await refused(call('POST', '/api/admin/room-bgs/update', { id: 'rb-neon' }, admin.session), 400);
    await ok(call('POST', '/api/admin/room-bgs/update', { id: 'rb-neon', sale: true, days: 0 }, admin.session), 'süresiz');
    await ok(call('POST', '/api/admin/room-bgs/update', { id: 'bg2', minLevel: 1 }, admin.session), 'seviye');

    const free = (await panel()).filter((x) => x.section === 'free').map((x) => x.id);
    await refused(call('POST', '/api/admin/room-bgs/order', { section: 'free', ids: free.slice(1) }, admin.session), 400);
    const turned = [...free].reverse();
    const after = (await ok(call('POST', '/api/admin/room-bgs/order', { section: 'free', ids: turned }, admin.session), 'sıra')).items;
    assert.deepEqual(after.filter((x) => x.section === 'free').map((x) => x.id), turned);
    assert.deepEqual((await catalog()).roomBgs.items.filter((x) => x.section === 'free').map((x) => x.id), turned);
    await ok(call('POST', '/api/admin/room-bgs/order', { section: 'free', ids: free }, admin.session), 'sıra geri');

    // A picture for one of the app's own (new apps draw it), replaced and taken off again: the old files go.
    const a1 = await upload(admin, tall);
    await ok(call('POST', '/api/admin/room-bgs/update', { id: 'rb-konser', art: a1 }, admin.session), 'görsel');
    const a2 = await upload(admin, tall);
    await ok(call('POST', '/api/admin/room-bgs/update', { id: 'rb-konser', art: a2 }, admin.session), 'görsel 2');
    assert.equal(await stillThere(a1), false, 'eski görsel silindi');
    const back = (await ok(call('POST', '/api/admin/room-bgs/reset', { id: 'rb-konser' }, admin.session), 'geri al')).item;
    assert.deepEqual([back.art, back.changed], [null, []]);
    assert.equal(await stillThere(a2), false);
    await refused(call('POST', '/api/admin/room-bgs/reset', { id: (await panel()).find((x) => !x.builtin).id }, admin.session), 400);
    assert.deepEqual((await q("SELECT action FROM audit_events WHERE action IN ('room_bg.update', 'room_bg.order', 'room_bg.reset') ORDER BY id")).map((x) => x.action).slice(0, 3), ['room_bg.update', 'room_bg.update', 'room_bg.update']);
  });

  test('eski uygulama: yalnız kendi çizdiklerini görür; göremeyeceğini alamaz, fiyatsızsa güncelleme ister', async () => {
    const u = await owner('Eski Uygulama');
    const old = await decor(u, false);
    assert.deepEqual(old.free.map((x) => Object.keys(x).sort()), old.free.map(() => ['id', 'minLevel', 'open']));
    assert.deepEqual(old.free.map((x) => x.id), ROOM_COVERS.map((c) => c.id));
    // rb-neon is for good now: an older app can't say so, so it isn't listed for it; no admin's either.
    assert.deepEqual(old.paid.items.map((x) => x.sku), [...ROOM_BGS.keys()].filter((k) => k !== 'rb-neon'));
    assert.deepEqual(old.paid.items[0], { sku: 'rb-yildiz', name: 'Yıldız Gecesi', price: 700, days: 30, onSale: true, until: null });
    const own = (await panel()).find((x) => x.name === 'Mor Sahne');

    let j = await refused(buy(u, { sku: own.id, price: 500 }), 409);
    assert.equal(j.code, 'update_required');
    j = await refused(buy(u, { sku: 'rb-neon', price: 900 }), 409);
    assert.equal(j.code, 'update_required');
    // Re-priced: without a price it can't be sure what it showed; with the old price it is told the new one.
    j = await refused(buy(u, { sku: 'rb-yildiz' }), 409);
    assert.equal(j.code, 'update_required');
    j = await refused(buy(u, { sku: 'rb-yildiz', price: 600 }), 409);
    assert.deepEqual([j.code, j.price], ['price_changed', 700]);
    assert.equal(await coins(u), 20_000, 'reddedilen alımdan jeton gitmez');
    // As it showed it: bought, the room shows it with no picture address (its own art).
    j = await ok(buy(u, { sku: 'rb-yildiz', price: 700 }), 'eski uygulama alır');
    assert.deepEqual([j.user.coins, j.room.background.kind, j.room.background.id, j.room.background.url], [19_300, 'paid', 'rb-yildiz', null]);
    assert.deepEqual(Object.keys(j.decor.paid.items[0]).sort(), ['days', 'name', 'onSale', 'price', 'sku', 'until']);
    // An unchanged one without a price, as the very first apps sent it: bought at the app's price.
    await ok(call('POST', '/api/admin/room-bgs/update', { id: 'rb-teras', sale: true }, admin.session), 'teras satışta');
    j = await ok(buy(u, { sku: 'rb-teras' }), 'fiyatsız');
    assert.equal(j.user.coins, 19_300 - 1_200);
    // Re-termed in the panel (30 → 7 days, same price): an older app never sends the days it showed, so it may have
    // shown 30 when the sheet opened. Nothing moves, with or without a price; a new app that sends 7 buys it.
    await ok(call('POST', '/api/admin/room-bgs/update', { id: 'rb-galaksi', sale: true, days: 7 }, admin.session), 'galaksi 7 gün');
    j = await refused(buy(u, { sku: 'rb-galaksi', price: 1_200 }), 409);
    assert.equal(j.code, 'update_required');
    j = await refused(buy(u, { sku: 'rb-galaksi' }), 409);
    assert.equal(j.code, 'update_required');
    assert.equal(await coins(u), 19_300 - 1_200, 'süresi değişene eski uygulamadan jeton gitmez');
    j = await ok(buy(u, { sku: 'rb-galaksi', price: 1_200, days: 7, bgs: 2 }), 'yeni uygulama 7 gün alır');
    assert.equal(j.user.coins, 19_300 - 2_400);
    await ok(call('POST', '/api/admin/room-bgs/reset', { id: 'rb-galaksi' }, admin.session), 'galaksi geri');
  });

  test('yeni uygulama: hepsini adıyla, görseliyle, süresiyle görür; süreyi de gönderir; 0 fiyat ücretsiz', async () => {
    const u = await owner('Yeni Uygulama');
    const d = await decor(u);
    const own = d.paid.items.find((x) => x.name === 'Mor Sahne');
    assert.deepEqual([own.days, own.owned, own.onSale, typeof own.url], [null, false, true, 'string']);
    assert.ok(d.free.some((x) => x.name === 'Orman' && x.url));
    assert.equal(d.free.find((x) => x.id === 'bg1').name, ROOM_COVERS[0].name);

    let j = await refused(buy(u, { sku: own.sku, price: 500, days: 30, bgs: 2 }), 409);
    assert.deepEqual([j.code, j.price, j.days], ['price_changed', 500, null]);
    j = await refused(buy(u, { sku: own.sku, price: 400, days: null, bgs: 2 }), 409);
    assert.equal(j.code, 'price_changed');
    await refused(buy(u, { sku: 'rbg999999', price: 1, days: 1, bgs: 2 }), 409);
    const ref = rnd(8);
    j = await ok(buy(u, { sku: own.sku, price: 500, days: null, bgs: 2, ref }), 'süresiz al');
    assert.deepEqual([j.user.coins, j.room.background.kind, j.room.background.id, j.room.background.url, j.room.background.until], [19_500, 'paid', own.sku, own.url, undefined]);
    assert.deepEqual([j.decor.paid.items.find((x) => x.sku === own.sku).owned, j.decor.showing.until], [true, null]);
    // Sent again: its replay, charged once.
    j = await ok(buy(u, { sku: own.sku, price: 500, days: null, bgs: 2, ref }), 'tekrar');
    assert.deepEqual([j.replay, j.user.coins], [true, 19_500]);
    const [e] = await q("SELECT ends_at, price FROM entitlements WHERE user_id = $1 AND sku = $2", [u.user.id, own.sku]);
    assert.deepEqual([e.ends_at, Number(e.price)], [null, 500]);

    // Price 0: taken, nothing charged, no ledger row.
    const free = d.paid.items.find((x) => x.name === 'Hediye Sahne');
    j = await ok(buy(u, { sku: free.sku, price: 0, days: 30, bgs: 2 }), 'bedava');
    assert.equal(j.user.coins, 19_500);
    assert.equal((await q("SELECT count(*)::int AS n FROM ledger WHERE user_id = $1 AND reason LIKE 'Oda süslemesi:%'", [u.user.id]))[0].n, 1);

    // A free one picked with bgs=2: the room shows it with its picture; off sale, nobody new picks it.
    const orman = d.free.find((x) => x.name === 'Orman');
    j = await ok(call('POST', '/api/rooms/decor/pick', { room: u.room, pick: 'free', bgId: orman.id, bgs: 2 }, u.session), 'ücretsiz seç');
    assert.deepEqual([j.room.background.kind, j.room.background.id, j.room.background.url], ['free', orman.id, orman.url]);
    await ok(call('POST', '/api/admin/room-bgs/update', { id: orman.id, sale: false }, admin.session), 'kapat');
    const other = await owner('Geç Kalan', 0);
    await refused(call('POST', '/api/rooms/decor/pick', { room: other.room, pick: 'free', bgId: orman.id }, other.session), 409);
    assert.ok((await decor(u)).free.some((x) => x.id === orman.id), 'gösteren oda listede görür');
    assert.ok(!(await decor(other)).free.some((x) => x.id === orman.id));
    await ok(call('POST', '/api/admin/room-bgs/update', { id: orman.id, sale: true }, admin.session), 'aç');
  });

  test('silme: sahiplerin kalan kısmı iade edilir, odalar ücretsize döner, denetimde yazar; tekrar silmek 404', async () => {
    const a = await owner('Süreli Sahip');
    const b = await owner('Süresiz Sahip');
    const c = await owner('Yarı Kullanan');
    const own = (await panel()).find((x) => x.name === 'Mor Sahne');
    // a: 30 days of rb-yildiz just bought (700), and a second term after it; c: half of a term used.
    await ok(buy(a, { sku: 'rb-yildiz', price: 700, days: 30, bgs: 2 }), 'a alır');
    await ok(buy(a, { sku: 'rb-yildiz', price: 700, days: 30, bgs: 2 }), 'a uzatır');
    await ok(buy(c, { sku: 'rb-yildiz', price: 700, days: 30, bgs: 2 }), 'c alır');
    // Half of c's term gone by (the guard trigger only lets rows be revoked: replica mode for this one change).
    const conn = await h.sql.connect();
    try {
      await conn.query('SET session_replication_role = replica');
      await conn.query("UPDATE entitlements SET starts_at = now() - interval '15 days', ends_at = now() + interval '15 days' WHERE user_id = $1 AND sku = 'rb-yildiz'", [c.user.id]);
      await conn.query('SET session_replication_role = DEFAULT');
    } finally {
      conn.release();
    }
    await ok(buy(b, { sku: own.id, price: 500, days: null, bgs: 2 }), 'b alır');
    const before = { a: await coins(a), b: await coins(b), c: await coins(c) };
    assert.deepEqual(Object.values(before), [20_000 - 1_400, 19_500, 19_300]);
    assert.equal((await itemOf('rb-yildiz')).holders >= 3, true);

    // An older holder (the earlier test's) is refunded too: everyone who has it now.
    const earlier = (await q("SELECT count(DISTINCT user_id)::int AS n FROM entitlements WHERE sku = 'rb-yildiz' AND revoked_at IS NULL"))[0].n;
    const res = await ok(call('POST', '/api/admin/room-bgs/delete', { id: 'rb-yildiz' }, admin.session), 'sil');
    assert.equal(res.holders, earlier);
    const after = { a: await coins(a), c: await coins(c) };
    // a: the term not started yet in full, the running one nearly in full; c: about half.
    assert.ok(after.a - before.a >= 1_398 && after.a - before.a <= 1_400, `a iade ${after.a - before.a}`);
    assert.ok(after.c - before.c >= 349 && after.c - before.c <= 351, `c iade ${after.c - before.c}`);
    const rows = await q("SELECT l.amount, l.ref, l.channel, e.revoked_why FROM ledger l JOIN entitlements e ON l.ref = 'roombg:' || e.id || ':iade' WHERE e.user_id = $1 ORDER BY l.id", [a.user.id]);
    assert.equal(rows.length, 2);
    for (const r of rows) {
      assert.match(r.ref, /^roombg:\d+:iade$/);
      assert.equal(r.revoked_why, 'kaldırıldı');
      assert.equal(r.channel, null, 'iade yeni jeton değil');
    }
    const ra = await decor(a);
    assert.deepEqual([ra.pick, ra.showing.kind], [null, 'free']);
    assert.equal(ra.paid.items.some((x) => x.sku === 'rb-yildiz'), false);
    const [audit] = await q("SELECT detail FROM audit_events WHERE action = 'room_bg.delete' ORDER BY id DESC LIMIT 1");
    assert.equal(audit.detail.refunded, res.refunded);
    assert.equal(audit.detail.refunds.reduce((s, x) => s + x.coins, 0), res.refunded);
    assert.equal((await q("SELECT refunded FROM room_bgs WHERE id = 'rb-yildiz'"))[0].refunded, String(res.refunded));
    await refused(call('POST', '/api/admin/room-bgs/delete', { id: 'rb-yildiz' }, admin.session), 404);
    // Gone: not sold, not in the catalog, not in the panel.
    assert.equal((await refused(buy(a, { sku: 'rb-yildiz', price: 700, days: 30, bgs: 2 }), 409)).code, 'gone');
    assert.equal((await catalog()).roomBgs.items.some((x) => x.id === 'rb-yildiz'), false);
    assert.equal(await itemOf('rb-yildiz'), undefined);

    // For good: in full. The admin's file goes with it.
    const res2 = await ok(call('POST', '/api/admin/room-bgs/delete', { id: own.id }, admin.session), 'süresiz sil');
    assert.ok(res2.refunded >= 500);
    assert.equal(await coins(b), 20_000);
    assert.equal(await stillThere(own.art.url), false);
    assert.equal((await decor(b)).showing.kind, 'free');

    // A free one: the rooms that show it go back to the theme's stage.
    const orman = (await panel()).find((x) => x.name === 'Orman');
    await ok(call('POST', '/api/rooms/decor/pick', { room: c.room, pick: 'free', bgId: orman.id, bgs: 2 }, c.session), 'orman');
    const res3 = await ok(call('POST', '/api/admin/room-bgs/delete', { id: orman.id }, admin.session), 'ücretsiz sil');
    assert.deepEqual([res3.holders, res3.refunded], [0, 0]);
    assert.ok(res3.rooms >= 1);
    assert.equal((await decor(c)).bgId, null);

    // Reset brings the app's own back, as the app has it (not on sale on a server without ROOM_BG_PREVIEW).
    const back = (await ok(call('POST', '/api/admin/room-bgs/reset', { id: 'rb-yildiz' }, admin.session), 'geri getir')).item;
    assert.deepEqual([back.name, back.price, back.days, back.sale, back.holders], [ROOM_BGS.get('rb-yildiz').name, 600, 30, false, 0]);
    // The audit says what was refunded to whom.
    assert.deepEqual((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'room_bg.delete'"))[0].n, 3);
  });
});
