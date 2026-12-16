// Rütbe Emojileri (rank-emoji.mjs) against a real Postgres and a fake LiveKit: a tier opens the first N of the 20 (3 / 6
// / 10 / 15 / all, the matrix's quota); a room send is checked and announced by the server itself; a private message
// carrying one is refused before it is stored; the right ends with the Rütbe; older apps get the 20 as a taken-off pack
// with their pictures' addresses; every picture is there.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { rnd, startApi } from './harness.mjs';

const lkCalls = [];
const LK_PORT = 23000 + (process.pid % 900);
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    lkCalls.push({ method: req.url.split('/').pop(), body: JSON.parse(body || '{}') });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  });
});
await new Promise((r) => lk.listen(LK_PORT, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const OWN = 'https://api.example.test';
const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}`, PUBLIC_URL: OWN });
const { call, signUp } = h;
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
    await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe');
  }
  return u;
}
const list = (u) => ok(call('GET', '/api/ranks/emoji', null, u.session), 'rütbe emojileri');
const roomOf = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Rütbe ${rnd(2)}` }, owner.session), 'oda')).room.id;
const sendRoom = (u, room, id, seat = false) => call('POST', '/api/rooms/rank-emoji', { room, id, seat }, u.session);
const dm = (u, to, text, ref = rnd(8)) => call('POST', '/api/messages', { to: to.user.id, text, ref }, u.session);
const packets = (from) =>
  lkCalls
    .slice(from)
    .filter((c) => c.method === 'SendData')
    .map((c) => ({ room: c.body.room, ...JSON.parse(Buffer.from(c.body.data, 'base64').toString('utf8')) }))
    .filter((p) => p.type === 'rankEmoji');
const until = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
};

describe('Rütbe Emojileri', () => {
  test('kademe ilk N emojiyi açar (3 / 6 / 10 / 15 / hepsi); kilitlinin kademesi yazılı', async () => {
    const none = await member('Emojisiz', 0);
    const l0 = await list(none);
    assert.equal(l0.emoji.length, 20);
    assert.equal(l0.status, 'rank_required');
    assert.ok(l0.emoji.every((e) => !e.open));
    assert.deepEqual(l0.emoji.map((e) => e.minTier), [1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5]);
    assert.equal(l0.emoji[6].minTierName, 'Kont');
    assert.equal(l0.emoji[0].art, `${OWN}/api/fx/art/rank-emoji/rutbe-kalkan.webp`);
    for (const [tier, n] of [[1, 3], [2, 6], [3, 10], [4, 15], [5, 20]]) {
      const u = await member(`Kademe ${tier}`, tier);
      const l = await list(u);
      assert.equal(l.tier, tier);
      assert.equal(l.emoji.filter((e) => e.open).length, n, `kademe ${tier}`);
      assert.ok(l.emoji.slice(0, n).every((e) => e.open), 'sırayla açılır');
    }
  });

  test('her emojinin resmi var ve sunucu onu yollar', async () => {
    const dir = path.join(import.meta.dirname, '..', 'art', 'rank-emoji');
    const u = await signUp('Resim Bakan');
    for (const e of (await list(u)).emoji) {
      const buf = fs.readFileSync(path.join(dir, `${e.id}.webp`));
      assert.equal(buf.toString('latin1', 8, 12), 'WEBP', e.id);
      assert.ok(buf.length < 160_000, `${e.id} küçük kalsın (${buf.length})`);
      const res = await fetch(`${h.base}/api/fx/art/rank-emoji/${e.id}.webp`, { method: 'HEAD' });
      assert.equal(res.status, 200, e.id);
    }
  });

  test('odada: sunucu denetler ve odaya kendisi duyurur; kilitliyi, rütbesizi, bilinmeyeni reddeder', async () => {
    const owner = await signUp('Emoji Odası');
    const room = await roomOf(owner);
    const sovalye = await member('Şövalye Gönderen', 1);
    const mark = lkCalls.length;
    await ok(sendRoom(sovalye, room, 'rutbe-gul', true), 'Şövalye 3. emoji');
    assert.ok(await until(() => packets(mark).length === 1));
    assert.deepEqual(packets(mark)[0], { room: `oda-${room}`, type: 'rankEmoji', id: 'rutbe-gul', from: sovalye.user.id, seat: true });

    const [st, j] = await sendRoom(sovalye, room, 'rutbe-yildiz');
    assert.deepEqual([st, j.code, j.requiredRank], [403, 'rank_required', 2]);
    assert.match(j.error, /Altın Yıldız emojisi Vikont ve üzeri rütbelerde açılır/);
    const none = await member('Rütbesiz Gönderen', 0);
    assert.equal((await sendRoom(none, room, 'rutbe-kalkan'))[1].code, 'rank_required');
    assert.equal((await sendRoom(sovalye, room, 'duygu-kahkaha'))[0], 400, 'rütbe emojisi değil');
    assert.equal((await sendRoom(sovalye, room, 'rutbe-gul', 'evet'))[0], 400);
    assert.equal((await sendRoom(sovalye, 'oda-yok', 'rutbe-gul'))[0], 400);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(packets(mark).length, 1, 'reddedilen duyurulmaz');
  });

  test('odadan atılan gönderemez', async () => {
    const owner = await signUp('Atan Sahip');
    const room = await roomOf(owner);
    const u = await member('Atılan Rütbeli', 5);
    await h.sql.query('INSERT INTO room_bans (room_id, user_id, by_user) VALUES ($1, $2, $3)', [room, u.user.id, owner.user.id]);
    assert.equal((await sendRoom(u, room, 'rutbe-kalkan', true))[0], 403);
  });

  test('özel mesajda: açık olan gider, kilitli olan kaydedilmeden reddedilir; düz metin ve başka çıkartma etkilenmez', async () => {
    const to = await signUp('Mesaj Alan');
    const vikont = await member('Vikont Yazan', 2);
    await ok(dm(vikont, to, '⟦rutbe-kupa⟧'), '6. emoji');
    const [st, j] = await dm(vikont, to, '⟦rutbe-muhur⟧');
    assert.deepEqual([st, j.code], [403, 'rank_required']);
    assert.match(j.error, /Kont ve üzeri/);
    const none = await member('Rütbesiz Yazan', 0);
    assert.equal((await dm(none, to, 'merhaba ⟦rutbe-kalkan⟧'))[1].code, 'rank_required');
    await ok(dm(none, to, '⟦duygu-kahkaha⟧'), 'normal çıkartma');
    await ok(dm(none, to, 'rutbe-kalkan yazısı'), 'düz metin');
    const stored = await h.sql.query("SELECT count(*)::int AS n FROM messages WHERE body LIKE '%rutbe-muhur%' OR (sender = $1 AND body LIKE '%⟦rutbe-%')", [none.user.id]);
    assert.equal(stored.rows[0].n, 0, 'reddedilen saklanmaz');
  });

  test('rütbe bitince hak biter; gerçekleşmiş mesajın tekrarı yine yanıtlanır', async () => {
    const to = await signUp('Bitiş Alıcısı');
    const u = await member('Biten Şövalye', 1);
    const ref = rnd(8);
    await ok(dm(u, to, '⟦rutbe-kalkan⟧', ref), 'ilk');
    // A term is never changed, only revoked (entitlements_guard): the bought one goes, an ended staff term stays.
    await h.sql.query("UPDATE entitlements SET revoked_at = now(), revoked_why = 'destek' WHERE user_id = $1 AND kind = 'noble' AND revoked_at IS NULL", [u.user.id]);
    await h.sql.query(
      `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref)
       VALUES ($1, 'noble-1', 'noble', 1, 0, now() - interval '40 days', now() - interval '1 minute', 'admin', $2)`,
      [u.user.id, `admin:${rnd(8)}`],
    );
    const [st, j] = await dm(u, to, '⟦rutbe-kalkan⟧', ref);
    assert.equal(st, 200, `tekrar: ${j.error}`);
    assert.equal(j.replay, true);
    const [st2, j2] = await dm(u, to, '⟦rutbe-kalkan⟧');
    assert.deepEqual([st2, j2.code], [403, 'rank_expired']);
    const l = await list(u);
    assert.equal(l.status, 'expired');
    assert.ok(l.emoji.every((e) => !e.open));
  });

  test('eski uygulama: katalogda kapalı paket olarak, resim adresleriyle; yönetimin listesinde yok', async () => {
    const cat = await ok(call('GET', '/api/catalog?emoji=1'), 'katalog');
    const pack = cat.emoji.packs.find((p) => p.id === 'rutbe');
    assert.equal(pack.off, true, 'hiçbir panelde sunulmaz');
    assert.equal(pack.custom, true);
    assert.equal(pack.stickers.length, 20);
    assert.deepEqual(pack.stickers[0], { id: 'rutbe-kalkan', name: 'Şövalye Kalkanı', emoji: '🛡️', art: { url: `${OWN}/api/fx/art/rank-emoji/rutbe-kalkan.webp`, kind: 'image' }, custom: true });
    const plain = await ok(call('GET', '/api/catalog'), 'eski katalog');
    assert.equal(plain.emoji, undefined, 'emoji listesini istemeyen almaz');
    const admin = await h.account(`Emoji Yöneticisi ${rnd(3)}`, 'admin');
    const packs = (await ok(call('GET', '/api/admin/emoji', null, admin.session), 'yönetim')).packs;
    assert.ok(!packs.some((p) => p.id === 'rutbe'), 'Yönetim › Emojiler yönetmez');
    assert.equal((await call('POST', '/api/shop/buy', { sku: 'pack-rutbe', price: 0, ref: rnd(8) }, admin.session))[0] >= 400, true, 'satılmaz');
  });

  test('yönetim kotayı değiştirince sıra ona göre açılır', async () => {
    const admin = await h.account(`Matris Yöneticisi ${rnd(3)}`, 'admin');
    const v = await ok(call('GET', '/api/admin/ranks/privileges', null, admin.session), 'matris');
    const doc = structuredClone(v.doc);
    doc.privileges.RANK_PREMIUM_EMOJI.tiers[0].quota = 1;
    await ok(call('POST', '/api/admin/ranks/privileges/save', { doc, rev: v.rev }, admin.session), 'kaydet');
    try {
      const u = await member('Tek Emojili', 1);
      assert.equal((await list(u)).emoji.filter((e) => e.open).length, 1);
      const to = await signUp('Kota Alıcısı');
      assert.equal((await dm(u, to, '⟦rutbe-kilic⟧'))[1].code, 'rank_required');
      await ok(dm(u, to, '⟦rutbe-kalkan⟧'), 'ilk emoji');
    } finally {
      const now = await ok(call('GET', '/api/admin/ranks/privileges', null, admin.session), 'matris');
      await ok(call('POST', '/api/admin/ranks/privileges/reset', { rev: now.rev }, admin.session), 'sıfırla');
    }
  });
});
