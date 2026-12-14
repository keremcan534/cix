// A profile's agency (GET /api/user, social.mjs): the approved agency someone owns, else the one they stream for now,
// with `role` saying which; nobody else's agency, and none for someone in no agency.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await h.sql.query('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, post: (p, b) => call('POST', p, b, s.session) };
}
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const profile = async (of, viewer) => ok(await call('GET', `/api/user?id=${of.id}`, null, viewer.session));

describe('Profilde ajans', () => {
  test('sahip kendi ajansını, yayıncı ajansını görür; ajansı olmayanda yok', async () => {
    const admin = await account('Merkez', null);
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const owner = await account('A Sahip', null);
    const agency = ok(await admin.post('/api/admin/agency/create', { name: 'A Ajans', owner: owner.id })).agency;
    const [{ code }] = (await h.sql.query('SELECT code FROM agencies WHERE id = $1', [agency.id])).rows;
    const host = await account('B Yayıncı');
    ok(await host.post('/api/agency/join', { code, method: 'link' }), 'katıl');
    const viewer = await account('Bakan', 'Erkek');

    assert.deepEqual((await profile(owner, viewer)).agency, { id: agency.id, name: 'A Ajans', role: 'owner' });
    assert.deepEqual((await profile(host, viewer)).agency, { id: agency.id, name: 'A Ajans', role: 'streamer' });
    assert.equal((await profile(viewer, owner)).agency, null);

    // A closed agency is no longer shown, for its owner or its streamer.
    await h.sql.query("UPDATE agencies SET status = 'closed' WHERE id = $1", [agency.id]);
    assert.equal((await profile(owner, viewer)).agency, null);
    assert.equal((await profile(host, viewer)).agency, null);
  });
});
