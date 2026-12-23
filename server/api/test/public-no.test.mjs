// Everyone's own number (082, 8 digits since 238; public-no.mjs, docs/KIMLIK_NUMARASI.md): the server gives each
// account a unique number, never changed, in order from 10100000, always of the shape the contact filter lets through; a room's ID is its owner's number. Anyone is found by it (a special ID and an open
// room's old 8-digit ID too), and staff search and the panel's account fields take it instead of the account's uuid.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { startApi } from './harness.mjs';

// rooms.mjs roomCode, the old 8-digit room ID (that module loads the LiveKit one, which needs keys, so it isn't
// imported here; a different formula would fail the lookups below).
const roomCode = (id) => String(10_000_000 + [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9_000_000, 7));

const h = startApi();
const { call } = h;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j.error}`);
  if (re) assert.match(j.error, re);
  return j;
};
const rnd = () => Math.random().toString(36).slice(2, 10);
/** The shape every number has (238): 8 digits, given in order from 10100000; what the contact filter lets through. */
const shaped = (n) => /^10\d{6}$/.test(n) && Number(n) >= 10_100_000;
const lookup = (no, who) => call('GET', `/api/lookup?no=${encodeURIComponent(no)}`, null, who.session);
/** The number the server gave an account. */
const noOf = async (id) => (await h.sql.query('SELECT public_no::text AS n FROM users WHERE id = $1', [id])).rows[0].n;

describe('Herkesin kendi numarası', () => {
  test('her hesabın numarası eşsiz, 8 haneli, sırayla; iletişim filtresinin tanıdığı biçimde; profilde ve listelerde', async () => {
    const a = await h.signUp('Numaralı Ayşe');
    const b = await h.signUp('Numaralı Burak');
    const me = (await ok(call('GET', '/api/me', null, a.session), 'ben')).user;
    assert.equal(me.publicNo, await noOf(a.user.id));
    assert.ok(shaped(me.publicNo), me.publicNo);
    const prof = (await ok(call('GET', `/api/user?id=${b.user.id}`, null, a.session), 'profil')).user;
    assert.equal(prof.publicNo, await noOf(b.user.id));
    assert.ok(Number(prof.publicNo) > Number(me.publicNo), 'sonra gelen sonraki numarayı alır');
    // Staff-made accounts and every other way an account is made get one too (the column's default).
    const staff = await h.account('Numaralı Yönetici', 'admin');
    assert.ok(shaped((await ok(call('GET', '/api/me', null, staff.session), 'yönetici')).user.publicNo));
    const all = (await h.sql.query('SELECT count(*)::int AS n, count(DISTINCT public_no)::int AS d, bool_and(public_no IS NOT NULL) AS every FROM users')).rows[0];
    assert.deepEqual([all.d, all.every], [all.n, true], 'herkesin, hepsi ayrı');
  });

  test('numara değişmez, başkasına verilmez; ayrılmış aralık sayaçla verilmez, elle verilebilir', async () => {
    const insert = async (name) => (await h.sql.query('INSERT INTO users (id, name) VALUES ($1, $2) RETURNING id, public_no::text AS n', [crypto.randomUUID(), name])).rows[0];
    const first = await insert('İlk Gelen');
    const second = await insert('İkinci Gelen');
    assert.ok(shaped(first.n) && shaped(second.n), `${first.n} ${second.n}`);
    assert.ok(Number(second.n) > Number(first.n));
    await h.sql.query("UPDATE users SET name = 'Adı Değişti' WHERE id = $1", [second.id]);
    assert.equal(await noOf(second.id), second.n, 'değişmez');
    await assert.rejects(h.sql.query('UPDATE users SET public_no = $2 WHERE id = $1', [second.id, first.n]), /users_public_no/);
    await assert.rejects(h.sql.query('UPDATE users SET public_no = 100000007919 WHERE id = $1', [second.id]), /users_public_no_shape/);
    await assert.rejects(h.sql.query('UPDATE users SET public_no = 9999999 WHERE id = $1', [second.id]), /users_public_no_shape/);
    // A founder's number from the kept-back range, given by hand.
    const kept = String(10_000_000 + Math.floor(Math.random() * 100_000));
    await h.sql.query('UPDATE users SET public_no = $2 WHERE id = $1', [first.id, kept]);
    assert.equal(await noOf(first.id), kept);
    const next = await insert('Üçüncü Gelen');
    assert.ok(Number(next.n) >= 10_100_000, 'sayaç ayrılmış aralığa girmez');
  });

  test('numarayla bulunur: kişi ve açık odası (oda ID’si sahibinin numarası), özel ID, eski 8 haneli oda ID’si; engelleyen bulunmaz', async () => {
    const a = await h.signUp('Arayan Ali');
    const b = await h.signUp('Bulunan Banu');
    const noB = await noOf(b.user.id);
    let j = await ok(lookup(noB, a), 'numara');
    assert.deepEqual(j, { user: { id: b.user.id, name: 'Bulunan Banu', avatarUrl: null, publicNo: noB }, room: null });
    assert.equal((await ok(lookup(`${noB.slice(0, 4)} ${noB.slice(4)}`, a), 'boşluklu')).user.id, b.user.id);

    // Her room: its ID is her number, however often she opens it again; the old app's 8-digit one still finds it.
    const room = (await ok(call('POST', '/api/rooms', { title: 'Banu’nun Odası' }, b.session), 'oda')).room;
    assert.deepEqual([room.code, room.owner.publicNo], [noB, noB]);
    j = await ok(lookup(noB, a), 'odalı');
    assert.deepEqual(j.room, { id: room.id, title: 'Banu’nun Odası', code: noB });
    assert.equal((await ok(lookup(roomCode(room.id), a), 'eski oda ID')).user.id, b.user.id);
    const listed = (await ok(call('GET', '/api/rooms', null, a.session), 'oda listesi')).rooms.find((r) => r.id === room.id);
    assert.equal(listed?.code, noB);

    // A special ID someone has (the shop's "ID 777", one owner each), as a staff grant leaves it.
    await h.sql.query("INSERT INTO entitlements (user_id, sku, kind, price, source, ref) VALUES ($1, 'id-777', 'specialId', 0, 'admin', $2)", [b.user.id, `admin:pn-${rnd()}`]);
    assert.equal((await ok(lookup('ID 777', a), 'özel ID')).user.id, b.user.id);
    assert.equal((await ok(lookup('777', a), 'özel ID sade')).user.id, b.user.id);

    await refused(lookup('10099999', a), 404, /kimse yok/);
    await refused(lookup('100000007919', a), 404, /kimse yok/); // the old 12-digit shape is nobody's now
    await refused(lookup('abc', a), 404);
    // Someone who blocked me isn't found; one I blocked is.
    await ok(call('POST', '/api/block', { to: a.user.id }, b.session), 'engelle');
    await refused(lookup(noB, a), 404);
    assert.equal((await ok(lookup(await noOf(a.user.id), b), 'engellediğim')).user.id, a.user.id);
  });

  test('yetkililer numarayla arar: Kullanıcılar araması, panelin hesap alanları, Yaptırımlar, PK için oda araması', async () => {
    const admin = await h.account('Arama Yöneticisi', 'admin');
    const c = await h.signUp('Aranan Cem');
    const d = await h.signUp('Aranan Deniz');
    const noC = await noOf(c.user.id);
    const found = (await ok(call('GET', `/api/admin/users?q=${noC}`, null, admin.session), 'arama')).users;
    assert.deepEqual(found.map((u) => [u.id, u.publicNo]), [[c.user.id, noC]]);

    const j = await ok(call('GET', `/api/admin/lookup?no=${noC}`, null, admin.session), 'panel');
    assert.deepEqual(j.user, { id: c.user.id, name: 'Aranan Cem', username: null, publicNo: noC, role: 'user' });
    await refused(call('GET', `/api/admin/lookup?no=${noC}`, null, d.session), 403);
    await refused(call('GET', '/api/admin/lookup?no=10099999', null, admin.session), 404, /profilindeki ID/);
    // The names behind the accounts in the panel's books: an unknown one is left out, 100 at most, admins only.
    const names = (ids, who = admin) => call('GET', `/api/admin/people/names?ids=${ids}`, null, who.session);
    const got = (await ok(names(`${c.user.id},${d.user.id},${c.user.id},00000000-0000-4000-8000-000000000000`), 'adlar')).people;
    assert.deepEqual(got.sort((x, y) => x.name.localeCompare(y.name)), [
      { id: c.user.id, name: 'Aranan Cem', publicNo: noC },
      { id: d.user.id, name: 'Aranan Deniz', publicNo: await noOf(d.user.id) },
    ]);
    await refused(names(c.user.id, d), 403);
    await refused(names(''), 400);
    await refused(names('abc'), 400);
    await refused(names(Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`).join(',')), 400);
    const sanctioned = (await ok(call('GET', `/api/admin/sanctions/search?q=${encodeURIComponent(`ID: ${noC}`)}`, null, admin.session), 'yaptırım araması')).users;
    assert.deepEqual(sanctioned.map((u) => [u.id, u.publicNo]), [[c.user.id, noC]]);

    // PK with another room, found by its ID (its owner's number) from my room.
    const mine = (await ok(call('POST', '/api/rooms', { title: 'Cem PK Odası' }, c.session), 'oda 1')).room;
    const theirs = (await ok(call('POST', '/api/rooms', { title: 'Deniz PK Odası' }, d.session), 'oda 2')).room;
    const rooms = (await ok(call('GET', `/api/rooms/pk/cross/rooms?room=${mine.id}&q=${await noOf(d.user.id)}`, null, c.session), 'PK arama')).rooms;
    assert.deepEqual(rooms.map((r) => [r.id, r.code]), [[theirs.id, await noOf(d.user.id)]]);
    const byName = (await ok(call('GET', `/api/rooms/pk/cross/rooms?room=${mine.id}&q=${encodeURIComponent('Deniz PK')}`, null, c.session), 'adla')).rooms;
    assert.deepEqual(byName.map((r) => r.id), [theirs.id]);

    // An older app's ID of a room closed since: nobody for the app, its owner for staff (a report names it).
    const old = roomCode(mine.id);
    await ok(call('POST', '/api/rooms/close', { id: mine.id }, c.session), 'oda kapandı');
    await refused(lookup(old, d), 404);
    assert.deepEqual((await ok(call('GET', `/api/admin/users?q=${old}`, null, admin.session), 'kapalı oda')).users.map((u) => u.id), [c.user.id]);
    assert.deepEqual((await ok(call('GET', `/api/admin/sanctions/search?q=${old}`, null, admin.session), 'yaptırımda kapalı oda')).users.map((u) => u.id), [c.user.id]);
  });

  test('girişin cevabı ve kişi listeleri numarayı taşır: uygulama beklemez, numara uydurmaz', async () => {
    const a = await h.signUp('Listeli Ayla');
    const b = await h.signUp('Listeli Bora');
    const noA = await noOf(a.user.id);
    const noB = await noOf(b.user.id);
    assert.equal(a.user.publicNo, noA, 'kayıt/giriş cevabı');
    // Takip listeleri ve Arkadaşlar.
    await ok(call('POST', '/api/follow', { to: b.user.id, follow: true }, a.session), 'takip');
    await ok(call('POST', '/api/follow', { to: a.user.id, follow: true }, b.session), 'geri takip');
    assert.equal((await ok(call('GET', '/api/following', null, a.session), 'takip ettiklerim')).users.find((u) => u.id === b.user.id)?.publicNo, noB);
    assert.equal((await ok(call('GET', '/api/followers', null, a.session), 'takipçilerim')).users.find((u) => u.id === b.user.id)?.publicNo, noB);
    assert.equal((await ok(call('GET', '/api/me/friends', null, a.session), 'arkadaşlar')).friends.find((u) => u.id === b.user.id)?.publicNo, noB);
    // Odanın yetkilileri ve kişileri.
    const room = (await ok(call('POST', '/api/rooms', { title: 'Listeli Oda' }, a.session), 'oda')).room;
    await ok(call('POST', '/api/rooms/admin', { room: room.id, user: b.user.id, admin: true }, a.session), 'yetkili');
    const staff = await ok(call('GET', `/api/rooms/staff?room=${room.id}`, null, a.session), 'yetkililer');
    assert.equal(staff.admins.find((x) => x.id === b.user.id)?.publicNo, noB);
    const members = await ok(call('GET', `/api/rooms/members?room=${room.id}`, null, a.session), 'oda kişileri');
    for (const m of members.members) assert.match(String(m.publicNo), /^\d{8}$/, m.name);
  });
});
