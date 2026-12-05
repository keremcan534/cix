// Room staff's limits on the server (rooms.mjs), not only in the app: a kick never changes a ban someone above me gave
// (else a Yönetici re-kicks the owner's blacklist for a minute and lifts their own).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;

const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, re) => {
  const [st, j] = await p;
  assert.equal(st, status, JSON.stringify(j));
  if (re) assert.match(j.error, re);
  return j;
};
const openRoom = async (owner, extra = {}) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}`, ...extra }, owner.session), 'oda')).room.id;
const setAdmin = (owner, room, who, extra = {}) => call('POST', '/api/rooms/admin', { room, user: who.user.id, ...extra }, owner.session);
const ban = (by, room, who, minutes) => call('POST', '/api/rooms/ban', { room, user: who.user.id, minutes }, by.session);
const banRow = async (room, who) => (await h.sql.query('SELECT until, by_user FROM room_bans WHERE room_id = $1 AND user_id = $2', [room, who.user.id])).rows[0] ?? null;
const token = (who, room, q = '') => call('GET', `/token?room=oda-${room}${q}`, null, who.session);

describe('Oda yasağı: üstün koyduğunu alttaki değiştiremez', () => {
  test('yönetici sahibin kara listesini kısa çıkarmayla ezip kaldıramaz; Süper Yöneticininkini de', async () => {
    const owner = await signUp('Yasak Sahibi');
    const sup = await signUp('Yasak Süper');
    const adm = await signUp('Yasak Yönetici');
    const troll = await signUp('Trol');
    const room = await openRoom(owner);
    await ok(setAdmin(owner, room, sup, { super: true }), 'süper');
    await ok(setAdmin(owner, room, adm), 'yönetici');

    await ok(ban(owner, room, troll, null), 'sahip kara listeye alır');
    // The two calls of the hole: a 1-minute kick over the blacklist, then lifting "my own" ban.
    await refused(ban(adm, room, troll, 1), 403, /senden yetkili biri/);
    assert.deepEqual(await banRow(room, troll), { until: null, by_user: owner.user.id }, 'kara liste olduğu gibi');
    await refused(call('POST', '/api/rooms/unban', { room, user: troll.user.id }, adm.session), 403, /senden yetkili biri/);
    // A Süper Yönetici is below the owner too: not shorter, not longer, not taken over.
    await refused(ban(sup, room, troll, 1), 403, /senden yetkili biri/);
    await refused(ban(sup, room, troll, null), 403, /senden yetkili biri/);
    assert.deepEqual(await banRow(room, troll), { until: null, by_user: owner.user.id });
    await refused(token(troll, room), 403, /giremezsin/);

    // A Süper Yönetici's kick: a Yönetici can't change it either; the owner can.
    const other = await signUp('Süperin Çıkardığı');
    await ok(ban(sup, room, other, 60), 'süper çıkarır');
    const before = await banRow(room, other);
    await refused(ban(adm, room, other, 1), 403, /senden yetkili biri/);
    assert.deepEqual(await banRow(room, other), before, 'süperin yasağı olduğu gibi');
    await ok(ban(owner, room, other, null), 'sahip her yasağı değiştirir');
    assert.deepEqual(await banRow(room, other), { until: null, by_user: owner.user.id });
    const audits = await h.sql.query("SELECT count(*)::int AS n FROM sanction_audit_logs WHERE action = 'room_kick' AND target_user = $1", [troll.user.id]);
    assert.equal(audits.rows[0].n, 1, 'reddedilen deneme çıkarma diye yazılmaz');
  });

  test('kendi verdiğini, aynı derecedekinin ve alttakinin verdiğini değiştirir; süresi dolmuş yasağı herkes yeniler', async () => {
    const owner = await signUp('Yenileme Sahibi');
    const sup = await signUp('Yenileme Süper');
    const adm = await signUp('Yenileme Yönetici');
    const adm2 = await signUp('İkinci Yönetici');
    const x = await signUp('Çıkarılan');
    const room = await openRoom(owner);
    await ok(setAdmin(owner, room, sup, { super: true }), 'süper');
    await ok(setAdmin(owner, room, adm), 'yönetici');
    await ok(setAdmin(owner, room, adm2), 'ikinci yönetici');

    await ok(ban(adm, room, x, 10), 'yönetici çıkarır');
    assert.equal((await ok(ban(adm, room, x, null), 'kendi yasağını kara listeye çevirir')).until, null);
    await ok(ban(adm2, room, x, 30), 'aynı derecedeki değiştirir (kaldırabildiği gibi)');
    assert.equal((await banRow(room, x)).by_user, adm2.user.id);
    await ok(ban(sup, room, x, 5), 'süper yöneticinin yasağını değiştirir');
    assert.equal((await banRow(room, x)).by_user, sup.user.id);

    // The owner's kick that ran out holds nobody: a Yönetici kicks again.
    await ok(ban(owner, room, x, 10), 'sahip çıkarır');
    await refused(ban(adm, room, x, 10), 403, /senden yetkili biri/);
    await h.sql.query("UPDATE room_bans SET until = now() - interval '1 minute' WHERE room_id = $1 AND user_id = $2", [room, x.user.id]);
    await ok(ban(adm, room, x, 10), 'süresi dolmuş yasak yenilenir');
    assert.equal((await banRow(room, x)).by_user, adm.user.id);
  });

  test('aynı anda sahip kara listeye alırken yöneticinin kısa çıkarması onu ezemez', async () => {
    const owner = await signUp('Yarış Sahibi');
    const adm = await signUp('Yarış Yönetici');
    const room = await openRoom(owner);
    await ok(setAdmin(owner, room, adm), 'yönetici');
    for (let i = 0; i < 6; i++) {
      const x = await signUp(`Yarış ${i}`);
      const [a, b] = await Promise.all([ban(owner, room, x, null), ban(adm, room, x, 1)]);
      assert.equal(a[0], 200, a[1].error);
      // Either the kick came first and the owner's blacklist replaced it, or the kick was refused.
      assert.ok(b[0] === 200 || b[0] === 403, JSON.stringify(b));
      assert.deepEqual(await banRow(room, x), { until: null, by_user: owner.user.id }, `deneme ${i}`);
    }
  });
});
