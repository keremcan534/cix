// Who may open a room (owners, 5 Dec 2026): Cömertlik Lv.10 (Canlı ayarlar › Odalar › room_open_min_wealth), not asked
// of staff, of someone staff let open one (Oda açma izni) nor of someone who owned a room before; and Oda oluştur: staff
// open a room for an agency and link it at once.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ ROOM_OPEN_GATE: '1', AGENCY_JOBS: '0' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};

describe('Oda açma şartı', () => {
  test('Cömertlik 10 altı açamaz; yönetici ve daha önce odası olan açar; 0 herkese açık', async () => {
    const yeni = await signUp('Yeni Kişi');
    const [st, j] = await call('POST', '/api/rooms', { title: 'Benim odam' }, yeni.session);
    assert.equal(st, 403);
    assert.deepEqual([j.code, j.need, j.have], ['room_wealth', 10, 0]);
    assert.match(j.error, /Cömertlik seviyen en az 10/);
    assert.equal((await q('SELECT count(*)::int AS n FROM rooms WHERE owner = $1', [yeni.user.id]))[0].n, 0, 'oda açılmadı');
    assert.equal(typeof j.needPoints, 'number', 'pencere ilerlemeyi gösterir');
    // The app asks first (the same rule): the window opens before the form.
    const pre = await ok(call('GET', '/api/rooms/open-check', undefined, yeni.session), 'ön kontrol');
    assert.deepEqual([pre.ok, pre.code, pre.need, pre.have, pre.points], [false, 'room_wealth', 10, 0, 0]);
    assert.equal(pre.needPoints, j.needPoints);

    const admin = await signUp('Yönetici Oda');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    assert.equal((await ok(call('GET', '/api/rooms/open-check', undefined, admin.session), 'yönetici ön kontrol')).ok, true);
    await ok(call('POST', '/api/rooms', { title: 'Yönetim odası' }, admin.session), 'yönetici açar');

    // Someone whose room was opened before (here: closed since) opens again without the level.
    const eski = await signUp('Eski Sahip');
    await q("INSERT INTO rooms (owner, title, announcement, room_type, closed_at) VALUES ($1, 'Eski', '', 'free', now())", [eski.user.id]);
    await ok(call('POST', '/api/rooms', { title: 'Yeniden' }, eski.session), 'eski oda sahibi');

    await h.setLive({ room_open_min_wealth: 0 });
    assert.equal((await ok(call('GET', '/api/rooms/open-check', undefined, yeni.session), '0: ön kontrol')).ok, true);
    await ok(call('POST', '/api/rooms', { title: 'Benim odam' }, yeni.session), '0: herkes');
    await h.setLive({ room_open_min_wealth: 10 });
  });
});

describe('Panelden ajansa oda oluştur', () => {
  test('ajans yöneticisine seviye şartı olmadan oda açılır ve bağlanır; açık odası olana 409; yalnız yetkili', async () => {
    const admin = await signUp('Merkez Oda');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const sahip = await signUp('Ajans Sahibi');
    const a = (await ok(call('POST', '/api/admin/agency/create', { name: `Işık ${rnd(3)}`, owner: sahip.user.id }, admin.session), 'ajans')).agency;
    assert.equal((await call('POST', '/api/admin/agency/room/create', { agencyId: a.id }, sahip.session))[0], 403, 'yalnız merkez');
    const { room } = await ok(call('POST', '/api/admin/agency/room/create', { agencyId: a.id }, admin.session), 'oda oluştur');
    assert.equal(room.title, a.name);
    const [r] = await q('SELECT owner, closed_at FROM rooms WHERE id = $1', [room.id]);
    assert.deepEqual([r.owner, r.closed_at], [sahip.user.id, null]);
    assert.equal((await q('SELECT room_id FROM agencies WHERE id = $1', [a.id]))[0].room_id, room.id);
    const [st, j] = await call('POST', '/api/admin/agency/room/create', { agencyId: a.id }, admin.session);
    assert.equal(st, 409);
    assert.match(j.error, /zaten açık bir odası var/);
    // Another person by their ID, with a title.
    const yayinci = await signUp('Yayıncı');
    const no = (await q('SELECT public_no::text AS no FROM users WHERE id = $1', [yayinci.user.id]))[0].no;
    const other = await ok(call('POST', '/api/admin/agency/room/create', { agencyId: a.id, ownerNo: no, title: 'Gece Sohbeti' }, admin.session), 'ID ile');
    assert.deepEqual([other.room.title, other.room.no], ['Gece Sohbeti', no]);
    const audit = await q("SELECT after FROM agency_audit WHERE action = 'agency.room' ORDER BY id");
    assert.equal(audit.length, 2);
    assert.equal(audit[0].after.created, true);
  });
});

describe('Oda açma izni', () => {
  test('ID ile izin verilen kişi seviye şartı olmadan açar; geri alınır; panelde görünür; yalnız yönetici', async () => {
    const admin = await signUp('İzin Veren');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const destek = await signUp('Destek Kişisi');
    const no = (await q('SELECT public_no::text AS no FROM users WHERE id = $1', [destek.user.id]))[0].no;
    assert.equal((await call('POST', '/api/rooms', { title: 'Destek' }, destek.session))[0], 403, 'izinsiz açamaz');

    assert.equal((await call('POST', '/api/admin/room-rank/allow', { user: no }, destek.session))[0], 403, 'yalnız yönetici');
    const [st404, j404] = await call('POST', '/api/admin/room-rank/allow', { user: '999999999999' }, admin.session);
    assert.equal(st404, 404);
    assert.match(j404.error, /Bu ID’de kimse yok/);
    const { grant } = await ok(call('POST', '/api/admin/room-rank/allow', { user: ` ${no} `, note: 'Destek odası' }, admin.session), 'izin');
    assert.deepEqual([grant.user.id, grant.user.publicNo, grant.note], [destek.user.id, no, 'Destek odası']);
    await ok(call('POST', '/api/admin/room-rank/allow', { user: no, note: 'Resmi destek' }, admin.session), 'yeniden: not güncellenir');
    assert.equal((await ok(call('GET', '/api/rooms/open-check', undefined, destek.session), 'izinli ön kontrol')).ok, true, 'izinliye pencere çıkmaz');

    // Before the room: the panel lists the permission, no room yet.
    let view = await ok(call('GET', '/api/admin/room-rank', null, admin.session), 'görünüm');
    let g = view.openGrants.find((x) => x.user.id === destek.user.id);
    assert.deepEqual([g.note, g.by, g.room], ['Resmi destek', 'İzin Veren', null]);

    const { room } = await ok(call('POST', '/api/rooms', { title: 'Similar Destek' }, destek.session), 'izinle açar');
    view = await ok(call('GET', '/api/admin/room-rank', null, admin.session), 'görünüm');
    assert.equal(view.openGrants.find((x) => x.user.id === destek.user.id).room, room.id);

    // Taken back; asked twice: 404. Someone never given it who had no room: still refused.
    const other = await signUp('Başka Kişi');
    await ok(call('POST', '/api/admin/room-rank/allow', { user: other.user.id }, admin.session), 'izin (id ile)');
    await ok(call('POST', '/api/admin/room-rank/disallow', { user: other.user.id }, admin.session), 'geri al');
    assert.equal((await call('POST', '/api/admin/room-rank/disallow', { user: other.user.id }, admin.session))[0], 404);
    assert.equal((await call('POST', '/api/rooms', { title: 'Olmaz' }, other.session))[0], 403, 'geri alınan açamaz');

    const audit = await q("SELECT action, target FROM audit_events WHERE action LIKE 'room_open.%' ORDER BY id");
    assert.deepEqual(audit.map((a) => a.action), ['room_open.allow', 'room_open.allow', 'room_open.allow', 'room_open.disallow']);
  });
});
