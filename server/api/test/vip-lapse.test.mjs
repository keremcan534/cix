// VIP düşüşü (vip-lapse.mjs, owners 16 Dec 2026: "Kaldırılsın") against a real Postgres: when the VIP level goes (the
// monthly evaluation, points taken back, the Abonelik ending) a worn VIP item comes off and stays in Çantam, can't be
// worn again till the level is back, and others don't see it; an open room's password goes with a note to its owner.
// One whose level (or Lv.4 room) is enough keeps everything. The money checks run after the file.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ VIP_MONTH_JOBS: '0', VIP_MONTH_TEST_CLOCK: '1', VIP_LAPSE_JOBS: '0' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j?.error ?? ''}`);
  return j;
};
const vipPoints = async (level) => (await ok(call('GET', '/api/catalog?levels=1'), 'katalog')).levels.vip.levels.find((l) => l.level === level).points;
/** An item of a VIP level's reward, or (`source` 'admin') one the staff gave. */
const own = (u, sku, kind, source = 'level') =>
  q("INSERT INTO entitlements (user_id, sku, kind, price, source, origin, ref) VALUES ($1, $2, $3, 0, $4, $5, $6)", [
    u.user.id,
    sku,
    kind,
    source,
    source === 'level' ? 'VIP 4' : null,
    `${source}:vl-${rnd(6)}`,
  ]);
const equip = (u, slot, sku) => call('POST', '/api/shop/equip', { slot, sku }, u.session);
const economy = (u) => ok(call('GET', '/api/economy', null, u.session), 'ekonomi');
const looksOf = async (viewer, u) => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüş')).looks[u.user.id];
const worn = async (u) => (await q('SELECT equipped FROM users WHERE id = $1', [u.user.id]))[0].equipped;
const lockOf = async (roomId) => (await q('SELECT password_hash FROM rooms WHERE id = $1', [roomId]))[0].password_hash;
const openLocked = async (u) => (await ok(call('POST', '/api/rooms', { title: `Kilitli ${rnd(3)}`, password: '1234' }, u.session), 'şifreli oda')).room.id;
const lockNotes = (u) => q("SELECT title, body FROM team_notices WHERE target = $1 AND category = 'vip' AND ref LIKE 'viplock:%'", [u.user.id]);

let admin, viewer;
const sweep = async () => ok(call('POST', '/api/admin/vip/lapse/run', {}, admin.session), 'süpürme');

describe('VIP düşüşü: ayrıcalıklar kalkar', () => {
  test('aylık değerlendirmede VIP gidince: eşya çıkar ama Çantam’da kalır, şifre kalkar ve bildirim gelir', async () => {
    admin = await h.account('Yönetici', 'admin');
    viewer = await signUp('Bakan');
    const u = await signUp('Düşen VIP');
    const vip4 = await vipPoints(4);
    // A VIP 4 past its first month, with one missed month already: this evaluation ends VIP.
    await q(
      "UPDATE users SET svip_xp = $2, vip_period_start = now() - interval '40 days', vip_eval_at = now() - interval '1 minute', vip_period_level = 4, vip_first = false, vip_misses = 1 WHERE id = $1",
      [u.user.id, vip4],
    );
    await own(u, 'fr-gold', 'frame'); // VIP 4
    await ok(equip(u, 'frame', 'fr-gold'), 'VIP 4 takar');
    const room = await openLocked(u);
    assert.equal((await looksOf(viewer, u)).frame, 'fr-gold');

    const r = await ok(call('POST', '/api/admin/vip/month/run', { at: new Date().toISOString() }, admin.session), 'değerlendirme');
    assert.ok(r.lost >= 1);
    assert.equal((await worn(u)).frame, undefined, 'çerçeve çıkarıldı');
    assert.equal(await lockOf(room), null, 'şifre kalktı');
    const notes = await lockNotes(u);
    assert.equal(notes.length, 1);
    assert.match(notes[0].body, /VIP seviyen düştüğü için odanın şifresi kaldırıldı\./);
    // Still mine, not worn, not seen.
    const eco = await economy(u);
    assert.ok(eco.items.some((x) => x.sku === 'fr-gold'), 'Çantam’da duruyor');
    assert.equal(eco.equipped.frame, undefined);
    assert.equal((await looksOf(viewer, u)).frame, null);
    // Can't be worn again at this level; a lock can't be put back either.
    const [st, j] = await equip(u, 'frame', 'fr-gold');
    assert.deepEqual([st, j.code, j.need], [403, 'vip_required', 4]);
    assert.match(j.error, /VIP 4/);
    assert.equal((await call('POST', '/api/rooms/update', { id: room, password: '5678' }, u.session))[0], 403);
    // The level back: worn again.
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [u.user.id, vip4]);
    await ok(equip(u, 'frame', 'fr-gold'), 'seviye geri gelince takar');
    assert.equal((await looksOf(viewer, u)).frame, 'fr-gold');
    const audit = await q("SELECT detail FROM audit_events WHERE target = $1 AND action = 'vip_lapse.square'", [u.user.id]);
    assert.equal(audit.length, 1);
    assert.deepEqual(audit[0].detail.unlocked, [room]);
  });

  test('puan başka yoldan düşünce: süpürme yakalar; bu arada da görünmez ve takılamaz', async () => {
    const u = await signUp('Puanı Düşen');
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [u.user.id, await vipPoints(5)]);
    await own(u, 'bb-gold', 'bubble'); // VIP 5
    await own(u, 'fr-gold', 'frame'); // VIP 4
    await ok(equip(u, 'bubble', 'bb-gold'));
    await ok(equip(u, 'frame', 'fr-gold'));
    const room = await openLocked(u);
    // A refund takes points back: VIP 4 now.
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [u.user.id, await vipPoints(4)]);
    // Before any sweep: others don't see the VIP 5 bubble, the VIP 4 frame stays.
    const before = await looksOf(viewer, u);
    assert.deepEqual([before.bubble, before.frame], [null, 'fr-gold']);
    assert.equal((await economy(u)).equipped.bubble, undefined);
    await sweep();
    assert.deepEqual(await worn(u), { frame: 'fr-gold' }, 'yalnız VIP 5 balonu çıktı');
    assert.notEqual(await lockOf(room), null, 'VIP 4 kilit hakkını korur');
    assert.equal((await lockNotes(u)).length, 0);
  });

  test('yeterli seviyede ya da Lv.4 odada hiçbir şeye dokunulmaz', async () => {
    const vip = await signUp('Sağlam VIP');
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [vip.user.id, await vipPoints(5)]);
    await own(vip, 'fr-gold', 'frame');
    await ok(equip(vip, 'frame', 'fr-gold'));
    const vipRoom = await openLocked(vip);
    // A Lv.4 room keeps its lock without VIP.
    const host = await signUp('Lv4 Oda');
    await q('UPDATE users SET room_xp = 25000 WHERE id = $1', [host.user.id]);
    const hostRoom = await openLocked(host);
    const r = await sweep();
    assert.ok(r.checked >= 2);
    assert.equal((await worn(vip)).frame, 'fr-gold');
    assert.notEqual(await lockOf(vipRoom), null);
    assert.notEqual(await lockOf(hostRoom), null);
    assert.equal((await lockNotes(vip)).length + (await lockNotes(host)).length, 0);
  });

  test('Abonelik VIP 1 sayılır; bitince VIP 1 eşyası çıkar ama Çantam’da kalır', async () => {
    // An item of the app's own made VIP 1 in Yönetim › Mağaza.
    await ok(call('POST', '/api/admin/shop/update', { id: 'fr-crown-silver', minVip: 1 }, admin.session), 'VIP 1 yap');
    const u = await signUp('Aboneli');
    await q("UPDATE users SET vip_sub_until = now() + interval '5 days' WHERE id = $1", [u.user.id]);
    await own(u, 'fr-crown-silver', 'frame');
    await ok(equip(u, 'frame', 'fr-crown-silver'), 'abonelikle takar');
    assert.equal((await looksOf(viewer, u)).frame, 'fr-crown-silver');
    // Not VIP 2: still refused.
    await own(u, 'fr-gold', 'frame');
    assert.equal((await equip(u, 'frame', 'fr-gold'))[0], 403);
    // The Abonelik ends.
    await q("UPDATE users SET vip_sub_until = now() - interval '1 minute' WHERE id = $1", [u.user.id]);
    assert.equal((await looksOf(viewer, u)).frame, null, 'bitince görünmez');
    await sweep();
    assert.equal((await worn(u)).frame, undefined, 'süpürme çıkardı');
    assert.equal((await equip(u, 'frame', 'fr-crown-silver'))[0], 403);
    assert.ok((await economy(u)).items.some((x) => x.sku === 'fr-crown-silver'));
    await ok(call('POST', '/api/admin/shop/update', { id: 'fr-crown-silver', minVip: 2 }, admin.session), 'geri al');
  });

  test('başkasının verdiği VIP eşyası (yetkili, hediye) da seviyeye bağlı: takılamaz, düşüşte çıkar, seviye gelince takılır', async () => {
    const u = await signUp('Hediye Alan');
    await own(u, 'fr-gold', 'frame', 'admin');
    const [st, j] = await equip(u, 'frame', 'fr-gold');
    assert.deepEqual([st, j.code], [403, 'vip_required'], 'VIP’siz takamaz (VIP 4 eşyası)');
    assert.ok((await economy(u)).items.some((x) => x.sku === 'fr-gold'), 'Çantam’da durur');
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [u.user.id, await vipPoints(4)]);
    await ok(equip(u, 'frame', 'fr-gold'), 'seviyeyle takar');
    assert.equal((await looksOf(viewer, u)).frame, 'fr-gold');
    // The level goes (a refund, say): the sweep takes it off and others no longer see it.
    await q('UPDATE users SET svip_xp = 0 WHERE id = $1', [u.user.id]);
    assert.equal((await looksOf(viewer, u)).frame ?? null, null, 'başkaları görmez');
    await sweep();
    assert.equal((await worn(u)).frame ?? null, null, 'süpürme çıkarır');
    assert.ok((await economy(u)).items.some((x) => x.sku === 'fr-gold'), 'yine Çantam’da');
  });

  test('süpürmeyi yalnız yönetici çalıştırır', async () => {
    assert.equal((await call('POST', '/api/admin/vip/lapse/run', {}, viewer.session))[0], 403);
  });
});
