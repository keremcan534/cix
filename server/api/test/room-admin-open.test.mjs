// A room's admins open it while its owner is away (owners, 17 Dec 2026; rooms.mjs openRefusal, openResting): a room
// resting for lack of staff (room-autoclose.mjs) opens again for an admin as the owner's room, from "Yönetici olduğum
// odalar" (GET /api/rooms/managed, POST /api/rooms/open) or, for an older app, by just coming in (/token). Canlı
// ayarlar › Odalar room_admin_open (on by default) turns it off: then only the owner opens it. Never: a room closed for
// good, the room of a suspended or deleted owner, for an admin kicked from it or blocked with its owner. Two admins at
// once: one opens it, the other finds it open; one audit line.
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
const openRoom = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session), 'oda')).room.id;
const setAdmin = (owner, room, who, extra = {}) => ok(call('POST', '/api/rooms/admin', { room, user: who.user.id, ...extra }, owner.session), 'yönetici');
const rest = (room) => h.sql.query('UPDATE rooms SET paused_at = now() WHERE id = $1', [room]);
const pausedOf = async (room) => (await h.sql.query('SELECT paused_at FROM rooms WHERE id = $1', [room])).rows[0].paused_at;
const open = (who, room) => call('POST', '/api/rooms/open', { room }, who.session);
const managed = async (who) => ok(call('GET', '/api/rooms/managed', null, who.session), 'liste');
const token = (who, room) => call('GET', `/token?room=oda-${room}`, null, who.session);
const opens = async (room) => (await h.sql.query("SELECT actor, actor_role, target_user, detail FROM sanction_audit_logs WHERE action = 'room_open' AND detail->>'room' = $1 ORDER BY id", [room])).rows;
let staff;
async function setLive(changes) {
  staff ??= await h.account('Panel', 'admin');
  const [, view] = await call('GET', '/api/admin/live-settings', null, staff.session);
  const [st, j] = await call('POST', '/api/admin/live-settings', { changes, reason: 'Yönetici oda açma testi', baseV: view.v, confirm: true }, staff.session);
  assert.equal(st, 200, j.error);
}
async function setup(tag) {
  const owner = await signUp(`${tag} Sahip`);
  const adm = await signUp(`${tag} Yönetici`);
  const room = await openRoom(owner);
  await setAdmin(owner, room, adm);
  return { owner, adm, room };
}

describe('Yönetici, sahibi yokken kapanan odayı açar', () => {
  test('listede görür, açar; oda sahibinin odası olarak açılır, kayda geçer; açıkken bir şey değişmez', async () => {
    const { owner, adm, room } = await setup('Açan');
    const other = await signUp('Üye Değil');
    // Open: listed as open, nothing to open.
    let row = (await managed(adm)).rooms.find((r) => r.id === room);
    assert.deepEqual([row.paused, row.canOpen, row.mine, row.owner.id], [false, false, 'admin', owner.user.id]);
    assert.equal((await managed(adm)).adminOpen, true);
    assert.equal((await managed(other)).rooms.length, 0);
    await rest(room);
    row = (await managed(adm)).rooms.find((r) => r.id === room);
    assert.deepEqual([row.paused, row.canOpen, row.why], [true, true, undefined]);
    // Someone who isn't its staff can't.
    await refused(open(other, room), 403, /yalnızca oda sahibi ve yöneticileri/);
    const j = await ok(open(adm, room), 'aç');
    assert.equal(j.opened, true);
    assert.equal(j.room.paused, false);
    assert.equal(j.room.title.startsWith('Oda'), true);
    assert.equal(j.room.owner.id, owner.user.id);
    assert.equal(await pausedOf(room), null);
    // The admin's voice token now, everyone else's too.
    await ok(token(adm, room), 'yönetici girer');
    await ok(token(other, room), 'herkes girer');
    assert.equal((await ok(open(adm, room), 'tekrar')).opened, false);
    const logs = await opens(room);
    assert.equal(logs.length, 1);
    assert.deepEqual([logs[0].actor, logs[0].actor_role, logs[0].target_user, logs[0].detail.by], [adm.user.id, 'room_admin', owner.user.id, 'admin']);
  });

  test('aynı anda iki yönetici: biri açar, öbürü açık bulur; tek kayıt', async () => {
    const { owner, adm, room } = await setup('Yarış');
    const adm2 = await signUp('Yarış İkinci');
    await setAdmin(owner, room, adm2, { super: true });
    await rest(room);
    const answers = await Promise.all([open(adm, room), open(adm2, room)]);
    assert.deepEqual(answers.map(([st]) => st), [200, 200]);
    assert.deepEqual(answers.map(([, j]) => j.opened).sort(), [false, true]);
    assert.equal((await opens(room)).length, 1);
    assert.equal((await managed(adm2)).rooms.find((r) => r.id === room).mine, 'super');
  });

  test('eski uygulama: yönetici odaya girince açılır (kayda geçer); üye kapalıyken giremez', async () => {
    const { adm, room } = await setup('Eski');
    const member = await signUp('Eski Üye');
    await rest(room);
    await refused(token(member, room), 410, /yetkilisi gelince açılır/);
    await ok(token(adm, room), 'yönetici girer');
    assert.equal(await pausedOf(room), null);
    assert.equal((await opens(room)).length, 1);
  });

  test('Canlı ayar kapalı: yalnız oda sahibi açar; yönetici ne düğmeyle ne girerek açabilir', async () => {
    const { owner, adm, room } = await setup('Kapalı Ayar');
    await rest(room);
    await setLive({ room_admin_open: 0 });
    try {
      const m = await managed(adm);
      assert.equal(m.adminOpen, false);
      const row = m.rooms.find((r) => r.id === room);
      assert.deepEqual([row.canOpen, row.why], [false, 'Kapanan odayı şu an yalnızca oda sahibi açabilir']);
      await refused(open(adm, room), 403, /yalnızca oda sahibi açabilir/);
      await refused(token(adm, room), 403, /yalnızca oda sahibi açabilir/);
      assert.ok(await pausedOf(room));
      const j = await ok(open(owner, room), 'sahip açar');
      assert.equal(j.opened, true);
      assert.equal((await opens(room))[0].detail.by, 'owner');
    } finally {
      await setLive({ room_admin_open: null });
    }
  });

  test('sahibinin hesabı askıda ya da silinmiş, oda kapatılmış, yönetici odadan atılmış ya da engelli: açılmaz', async () => {
    // Suspended owner.
    const a = await setup('Askı');
    await rest(a.room);
    await h.sql.query(
      "INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, expires_at, is_permanent, created_role) VALUES ($1, 'account_ban', 'account', 'other', 'test', now() + interval '2 days', false, 'admin')",
      [a.owner.user.id],
    );
    assert.equal((await managed(a.adm)).rooms.find((r) => r.id === a.room).why, 'Oda sahibinin hesabı askıda; oda şu an açılamaz');
    await refused(open(a.adm, a.room), 403, /hesabı askıda/);
    await refused(token(a.adm, a.room), 403, /hesabı askıda/);
    assert.ok(await pausedOf(a.room));
    // Closed for good: not listed, and 410.
    const c = await setup('Kapatılan');
    await ok(call('POST', '/api/rooms/close', { id: c.room }, c.owner.session), 'kapat');
    assert.equal((await managed(c.adm)).rooms.some((r) => r.id === c.room), false);
    await refused(open(c.adm, c.room), 410, /kapatıldı/);
    // Kicked from the room by its owner.
    const k = await setup('Atılan');
    await ok(call('POST', '/api/rooms/ban', { room: k.room, user: k.adm.user.id, minutes: null }, k.owner.session), 'kara liste');
    await rest(k.room);
    await refused(open(k.adm, k.room), 403, /giremezsin/);
    // Blocked with the owner.
    const b = await setup('Engel');
    await h.sql.query('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [b.owner.user.id, b.adm.user.id]);
    await rest(b.room);
    await refused(open(b.adm, b.room), 403, /giremezsin/);
    for (const x of [a, k, b]) assert.equal((await opens(x.room)).length, 0);
  });
});
