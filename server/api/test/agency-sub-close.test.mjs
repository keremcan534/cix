// Closing a sub-agency (POST /api/agency/sub/close, the centre approves in transfers/decide; agency-ops.mjs
// completeTransfer 'sub_close') against a real Postgres: the sub-agency closes and its streamers move to the parent,
// its own owner too when she streams in it (an owner may join her own agency with its code).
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
const ref = () => `t${rnd(8)}`;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const codeOf = async (a) => (await q('SELECT code FROM agencies WHERE id = $1', [a.id]))[0].code;
const openAgency = async (u) => (await q('SELECT agency_id, method FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [u.id]))[0] ?? null;

describe('Alt ajans kapanışı', () => {
  test('sahibi kendi ajansında yayıncıyken de kapanır; sahibi ve yayıncıları üst ajansa geçer', async () => {
    const admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const [pOwner, ayse, star] = await Promise.all([account('Üst Sahip', null), account('Ayşe Sahip'), account('Alt Yayıncı')]);
    const P = ok(await admin.post('/api/admin/agency/create', { name: `Üst ${rnd(3)}`, owner: pOwner.id })).agency;
    const S = ok(await admin.post('/api/admin/agency/create', { name: `Alt ${rnd(3)}`, owner: ayse.id, parentId: P.id })).agency;
    // The owner streams in her own agency (allowed: linkStreamer's owner check lets an owner join her own).
    ok(await ayse.post('/api/agency/join', { code: await codeOf(S), method: 'code' }), 'sahip kendi ajansına katılır');
    ok(await star.post('/api/agency/join', { code: await codeOf(S), method: 'code' }), 'yayıncı katılır');

    const t = ok(await ayse.post('/api/agency/sub/close', { id: S.id, reason: 'Kapatıyoruz', ref: ref() }), 'kapatma talebi').transfer;
    const d = ok(await admin.post('/api/admin/agency/transfers/decide', { transferId: t.id, approve: true, note: 'Uygun' }), 'merkez onayı').transfer;
    assert.equal(d.status, 'completed');

    assert.equal((await q('SELECT status FROM agencies WHERE id = $1', [S.id]))[0].status, 'closed');
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_parents WHERE agency_id = $1 AND valid_to IS NULL', [S.id]))[0].n, 0, 'üst bağı kapanır');
    for (const [who, name] of [[ayse, 'eski sahip'], [star, 'yayıncı']]) assert.deepEqual(await openAgency(who), { agency_id: P.id, method: 'transfer' }, `${name} üst ajansa geçer`);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_streamers WHERE agency_id = $1 AND end_reason = 'agency_closed'", [S.id]))[0].n, 2);
  });
});
