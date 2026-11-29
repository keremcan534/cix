// Özel oda karşılama mesajı (the owners' Rütbe şartnamesi §23; rank-room-welcome.mjs): a Kont and above writes, in a
// room they own or hold Süper Yönetici in, a welcome each newcomer's app shows once in a while as a system line with
// their name in it. Only while its author still holds the right and their seat; turning it off and removing it never
// need the right; the contact filter and the panel's length apply; staff take one down from the panel, audited.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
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
    await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
  }
  return u;
}
const openRoom = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Karşılama ${rnd(3)}` }, owner.session), 'oda')).room;
const editor = (u, room) => call('GET', `/api/rooms/welcome?room=${room.id}`, null, u.session);
const write = (u, room, body) => call('POST', '/api/rooms/welcome', { room: room.id, ...body }, u.session);
const take = async (u, room) => (await ok(call('POST', '/api/rooms/welcome/take', { room: room.id }, u.session), 'karşılama')).welcome;
const remove = (u, room) => call('POST', '/api/rooms/welcome/remove', { room: room.id }, u.session);
const again = (owner, u) => q("UPDATE rank_room_welcome_seen SET seen_at = now() - interval '25 hours' WHERE owner_id = $1 AND user_id = $2", [owner.user.id, u.user.id]);

describe('Özel oda karşılama mesajı', () => {
  test('Kont yazar; giren adıyla bir kez görür, 24 saat sonra yine; yazan kendisi görmez', async () => {
    const owner = await member('Karşılayan Kont', 3);
    const room = await openRoom(owner);
    const v = await ok(editor(owner, room), 'düzenleyici');
    assert.deepEqual([v.welcome, v.right.active, v.maxChars, v.repeatHours, v.variable], [null, true, 120, 24, '{ad}']);
    const saved = (await ok(write(owner, room, { text: 'Hoş geldin {ad}! 🎉 {AD}, sıraya yazıl.' }), 'yaz')).welcome;
    assert.deepEqual([saved.enabled, saved.showing, saved.mine, saved.author.name], [true, true, true, 'Karşılayan Kont']);
    const guest = await signUp('Gelen Ayşe');
    assert.deepEqual(await take(guest, room), { text: 'Hoş geldin Gelen Ayşe! 🎉 Gelen Ayşe, sıraya yazıl.', by: { name: 'Karşılayan Kont' } });
    assert.equal(await take(guest, room), null, 'aynı kişiye hemen tekrar yok');
    await again(owner, guest);
    assert.ok(await take(guest, room), '24 saat sonra yine');
    assert.equal(await take(owner, room), null, 'yazan kendi mesajını görmez');
    // A room reopened keeps it (it is the owner's).
    await ok(call('POST', '/api/rooms/close', { id: room.id }, owner.session), 'kapat');
    const reopened = await openRoom(owner);
    assert.equal((await ok(editor(owner, reopened), 'yeniden')).welcome.text, 'Hoş geldin {ad}! 🎉 {AD}, sıraya yazıl.');
  });

  test('kademe yetmezse yazılamaz; süzgeç ve uzunluk; yalnız sahip ve Süper Yönetici', async () => {
    const vikont = await member('Karşılamasız Vikont', 2);
    const room = await openRoom(vikont);
    const v = await ok(editor(vikont, room), 'düzenleyici');
    assert.deepEqual([v.right.status, v.right.requiredRankName], ['rank_required', 'Kont']);
    const [st, j] = await write(vikont, room, { text: 'Merhaba' });
    assert.deepEqual([st, j.code], [403, 'rank_required']);
    assert.match(j.error, /Kont ve üzeri/);

    const owner = await member('Süzgeçli Kont', 3);
    const r2 = await openRoom(owner);
    assert.equal((await write(owner, r2, { text: 'Bana yaz 0532 123 45 67' }))[1].code, 'contact_blocked');
    assert.equal((await write(owner, r2, { text: 'x'.repeat(121) }))[0], 400);
    assert.equal((await write(owner, r2, { text: '   ' }))[0], 400);
    const plain = await signUp('Düz Yönetici');
    await ok(call('POST', '/api/rooms/admin', { room: r2.id, user: plain.user.id }, owner.session), 'yönetici');
    assert.equal((await editor(plain, r2))[0], 403, 'Yönetici yazamaz');
    assert.equal((await editor(await signUp('Yabancı'), r2))[0], 403);
  });

  test('Süper Yönetici yazar; sahip kapatır ve kaldırır (hakkı olmadan); sahibinkini Süper Yönetici değiştiremez', async () => {
    const owner = await member('Rütbesiz Sahip', 0);
    const room = await openRoom(owner);
    const sup = await member('Süper Kont', 3);
    await ok(call('POST', '/api/rooms/admin', { room: room.id, user: sup.user.id, super: true }, owner.session), 'süper');
    await ok(write(sup, room, { text: 'Süper karşılama {ad}' }), 'süper yazar');
    const guest = await signUp('Süper Misafir');
    assert.equal((await take(guest, room)).text, 'Süper karşılama Süper Misafir');
    const seen = await ok(editor(owner, room), 'sahip bakar');
    assert.deepEqual([seen.welcome.mine, seen.welcome.author.name, seen.right.status], [false, 'Süper Kont', 'rank_required']);
    assert.equal((await write(owner, room, { text: 'Benim' }))[1].code, 'rank_required', 'sahip rütbesiz yazamaz');
    assert.equal((await ok(write(owner, room, { enabled: false }), 'kapat')).welcome.enabled, false);
    await again(owner, guest);
    assert.equal(await take(guest, room), null, 'kapalı');
    assert.equal((await write(owner, room, { enabled: true }))[1].code, 'rank_required', 'açmak hakkın');
    await ok(remove(owner, room), 'kaldır');
    assert.equal((await ok(editor(owner, room), 'yok')).welcome, null);

    // The seat goes: their welcome stops.
    await ok(write(sup, room, { text: 'Yine ben' }), 'yine');
    await ok(call('POST', '/api/rooms/admin', { room: room.id, user: sup.user.id, admin: false }, owner.session), 'görevden al');
    await again(owner, guest);
    assert.equal(await take(guest, room), null, 'koltuğu giden yazanınki görünmez');

    const kont = await member('Sahip Kont', 3);
    const r2 = await openRoom(kont);
    const sup2 = await member('İkinci Süper', 4);
    await ok(call('POST', '/api/rooms/admin', { room: r2.id, user: sup2.user.id, super: true }, kont.session), 'süper');
    await ok(write(kont, r2, { text: 'Sahibin sözü' }), 'sahip yazar');
    for (const [st] of [await write(sup2, r2, { text: 'Benimki' }), await write(sup2, r2, { enabled: false }), await remove(sup2, r2)]) assert.equal(st, 403);
  });

  test('rütbe biter, askıya alınır ya da kişi kapatırsa görünmez; metin kalır; engelleyene görünmez', async () => {
    const owner = await member('Biten Kont', 3);
    const room = await openRoom(owner);
    await ok(write(owner, room, { text: 'Selam {ad}' }), 'yaz');
    const guests = await Promise.all([1, 2, 3, 4].map((i) => signUp(`Misafir ${i}`)));
    await ok(call('POST', '/api/block', { to: owner.user.id, block: true }, guests[3].session), 'engelle');
    assert.equal(await take(guests[3], room), null, 'engelleyene yok');

    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_ROOM_WELCOME_MESSAGE: false } }, owner.session), 'kapat');
    assert.equal(await take(guests[0], room), null, 'kişi hakkı kapattı');
    assert.equal((await ok(editor(owner, room), 'bak')).welcome.showing, false);
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_ROOM_WELCOME_MESSAGE: true } }, owner.session), 'aç');
    assert.ok(await take(guests[0], room));

    const admin = await h.account(`Karşılama Yöneticisi ${rnd(3)}`, 'admin');
    await ok(call('POST', '/api/admin/ranks/suspend', { userId: owner.user.id, reason: 'Şikâyet inceleniyor' }, admin.session), 'askı');
    assert.equal(await take(guests[1], room), null, 'askıda');
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: owner.user.id, reason: 'İnceleme bitti' }, admin.session), 'askı kalktı');
    assert.ok(await take(guests[1], room));

    const e = (await q("SELECT id FROM entitlements WHERE user_id = $1 AND kind = 'noble'", [owner.user.id])).rows[0];
    await ok(call('POST', '/api/admin/economy/revoke', { id: Number(e.id), reason: 'Deneme' }, admin.session), 'geri al');
    assert.equal(await take(guests[2], room), null, 'rütbe bitti');
    const kept = (await ok(editor(owner, room), 'bak')).welcome;
    assert.deepEqual([kept.text, kept.enabled, kept.showing], ['Selam {ad}', true, false], 'metin silinmez');
  });

  test('panel: kişinin karşılama mesajları görünür, gerekçeyle kaldırılır, denetime yazılır; hesap silinince gider', async () => {
    const admin = await h.account(`Moderasyon ${rnd(3)}`, 'admin');
    const owner = await member('Moderasyon Kont', 3);
    const room = await openRoom(owner);
    await ok(write(owner, room, { text: 'Kaldırılacak karşılama' }), 'yaz');
    const page = await ok(call('GET', `/api/admin/ranks/user?id=${owner.user.id}`, null, admin.session), 'kişi');
    assert.deepEqual(page.welcomes.map((w) => [w.owner.id, w.text, w.enabled]), [[owner.user.id, 'Kaldırılacak karşılama', true]]);
    assert.equal((await call('POST', '/api/admin/ranks/welcome/remove', { owner: owner.user.id, reason: 'Kural dışı' }, owner.session))[0], 403, 'yönetici değil');
    assert.equal((await call('POST', '/api/admin/ranks/welcome/remove', { owner: owner.user.id }, admin.session))[0], 400, 'gerekçe ister');
    await ok(call('POST', '/api/admin/ranks/welcome/remove', { owner: owner.user.id, reason: 'Kural dışı' }, admin.session), 'kaldır');
    assert.equal((await call('POST', '/api/admin/ranks/welcome/remove', { owner: owner.user.id, reason: 'Kural dışı' }, admin.session))[0], 404);
    const audit = (await q("SELECT detail FROM audit_events WHERE action = 'ranks.welcome_remove' AND target = $1", [owner.user.id])).rows[0];
    assert.deepEqual([audit.detail.reason, audit.detail.before.text], ['Kural dışı', 'Kaldırılacak karşılama']);

    await ok(write(owner, room, { text: 'Silinmeden önce' }), 'yeniden yaz');
    await take(await signUp('Son Misafir'), room);
    await ok(call('DELETE', '/api/me', { confirm: true }, owner.session), 'hesabı sil');
    const left = await q('SELECT (SELECT count(*) FROM rank_room_welcomes WHERE owner_id = $1 OR author_id = $1) AS w, (SELECT count(*) FROM rank_room_welcome_seen WHERE owner_id = $1) AS s', [owner.user.id]);
    assert.deepEqual([Number(left.rows[0].w), Number(left.rows[0].s)], [0, 0]);
  });
});
