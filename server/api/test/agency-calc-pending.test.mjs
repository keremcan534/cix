// Staff's commission run and period close (agency-admin.mjs commissions/run, periods/close) against a real Postgres:
// the commissions still waiting are computed one income per transaction, as the agency job does (runJobs 'calc'). In
// one transaction for them all, one that failed undid every other commission computed before it, the route answered
// 500 and the period stayed open; and each assistant's account the run paid stayed locked until the last one was done,
// so a gift to a streamer that assistant brought waited for the whole run.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, name, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const codeOf = async (agencyId) => (await q('SELECT code FROM agencies WHERE id = $1', [agencyId]))[0].code;
/** An income left uncalculated (as one whose calculation failed in the gift's transaction): only the row, still pending. */
const pending = async (streamer, diamonds = 1000) =>
  Number(
    (await q("INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds) VALUES ($1, 'gift', $2, $3) RETURNING id", [streamer.id, `test:${rnd(10)}`, diamonds]))[0]
      .id,
  );
const statusOf = async (id) => (await q('SELECT calc_status FROM income_events WHERE id = $1', [id]))[0].calc_status;
const commissionsOf = async (id) => (await q('SELECT count(*)::int AS n FROM agency_commissions WHERE income_event_id = $1', [id]))[0].n;

describe('Ajans merkezi: bekleyen komisyonlar', () => {
  let admin, owner, helper, brought, plain;

  test('kurulum: ajans, asistan, asistanın getirdiği ve kendi gelen yayıncı', async () => {
    [admin, owner, helper, brought, plain] = await Promise.all(['Merkez', 'Sahip', 'Asistan', 'Getirilen', 'Kendi Gelen'].map((n) => account(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const A = ok(await admin.post('/api/admin/agency/create', { name: `Bekleyen ${rnd(3)}`, owner: owner.id })).agency;
    ok(await helper.post('/api/agency/join', { code: await codeOf(A.id), method: 'code' }), 'asistan adayı yayıncı olur');
    let H = ok(await owner.post('/api/agency/assistants/add', { id: A.id, user: helper.id, pct: 80 }), 'asistan atanır').assistant;
    H = ok(await helper.post('/api/agency/assistants/offer/answer', { assistantId: H.id, answer: 'accept' }), 'asistan onaylar').assistant;
    ok(await brought.post('/api/agency/join', { code: H.code, method: 'code' }), 'asistanın koduyla katılır');
    ok(await plain.post('/api/agency/join', { code: await codeOf(A.id), method: 'code' }), 'ajans koduyla katılır');
  });

  test('biri hesaplanamasa da diğerleri yazılır; dönem kapanır; düzelince kalan da hesaplanır', async () => {
    const [bad, good] = [await pending(plain), await pending(brought)];
    // The calculation of `bad` fails (as a deadlock or a lost lock would), every time until the trigger goes.
    await q(`CREATE FUNCTION test_calc_fail() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.income_event_id = ${bad} THEN RAISE EXCEPTION 'test: commission failed'; END IF;
        RETURN NEW;
      END $$`);
    await q('CREATE TRIGGER test_calc_fail BEFORE INSERT ON agency_commissions FOR EACH ROW EXECUTE FUNCTION test_calc_fail()');
    try {
      const run = ok(await admin.post('/api/admin/agency/commissions/run', {}), 'komisyon çalıştırma');
      assert.deepEqual(run, { checked: 2, computed: 1, failed: 1 });
      assert.equal(await statusOf(good), 'done', 'öteki gelirin komisyonu yazıldı');
      assert.equal(await commissionsOf(good), 1);
      assert.equal(await statusOf(bad), 'pending', 'hesaplanamayan sonra yeniden denenir');
      assert.equal((await q('SELECT count(*)::int AS n FROM agency_assistant_ledger WHERE user_id = $1', [helper.id]))[0].n, 1, 'asistanın payı yazıldı');

      // Closing a period: the one that still fails doesn't keep the others uncalculated or the period open.
      const later = await pending(plain);
      const close = ok(await admin.post('/api/admin/agency/periods/close', { period: '2020-01' }), 'dönem kapatma');
      assert.equal(close.closed, true);
      assert.deepEqual(close.calc, { checked: 2, computed: 1, failed: 1 });
      assert.equal((await q("SELECT count(*)::int AS n FROM agency_periods WHERE period = '2020-01'"))[0].n, 1, 'dönem kapandı');
      assert.equal(await statusOf(later), 'done');
      assert.equal(await statusOf(bad), 'pending');
    } finally {
      await q('DROP TRIGGER test_calc_fail ON agency_commissions');
      await q('DROP FUNCTION test_calc_fail()');
    }
    assert.deepEqual(ok(await admin.post('/api/admin/agency/commissions/run', {})), { checked: 1, computed: 1, failed: 0 });
    assert.equal(await statusOf(bad), 'done');
  });

  test('ödenen asistanın hesabı, çalıştırmanın geri kalanı bitene kadar kilitli kalmaz', async () => {
    // First the income that pays the assistant, then one whose calculation waits (a lock the test holds).
    const [paid, slow] = [await pending(brought), await pending(plain)];
    await q(`CREATE FUNCTION test_calc_wait() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.income_event_id = ${slow} THEN PERFORM pg_advisory_xact_lock(4242); END IF;
        RETURN NEW;
      END $$`);
    await q('CREATE TRIGGER test_calc_wait BEFORE INSERT ON agency_commissions FOR EACH ROW EXECUTE FUNCTION test_calc_wait()');
    const gate = await h.sql.connect();
    let run;
    try {
      await gate.query('SELECT pg_advisory_lock(4242)');
      run = admin.post('/api/admin/agency/commissions/run', {});
      let waiting = false;
      for (let i = 0; i < 250 && !waiting; i++) {
        waiting = (await q("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND wait_event = 'advisory'"))[0].n > 0;
        if (!waiting) await new Promise((r) => setTimeout(r, 20));
      }
      assert.ok(waiting, 'ikinci gelirin hesabı bekliyor');
      assert.equal(await statusOf(paid), 'done', 'ilk gelirin komisyonu yazıldı bile');
      // A gift to the streamer the assistant brought would lock the assistant now: it isn't held by the run.
      const probe = await h.sql.connect();
      try {
        await probe.query('BEGIN');
        await probe.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE NOWAIT', [helper.id]);
      } finally {
        await probe.query('ROLLBACK').catch(() => {});
        probe.release();
      }
    } finally {
      await gate.query('SELECT pg_advisory_unlock(4242)').catch(() => {});
      gate.release();
      if (run) await run.catch(() => {});
      await q('DROP TRIGGER test_calc_wait ON agency_commissions');
      await q('DROP FUNCTION test_calc_wait()');
    }
    assert.deepEqual(ok(await run), { checked: 2, computed: 2, failed: 0 });
    assert.equal(await statusOf(slow), 'done');
  });
});
