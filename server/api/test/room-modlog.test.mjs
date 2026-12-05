// A room's Moderasyon geçmişi (room-modlog.mjs, GET /api/room/modlog): every room moderation action is in the log with
// its room, the room's owner and admins (and platform staff) read it newest first a page at a time, nobody else does,
// platform staff show as the team to room staff, refused attempts are left out, and the page is read by its index.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;

const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const log = async (room, session, before = '') => ok(call('GET', `/api/room/modlog?room=${room}${before ? `&before=${before}` : ''}`, null, session), 'kayıt');

describe('Oda moderasyon geçmişi', () => {
  let owner;
  let admin;
  let member;
  let outsider;
  let mod;
  let room;
  before(async () => {
    owner = await signUp('Kayıt Sahibi');
    admin = await signUp('Kayıt Yöneticisi');
    member = await signUp('Kayıt Dinleyici');
    outsider = await signUp('Kayıt Yabancı');
    mod = await h.account('Platform Moderatörü', 'moderator');
    room = (await ok(call('POST', '/api/rooms', { title: 'Kayıt Odası' }, owner.session), 'oda')).room.id;
  });

  test('her oda işlemi kayıtta: kim, ne, kime; en yeni önce', async () => {
    await ok(call('POST', '/api/rooms/admin', { room, user: admin.user.id }, owner.session), 'yönetici');
    await ok(call('POST', '/api/rooms/admin', { room, user: admin.user.id }, owner.session), 'yönetici yine (değişiklik yok)');
    await ok(call('POST', '/api/rooms/admin', { room, user: admin.user.id, super: true }, owner.session), 'süper');
    await ok(call('POST', '/api/rooms/ban', { room, user: member.user.id, minutes: 30 }, admin.session), 'çıkar');
    await ok(call('POST', '/api/rooms/unban', { room, user: member.user.id }, owner.session), 'yasak kalksın');
    await ok(call('POST', '/api/rooms/ban', { room, user: outsider.user.id, minutes: null }, owner.session), 'kara liste');
    const m = await ok(call('POST', '/api/rooms/mute', { room, user: member.user.id, kind: 'text', minutes: 60 }, owner.session), 'sustur');
    await ok(call('POST', '/api/rooms/unmute', { sanction: m.sanction.id }, owner.session), 'susturma kalksın');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'lock', seat: 3 }, admin.session), 'kilitle');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'lock', seat: 3 }, admin.session), 'yine kilitle (değişiklik yok)');
    await ok(call('POST', '/api/rooms/seat', { room, action: 'unlock', seat: 3 }, admin.session), 'kilidi aç');
    await ok(call('POST', '/api/rooms/update', { id: room, title: 'Yeni Kayıt Odası', micQueue: true }, owner.session), 'ayar');
    await ok(call('POST', '/api/rooms/update', { id: room, title: 'Yeni Kayıt Odası' }, owner.session), 'aynı ad (değişiklik yok)');
    await ok(call('POST', '/api/rooms/dj', { room, user: member.user.id, dj: true }, owner.session), 'DJ');
    await ok(call('POST', '/api/rooms/dj', { room, user: member.user.id, dj: false }, owner.session), 'DJ değil');
    // A refused attempt is audited, but not shown.
    await h.sql.query("INSERT INTO sanction_audit_logs (actor, actor_role, action, result, detail) VALUES ($1, 'room_admin', 'room_kick', 'denied', $2)", [member.user.id, JSON.stringify({ room })]);

    const j = await log(room, owner.session);
    assert.equal(j.next, null);
    const lines = j.rows.map((r) => `${r.by?.name} · ${r.text} · ${r.target?.name ?? '-'}`);
    assert.deepEqual(lines, [
      'Kayıt Sahibi · DJ’likten aldı · Kayıt Dinleyici',
      'Kayıt Sahibi · DJ yaptı · Kayıt Dinleyici',
      'Kayıt Sahibi · Oda ayarlarını değiştirdi: oda adı, mikrofon kuyruğu · -',
      'Kayıt Yöneticisi · Mikrofon kilidini açtı (4. koltuk) · -',
      'Kayıt Yöneticisi · Mikrofonu kilitledi (4. koltuk) · -',
      'Kayıt Sahibi · Yazılı susturmayı kaldırdı · Kayıt Dinleyici',
      'Kayıt Sahibi · Yazılı susturdu (1 saat) · Kayıt Dinleyici',
      'Kayıt Sahibi · Kara listeye ekledi · Kayıt Yabancı',
      'Kayıt Sahibi · Giriş yasağını kaldırdı · Kayıt Dinleyici',
      'Kayıt Yöneticisi · Odadan 30 dakika çıkardı · Kayıt Dinleyici',
      'Kayıt Sahibi · Süper Yönetici yaptı · Kayıt Yöneticisi',
      'Kayıt Sahibi · Yönetici yaptı · Kayıt Yöneticisi',
    ]);
    const first = j.rows.at(-1);
    assert.equal(first.action, 'room_admin_add');
    assert.ok(!Number.isNaN(Date.parse(first.at)));
    assert.equal(first.by.id, owner.user.id);
    assert.equal(typeof first.by.publicNo, 'string', 'yapanın numarası');
    assert.equal(first.target.id, admin.user.id);
    assert.equal(typeof first.target.publicNo, 'string', 'kişinin numarası');
    // The password never goes into the log, only that the lock changed.
    const raw = await h.sql.query("SELECT detail FROM sanction_audit_logs WHERE action = 'room_settings'");
    assert.deepEqual(raw.rows[0].detail.changed, ['title', 'micQueue']);
  });

  test('aynı anda iki yönetici isteği tek satır yazar; patron koltuğu da kayıtta', async () => {
    const own = await signUp('Patron Odası Sahibi');
    const guest = await signUp('Patron Konuğu');
    const helper = await signUp('Çift Dokunuş');
    const r = (await ok(call('POST', '/api/rooms', { title: 'Patron Kayıt' }, own.session), 'oda')).room.id;
    const both = await Promise.all([0, 1, 2].map(() => call('POST', '/api/rooms/admin', { room: r, user: helper.user.id }, own.session)));
    assert.ok(both.every(([st]) => st === 200));
    await Promise.all([0, 1].map(() => call('POST', '/api/rooms/admin', { room: r, user: helper.user.id, super: true }, own.session)));
    await h.sql.query('UPDATE users SET room_xp = 10000 WHERE id = $1', [own.user.id]); // a Lv.3 room
    await ok(call('POST', '/api/rooms/update', { id: r, rules: { bossSeat: true, bossMode: 'invite' } }, own.session), 'davet modu');
    await ok(call('POST', '/api/rooms/boss', { room: r, action: 'seat', user: guest.user.id }, own.session), 'oturt');
    await ok(call('POST', '/api/rooms/boss', { room: r, action: 'seat', user: guest.user.id }, own.session), 'yine oturt (değişiklik yok)');
    await ok(call('POST', '/api/rooms/boss', { room: r, action: 'clear' }, own.session), 'indir');
    const lines = (await log(r, own.session)).rows.map((x) => `${x.text} · ${x.target?.name ?? '-'}`);
    assert.deepEqual(lines, [
      'Patron koltuğundan kaldırdı · Patron Konuğu',
      'Patron koltuğuna oturttu · Patron Konuğu',
      'Oda ayarlarını değiştirdi: patron koltuğu · -',
      'Süper Yönetici yaptı · Çift Dokunuş',
      'Yönetici yaptı · Çift Dokunuş',
    ]);
  });

  test('yalnızca oda sahibi, yöneticileri ve platform yetkilileri okur', async () => {
    assert.equal((await log(room, admin.session)).rows.length > 0, true, 'yönetici');
    assert.equal((await log(room, mod.session)).rows.length > 0, true, 'platform yetkilisi');
    const [st, j] = await call('GET', `/api/room/modlog?room=${room}`, null, member.session);
    assert.equal(st, 403);
    assert.equal(j.error, 'Bu kaydı yalnızca oda sahibi ve yöneticiler görebilir');
    assert.equal((await call('GET', `/api/room/modlog?room=${room}`, null, outsider.session))[0], 403);
    assert.equal((await call('GET', `/api/room/modlog?room=${room}`))[0], 401);
    assert.equal((await call('GET', '/api/room/modlog?room=oda', null, owner.session))[0], 400);
    assert.equal((await call('GET', `/api/room/modlog?room=${room}&before=abc`, null, owner.session))[0], 400);
    assert.equal((await call('GET', '/api/room/modlog?room=00000000-0000-4000-8000-000000000000', null, owner.session))[0], 404);
  });

  test('platform yetkilisi oda yetkililerine "Similar Club ekibi" görünür; yetkiliye adıyla', async () => {
    await h.sql.query("INSERT INTO sanction_audit_logs (actor, actor_role, action, target_user, detail) VALUES ($1, 'moderator', 'room_cover_remove', $2, $3)", [mod.user.id, owner.user.id, JSON.stringify({ room, reason: 'x' })]);
    const [top] = (await log(room, owner.session)).rows;
    assert.deepEqual(top.by, { id: null, name: 'Similar Club ekibi', publicNo: null });
    assert.equal(top.text, 'Oda kapağını kaldırdı');
    const [seen] = (await log(room, mod.session)).rows;
    assert.equal(seen.by.id, mod.user.id);
    assert.equal(seen.by.name, 'Platform Moderatörü');
  });

  test('sayfa sayfa: 50 satır ve imleç; başka odanın kaydı karışmaz', async () => {
    const other = (await ok(call('POST', '/api/rooms', { title: 'Kalabalık Oda' }, outsider.session), 'oda')).room.id;
    await h.sql.query(
      "INSERT INTO sanction_audit_logs (actor, actor_role, action, detail) SELECT $1, 'room_owner', 'room_seat_lock', jsonb_build_object('room', $2::text, 'seat', g % 8) FROM generate_series(1, 60) g",
      [outsider.user.id, other],
    );
    const p1 = await log(other, outsider.session);
    assert.equal(p1.rows.length, 50);
    assert.ok(p1.next);
    const p2 = await log(other, outsider.session, p1.next);
    assert.equal(p2.rows.length, 10);
    assert.equal(p2.next, null);
    const ids = [...p1.rows, ...p2.rows].map((r) => Number(r.id));
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a), 'en yeni önce');
    assert.equal(new Set(ids).size, 60);
    assert.ok((await log(room, owner.session)).rows.every((r) => r.action !== 'room_seat_lock' || r.by.name !== 'Kayıt Yabancı'));
  });

  test('bir odanın sayfası dizinden okunur', async () => {
    const c = await h.sql.connect();
    try {
      await c.query('SET enable_seqscan = off');
      const plan = (await c.query("EXPLAIN SELECT id FROM sanction_audit_logs l WHERE l.detail->>'room' = $1 AND l.result = 'ok' ORDER BY l.id DESC LIMIT 51", [room])).rows.map((r) => r['QUERY PLAN']).join('\n');
      assert.match(plan, /sanction_audit_room/);
    } finally {
      c.release();
    }
  });
});
