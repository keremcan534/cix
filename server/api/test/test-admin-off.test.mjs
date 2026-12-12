// The launch server (TEST_MODE=0, so ALLOW_TEST_TOPUP=0): an admin account gets nothing from test-admin.mjs, even with
// TEST_ADMIN_MAX unset (its default on the live server). Owners' check, 4 Dec 2026: a room at level 15 on the test
// server came from this, never from an agency or a linked room.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ ALLOW_TEST_TOPUP: '0', TEST_ADMIN_MAX: undefined, LEVELS_CACHE_MS: '0' });
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};

describe('yayın sunucusu: yöneticiye hiçbir şey verilmez', () => {
  test('yönetici hesabı sıradan hesap gibi başlar: jeton, SVIP, rütbe, oda seviyesi yok', async () => {
    const admin = await h.account('Yönetici', 'admin');
    await Promise.all([ok(h.call('GET', '/api/me', null, admin.session)), ok(h.call('GET', '/api/me', null, admin.session))]);
    const u = (await ok(h.call('GET', '/api/me', null, admin.session))).user;
    assert.equal(u.coins, 0);
    assert.equal(u.svipXp ?? 0, 0);
    assert.equal(u.wealthXp ?? 0, 0);
    assert.equal(u.charmXp ?? 0, 0);
    const [row] = (await h.sql.query('SELECT room_xp, svip_xp FROM users WHERE id = $1', [admin.user.id])).rows;
    assert.equal(Number(row.room_xp), 0);
    assert.equal(Number(row.svip_xp), 0);
    const ranks = (await h.sql.query("SELECT 1 FROM entitlements WHERE user_id = $1 AND kind = 'noble'", [admin.user.id])).rows;
    assert.equal(ranks.length, 0);
    const lots = (await h.sql.query('SELECT 1 FROM ledger WHERE user_id = $1', [admin.user.id])).rows;
    assert.equal(lots.length, 0, 'yöneticiye hiçbir para kaydı yazılmaz');
  });
});

// Test hesapları (Canlı ayarlar › test_ids, owners 12 Dec 2026): on the launch server too, a listed app ID reads its
// Cömertlik and Yankı at the top level; nothing else is given, and anyone not listed stays as they are.
describe('Test hesapları: listedeki ID seviye kilitlerini açık görür', () => {
  test('listedeki hesap en üst seviyede, jetonu ve SVIP’i aynı; listede olmayan ve liste boşalınca eski hâli', async () => {
    const tester = await h.account('Testçi');
    const other = await h.account('Sıradan');
    const no = String((await h.sql.query('SELECT public_no FROM users WHERE id = $1', [tester.user.id])).rows[0].public_no);
    const setIds = (v) => h.setLive({ test_ids: v });
    const me = async (a) => (await ok(h.call('GET', '/api/me', null, a.session))).user;

    await setIds(no);
    const u = await me(tester);
    assert.ok(u.wealthXp >= 20_333, `Cömertlik en üstte (${u.wealthXp})`);
    assert.ok(u.charmXp > 0, 'Yankı en üstte');
    assert.equal(u.coins, 0, 'jeton verilmez');
    assert.equal(u.svipXp ?? 0, 0, 'VIP verilmez');
    assert.equal((await me(other)).wealthXp ?? 0, 0, 'listede olmayan değişmez');

    await setIds('');
    assert.equal((await me(tester)).wealthXp ?? 0, 0, 'liste boşalınca eski seviyesi');
  });
});
