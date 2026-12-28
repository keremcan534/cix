// Asistanlık ajansta kalmaz (owners, 28 Dec 2026): an agency's own streamer who was its assistant and goes to another
// agency (the centre moves her, or she joins it herself) stops being the old one's assistant at once, and so does every
// assistant of an agency that closes. The record used to stay open, paid nothing and kept every other agency from
// offering her an assistantship. Someone who also has a job on the old agency's team stays its assistant.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ROLE_GIFT_SWEEP_MS: '200' });
const { call, signUp } = h;

async function account(name) {
  const s = await signUp(name);
  return { id: s.user.id, name, post: (p, b) => call('POST', p, b, s.session) };
}
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const row = async (id) => (await q('SELECT ended_at, end_reason FROM agency_assistants WHERE id = $1', [id]))[0];
const codeOf = async (a) => (await q('SELECT code FROM agencies WHERE id = $1', [a.id]))[0].code;

let admin, owner, owner2, moved, waits, crew, man;
let A, B;
/** The assistant's frame in the bag (role-gifts.mjs takes it back a moment after the role ends): waits for `n`. */
const frames = async (u, n) => {
  let got;
  for (let i = 0; i < 40; i++) {
    got = (await q("SELECT count(*)::int AS n FROM entitlements WHERE user_id = $1 AND source = 'role' AND revoked_at IS NULL", [u.id]))[0].n;
    if (got === n) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.equal(got, n, `${u.name}: çantadaki asistan çerçevesi`);
};
const assistant = async (o, agency, u, accept = true) => {
  const x = ok(await o.post('/api/agency/assistants/add', { id: agency.id, user: u.id, pct: 75 }), `${u.name} teklif`).assistant;
  if (accept) ok(await u.post('/api/agency/assistants/offer/answer', { assistantId: x.id, answer: 'accept' }), `${u.name} onay`);
  return x;
};
const move = async (u, agency) => ok(await admin.post('/api/admin/agency/assign', { streamer: u.id, agencyId: agency.id, reason: 'Yönetici onayı' }), `${u.name} taşınır`);

describe('Ajans değişince asistanlık biter', () => {
  test('kurulum: iki ajans, eskisinde üç yayıncı', async () => {
    [admin, owner, owner2, moved, waits, crew, man] = await Promise.all(['Merkez', 'Eski Sahip', 'Yeni Sahip', 'Taşınan', 'Teklif Bekleyen', 'Ekipte Olan', 'Dışarıdan'].map(account));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    await q("UPDATE users SET gender = 'Kadın' WHERE id = ANY($1::uuid[])", [[moved, waits, crew].map((x) => x.id)]);
    await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [man.id]);
    A = ok(await admin.post('/api/admin/agency/create', { name: 'Eski Ajans', owner: owner.id })).agency;
    B = ok(await admin.post('/api/admin/agency/create', { name: 'Yeni Ajans', owner: owner2.id })).agency;
    ok(await admin.post('/api/admin/agency/settings', { key: 'assistant_policy', value: { max: 5 }, reason: 'Deneme' }), 'asistan sayısı');
    ok(await admin.post('/api/admin/role-gifts', { role: 'agency_assistant', sku: 'fr-frost' }), 'asistan çerçevesi');
    for (const u of [moved, waits, crew]) ok(await u.post('/api/agency/join', { code: await codeOf(A), method: 'link' }), u.name);
  });

  test('merkez başka ajansa taşıyınca eski asistanlık kapanır, yeni ajans teklif edebilir', async () => {
    const x = await assistant(owner, A, moved);
    await frames(moved, 1);
    await move(moved, B);
    await frames(moved, 0);
    const r = await row(x.id);
    assert.equal(r.end_reason, 'left');
    assert.notEqual(r.ended_at, null);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_notices WHERE agency_id = $1 AND title = 'Taşınan artık ajans asistanı değil'", [A.id]))[0].n, 1, 'eski ajansa haber');
    // She is the new one's plain streamer, and may be offered the assistantship there.
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_assistants WHERE user_id = $1 AND ended_at IS NULL', [moved.id]))[0].n, 0);
    await assistant(owner2, B, moved);
  });

  test('cevaplanmamış teklif de kapanır, haber gitmez', async () => {
    const x = await assistant(owner, A, waits, false);
    await move(waits, B);
    assert.equal((await row(x.id)).end_reason, 'left');
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_notices WHERE agency_id = $1 AND title LIKE 'Teklif Bekleyen artık%'", [A.id]))[0].n, 0);
  });

  test('eski ajansın ekibinde görevi süren asistan kalır', async () => {
    const x = await assistant(owner, A, crew);
    ok(await owner.post('/api/agency/staff/set', { id: A.id, user: crew.id, extra: [] }), 'ekip görevi');
    await move(crew, B);
    assert.equal((await row(x.id)).ended_at, null);
  });

  test('ajans kapanınca açık asistanlıkların hepsi kapanır, öteki ajansınki durur', async () => {
    const out = await assistant(owner, A, man);
    await frames(man, 1);
    ok(await admin.post('/api/admin/agency/status', { id: A.id, status: 'closed', reason: 'Kapanıyor' }), 'kapat');
    assert.equal((await row(out.id)).end_reason, 'center');
    await frames(man, 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_assistants WHERE agency_id = $1 AND ended_at IS NULL', [A.id]))[0].n, 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_assistants WHERE agency_id = $1 AND ended_at IS NULL', [B.id]))[0].n, 1);
    await assistant(owner2, B, man);
  });
});
