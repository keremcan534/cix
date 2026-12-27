// İlişki Deneyimi (İDP) and the Kalp Seviyesi (relationship-xp.mjs, 152; docs/ILISKI_SISTEMI_PLAN.md, Faz 2) against
// a real Postgres: gifts with their cap and the day's total, chat, visits, a valid day, time together in a room, a
// level reached (told once, celebrated once on each phone), a refunded gift's points taken back, staff's correction,
// and nothing for an ended relationship.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ BOND_SWEEP_MS: '300', REL_XP_MS: '200' });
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
  await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'İDP testi', baseV: view.v, confirm: true }, s), 'canlı ayar');
}
async function couple() {
  const [a, b] = await Promise.all([adult('A'), adult('B')]);
  const r = await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, a.session), 'teklif');
  await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, b.session), 'kabul');
  return { a, b, id: r.bond.id };
}
const bond = async (id) => (await q('SELECT xp::int, heart_level, heart_said FROM bonds WHERE id = $1', [id]))[0];
const today = async (id) => (await q("SELECT * FROM relationship_days WHERE bond_id = $1 AND day = (now() AT TIME ZONE 'Europe/Istanbul')::date", [id]))[0];
const settled = (id) => until(async () => (await q('SELECT count(*)::int AS n FROM relationship_xp_events WHERE bond_id = $1 AND granted IS NULL', [id]))[0].n === 0 && true, 'olaylar işlendi');
const topUp = async (s, amount) => {
  for (const pack of [10000, 5000, 1000]) for (; amount >= pack; amount -= pack) await ok(call('POST', '/api/wallet/test-topup', { amount: pack, ref: rnd(6) }, s), 'yükleme');
};
/** A gift of `coins`: Seni Seviyorum (h3, 500 coins; off the shelves but sendable, catalog.mjs) × coins / 500. */
async function giftCoins(from, to, coins) {
  // The counts a gift may go in (gifts.mjs GIFT_COUNTS), the biggest first.
  for (let n = coins / 500; n > 0; ) {
    const count = [250, 100, 50, 25, 10, 5, 1].find((c) => c <= n);
    await ok(call('POST', '/api/gifts/send', { to: to.user.id, giftId: 'h3', count, price: 500, ref: rnd(6) }, from.session), 'hediye');
    n -= count;
  }
}

describe('İlişki Deneyimi ve Kalp Seviyesi', () => {
  // The mechanics with the first numbers (29 Nov 2026); the owners' table of 6 Dec 2026 and its losses are
  // relationship-decay.test.mjs's.
  before(() =>
    setLive({
      rel_xp_visit: 10, rel_cap_visit: 10, rel_xp_chat: 20, rel_cap_chat: 20, rel_chat_min: 3, rel_xp_room: 10, rel_cap_room: 60, rel_room_unit_min: 10,
      rel_cap_voice: 40, rel_xp_task: 30, rel_cap_task: 90, rel_gift_coins: 100, rel_cap_gift: 100,
    }),
  );
  test('hediye: her 100 jeton 1 İDP, günde en çok 100; günlük toplam sınırı da geçerli; eski uygulamaya bağ satırında seviye', async () => {
    const { a, b, id } = await couple();
    await topUp(a.session, 21000);
    await giftCoins(a, b, 5000);
    await settled(id);
    assert.equal((await bond(id)).xp, 50, '5.000 jeton 50 İDP');
    await giftCoins(a, b, 7000);
    await settled(id);
    assert.equal((await bond(id)).xp, 100, 'günlük hediye sınırı 100');
    const d = await today(id);
    assert.deepEqual([Number(d.gift_coins), d.xp_gift, d.xp, d.act_a, d.act_b], [12000, 100, 100, true, false]);
    // The same gift's event never counts twice.
    const before = (await q('SELECT count(*)::int AS n FROM relationship_xp_events WHERE bond_id = $1', [id]))[0].n;
    const [, list] = await call('GET', '/api/bonds', null, a.session);
    assert.deepEqual([list.bonds[0].heartLevel, list.bonds[0].xp], [1, 100]);
    // Others see the Kalp Seviyesi (a relationship shows only it), never the İDP; none when a partner hides the level.
    const looker = await adult('Bakan');
    const [, seen] = await call('GET', `/api/bonds?user=${a.user.id}`, null, looker.session);
    assert.deepEqual([seen.bonds[0].relationship, seen.bonds[0].heartLevel, seen.bonds[0].xp], [true, 1, undefined], 'başkası yalnız Kalp seviyesini görür');
    const [, room] = await call('POST', '/api/bonds/among', { ids: [a.user.id, b.user.id] }, looker.session);
    assert.deepEqual([room.bonds[0].relationship, room.bonds[0].heartLevel], [true, 1], 'odada da Kalp seviyesi');
    await ok(call('PATCH', '/api/relationships/prefs', { showLevel: false }, b.session), 'seviyeyi gizle');
    const [, hid] = await call('GET', `/api/bonds?user=${a.user.id}`, null, looker.session);
    const [, hidRoom] = await call('POST', '/api/bonds/among', { ids: [a.user.id, b.user.id] }, looker.session);
    assert.deepEqual([hid.bonds[0].heartLevel, hidRoom.bonds[0].heartLevel], [null, null], 'partner gizleyince seviye görünmez');
    const [, own] = await call('GET', '/api/bonds', null, a.session);
    assert.equal(own.bonds[0].heartLevel, 1, 'ikisi kendi seviyesini görür');
    assert.equal((await q('SELECT count(*)::int AS n FROM relationship_xp_events WHERE bond_id = $1', [id]))[0].n, before);
    // The day's total cap holds over every source.
    const other = await couple();
    await setLive({ rel_xp_daily_max: 30 });
    try {
      await topUp(other.a.session, 5000);
      await giftCoins(other.a, other.b, 5000);
      await settled(other.id);
      assert.equal((await bond(other.id)).xp, 30, 'günlük toplam 30');
    } finally {
      await setLive({ rel_xp_daily_max: null });
    }
  });

  test('bir arada işlenen birkaç olay, iki kişinin hesabını tutan bir işlemi (hediye, bağ bitirme) beklemez', async () => {
    const { a, b, id } = await couple();
    await settled(id);
    const before = (await bond(id)).xp;
    const c = await h.sql.connect();
    try {
      // A gift or an end between the two holds both accounts and then waits for the bond. The applier must not wait for
      // the accounts while it holds the bond: writing a bond twice in one transaction makes Postgres check its people's
      // rows again (a deadlock, found by money-fuzz.test.mjs).
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[a.user.id, b.user.id]]);
      await q(
        `INSERT INTO relationship_xp_events (bond_id, source, source_key, amount, day)
         SELECT $1, 'admin', $2 || n, n, (now() AT TIME ZONE 'Europe/Istanbul')::date FROM unnest(ARRAY[5, 6, 7]) n`,
        [id, `test:${rnd(6)}:`],
      );
      await until(async () => (await bond(id)).xp === before + 18, 'puanlar hesaplar tutulurken işlendi', 4000);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
    await settled(id);
    assert.equal((await bond(id)).xp, before + 18, 'her olay bir kez');
  });

  test('sohbet (ikisi de 3 mesaj), karşılıklı ziyaret ve geçerli gün: her biri günde bir kez', async () => {
    // The sources alone: the shared tasks these finish (Faz 4, their own İDP) are relationship-life.test.mjs's.
    await setLive({ rel_tasks_on: 0 });
    const { a, b, id } = await couple();
    const send = (s, to) => ok(call('POST', '/api/messages', { to: to.user.id, text: `merhaba ${rnd(4)}`, ref: rnd(6) }, s), 'mesaj');
    for (let i = 0; i < 3; i++) await send(a.session, b);
    await settled(id);
    assert.equal((await bond(id)).xp, 0, 'tek taraflı sohbet puan getirmez');
    for (let i = 0; i < 4; i++) await send(b.session, a);
    await until(async () => (await bond(id)).xp === 25, 'sohbet 20 + geçerli gün 5');
    await ok(call('POST', '/api/relationships/visit', null, a.session), 'ziyaret');
    await ok(call('POST', '/api/relationships/visit', null, a.session), 'ziyaret');
    await settled(id);
    assert.equal((await bond(id)).xp, 25, 'tek kişinin ziyareti puan getirmez');
    await ok(call('POST', '/api/relationships/visit', null, b.session), 'ziyaret');
    await until(async () => (await bond(id)).xp === 35, 'ziyaret 10');
    for (let i = 0; i < 3; i++) await send(a.session, b);
    // The count is written after the message's answer (messages.mjs messageXp): wait for all of them.
    const counts = async () => (await call('GET', '/api/relationships/me', null, a.session))[1].relationship.today.messages;
    await until(async () => (await counts()).me === 6, 'altı mesaj da sayıldı');
    await settled(id);
    assert.equal((await bond(id)).xp, 35, 'aynı gün ikinci sohbet ve gün puanı yok');
    const [, me] = await call('GET', '/api/relationships/me', null, a.session);
    const by = Object.fromEntries(me.relationship.today.sources.map((s) => [s.key, s.xp]));
    assert.deepEqual([by.chat, by.visit, by.day, me.relationship.today.xp], [20, 10, 5, 35]);
    assert.deepEqual(me.relationship.today.messages, { me: 6, partner: 4, need: 3 });
    assert.equal(me.relationship.recent[0].xp > 0, true);
    await setLive({ rel_tasks_on: 1 });
  });

  test('aynı sesli odada her 10 dakika: odanın dakikalık sayımı (LiveKit yoksa odadakiler listesi)', async () => {
    const { a, b, id } = await couple();
    const room = (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(3)}` }, a.session), 'oda')).room;
    for (const u of [a, b]) await q('INSERT INTO room_presence (room, identity, joined_at) VALUES ($1, $2, now()) ON CONFLICT DO NOTHING', [`oda-${room.id}`, u.user.id]);
    // 9 dk 50 sn birlikte: the next count (a minute) passes 10 minutes once.
    await q("INSERT INTO relationship_days (bond_id, day, room_sec) VALUES ($1, (now() AT TIME ZONE 'Europe/Istanbul')::date, 590)", [id]);
    await ok(call('POST', '/api/admin/room-rank/recompute', null, await adminSession()), 'sayım');
    await until(async () => (await bond(id)).xp === 15, 'oda 10 + geçerli gün 5');
    const d = await today(id);
    assert.ok(d.room_sec >= 600 && d.xp_room === 10 && d.voice_sec === 0, 'mikrofonsuz: sesli sohbet sayılmaz');
    await ok(call('POST', '/api/admin/room-rank/recompute', null, await adminSession()), 'sayım');
    await settled(id);
    assert.equal((await bond(id)).xp, 15, 'yeni 10 dakika dolmadan yeniden puan yok');
  });

  test('seviye atlama: eşik geçilince seviye yükselir, iki tarafa bir kez söylenir, her telefon bir kez kutlar', async () => {
    const { a, b, id } = await couple();
    const s = await adminSession();
    assert.equal((await call('POST', '/api/admin/relationships/xp', { id, amount: 490, reason: 'x' }, s))[0], 400, 'gerekçe gerekli');
    assert.equal((await call('POST', '/api/admin/relationships/xp', { id, amount: 490, reason: 'Test düzeltmesi' }, a.session))[0], 403);
    await ok(call('POST', '/api/admin/relationships/xp', { id, amount: 490, reason: 'Test düzeltmesi' }, s), 'düzeltme');
    await until(async () => (await bond(id)).xp === 490, 'düzeltme işlendi');
    assert.equal((await bond(id)).heart_level, 1);
    await topUp(a.session, 1000);
    await giftCoins(a, b, 1000);
    await until(async () => (await bond(id)).heart_level === 2, 'Lv2');
    for (const u of [a, b]) {
      const n = await until(async () => (await q("SELECT title, body FROM team_notices WHERE target = $1 AND ref = $2", [u.user.id, `bond:${id}:heart:2`]))[0], 'seviye bildirimi');
      assert.match(n.title, /Kalp Seviyesi 2: Yakınlaşma/);
      assert.match(n.body, /Tebrikler!/);
    }
    // Told after both notices are written: wait for it, not for the first notice only.
    await until(async () => (await bond(id)).heart_said === 2, 'iki tarafa söylendi');
    const [, mine] = await call('GET', '/api/relationships/me', null, b.session);
    assert.deepEqual([mine.relationship.heart.level, mine.relationship.heart.title, mine.relationship.heart.xp], [2, 'Yakınlaşma', 500]);
    assert.equal(mine.relationship.heart.next.xp, 1500);
    assert.deepEqual([mine.relationship.celebrate.from, mine.relationship.celebrate.to], [1, 2]);
    assert.ok(mine.relationship.celebrate.opened.some((p) => p.key === 'REL_BUBBLE'));
    await ok(call('POST', '/api/relationships/celebrated', { id, level: 2 }, b.session), 'kutlandı');
    assert.equal((await call('GET', '/api/relationships/me', null, b.session))[1].relationship.celebrate, null, 'yeniden açılınca kutlama yok');
    assert.ok((await call('GET', '/api/relationships/me', null, a.session))[1].relationship.celebrate, 'diğer telefon henüz kutlamadı');
    await ok(call('POST', '/api/relationships/celebrated', { id, level: 9 }, a.session), 'kutlandı');
    assert.equal((await q('SELECT heart_seen_a FROM bonds WHERE id = $1', [id]))[0].heart_seen_a, 2, 'olmayan seviye kutlanmaz');
    const audits = await q("SELECT detail FROM audit_events WHERE action = 'relationship.xp' AND detail->>'relationship' = $1", [String(id)]);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].detail.reason, 'Test düzeltmesi');
    const [, card] = await call('GET', `/api/relationships/of?user=${a.user.id}`, null, (await adult('C')).session);
    assert.equal(card.relationship.heart.level, 2, 'profilde kalp seviyesi');
    assert.deepEqual(card.relationship.perks, [], 'Lv2: özel kart yok');
    await ok(call('POST', '/api/admin/relationships/xp', { id, amount: 1000, reason: 'Kart denemesi' }, s), 'Lv3');
    await until(async () => (await bond(id)).heart_level === 3, 'Lv3');
    const [, card3] = await call('GET', `/api/relationships/of?user=${a.user.id}`, null, (await adult('C3')).session);
    assert.deepEqual(card3.relationship.perks, ['REL_CARD', 'REL_LINK_MOTION'], 'Lv3: özel kart ve hareketli bağlantı');
    await ok(call('PATCH', '/api/relationships/prefs', { showLevel: false }, b.session));
    const hidden = (await call('GET', `/api/relationships/of?user=${a.user.id}`, null, (await adult('D')).session))[1].relationship;
    assert.deepEqual([hidden.heart, hidden.perks], [null, []], 'gizlenince seviye de kart da yok');
    assert.deepEqual((await call('GET', `/api/relationships/of?user=${a.user.id}`, null, b.session))[1].relationship.perks.length, 2, 'ikisi kendi kartını görür');
    const [, levels] = await call('GET', '/api/relationships/levels', null, a.session);
    assert.deepEqual(levels.levels.map((l) => l.xp), [0, 500, 1500, 5000, 15000, 45000, 60000, 90000, 135000, 200000]);
    assert.equal(levels.levels[9].title, 'Efsanevi Aşk');
  });

  test('iade edilen hediyenin İDP\'si geri alınır; teklif hediyesi ilk günün hediyesidir; biten ilişki puan almaz', async () => {
    const s = await adminSession();
    const [a, b] = await Promise.all([adult('Alıcı'), adult('Veren')]);
    // A paid proposal (bag-cift): its coins count on the first day.
    await topUp(b.session, 5000);
    const [, cat] = await call('GET', '/api/catalog?gifts=2&family=1');
    const ring = cat.relationship.proposalGifts.find((g) => g.id === 'bag-cift');
    const r = await ok(call('POST', '/api/bonds/request', { to: a.user.id, kind: 'cift', gift: 'bag-cift', price: ring.price, ref: rnd(6) }, b.session), 'teklif');
    await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, a.session), 'kabul');
    const id = r.bond.id;
    await until(async () => (await bond(id)).xp === Math.floor(ring.price / 100), 'teklif hediyesi İDP');
    // A gift paid with a store purchase, then the purchase refunded: its İDP goes.
    await ok(call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_5000', transactionId: rnd(8) }, b.session), 'satın alma');
    await giftCoins(b, a, 3000);
    await until(async () => (await bond(id)).xp === Math.floor(ring.price / 100) + 30, 'hediye 30');
    const p = (await q('SELECT id FROM purchases WHERE user_id = $1', [b.user.id]))[0];
    await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, s), 'iade');
    await until(async () => (await bond(id)).xp === Math.floor(ring.price / 100), 'iade düzeltmesi');
    const rev = await q("SELECT granted FROM relationship_xp_events WHERE bond_id = $1 AND source_key LIKE 'gift-rev:%'", [id]);
    assert.equal(rev.reduce((n, x) => n + x.granted, 0), -30);
    // Ended: later events give nothing.
    await ok(call('POST', '/api/bonds/end', { id }, a.session), 'bitir');
    const xp = (await bond(id)).xp;
    await q("INSERT INTO relationship_xp_events (bond_id, source, source_key, amount, day) VALUES ($1, 'visit', 'visit:test', 10, (now() AT TIME ZONE 'Europe/Istanbul')::date)", [id]);
    await settled(id);
    assert.equal((await bond(id)).xp, xp, 'biten ilişkiye puan yazılmaz');
    // Stats: the level distribution.
    const [, stats] = await call('GET', '/api/admin/relationships/stats', null, s);
    assert.equal(stats.levels.length, 10);
  });

  test('iade: alışverişin bütün hediyelerine bir okuma; yalnız partnere gidenlerin İDP\'si geri alınır', async () => {
    const s = await adminSession();
    const { a, b, id } = await couple();
    const other = await adult('Başkası');
    // The purchase's coins are all the sender has: every gift below comes from it.
    await ok(call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_5000', transactionId: rnd(8) }, a.session), 'satın alma');
    await giftCoins(a, b, 1000);
    await giftCoins(a, other, 1500);
    await giftCoins(a, b, 500);
    await settled(id);
    assert.equal((await bond(id)).xp, 15);
    const p = (await q('SELECT id FROM purchases WHERE user_id = $1', [a.user.id]))[0];
    await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, s), 'iade');
    await settled(id);
    // One correction per gift to the partner (three), none for the gifts to someone else.
    const rev = await q("SELECT bond_id, granted FROM relationship_xp_events WHERE source_key LIKE $1", [`gift-rev:%:${p.id}:%`]);
    assert.deepEqual(rev.map((x) => Number(x.bond_id)), [id, id, id]);
    assert.equal(rev.reduce((n, x) => n + x.granted, 0), -15);
    assert.equal((await bond(id)).xp, 0);
  });
});
