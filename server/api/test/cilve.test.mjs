// Cilveli Mod and Sohbeti temizle (cilve.mjs) against a real Postgres: only room staff switch it, reset someone or
// clear the chat; the values are this room's gifts of today since the mode went on, from zero after a reset, from
// zero while a PK runs and back to before + PK once it ends; off and on again starts everyone from zero.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ CILVE_CACHE_MS: '0', PK_PREP_MS: '0' }, { moneyCheck: { skip: ['gifts'], why: 'hediye zamanını dünü denemek için geri alır' } });
const { call, signUp } = h;

const topUp = async (s) => assert.equal((await call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(6) }, s))[0], 200);

async function setUp() {
  const owner = await signUp('Cilve Sahibi');
  const admin = await signUp('Cilve Yönetici');
  const a = await signUp('Ada');
  const b = await signUp('Bora');
  const fan = await signUp('Hayran');
  const [, j] = await call('POST', '/api/rooms', { title: 'Cilve Odası' }, owner.session);
  await call('POST', '/api/rooms/admin', { room: j.room.id, user: admin.user.id, admin: true }, owner.session);
  await topUp(fan.session);
  const gift = async (to, count = 1, room = j.room.id) => {
    // One coin-10 gift at a time (a gift's count must be one of the counts the sheet offers).
    for (let i = 0; i < count; i++) {
      const [st, g] = await call('POST', '/api/gifts/send', { to: to.user.id, giftId: 'g1', count: 1, room, ref: rnd(6) }, fan.session);
      assert.equal(st, 200, g.error);
    }
  };
  const read = async (s = fan.session) => {
    const [st, r] = await call('GET', `/api/rooms/cilve?room=${j.room.id}`, null, s);
    assert.equal(st, 200, r.error);
    return r;
  };
  return { owner, admin, a, b, fan, room: j.room.id, gift, read };
}

describe('Cilveli Mod', () => {
  test('yalnız oda yetkilisi açar; açıkken bu odanın bugünkü hediyeleri sayılır', async () => {
    const { owner, admin, a, b, fan, room, gift, read } = await setUp();
    await gift(a); // before the mode: not counted
    assert.deepEqual({ ...(await read()), now: 0 }, { on: false, since: null, values: {}, pk: false, now: 0 });

    assert.equal((await call('POST', '/api/rooms/cilve', { room, on: true }, fan.session))[0], 403);
    assert.equal((await call('POST', '/api/rooms/cilve', { room, on: 'evet' }, owner.session))[0], 400);
    const [st, on] = await call('POST', '/api/rooms/cilve', { room: `oda-${room}`, on: true }, admin.session);
    assert.equal(st, 200, on.error);
    assert.equal(on.on, true);
    assert.deepEqual(on.values, {});

    await gift(a, 3); // 30
    await gift(b); // 10
    await gift(a, 1, `oda-${room}`); // 10, by the LiveKit name
    const other = await signUp('Başka');
    const [, r2] = await call('POST', '/api/rooms', { title: 'Başka oda' }, other.session);
    await gift(a, 5, r2.room.id); // another room: not counted
    assert.deepEqual((await read()).values, { [a.user.id]: 40, [b.user.id]: 10 });

    // A second "on" doesn't zero anyone.
    await call('POST', '/api/rooms/cilve', { room, on: true }, owner.session);
    assert.deepEqual((await read()).values, { [a.user.id]: 40, [b.user.id]: 10 });

    // Yesterday's gifts (Istanbul) don't count, even with the mode on since before.
    await h.sql.query("UPDATE room_cilve SET since = now() - interval '3 days' WHERE room_id = $1", [room]);
    await h.sql.query("UPDATE gift_events SET created_at = date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul' - interval '1 minute' WHERE recipient = $1 AND room = $2", [b.user.id, room]);
    assert.deepEqual((await read()).values, { [a.user.id]: 50 }, 'modun açılmasından önceki ama bugünkü hediye de sayılır');

    // Off: nothing shown; on again: everyone from zero.
    const [, off] = await call('POST', '/api/rooms/cilve', { room, on: false }, owner.session);
    assert.deepEqual([off.on, off.values], [false, {}]);
    await call('POST', '/api/rooms/cilve', { room, on: true }, owner.session);
    assert.deepEqual((await read()).values, {});
    await gift(b, 2);
    assert.deepEqual((await read()).values, { [b.user.id]: 20 });
  });

  test('cilveyi sıfırla: o kişi sıfırdan sayar; yalnız yetkili; mod kapalıyken olmaz', async () => {
    const { owner, admin, a, b, fan, room, gift, read } = await setUp();
    assert.equal((await call('POST', '/api/rooms/cilve/reset', { room, user: a.user.id }, owner.session))[0], 409, 'mod kapalı');
    await call('POST', '/api/rooms/cilve', { room, on: true }, owner.session);
    await gift(a, 4);
    await gift(b, 2);
    assert.equal((await call('POST', '/api/rooms/cilve/reset', { room, user: a.user.id }, fan.session))[0], 403);
    assert.equal((await call('POST', '/api/rooms/cilve/reset', { room, user: 'x' }, admin.session))[0], 400);
    const [st, r] = await call('POST', '/api/rooms/cilve/reset', { room, user: a.user.id }, admin.session);
    assert.equal(st, 200, r.error);
    assert.deepEqual(r.values, { [b.user.id]: 20 });
    await gift(a);
    assert.deepEqual((await read()).values, { [a.user.id]: 10, [b.user.id]: 20 });
    // Off and on again: the old reset means nothing, everyone from zero.
    await call('POST', '/api/rooms/cilve', { room, on: false }, owner.session);
    await call('POST', '/api/rooms/cilve', { room, on: true }, owner.session);
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM room_cilve_resets WHERE room_id = $1', [room])).rows[0].n, 0);
  });

  test('PK sırasında sıfırdan; PK bitince önceki + PK', async () => {
    const { owner, a, b, room, gift, read } = await setUp();
    await call('POST', '/api/rooms/cilve', { room, on: true }, owner.session);
    await gift(a, 5); // 50 before the PK
    const [ps, p] = await call('POST', '/api/rooms/pk', { room, mode: 'solo', durationMin: 15, participants: [a.user.id, b.user.id], ref: rnd(6) }, owner.session);
    assert.equal(ps, 200, p.error);
    await new Promise((r) => setTimeout(r, 50));
    let r = await read();
    assert.equal(r.pk, true);
    assert.deepEqual(r.values, {});
    await gift(a, 2);
    await gift(b, 1);
    assert.deepEqual((await read()).values, { [a.user.id]: 20, [b.user.id]: 10 });
    // The PK ends: what came before and in the PK.
    await h.sql.query("UPDATE room_pks SET end_at = now() WHERE room_id = $1 AND status = 'active'", [room]);
    r = await read();
    assert.equal(r.pk, false);
    assert.deepEqual(r.values, { [a.user.id]: 70, [b.user.id]: 10 });
  });

  // 24 Dec 2026, on live: a PK begun at 23:38 went past midnight; the PK's points stayed, the cilve started again, and
  // the crown went to the one person given a gift after 00:00 (25) over the PK's first (304).
  test('gece yarısını geçen PK: değerler PK başından sayılır, 00:00’da sıfırlanmaz; PK bitince bugünküler kalır', async () => {
    const { owner, a, b, room, gift, read } = await setUp();
    await call('POST', '/api/rooms/cilve', { room, on: true }, owner.session);
    const [ps, p] = await call('POST', '/api/rooms/pk', { room, mode: 'solo', durationMin: 15, participants: [a.user.id, b.user.id], ref: rnd(6) }, owner.session);
    assert.equal(ps, 200, p.error);
    await new Promise((r) => setTimeout(r, 50));
    await gift(b, 9); // moved below to before the PK: never counted in it
    await gift(a, 4);
    const at = (minutes) => `date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul' - interval '${minutes} minutes'`;
    await h.sql.query("UPDATE room_cilve SET since = now() - interval '3 days' WHERE room_id = $1", [room]);
    await h.sql.query(`UPDATE room_pks SET start_at = ${at(20)} WHERE room_id = $1 AND status = 'active'`, [room]);
    await h.sql.query(`UPDATE gift_events SET created_at = ${at(30)} WHERE recipient = $1 AND room = $2`, [b.user.id, room]);
    await h.sql.query(`UPDATE gift_events SET created_at = ${at(10)} WHERE recipient = $1 AND room = $2`, [a.user.id, room]);
    await gift(b); // after midnight
    let r = await read();
    assert.equal(r.pk, true);
    assert.deepEqual(r.values, { [a.user.id]: 40, [b.user.id]: 10 }, 'PK birincisi 00:00’dan sonra da birinci');
    await h.sql.query("UPDATE room_pks SET end_at = now() WHERE room_id = $1 AND status = 'active'", [room]);
    r = await read();
    assert.equal(r.pk, false);
    assert.deepEqual(r.values, { [b.user.id]: 10 }, 'PK bitince yalnız bugünkü hediyeler');
  });
});

describe('Sohbeti temizle', () => {
  test('yalnız oda yetkilisi', async () => {
    const { owner, admin, fan, room } = await setUp();
    assert.equal((await call('POST', '/api/rooms/chat/clear', { room }, fan.session))[0], 403);
    for (const s of [owner.session, admin.session]) {
      const [st, r] = await call('POST', '/api/rooms/chat/clear', { room }, s);
      assert.equal(st, 200, r.error);
      assert.equal(typeof r.at, 'string');
    }
    assert.equal((await call('POST', '/api/rooms/chat/clear', { room: 'yok' }, owner.session))[0], 400);
  });
});
