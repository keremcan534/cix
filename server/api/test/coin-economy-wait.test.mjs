// Jeton Ekonomisi's first read after a start: a request that can't wait for it says so, and the next ones have it. One
// that fails says why, once the page asks again, and is not run over and over.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ COIN_ECONOMY_WAIT_MS: '0', COIN_ECONOMY_LIMIT_MS: '300', COIN_ECONOMY_RETRY_MS: '1500' });

describe('Jeton Ekonomisi: ilk okuma sürerken', () => {
  test('hazır değilken ne kadarının okunduğu söylenir, sonra sayfa gelir ve on dakika aynı kalır', async () => {
    const admin = await h.signUp('Yönetici');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const user = await h.signUp('Üye');
    await h.credit(user.user.id, 500);
    const ask = async () => {
      const [st, j] = await h.call('GET', '/api/admin/economy/analysis', null, admin.session);
      assert.equal(st, 200, j.error);
      return j;
    };
    // Another change holds a table the read needs for longer than a statement may take.
    const lock = await h.sql.connect();
    await lock.query('BEGIN');
    await lock.query('LOCK TABLE coin_transfers IN ACCESS EXCLUSIVE MODE');
    const raw = () => h.call('GET', '/api/admin/economy/analysis', null, admin.session);
    let failed = await raw();
    for (const end = Date.now() + 10_000; failed[0] === 200 && Date.now() < end; await new Promise((r) => setTimeout(r, 50))) failed = await raw();
    await lock.query('ROLLBACK');
    lock.release();
    assert.deepEqual([failed[0], /çok uzun sürdü/.test(failed[1].error)], [503, true]);
    assert.equal((await raw())[0], 503, 'hemen yeniden denenmez');
    await new Promise((r) => setTimeout(r, 1600));

    const first = await ask();
    assert.equal(first.ready, false);
    assert.ok(first.total >= first.done && first.done >= 0, JSON.stringify(first));
    let j = first;
    for (const end = Date.now() + 10_000; !j.ready && Date.now() < end; await new Promise((r) => setTimeout(r, 50))) j = await ask();
    assert.equal(j.ready, true);
    assert.equal(j.today, j.to);
    await h.credit(user.user.id, 500);
    assert.equal((await ask()).asOf, j.asOf);
  });
});
