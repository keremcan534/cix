// İlişki Faz 5 against a real Postgres and a stand-in LiveKit: the couple's entrance in a voice room (once, within the
// window, both wanting it, the cooldown), the mic link's couples, İlişki Hediyeleri (partner only, from their level;
// hidden from older apps) and Bizim Hikâyemiz's chapters (opened by shared tasks, once each).
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const lkCalls = [];
// Who LiveKit itself says is in a room (`room|identity`), before its webhook reached the API; GetParticipant is a 404
// for anyone else, as LiveKit answers.
const lkHere = new Set();
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    lkCalls.push({ method, body: b });
    if (method === 'GetParticipant') {
      if (!lkHere.has(`${b.room}|${b.identity}`)) return res.writeHead(404, { 'content-type': 'application/json' }).end('{"code":"not_found"}');
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ identity: b.identity, attributes: {} }));
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  });
});
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));
const couplePackets = () =>
  lkCalls
    .filter((c) => c.method === 'SendData')
    .map((c) => ({ room: c.body.room, ...JSON.parse(Buffer.from(c.body.data, 'base64').toString('utf8')) }))
    .filter((p) => p.type === 'couple');

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${lk.address().port}`, REL_XP_MS: '200', REL_RANK_MS: '400', CUSTOM_GIFTS_POLL_MS: '200', LIVE_POLL_MS: '200' });
const { call } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const adult = async (name) => {
  const u = await h.signUp(name);
  await h.sql.query("UPDATE users SET birth_date = '1996-03-03', created_at = now() - interval '10 days' WHERE id = $1", [u.user.id]);
  return u;
};
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j?.error ?? ''}`);
  return j;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const v = await fn();
    if (v) return v;
  }
  assert.fail(`beklenen olmadı: ${what}`);
}
let admin = null;
async function adminSession() {
  if (!admin) {
    admin = await h.signUp('Yönetici');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  }
  return admin.session;
}
async function setLive(changes) {
  const s = await adminSession();
  const [, view] = await call('GET', '/api/admin/live-settings', null, s);
  await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Faz 5 testi', baseV: view.v, confirm: true }, s), 'canlı ayar');
}
async function couple(name) {
  const [a, b] = await Promise.all([adult(`${name}1`), adult(`${name}2`)]);
  const r = await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, a.session), 'teklif');
  await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, b.session), 'kabul');
  return { a, b, id: r.bond.id };
}
async function toLevel(c, level) {
  const need = [0, 0, 500, 1500, 5000, 15000][level];
  const have = (await q('SELECT xp::int FROM bonds WHERE id = $1', [c.id]))[0].xp;
  if (need > have) await ok(call('POST', '/api/admin/relationships/xp', { id: c.id, amount: need - have, reason: 'Faz 5 seviyesi' }, await adminSession()));
  await until(async () => (await q('SELECT heart_level FROM bonds WHERE id = $1', [c.id]))[0].heart_level >= level, `Lv${level}`);
}
const sign = (body) => {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const hp = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'testkey', nbf: now - 5, exp: now + 300, sha256: crypto.createHash('sha256').update(body).digest('base64') })}`;
  return `${hp}.${crypto.createHmac('sha256', 'testsecret').update(hp).digest('base64url')}`;
};
const joined = (room, u) => {
  const body = JSON.stringify({ event: 'participant_joined', id: `EV_${rnd(4)}`, createdAt: String(Math.floor(Date.now() / 1000)), room: { name: room }, participant: { identity: u.user.id, sid: `PA_${rnd(4)}` } });
  return call('POST', '/api/livekit/webhook', body, null, { authorization: sign(body), 'content-type': 'application/webhook+json' });
};

describe('İlişki Faz 5', () => {
  test('çift girişi: Lv5, süre içinde, ikisi de isterse bir kez; bekleme; tercihi kapalıysa yok', async () => {
    const c = await couple('Giriş');
    const owner = await adult('Odacı');
    const room = `oda-${(await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(3)}` }, owner.session))).room.id}`;
    await joined(room, c.a);
    await joined(room, c.b);
    await wait(300);
    assert.equal(couplePackets().length, 0, 'Lv5 altında oynamaz');
    await toLevel(c, 5);
    await q('DELETE FROM room_presence WHERE room = $1', [room]);
    await joined(room, c.a);
    assert.equal((await joined(room, c.b))[0], 200);
    await until(async () => couplePackets().length === 1, 'çift girişi');
    const p = couplePackets()[0];
    assert.deepEqual([p.room, p.level, [p.a, p.b].sort()], [room, 5, [c.a.user.id, c.b.user.id].sort()]);
    await joined(room, c.b);
    await wait(300);
    assert.equal(couplePackets().length, 1, 'bekleme süresinde tekrar oynamaz');
    // Out of the window (the partner came long before): nothing.
    const room2 = `oda-${(await ok(call('POST', '/api/rooms', { title: `İkinci ${rnd(3)}` }, (await adult('Odacı2')).session))).room.id}`;
    await joined(room2, c.a);
    await q("UPDATE room_presence SET joined_at = now() - interval '2 minutes' WHERE room = $1", [room2]);
    await joined(room2, c.b);
    await wait(300);
    assert.equal(couplePackets().length, 1, 'süre dışında oynamaz');
    // One of them doesn't want it played: nothing.
    await ok(call('PATCH', '/api/relationships/prefs', { entryEffect: false }, c.b.session));
    await q('DELETE FROM room_presence WHERE room = $1', [room2]);
    await joined(room2, c.a);
    await joined(room2, c.b);
    await wait(300);
    assert.equal(couplePackets().length, 1, 'tercih kapalı');
  });

  test('mikrofon bağlantısı: Lv4 ve ikisinin tercihiyle; başka biriyle eşleşme yok; yalnız aynı odadakine, engel ve gizli bağlar göstermez', async () => {
    const c = await couple('Mik');
    const other = await adult('Yabancı');
    const both = [c.a.user.id, c.b.user.id];
    const ask = async (ids, who = other) => (await ok(call('GET', `/api/relationships/pairs?users=${ids.join(',')}`, null, who.session))).pairs;
    const room = `oda-${(await ok(call('POST', '/api/rooms', { title: `Mik ${rnd(3)}` }, (await adult('Mik Odacı')).session))).room.id}`;
    for (const u of [c.a, c.b, other]) await joined(room, u);
    assert.deepEqual(await ask([...both, other.user.id]), [], 'Lv4 altında yok');
    await toLevel(c, 4);
    const pairs = await ask([c.a.user.id, 'uydurma', c.b.user.id, other.user.id]);
    assert.equal(pairs.length, 1);
    assert.deepEqual([pairs[0].level, [pairs[0].a, pairs[0].b].sort()], [4, [...both].sort()]);
    assert.deepEqual(await ask([c.a.user.id, other.user.id]), [], 'partner mikrofonda değilse yok');
    // Only someone in the couple's room: in no room, or in another one, they learn nothing.
    const away = await adult('Uzaktaki');
    assert.deepEqual(await ask(both, away), [], 'hiçbir odada olmayan');
    const room2 = `oda-${(await ok(call('POST', '/api/rooms', { title: `Öbür ${rnd(3)}` }, away.session))).room.id}`;
    await joined(room2, away);
    assert.deepEqual(await ask(both, away), [], 'başka odadaki');
    // Just come in, before LiveKit's webhook reached the API: LiveKit itself says they are there.
    lkHere.add(`${room}|${away.user.id}`);
    assert.equal((await ask(both, away)).length, 1, 'LiveKit odada diyor');
    lkHere.clear();
    // A block either way between the asker and one of them: nothing (as GET /api/relationships/of).
    await ok(call('POST', '/api/block', { to: other.user.id }, c.a.session), 'partner engeller');
    assert.deepEqual(await ask(both), [], 'engellenen görmez');
    await ok(call('POST', '/api/block', { to: other.user.id, block: false }, c.a.session), 'engel kalkar');
    await ok(call('POST', '/api/block', { to: c.b.user.id }, other.session), 'soran engeller');
    assert.deepEqual(await ask(both), [], 'engelleyen görmez');
    await ok(call('POST', '/api/block', { to: c.b.user.id, block: false }, other.session), 'engel kalkar');
    assert.equal((await ask(both)).length, 1, 'engel kalkınca');
    // One of them hides their bonds: nobody else sees it; the two themselves still do.
    await ok(call('POST', '/api/bonds/privacy', { hidden: true }, c.b.session), 'bağlarını gizler');
    assert.deepEqual(await ask(both), [], 'gizli bağlar');
    assert.equal((await ask(both, c.a)).length, 1, 'çiftin kendisi görür');
    await ok(call('POST', '/api/bonds/privacy', { hidden: false }, c.b.session), 'gizleme kalkar');
    assert.equal((await ask(both)).length, 1);
    await ok(call('PATCH', '/api/relationships/prefs', { micEffect: false }, c.a.session));
    assert.deepEqual(await ask([c.a.user.id, c.b.user.id]), [], 'tercih kapalı');
    await ok(call('PATCH', '/api/relationships/prefs', { micEffect: true }, c.a.session));
    await setLive({ rel_mic_link_on: 0 });
    assert.deepEqual(await ask([c.a.user.id, c.b.user.id]), [], 'Canlı ayarlardan kapalı');
    await setLive({ rel_mic_link_on: 1 });
    const lv = await ok(call('GET', '/api/relationships/levels', null, c.a.session));
    const at = (n) => lv.levels[n - 1].privileges.filter((p) => p.ready).map((p) => p.key);
    assert.deepEqual([at(2), at(4), at(5)], [['REL_BUBBLE'], ['REL_MIC_LINK', 'REL_CHAT_THEME'], ['REL_ENTRY', 'REL_GIFTS']]);
  });

  test('İlişki Hediyesi: yalnız partnere ve seviyesinden; eski uygulama görmez; hiçbir şey eksik kesilmez', async () => {
    const c = await couple('Hed');
    const other = await adult('Başkası');
    const s = await adminSession();
    // One of the app's gifts on the Çift shelf, on sale, at most 10.000 coins.
    const gift = (await call('GET', '/api/catalog?gifts=2&rel=1'))[1].gifts.find((g) => g.cat === 'couple' && !g.soon && g.price <= 10000);
    assert.ok(gift, 'Çift rafında hediye');
    await ok(call('POST', '/api/admin/gifts/update', { id: gift.id, relLevel: 5 }, s), 'ilişki hediyesi');
    assert.equal((await call('POST', '/api/admin/gifts/update', { id: gift.id, relLevel: 11 }, s))[0], 400);
    await until(async () => {
      const cat = (await call('GET', '/api/catalog?gifts=2&rel=1'))[1];
      return cat.gifts.find((g) => g.id === gift.id)?.relLevel === 5;
    }, 'katalogda seviye');
    const old = (await call('GET', '/api/catalog?gifts=2'))[1];
    assert.equal(old.gifts.some((g) => g.id === gift.id), false, 'eski uygulama görmez');
    for (const pack of [10000]) await ok(call('POST', '/api/wallet/test-topup', { amount: pack, ref: rnd(6) }, c.a.session));
    const send = (to) => call('POST', '/api/gifts/send', { giftId: gift.id, to: to.user.id, count: 1, price: gift.price, ref: rnd(6) }, c.a.session);
    const before = (await q('SELECT coins FROM users WHERE id = $1', [c.a.user.id]))[0].coins;
    const [st1, j1] = await send(other);
    assert.deepEqual([st1, j1.code], [409, 'partner_needed']);
    const [st2, j2] = await send(c.b);
    assert.deepEqual([st2, j2.code, j2.level], [409, 'heart_level_needed', 5]);
    assert.equal((await q('SELECT coins FROM users WHERE id = $1', [c.a.user.id]))[0].coins, before, 'reddedilen gönderimde jeton düşmez');
    await toLevel(c, 5);
    await ok(send(c.b), 'Lv5 partnere');
    await ok(call('POST', '/api/admin/gifts/update', { id: gift.id, relLevel: 0 }, s), 'geri al');
  });

  test('Bizim Hikâyemiz: görevler bölümleri bir kez açar; kart ve bildirim', async () => {
    const c = await couple('Hik');
    // Six tasks of before, then today's visit by both makes the seventh: chapters 1 and 2 open.
    for (let i = 0; i < 6; i++) await q("INSERT INTO relationship_task_done (bond_id, task, period) VALUES ($1, 'visit', current_date - $2::int - 1)", [c.id, i]);
    let me = (await ok(call('GET', '/api/relationships/me', null, c.a.session))).relationship;
    assert.deepEqual([me.story.done, me.story.chapters.filter((x) => x.open).length], [6, 0]);
    await ok(call('POST', '/api/relationships/visit', {}, c.a.session));
    await ok(call('POST', '/api/relationships/visit', {}, c.b.session));
    await until(async () => (await q("SELECT count(*)::int AS n FROM relationship_memories WHERE bond_id = $1 AND kind = 'story'", [c.id]))[0].n === 2, 'iki bölüm');
    me = (await ok(call('GET', '/api/relationships/me', null, c.b.session))).relationship;
    assert.deepEqual(me.story.chapters.map((x) => x.open), [true, true, false, false, false]);
    // Written after the chapter, one person at a time.
    await until(async () => (await q('SELECT count(*)::int AS n FROM team_notices WHERE ref = $1', [`rel-story:${c.id}:2`]))[0].n === 2, 'ikisine de bildirim');
    const col = await ok(call('GET', '/api/relationships/collection', null, c.a.session));
    assert.deepEqual(col.story.map((x) => x.title), ['İlk Karşılaşma', 'Birlikte İlk Adımlar']);
    await wait(500);
    assert.equal((await q("SELECT count(*)::int AS n FROM relationship_memories WHERE bond_id = $1 AND kind = 'story'", [c.id]))[0].n, 2, 'bir kez');
  });
});
