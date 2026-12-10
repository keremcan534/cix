// Ajanstan ayrılma, step 1 (migrations/237_agency_leaves.sql, agency-lib.mjs leave_policy / transfer_policy.enabled)
// against a real Postgres: a streamer's transfer is closed by default (the centre moves her on a Destek request), the
// leave policy is validated, and /api/agency/me says what is open.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const CLOSED = "Transfer şimdilik kapalı. Bir ajansa geçmek için Destek'e yaz; yönetim seni taşır.";

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const codeOf = async (id) => (await q('SELECT code FROM agencies WHERE id = $1', [id]))[0].code;

let admin, owner, other, streamer, A, B;
const setting = (key, value) => admin.post('/api/admin/agency/settings', { key, value, reason: 'Test ayarı' });

describe('Ajanstan ayrılma: tablo, ayarlar, transferin kapanması', () => {
  test('kurulum', async () => {
    admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    [owner, other] = [await account('Sahip A', null), await account('Sahip B', null)];
    A = ok(await admin.post('/api/admin/agency/create', { name: `Ayrılma A ${rnd(3)}`, owner: owner.id })).agency;
    B = ok(await admin.post('/api/admin/agency/create', { name: `Ayrılma B ${rnd(3)}`, owner: other.id })).agency;
    streamer = await account('Yayıncı');
    ok(await streamer.post('/api/agency/join', { code: await codeOf(A.id) }), 'katıl');
  });

  test('transfer kapalıyken transfer ve eski ayrıl talebi 409 verir', async () => {
    const before = (await q('SELECT count(*)::int AS n FROM agency_transfers'))[0].n;
    for (const body of [{ toCode: await codeOf(B.id), reason: 'Başka ajansa geçiyorum' }, { reason: 'Ayrılmak istiyorum' }]) {
      const [st, j] = await streamer.post('/api/agency/transfer', { ...body, ref: `t${rnd(8)}` });
      assert.equal(st, 409, JSON.stringify(j));
      assert.equal(j.error, CLOSED);
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_transfers'))[0].n, before);
  });

  test('leave_policy doğrulanır', async () => {
    const [st] = await setting('leave_policy', { cooldown_hours: -1 });
    assert.equal(st, 400);
    assert.equal((await setting('leave_policy', { decision_days: 0 }))[0], 400);
    ok(await setting('leave_policy', { enabled: true, cooldown_hours: 48, decision_days: 7 }), 'geçerli');
  });

  test('/api/agency/me transferEnabled=false, leaveEnabled=true döner', async () => {
    const me = ok(await streamer.get('/api/agency/me')).streamer;
    assert.equal(me.transferEnabled, false);
    assert.equal(me.leaveEnabled, true);
  });

  test('transfer açılınca yayıncı transferi yine çalışır', async () => {
    ok(await setting('transfer_policy', { enabled: true }), 'aç');
    assert.equal(ok(await streamer.get('/api/agency/me')).streamer.transferEnabled, true);
    const t = ok(await streamer.post('/api/agency/transfer', { toCode: await codeOf(B.id), reason: 'Başka ajansa geçiyorum', ref: `t${rnd(8)}` })).transfer;
    assert.deepEqual(t.needs, ['from', 'to']);
  });

  test('agency_leaves tablosu ve leave_fee defter türü var', async () => {
    const [{ n }] = await q("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'agency_leaves'");
    assert.equal(n, 16);
    const [{ def }] = await q("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'agency_ledger_kind_check'");
    assert.match(def, /leave_fee/);
  });
});
