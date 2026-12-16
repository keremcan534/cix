// Özel oda arka planı (Rütbe, RANK_CUSTOM_ROOM_BACKGROUND; room-decor.mjs, rank-media.mjs) against a real Postgres and
// a stand-in bucket: a Marki owner's own picture becomes the room's background for free while the Rütbe runs (no coins
// move, never past the Rütbe's end nor the normal term), checked from its bytes; the paid purchase is unchanged and
// isn't open while a Rütbe term runs; the term ends with the Rütbe or a suspension; staff take the picture down; two
// at once start one term. The money checks run at the end (harness.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { CDN, bucketEnv, png, standInBucket } from './stand-in-bucket.mjs';

const S3_PORT = 28000 + (process.pid % 900);
const { stored } = standInBucket(S3_PORT);
const h = startApi({ ...bucketEnv(S3_PORT), RANK_MEDIA_SWEEP_MS: '300', ROOM_DECOR_SWEEP_MS: '300' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];
async function member(name, tier) {
  const u = await signUp(name);
  if (tier) {
    await h.credit(u.user.id, PRICE[tier - 1]);
    await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
  }
  return u;
}
/** A picture in the bucket as the phone puts it (roombg/<me>/…). */
function picture(u, body = png(270, 480), type = 'image/png') {
  const key = `roombg/${u.user.id}/${rnd(8)}.png`;
  stored.set(key, { body, type });
  return { key, url: `${CDN}/${key}` };
}
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const coins = async (u) => (await call('GET', '/api/me', null, u.session))[1].user.coins;
const openRoom = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Arka ${rnd(2)}` }, owner.session), 'oda')).room.id;
const roomOf = async (id, who) => (await ok(call('GET', `/api/room?id=${id}`, null, who.session), 'oda')).room;
const byRank = (u, room, f) => call('POST', '/api/rooms/decor/custom/rank', { room, url: f.url, bgs: 2 }, u.session);
const paid = (u, room, f, extra = {}) => call('POST', '/api/rooms/decor/custom', { room, url: f.url, price: 5_000, ref: rnd(6), ...extra }, u.session);
const rankEnd = async (u) => (await q("SELECT max(ends_at) AS e FROM entitlements WHERE user_id = $1 AND kind = 'noble' AND revoked_at IS NULL", [u.user.id])).rows[0].e;

describe('Özel oda arka planı (Rütbe)', () => {
  test('Marki: ücretsiz, jeton hareket etmez; süre rütbenin bitişini geçmez; tekrar istek "replay"; süre içinde değişir', async () => {
    const owner = await member('Arka Marki', 4);
    const id = await openRoom(owner);
    const before = await coins(owner);
    const f = picture(owner);
    const j = await ok(byRank(owner, id, f), 'rütbe arka planı');
    assert.equal(j.replay, false);
    assert.equal(j.room.background.kind, 'custom');
    assert.deepEqual([j.decor.custom.rank, j.decor.custom.rankRight.status, j.decor.custom.url !== null], [true, 'quota_exhausted', true]);
    assert.equal(await coins(owner), before, 'jeton hareket etmez');
    const row = (await q('SELECT custom_until, custom_price, custom_ref FROM room_decor WHERE owner = $1', [owner.user.id])).rows[0];
    assert.equal(Number(row.custom_price), 0);
    assert.match(row.custom_ref, /^rank:/);
    assert.ok(row.custom_until.getTime() <= (await rankEnd(owner)).getTime(), 'rütbenin bitişini geçmez');
    assert.ok(row.custom_until.getTime() <= Date.now() + 30 * 86_400_000 + 5000, 'normal süreyi geçmez');
    const other = await signUp('Arka Bakan');
    assert.equal((await roomOf(id, other)).background.kind, 'custom');
    // The same request again (its answer lost): done.
    assert.equal((await ok(byRank(owner, id, f), 'tekrar')).replay, true);
    const a = await q("SELECT detail FROM audit_events WHERE actor = $1 AND action = 'rank.room_background'", [owner.user.id]);
    assert.equal(a.rowCount, 1);
    // Inside the term: the paid route only replaces the picture, for free; a new purchase isn't open.
    const f2 = picture(owner);
    const ch = await ok(paid(owner, id, f2), 'değiştir');
    assert.deepEqual([ch.charged, await coins(owner)], [false, before]);
    assert.ok(await until(() => !stored.has(f.key)), 'eski görsel silinir');
    assert.equal((await byRank(owner, id, picture(owner)))[1].code, 'already_running');
    // The paid purchase of an owner without a term is as it was (room-decor.test.mjs covers it in full).
    const buyer = await member('Ödeyen Sahip', 0);
    const bid = await openRoom(buyer);
    await h.credit(buyer.user.id, 5_000);
    const bought = await ok(paid(buyer, bid, picture(buyer)), 'satın al');
    assert.deepEqual([bought.charged, bought.decor.custom.rank, await coins(buyer)], [true, false, 0]);
  });

  test('ret: Kont, sahip olmayan, başkasının dosyası, resim olmayan dosya, çok küçük resim, ücretli süre sürerken', async () => {
    const kont = await member('Arka Kontu', 3);
    const kid = await openRoom(kont);
    const kf = picture(kont);
    const [st, j] = await byRank(kont, kid, kf);
    assert.deepEqual([st, j.code], [403, 'rank_required']);
    assert.match(j.error, /Markiz ve üzeri/);
    assert.ok(await until(() => !stored.has(kf.key)), 'reddedilen görsel silinir');

    const owner = await member('Ret Marki', 4);
    const id = await openRoom(owner);
    const stranger = await member('Yabancı Marki', 4);
    await openRoom(stranger);
    assert.equal((await byRank(stranger, id, picture(stranger)))[0], 403, 'yalnız sahibi');
    assert.equal((await byRank(owner, id, picture(stranger)))[0], 400, 'başkasının dosyası');
    const fake = picture(owner, Buffer.from('bu bir resim değil'.repeat(20)));
    const [fst, fj] = await byRank(owner, id, fake);
    assert.deepEqual([fst, fj.code], [400, 'bad_image']);
    assert.ok(await until(() => !stored.has(fake.key)));
    assert.equal((await byRank(owner, id, picture(owner, png(100, 100))))[1].code, 'bad_image', 'çok küçük');
    assert.equal((await roomOf(id, owner)).background.kind, 'free');

    // A paid term running: the Rütbe doesn't start another one.
    const payer = await member('Ödemiş Marki', 4);
    const pid = await openRoom(payer);
    await h.credit(payer.user.id, 5_000);
    await ok(paid(payer, pid, picture(payer)), 'ücretli');
    const [pst, pj] = await byRank(payer, pid, picture(payer));
    assert.deepEqual([pst, pj.code], [409, 'already_running']);
    // The paid term isn't cut by the Rütbe's checks.
    const until0 = (await q('SELECT custom_until FROM room_decor WHERE owner = $1', [payer.user.id])).rows[0].custom_until;
    await new Promise((r) => setTimeout(r, 700));
    assert.equal((await q('SELECT custom_until FROM room_decor WHERE owner = $1', [payer.user.id])).rows[0].custom_until.getTime(), until0.getTime());
  });

  test('rütbe bitince ve askıya alınınca süre biter, görsel silinir; ardından ücretli alım açılır', async () => {
    const admin = await h.account(`Arka Yöneticisi ${rnd(3)}`, 'admin');
    const other = await signUp('Süre Bakanı');
    const short = await signUp('Kısa Marki');
    await q(
      `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, actor)
       VALUES ($1, 'noble-4', 'noble', 4, 0, now() - interval '1 day', now() + interval '6 seconds', 'admin', $2, $3)`,
      [short.user.id, `admin:${rnd(8)}`, admin.user.id],
    );
    const sid = await openRoom(short);
    const f = picture(short);
    await ok(byRank(short, sid, f), 'kısa');
    const end = await rankEnd(short);
    assert.equal((await q('SELECT custom_until FROM room_decor WHERE owner = $1', [short.user.id])).rows[0].custom_until.getTime(), end.getTime(), 'bitişi rütbeninki');
    await new Promise((r) => setTimeout(r, Math.max(0, end.getTime() - Date.now()) + 50));
    assert.equal((await roomOf(sid, other)).background.kind, 'free', 'rütbe bitince ücretsiz süslemeye döner');
    assert.ok(await until(() => !stored.has(f.key)), 'görsel silinir');
    // The paid purchase is open again, and charges as before.
    await h.credit(short.user.id, 5_000);
    const bought = await ok(paid(short, sid, picture(short)), 'satın al');
    assert.deepEqual([bought.charged, bought.decor.custom.rank], [true, false]);

    const owner = await member('Askıya Alınan Marki', 5);
    const id = await openRoom(owner);
    const g = picture(owner);
    await ok(byRank(owner, id, g), 'arka plan');
    await ok(call('POST', '/api/admin/ranks/suspend', { userId: owner.user.id, reason: 'İnceleme' }, admin.session), 'askı');
    assert.ok(await until(async () => (await roomOf(id, other)).background.kind === 'free'), 'askıda biter');
    assert.ok(await until(() => !stored.has(g.key)));
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: owner.user.id, reason: 'Tamam' }, admin.session), 'askı kalktı');
    // Back: a new picture starts a new term.
    await ok(byRank(owner, id, picture(owner)), 'yeniden');
  });

  test('aynı anda iki istek tek süre başlatır; yönetim kaldırır (denetim kaydı); hesap silinince gider', async () => {
    const admin = await h.account(`Arka Moderatörü ${rnd(3)}`, 'admin');
    const owner = await member('Yarışan Dük', 5);
    const id = await openRoom(owner);
    const [a, b] = await Promise.all([byRank(owner, id, picture(owner)), byRank(owner, id, picture(owner))]);
    assert.deepEqual([a[0], b[0]].sort(), [200, 409]);
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE actor = $1 AND action = 'rank.room_background'", [owner.user.id])).rows[0].n, 1);
    const seen = await ok(call('GET', `/api/admin/rooms/background?room=${id}`, null, admin.session), 'bak');
    assert.deepEqual([seen.rank, seen.shown, !!seen.url], [true, true, true]);
    assert.equal((await ok(call('POST', '/api/admin/rooms/background/remove', { room: id, reason: 'Uygunsuz görsel' }, admin.session), 'kaldır')).removed, true);
    assert.equal((await roomOf(id, owner)).background.kind, 'free');
    const d = await ok(call('GET', `/api/rooms/decor?room=${id}&bgs=2`, null, owner.session), 'ayar');
    assert.deepEqual([d.decor.custom.rank, d.decor.custom.removed, d.decor.custom.rankRight.status], [false, true, 'available']);
    // A new picture after staff took one down: a new term from the Rütbe.
    await ok(byRank(owner, id, picture(owner)), 'yeni');
    await ok(call('DELETE', '/api/me', {}, owner.session), 'hesabı sil');
    assert.equal((await q('SELECT 1 FROM room_decor WHERE owner = $1', [owner.user.id])).rowCount, 0);
  });
});
