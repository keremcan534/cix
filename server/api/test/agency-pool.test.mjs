// Agency routes must never take a second pool connection while their transaction holds one: with the pool full of
// such transactions nothing is ever released and every request of the whole API hangs (audit auth#1). A small pool
// and a long acquire wait (no safety net) make the old behaviour a hang here, not a slow answer.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ PG_POOL: '3', PG_ACQUIRE_MS: '60000', AGENCY_JOBS: '0' });

/** [status, json] within `ms`, or a failure naming the request. */
async function quick(method, p, body, session, ms = 8000) {
  const r = await fetch(h.base + p, {
    method,
    headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  }).catch((e) => assert.fail(`${method} ${p}: no answer (${e.name})`));
  return [r.status, await r.json()];
}

describe('agency routes and the connection pool', () => {
  it('parallel requests with a made-up token at agency routes leave the API answering', async () => {
    const fake = 'a'.repeat(24);
    const burst = await Promise.all([
      ...Array.from({ length: 8 }, () => quick('POST', '/api/agency/apply', {}, fake)),
      ...Array.from({ length: 4 }, () => quick('POST', '/api/agency/transfer', { reason: 'test' }, fake)),
      ...Array.from({ length: 4 }, () => quick('POST', '/api/admin/agency/settings', {}, fake)),
      ...Array.from({ length: 4 }, () => quick('POST', '/api/agency/assistants/offer/answer', { answer: 'accept', assistantId: 1 }, fake)),
    ]);
    for (const [st] of burst) assert.equal(st, 401);
    const [st, j] = await quick('GET', '/api/health');
    assert.equal(st, 200, j.error);
  });

  it('parallel refused requests from a signed-in account leave the API answering', async () => {
    const me = await h.signUp(`Meraklı ${rnd(2)}`);
    const burst = await Promise.all([
      ...Array.from({ length: 6 }, () => quick('POST', '/api/admin/agency/room', { agencyId: crypto.randomUUID() }, me.session)),
      ...Array.from({ length: 6 }, () => quick('POST', '/api/admin/agency/settings', { key: 'pool_cap', value: 1, reason: 'deneme' }, me.session)),
    ]);
    for (const [st] of burst) assert.equal(st, 403);
    // The refusals are still on record (written outside the rolled-back transaction).
    const n = (await h.sql.query("SELECT count(*)::int AS n FROM agency_audit WHERE actor_id = $1 AND result = 'denied'", [me.user.id])).rows[0].n;
    assert.equal(n, 12);
    const [st, j] = await quick('GET', '/api/health');
    assert.equal(st, 200, j.error);
    const [st2, j2] = await quick('GET', '/api/me', undefined, me.session);
    assert.equal(st2, 200, j2.error);
  });

  it('parallel transfers of earnings to a Jeton Noktası leave the API answering', async () => {
    const admin = await h.account('Yönetici', 'admin');
    const owner = await h.account('Ajans Sahibi');
    const bank = await h.account('Jeton Noktası');
    const make = async (p, body) => {
      const [st, j] = await quick('POST', p, body, admin.session);
      assert.equal(st, 200, j.error);
      return j;
    };
    await make('/api/admin/jeton/bank', { user: bank.user.id, enabled: true });
    const { agency } = await make('/api/admin/agency/create', { name: 'Havuz Ajansı', owner: owner.user.id });
    await h.sql.query("UPDATE agencies SET status = 'approved' WHERE id = $1", [agency.id]);
    // All of them wait for the bank's row while the first one, holding it, goes on reading: on its own connection.
    const burst = await Promise.all(
      Array.from({ length: 8 }, () => quick('POST', '/api/agency/payouts/bank', { id: agency.id, bank: bank.user.id, ref: rnd(10) }, owner.session)),
    );
    for (const [st, j] of burst) assert.equal(st, 409, j.error); // nothing to transfer yet
    const [st, j] = await quick('GET', '/api/health');
    assert.equal(st, 200, j.error);
  });
});
