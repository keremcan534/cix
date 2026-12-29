// Ekip › "Ekibe ekle" (owners, 29 Dec 2026): GET /api/agency/streamers against a real Postgres. Every open streamer is
// sent with her ID; a deleted account is marked and comes last, so the 1.2.11 app, which offers only the first 12, offers
// people who can be added. It stays in the list: the earnings lists and the CSV read the same answer.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
async function account(name) {
  const s = await signUp(name);
  return { id: s.user.id, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Ekibe ekle: ajansın yayıncı listesi', () => {
  let owner, A;
  const all = [];

  test('kurulum: 14 yayıncı, en yeni ikisinin hesabı silinmiş', async () => {
    const admin = await account('Merkez');
    owner = await account('Ajans Sahibi');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    A = ok(await admin.post('/api/admin/agency/create', { name: 'Ekip Ajansı', owner: owner.id })).agency;
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
    for (let i = 0; i < 14; i++) {
      const s = await account(`Yayıncı ${i + 1}`);
      await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [s.id]);
      ok(await s.post('/api/agency/join', { code, method: 'link' }), 'katılma');
      // The last to join is the newest.
      await q("UPDATE agency_streamers SET joined_at = now() - make_interval(days => $2) WHERE streamer_id = $1", [s.id, 20 - i]);
      all.push(s);
    }
    await q("UPDATE users SET deleted_at = now(), name = 'Silinmiş hesap' WHERE id = ANY($1::uuid[])", [[all[12].id, all[13].id]]);
  });

  test('silinmiş hesap işaretli ve en sonda; geri kalan en yeniden eskiye, ID’siyle', async () => {
    const { streamers } = ok(await owner.get(`/api/agency/streamers?id=${A.id}`));
    assert.equal(streamers.length, 14, 'kazanç listesi için hepsi duruyor');
    assert.deepEqual(streamers.map((s) => s.deleted), [...Array(12).fill(false), true, true]);
    assert.deepEqual(streamers.map((s) => s.id), [...all.slice(0, 12).reverse(), all[13], all[12]].map((s) => s.id));
    assert.ok(streamers.every((s) => /^\d{8}$/.test(s.no)), 'ID ile aranabilir');
  });

  test('silinmiş hesap ekibe eklenemez, en eski yayıncı eklenir', async () => {
    const role = ok(await owner.get(`/api/agency/staff?id=${A.id}`)).roles[0];
    assert.equal((await owner.post('/api/agency/staff/set', { id: A.id, user: all[13].id, roleId: role.id }))[0], 404);
    ok(await owner.post('/api/agency/staff/set', { id: A.id, user: all[0].id, roleId: role.id }));
    assert.deepEqual(ok(await owner.get(`/api/agency/staff?id=${A.id}`)).staff.map((s) => s.user.id), [all[0].id]);
  });
});
