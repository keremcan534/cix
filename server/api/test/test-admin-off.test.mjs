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
