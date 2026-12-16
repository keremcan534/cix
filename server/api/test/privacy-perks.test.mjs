// Gizlilik as a VIP / Rütbe right (owners, 26 Nov 2026; privacy.mjs PRIVACY_PERKS, levels.mjs): an account without the
// right can't move its choice off the default; one with it can; a right that lapses puts the choice back.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ PRIVACY_PERKS: '1' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const vipPoints = async (level) => (await ok(call('GET', '/api/catalog?levels=1'), 'katalog')).levels?.vip?.levels?.find((l) => l.level === level)?.points;

describe('Gizlilik: VIP ve Rütbe ayrıcalığı', () => {
  test('normal kullanıcı değiştiremez; VIP olunca açılır; VIP düşünce ayar varsayılana döner', async () => {
    const u = await signUp('Gizli');
    const none = await ok(call('GET', '/api/me/privacy', null, u.session), 'okuma');
    assert.deepEqual(none.perks, []);
    assert.deepEqual(none.perkLevels.privacy_room, { vip: 2, noble: 1 });
    const [st, j] = await call('PATCH', '/api/me/privacy', { showCurrentRoom: false }, u.session);
    assert.deepEqual([st, j.code], [403, 'privacy_perk']);
    assert.match(j.error, /VIP 2 ya da Rütbe/);
    // Kimler ulaşabilir stays for everyone; "Kimse" for marks is a right.
    await ok(call('PATCH', '/api/me/privacy', { dmFrom: 'following', marksFrom: 'everyone' }, u.session), 'herkese açık seçim');
    assert.equal((await call('PATCH', '/api/me/privacy', { marksFrom: 'nobody' }, u.session))[0], 403);

    const points = (await vipPoints(4)) ?? 1e9;
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [u.user.id, points]);
    const vip = await ok(call('GET', '/api/me/privacy', null, u.session), 'VIP 4');
    assert.deepEqual(new Set(vip.perks), new Set(['privacy_room', 'privacy_global', 'privacy_online', 'badge', 'frame']));
    await ok(call('PATCH', '/api/me/privacy', { showCurrentRoom: false, showOnline: false, globalHideName: true }, u.session), 'VIP ile');
    assert.equal((await call('PATCH', '/api/me/privacy', { profilePublic: false }, u.session))[0], 403, 'VIP 6 ayrıcalığı');

    // The VIP is gone: the next read puts every choice past the rights back.
    await q('UPDATE users SET svip_xp = 0 WHERE id = $1', [u.user.id]);
    const back = (await ok(call('GET', '/api/me/privacy', null, u.session), 'düşünce')).privacy;
    assert.deepEqual([back.showCurrentRoom, back.showOnline, back.globalHideName, back.dmFrom], [true, true, false, 'following']);
  });

  test('Sessiz ziyaret: hakkı yokken açılamaz ve kapalı okunur; hak düşünce seçim varsayılana (açık) döner', async () => {
    const u = await signUp('Sessiz Seçim');
    const none = await ok(call('GET', '/api/me/privacy', null, u.session), 'okuma');
    assert.equal(none.privacy.silentVisit, false, 'hakkı yokken işlemez, kapalı görünür');
    assert.deepEqual(none.perkLevels.silent_visit, { vip: 7, noble: 3 });
    const [st, j] = await call('PATCH', '/api/me/privacy', { silentVisit: true }, u.session);
    assert.deepEqual([st, j.code, j.perk], [403, 'privacy_perk', 'silent_visit']);
    assert.match(j.error, /Sessiz ziyaret VIP 7 ya da Rütbe/);
    // Off is always allowed (an app shows it off) and changes nothing.
    await ok(call('PATCH', '/api/me/privacy', { silentVisit: false }, u.session), 'kapalı göndermek serbest');

    const points = (await vipPoints(7)) ?? 1e9;
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [u.user.id, points]);
    assert.equal((await ok(call('GET', '/api/me/privacy', null, u.session), 'VIP 7')).privacy.silentVisit, true, 'hak gelince açık');
    await ok(call('PATCH', '/api/me/privacy', { silentVisit: false }, u.session), 'kapat');
    assert.equal((await q('SELECT silent_visit FROM privacy_settings WHERE user_id = $1', [u.user.id]))[0].silent_visit, false);
    // The VIP is gone: the choice goes back to the default (on), so a right that comes back starts silent, as before.
    await q('UPDATE users SET svip_xp = 0 WHERE id = $1', [u.user.id]);
    assert.equal((await ok(call('GET', '/api/me/privacy', null, u.session), 'düşünce')).privacy.silentVisit, false, 'hakkı yok: işlemez');
    assert.equal((await q('SELECT count(*)::int AS n FROM privacy_settings WHERE user_id = $1 AND NOT silent_visit', [u.user.id]))[0].n, 0, 'düşüşte sıfırlandı');
    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [u.user.id, points]);
    assert.equal((await ok(call('GET', '/api/me/privacy', null, u.session), 'geri gelince')).privacy.silentVisit, true);
  });

  test('VIP ikonu ve VIP çerçevesi: açık başlar; VIP kapatabilir ve başkaları görmez; VIP olmayan açamaz; düşünce açığa döner', async () => {
    const u = await signUp('Vip Görünüş');
    const viewer = await signUp('Bakan Göz');
    const looks = async () => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüş')).looks[u.user.id];
    const none = await ok(call('GET', '/api/me/privacy', null, u.session), 'okuma');
    assert.deepEqual([none.privacy.vipIcon, none.privacy.vipFrame], [true, true], 'açık başlar');
    assert.deepEqual(none.perkLevels.badge, { vip: 1, noble: null }, 'yalnız VIP verir');
    assert.deepEqual(none.perkLevels.frame, { vip: 1, noble: null });
    const [st, j] = await call('PATCH', '/api/me/privacy', { vipFrame: true }, u.session);
    assert.deepEqual([st, j.code, j.perk], [403, 'privacy_perk', 'frame']);
    assert.match(j.error, /VIP çerçevesi VIP 1 ayrıcalığıdır/);
    const before = await looks();
    assert.ok(!('vipIcon' in before) && !('vipFrame' in before), 'açıkken alan gitmez (eski uygulama bir şey görmez)');

    await q('UPDATE users SET svip_xp = $2 WHERE id = $1', [u.user.id, (await vipPoints(3)) ?? 1e9]);
    const vip = await ok(call('GET', '/api/me/privacy', null, u.session), 'VIP 3');
    assert.ok(vip.perks.includes('badge') && vip.perks.includes('frame'));
    const off = await ok(call('PATCH', '/api/me/privacy', { vipIcon: false }, u.session), 'ikonu kapat');
    assert.deepEqual([off.privacy.vipIcon, off.privacy.vipFrame], [false, true]);
    let l = await looks();
    assert.equal(l.vipIcon, false, 'başkaları ikonu görmez');
    assert.ok(!('vipFrame' in l));
    assert.ok(l.vipLevel >= 3, 'seviye yine görünür');
    await ok(call('PATCH', '/api/me/privacy', { vipFrame: false, vipIcon: true }, u.session), 'çerçeveyi kapat, ikonu aç');
    l = await looks();
    assert.deepEqual([l.vipIcon, l.vipFrame], [undefined, false]);

    // VIP gone: the choice goes back to the default.
    await q('UPDATE users SET svip_xp = 0 WHERE id = $1', [u.user.id]);
    const back = (await ok(call('GET', '/api/me/privacy', null, u.session), 'düşünce')).privacy;
    assert.deepEqual([back.vipIcon, back.vipFrame], [true, true]);
    assert.ok(!('vipFrame' in (await looks())));
  });

  test('Rütbe Ayrıcalıklarım: rozet düğmesinin adı ne kapattığını söyler; Rütbe sayfası hakkın adını korur', async () => {
    const u = await signUp('Rütbe Metin');
    const mine = await ok(call('GET', '/api/ranks/me/privileges', null, u.session), 'rütbe ayrıcalıklarım');
    const badge = (mine.privileges ?? mine).find((p) => p.key === 'RANK_BADGE');
    assert.equal(badge.displayName, 'Rütbemi göster');
    assert.match(badge.description, /rozetin, çerçeven, balonun, giriş efektin, ad stilin gizlenir ve Rütbeliler listesinde görünmezsin/);
    const matrix = await ok(call('GET', '/api/ranks/privilege-matrix', null, u.session), 'rütbe sayfası');
    assert.equal(matrix.privileges.find((p) => p.key === 'RANK_BADGE').displayName, 'Rütbe rozeti');
  });
});
