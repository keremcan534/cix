// Room staff's limits on the server (rooms.mjs), not only in the app: a kick never changes a ban someone above me gave
// (else a Yönetici re-kicks the owner's blacklist for a minute and lifts their own); an Özel oda takes members only by
// application, so its door (members-only, or its password) can't be opened with one call; and a room has at most its
// level's staff, the owner counted (Lv.1 3 … Lv.14 16, Lv.15 20, app data/catalog ROOM_LIMITS), one of them at most
// Süper Yönetici (owners, 15 Dec 2026; migration 261 brought rooms with more down to one).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { ROOM_STAFF_CAPS, adminCap, joinModeOf, rulesOf, staffCap, staffCapText } from '../room-rules.mjs';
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
const setLevelXp = (owner, xp) => h.sql.query('UPDATE users SET room_xp = $2 WHERE id = $1', [owner.user.id, xp]);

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
    await setLevelXp(owner, 5_000); // Lv.2: the owner, a Süper Yönetici and two Yönetici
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

describe('Özel oda: üyelik başvuruyla', () => {
  test('üyelik herkese açık bırakılsa da başvuru olur; şifre ve "yalnız üyeler" tek istekle aşılmaz', async () => {
    const owner = await signUp('Özel Kapı Sahibi');
    const stranger = await signUp('Kapıdaki');
    await setLevelXp(owner, 25_000); // Lv.4: a password lock
    const room = await openRoom(owner, { roomType: 'private', password: '1234' });
    assert.equal(rulesOf((await h.sql.query('SELECT rules FROM rooms WHERE id = $1', [room])).rows[0].rules).joinMode, 'open', 'sahip üyeliğe dokunmadı');

    assert.deepEqual(await ok(call('POST', '/api/rooms/members/join', { room }, stranger.session), 'katıl'), { status: 'pending' });
    await refused(token(stranger, room), 403, /şifresi yanlış/);
    // Every phone reads how the room takes members as it is: by application (the button says Başvur).
    assert.equal((await ok(call('GET', `/api/room?id=${room}`, null, stranger.session), 'oda')).room.rules.joinMode, 'apply');
    const card = await ok(call('GET', `/api/rooms/members?room=${room}`, null, owner.session), 'kart');
    assert.deepEqual([card.joinMode, card.pending.map((p) => p.id)], ['apply', [stranger.user.id]]);

    // Accepted by the owner: a member skips the password, as before.
    await ok(call('POST', '/api/rooms/members/answer', { room, user: stranger.user.id, accept: true }, owner.session), 'onay');
    await ok(token(stranger, room), 'üye şifresiz girer');

    // Without a password: members only, and nobody becomes one alone.
    await ok(call('POST', '/api/rooms/update', { id: room, password: null }, owner.session), 'şifre kalkar');
    const other = await signUp('Başka Yabancı');
    assert.deepEqual(await ok(call('POST', '/api/rooms/members/join', { room }, other.session), 'katıl'), { status: 'pending' });
    await refused(token(other, room), 403, /yalnızca oda üyeleri/);
  });

  test('özel odada herkese açık üyelik seçilemez; oda tipi değişince seçilen geçerli olur', async () => {
    const owner = await signUp('Özel Ayar Sahibi');
    const room = await openRoom(owner);
    await ok(call('POST', '/api/rooms/update', { id: room, roomType: 'private' }, owner.session), 'özel');
    await refused(call('POST', '/api/rooms/update', { id: room, rules: { joinMode: 'open' } }, owner.session), 403, /Özel odada/);
    await refused(call('POST', '/api/rooms/update', { id: room, roomType: 'private', rules: { joinMode: 'open' } }, owner.session), 403, /Özel odada/);
    // Closed stays closed.
    await ok(call('POST', '/api/rooms/update', { id: room, rules: { joinMode: 'closed' } }, owner.session), 'kapalı');
    const late = await signUp('Geç Kalan');
    await refused(call('POST', '/api/rooms/members/join', { room }, late.session), 403, /üye almıyor/);
    // Back to a free room with open membership in one change: a member at once.
    const j = await ok(call('POST', '/api/rooms/update', { id: room, roomType: 'free', rules: { joinMode: 'open' } }, owner.session), 'serbest');
    assert.equal(j.room.rules.joinMode, 'open');
    assert.deepEqual(await ok(call('POST', '/api/rooms/members/join', { room }, late.session), 'katıl'), { status: 'member' });
  });

  test('özel odanın üyelik kuralı tek yerde', () => {
    assert.equal(joinModeOf('private', rulesOf({})), 'apply');
    assert.equal(joinModeOf('private', rulesOf({ joinMode: 'apply' })), 'apply');
    assert.equal(joinModeOf('private', rulesOf({ joinMode: 'closed' })), 'closed');
    assert.equal(joinModeOf('free', rulesOf({})), 'open');
    assert.equal(joinModeOf('stage', rulesOf({ joinMode: 'closed' })), 'closed');
  });
});

describe('Yetkili kontenjanı sunucuda', () => {
  test('uygulamadaki seviye tablosuyla aynı; sahip ve bir Süper Yönetici toplamın içinde', () => {
    const catalog = fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'app', 'src', 'data', 'catalog.ts'), 'utf8');
    const staff = [...catalog.slice(catalog.indexOf('export const ROOM_LIMITS')).matchAll(/staff: ([0-9_]+)/g)].slice(0, 15).map((m) => Number(m[1].replace(/_/g, '')));
    assert.deepEqual(staff, ROOM_STAFF_CAPS);
    assert.deepEqual(ROOM_STAFF_CAPS, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20]);
    assert.deepEqual([staffCap(1), staffCap(2), staffCap(15), staffCap(99), staffCap(0)], [3, 4, 20, 20, 3]);
    assert.deepEqual([adminCap(1), adminCap(6), adminCap(15)], [2, 7, 19]);
    assert.equal(staffCapText(1), 'Lv.1 odada en fazla 3 yetkili olabilir: sen, 1 Süper Yönetici ve 1 Yönetici');
  });

  test('Lv.1 odada sahiple birlikte 3 yetkili; üçüncü yönetici reddedilir; derece değişikliği ve tekrar sayılmaz; seviye artınca yer açılır', async () => {
    const owner = await signUp('Kontenjan Sahibi');
    const room = await openRoom(owner);
    const people = [];
    for (let i = 0; i < 6; i++) people.push(await signUp(`Aday ${i}`));
    for (const p of people.slice(0, 2)) await ok(setAdmin(owner, room, p), 'yönetici');
    const [st, j] = await setAdmin(owner, room, people[2]);
    assert.deepEqual([st, j.error], [409, 'Yetkili kontenjanı dolu. Lv.1 odada en fazla 3 yetkili olabilir: sen, 1 Süper Yönetici ve 1 Yönetici.']);
    assert.equal((await h.sql.query('SELECT 1 FROM room_admins WHERE room_id = $1 AND user_id = $2', [room, people[2].user.id])).rowCount, 0);
    // Someone already an admin: a rank change and a double tap still go through.
    assert.deepEqual(await ok(setAdmin(owner, room, people[0], { super: true }), 'süper'), { admin: true, super: true });
    assert.deepEqual(await ok(setAdmin(owner, room, people[1]), 'tekrar'), { admin: true, super: false });
    // One leaves: a place opens.
    await ok(setAdmin(owner, room, people[1], { admin: false }), 'yöneticilikten al');
    await ok(setAdmin(owner, room, people[2]), 'yer açıldı');
    await refused(setAdmin(owner, room, people[3]), 409, /kontenjanı dolu/);
    // Lv.3: 5 with the owner.
    await setLevelXp(owner, 10_000);
    await ok(setAdmin(owner, room, people[3]), 'Lv.3 üçüncü');
    await ok(setAdmin(owner, room, people[1]), 'Lv.3 dördüncü');
    await refused(setAdmin(owner, room, people[4]), 409, /Lv\.3 odada en fazla 5 yetkili olabilir: sen, 1 Süper Yönetici ve 3 Yönetici/);
  });

  test('odada ikinci Süper Yönetici olmaz; önce ilki Yönetici yapılır', async () => {
    const owner = await signUp('Tek Süper Sahibi');
    const a = await signUp('Birinci Süper');
    const b = await signUp('İkinci Süper');
    const room = await openRoom(owner);
    await ok(setAdmin(owner, room, a, { super: true }), 'birinci süper');
    await ok(setAdmin(owner, room, b), 'yönetici');
    const [st, j] = await setAdmin(owner, room, b, { super: true });
    assert.deepEqual([st, j.error], [409, 'Bu odada zaten bir Süper Yönetici var; önce onu Yönetici yap.']);
    assert.equal((await h.sql.query('SELECT super FROM room_admins WHERE room_id = $1 AND user_id = $2', [room, b.user.id])).rows[0].super, false);
    // A new admin straight in as Süper Yönetici is refused too, and takes no place.
    await setLevelXp(owner, 5_000);
    const c = await signUp('Üçüncü Aday');
    await refused(setAdmin(owner, room, c, { super: true }), 409, /zaten bir Süper Yönetici/);
    assert.equal((await h.sql.query('SELECT 1 FROM room_admins WHERE room_id = $1 AND user_id = $2', [room, c.user.id])).rowCount, 0);
    // The first one again as super: nothing to refuse (a double tap).
    assert.deepEqual(await ok(setAdmin(owner, room, a, { super: true }), 'tekrar'), { admin: true, super: true });
    await ok(setAdmin(owner, room, a, { super: false }), 'ilki Yönetici');
    assert.deepEqual(await ok(setAdmin(owner, room, b, { super: true }), 'şimdi ikincisi'), { admin: true, super: true });
    // Two at once: one of them only.
    await ok(setAdmin(owner, room, b, { super: false }), 'yine Yönetici');
    const answers = await Promise.all([a, b].map((p) => setAdmin(owner, room, p, { super: true })));
    assert.deepEqual(answers.map(([st2]) => st2).sort(), [200, 409]);
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM room_admins WHERE room_id = $1 AND super', [room])).rows[0].n, 1);
  });

  test('sınırın üstündeki oda (düşük seviyede fazla yönetici) yeni yönetici alamaz, var olanlar kalır', async () => {
    const owner = await signUp('Fazla Sahip');
    const room = await openRoom(owner);
    await setLevelXp(owner, 62_500); // Lv.5: 7 with the owner
    const old = [];
    for (let i = 0; i < 5; i++) old.push(await signUp(`Eski ${i}`));
    for (const p of old) await ok(setAdmin(owner, room, p), 'yönetici');
    // As if the room were Lv.1 with five admins (before 15 Dec 2026 Lv.1 had five).
    await setLevelXp(owner, 0);
    await refused(setAdmin(owner, room, await signUp('Yeni Gelen')), 409, /Lv\.1 odada en fazla 3 yetkili/);
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM room_admins WHERE room_id = $1', [room])).rows[0].n, 5);
    // A rank change and taking one away still work.
    await ok(setAdmin(owner, room, old[0], { super: true }), 'süper');
    await ok(setAdmin(owner, room, old[4], { admin: false }), 'çıkar');
    await refused(setAdmin(owner, room, old[4]), 409, /kontenjanı dolu/);
  });

  test('göç 261: birden çok Süper Yöneticili odada en önce atanan kalır, diğerleri Yönetici olur ve kayda geçer', async () => {
    const owner = await signUp('Göç Sahibi');
    const room = await openRoom(owner);
    await setLevelXp(owner, 62_500);
    const [later, first, noRecord, gone, plain] = await Promise.all(['Sonra Süper', 'İlk Süper', 'Kayıtsız Süper', 'Silinen Süper', 'Düz Yönetici'].map((n) => signUp(n)));
    for (const p of [later, first, noRecord, gone, plain]) await ok(setAdmin(owner, room, p), 'yönetici');
    // Ranks as the old rule allowed them: the route's own audit lines, oldest first for `first`; `gone` was made super
    // before anyone but its account is deleted; `noRecord` has no line at all.
    const mark = (who) =>
      h.sql.query(
        `INSERT INTO sanction_audit_logs (actor, actor_role, action, target_user, detail) VALUES ($1, 'room_owner', 'room_admin_rank', $2, jsonb_build_object('room', $3::text, 'super', true))`,
        [owner.user.id, who.user.id, room],
      );
    await mark(gone);
    await mark(first);
    await mark(later);
    await h.sql.query('UPDATE room_admins SET super = true WHERE room_id = $1 AND user_id = ANY($2::uuid[])', [room, [later, first, noRecord, gone].map((p) => p.user.id)]);
    await h.sql.query('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.user.id]);
    // Another room with one Süper Yönetici: untouched.
    const owner2 = await signUp('Tek Süperli Sahip');
    const room2 = await openRoom(owner2);
    const only = await signUp('Tek Süper');
    await ok(setAdmin(owner2, room2, only, { super: true }), 'tek süper');

    await h.sql.query(fs.readFileSync(path.join(import.meta.dirname, '..', 'migrations', '261_room_one_super.sql'), 'utf8'));

    const ranks = Object.fromEntries((await h.sql.query('SELECT user_id, super FROM room_admins WHERE room_id = $1', [room])).rows.map((r) => [r.user_id, r.super]));
    assert.deepEqual(
      [first, later, noRecord, gone, plain].map((p) => ranks[p.user.id]),
      [true, false, false, false, false],
      'ilk atanan kalır; herkes yönetici olarak kalır',
    );
    const logs = await h.sql.query("SELECT target_user, actor, actor_role, detail FROM sanction_audit_logs WHERE action = 'room_admin_demote_cap' AND detail->>'room' = $1", [room]);
    assert.deepEqual(logs.rows.map((r) => r.target_user).sort(), [later, noRecord, gone].map((p) => p.user.id).sort());
    assert.ok(logs.rows.every((r) => r.actor === null && r.actor_role === 'system' && r.detail.super === false && r.detail.super_before === true));
    assert.equal((await h.sql.query('SELECT super FROM room_admins WHERE room_id = $1 AND user_id = $2', [room2, only.user.id])).rows[0].super, true);
    assert.equal((await h.sql.query("SELECT count(*)::int AS n FROM sanction_audit_logs WHERE action = 'room_admin_demote_cap' AND detail->>'room' = $1", [room2])).rows[0].n, 0);
    // The room's own Moderasyon geçmişi says it in words.
    const log = await ok(call('GET', `/api/room/modlog?room=${room}`, null, owner.session), 'kayıt');
    assert.ok(log.rows.some((r) => r.action === 'room_admin_demote_cap' && r.by.name === 'Otomatik sistem' && /tek Süper Yönetici/.test(r.text)));
    // Run again: nothing more to do.
    await h.sql.query(fs.readFileSync(path.join(import.meta.dirname, '..', 'migrations', '261_room_one_super.sql'), 'utf8'));
    assert.equal((await h.sql.query("SELECT count(*)::int AS n FROM sanction_audit_logs WHERE action = 'room_admin_demote_cap' AND detail->>'room' = $1", [room])).rows[0].n, 3);
  });

  test('aynı anda gelen iki yeni yönetici son yeri ikisi birden alamaz', async () => {
    const owner = await signUp('Yarışan Sahip');
    const room = await openRoom(owner);
    await setLevelXp(owner, 62_500); // Lv.5: 6 admins
    for (let i = 0; i < 5; i++) await ok(setAdmin(owner, room, await signUp(`Var ${i}`)), 'yönetici');
    const late = await Promise.all([0, 1, 2].map((i) => signUp(`Son Yer ${i}`)));
    const answers = await Promise.all(late.map((p) => setAdmin(owner, room, p)));
    assert.deepEqual(answers.map(([st]) => st).sort(), [200, 409, 409]);
    const n = (await h.sql.query('SELECT count(*)::int AS n FROM room_admins WHERE room_id = $1', [room])).rows[0].n;
    assert.equal(n, 6);
  });
});
