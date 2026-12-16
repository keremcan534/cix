// No privilege keeps someone from being silenced in another person's room (owners, 16 Dec 2026): VIP, Rütbe, level or
// agency give nothing against room staff. Only the room's own ranks count (owner > Süper Yönetici > Yönetici), and the
// owner can't be muted, kicked or taken off a mic in their own room. Platform staff (admin, moderator) can't be muted
// from inside a room (rooms.mjs; kept by the owners, 16 Dec 2026).
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;

const openRoom = async (owner) => {
  const [st, j] = await call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session);
  assert.equal(st, 200, j.error);
  return j.room.id;
};
const VIP10 = 20_000_000;

describe('Ayrıcalık susturmadan korumaz', () => {
  let owner;
  let roomAdmin;
  let star;
  let room;
  let starRoom;
  before(async () => {
    const admin = await h.account(`Yönetim ${rnd(3)}`, 'admin');
    owner = await signUp('Oda Sahibi');
    roomAdmin = await signUp('Oda Yöneticisi');
    star = await signUp('VIP ve Dük');
    // VIP 10 (the points only: no money moves) and Dük given by staff.
    await h.sql.query('UPDATE users SET svip_xp = $2 WHERE id = $1', [star.user.id, VIP10]);
    const [gs, gj] = await call('POST', '/api/admin/economy/grant', { userId: star.user.id, sku: 'noble-5', days: 30, reason: 'Test rütbesi', ref: rnd(8) }, admin.session);
    assert.equal(gs, 200, gj.error);
    room = await openRoom(owner);
    assert.equal((await call('POST', '/api/rooms/admin', { room, user: roomAdmin.user.id }, owner.session))[0], 200);
    starRoom = await openRoom(star);
    assert.equal((await call('POST', '/api/rooms/admin', { room: starRoom, user: roomAdmin.user.id }, star.session))[0], 200);
  });

  test("VIP 10 ve Dük, başkasının odasında susturulur, çıkarılır, koltuktan indirilir", async () => {
    for (const by of [owner, roomAdmin]) {
      for (const kind of ['voice', 'text']) {
        const [st, j] = await call('POST', '/api/rooms/mute', { room, user: star.user.id, kind, minutes: 5, reason: 'disruption' }, by.session);
        assert.equal(st, 200, `${kind} susturma: ${j.error}`);
        const s = j.sanction;
        const [us, uj] = await call('POST', '/api/rooms/unmute', { room, sanction: s.id }, owner.session);
        assert.equal(us, 200, uj.error);
      }
    }
    // Off a mic: 409 only because nobody is in voice here; never a 403.
    const [ss] = await call('POST', '/api/rooms/seat', { room, action: 'remove', user: star.user.id }, roomAdmin.session);
    assert.notEqual(ss, 403, 'koltuktan indirmede ayrıcalık muafiyeti yok');
    const [bs, bj] = await call('POST', '/api/rooms/ban', { room, user: star.user.id, minutes: 5 }, roomAdmin.session);
    assert.equal(bs, 200, bj.error);
    await call('POST', '/api/rooms/unban', { room, user: star.user.id }, owner.session);
  });

  test('platform yetkilisi (yönetici, moderatör) başkasının odasında oda içinden susturulamaz (sahiplerin kararı, 16 Ara 2026)', async () => {
    for (const role of ['admin', 'moderator']) {
      const staff = await h.account(`Platform ${role} ${rnd(3)}`, role);
      for (const kind of ['voice', 'text']) {
        const [st, j] = await call('POST', '/api/rooms/mute', { room, user: staff.user.id, kind, minutes: 5, reason: 'disruption' }, owner.session);
        assert.equal(st, 403, `${role} ${kind}: ${j.error}`);
      }
    }
  });

  test('kendi odasında ise susturulamaz ve çıkarılamaz', async () => {
    assert.equal((await call('POST', '/api/rooms/mute', { room: starRoom, user: star.user.id, kind: 'voice', minutes: 5, reason: 'disruption' }, roomAdmin.session))[0], 400);
    assert.equal((await call('POST', '/api/rooms/mute', { room: starRoom, user: star.user.id, kind: 'text', minutes: 5, reason: 'disruption' }, roomAdmin.session))[0], 400);
    assert.equal((await call('POST', '/api/rooms/ban', { room: starRoom, user: star.user.id, minutes: 5 }, roomAdmin.session))[0], 400);
    assert.equal((await call('POST', '/api/rooms/seat', { room: starRoom, action: 'remove', user: star.user.id }, roomAdmin.session))[0], 403);
  });
});
