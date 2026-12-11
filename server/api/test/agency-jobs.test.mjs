// The agency job (agency-admin.mjs runJobs) against a real Postgres: a transfer whose timeout can no longer complete it
// (the agency it goes to suspended) is cancelled with the reason, and the job's other steps still run (the 60-day rule).
// Before, the job stopped at that transfer every run until someone rejected it by hand.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const codeOf = async (id) => (await q('SELECT code FROM agencies WHERE id = $1', [id]))[0].code;

describe('Ajans işi: biri tamamlanamayan transfer', () => {
  test('süresi dolan transfer tamamlanamıyorsa gerekçesiyle iptal edilir; işin geri kalanı çalışır', async () => {
    const admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    await admin.post('/api/admin/agency/settings', { key: 'transfer_policy', value: { enabled: true }, reason: 'Test ayarı' }); // transfer is closed by default (agency-leave.test.mjs)
    const [oa, ob] = [await account('Sahip A', null), await account('Sahip B', null)];
    const A = ok(await admin.post('/api/admin/agency/create', { name: `İş A ${rnd(3)}`, owner: oa.id })).agency;
    const B = ok(await admin.post('/api/admin/agency/create', { name: `İş B ${rnd(3)}`, owner: ob.id })).agency;
    const [mover, idle] = [await account('Geçen'), await account('Uzun Süre Yok')];
    for (const s of [mover, idle]) ok(await s.post('/api/agency/join', { code: await codeOf(A.id), method: 'link' }), 'katıl');
    // The mover asks to go to B; B approves, A stays silent; then B is suspended.
    const t = ok(await mover.post('/api/agency/transfer', { toCode: await codeOf(B.id), reason: 'Başka ajansa geçiyorum', ref: `t${rnd(8)}` })).transfer;
    assert.deepEqual(t.needs, ['from', 'to']);
    ok(await ob.post('/api/agency/transfers/approve', { id: B.id, transferId: t.id, approve: true }), 'hedef onaylar');
    await q("UPDATE agencies SET status = 'suspended' WHERE id = $1", [B.id]);
    // Past the decision days (7), not yet the 30-day expiry.
    await q("UPDATE agency_transfers SET created_at = now() - interval '8 days' WHERE id = $1", [t.id]);
    // A streamer of A offline for 61 days: the job's 60-day rule, a later step.
    await q("UPDATE agency_streamers SET joined_at = now() - interval '70 days' WHERE streamer_id = $1", [idle.id]);
    await q("UPDATE users SET created_at = now() - interval '80 days' WHERE id = $1", [idle.id]);
    await q("UPDATE sessions SET last_seen_at = now() - interval '61 days' WHERE user_id = $1", [idle.id]);
    await q("UPDATE device_accounts SET last_seen_at = now() - interval '61 days' WHERE user_id = $1", [idle.id]);

    const r = ok(await admin.post('/api/admin/agency/jobs/run', {}), 'iş');
    assert.equal(r.failed, undefined, 'hiçbir adım düşmedi');
    assert.equal(r.timeoutsCancelled, 1);
    assert.equal(r.inactive, 1, 'sonraki adım (60 gün) çalıştı');
    const [row] = await q('SELECT status, decision_note FROM agency_transfers WHERE id = $1', [t.id]);
    assert.equal(row.status, 'cancelled');
    assert.match(row.decision_note, /^Süresi doldu; tamamlanamadı: Bu ajans şu an yayıncı kabul etmiyor/);
    const link = await q('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [mover.id]);
    assert.deepEqual(link.map((l) => l.agency_id), [A.id], 'yayıncı ajansında kalır');
    const [a] = await q("SELECT reason FROM agency_audit WHERE action = 'transfer.cancel' AND target_id = $1", [String(t.id)]);
    assert.equal(a?.reason, row.decision_note, 'iptal denetim kaydına yazıldı');
    // The next run has nothing left to stop on.
    assert.equal(ok(await admin.post('/api/admin/agency/jobs/run', {})).timeoutsCancelled, undefined);
  });
});
