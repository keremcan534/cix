// Ajans dışından asistan (owners, 15 Dec 2026; agency-assistants.mjs, docs/AJANS_ASISTANI.md) against a real Postgres:
// men can't be streamers, but an owner may find one by his 8-digit ID and offer him the assistantship. Once he accepts
// he is tied to the agency only as its assistant: no team rights, no commission of his own (he isn't a streamer), a
// share of the agency's commission on the streamers he brings, and he may cash out what he earns while it runs. The
// usual rules stay (one agency at a time, offer then accept, removal with his consent). Someone who belongs to another
// agency (its owner, a streamer of it, on its team) can't be named from outside; a woman named from outside who joins
// another agency as a streamer stops being the assistant.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '1' });
const { call, signUp } = h;

async function account(name) {
  const s = await signUp(name);
  return { id: s.user.id, name, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const noOf = async (u) => (await q('SELECT public_no::text AS no FROM users WHERE id = $1', [u.id]))[0].no;
const codeOf = async (agencyId) => (await q('SELECT code FROM agencies WHERE id = $1', [agencyId]))[0].code;
const diamondsOf = async (u) => Number((await q('SELECT diamonds FROM users WHERE id = $1', [u.id]))[0].diamonds);
const cashOut = async (u) => ok(await u.get('/api/wallet/cash-out'), 'çekim hakkı');

let admin, owner, man, s1, owner2, s2, staff2, woman, man3;
let T, T2;
let M; // the man's assignment in T

describe('Ajans dışından asistan', () => {
  test('kurulum: iki ajans, %20 ajans oranı', async () => {
    [admin, owner, man, s1, owner2, s2, staff2, woman, man3] = await Promise.all(
      ['Merkez', 'Sahip', 'Erkek Asistan', 'Yayıncı Bir', 'Sahip İki', 'Yayıncı İki', 'Ekip İki', 'Bağımsız Kadın', 'Erkek Üç'].map(account),
    );
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    await q("UPDATE users SET gender = 'Kadın' WHERE id = ANY($1::uuid[])", [[s1, s2, woman].map((x) => x.id)]);
    await q("UPDATE users SET gender = 'Erkek' WHERE id = ANY($1::uuid[])", [[man, staff2, man3].map((x) => x.id)]);
    T = ok(await admin.post('/api/admin/agency/create', { name: 'Dış Asistan Ajans', owner: owner.id })).agency;
    T2 = ok(await admin.post('/api/admin/agency/create', { name: 'Komşu Ajans', owner: owner2.id })).agency;
    ok(await admin.post('/api/admin/agency/settings', {
      key: 'weekly_levels',
      value: { min_active: 20, active_usd: 10, new_weeks: 0, new_level: 'ust', levels: [{ key: 'ornek', name: 'Örnek', rate: 0.2, from: 0, shown: false }, { key: 'ust', name: 'Üst', rate: 0.5, from: 1e9, shown: true }] },
      reason: 'Örnek oran',
    }));
    ok(await s2.post('/api/agency/join', { code: await codeOf(T2.id), method: 'link' }), 'komşu ajansın yayıncısı');
    ok(await owner2.post('/api/agency/staff/set', { id: T2.id, user: staff2.id, extra: [] }), 'komşu ajansın ekibi');
  });

  test('erkek yayıncı olamaz; mesajı asistanlığı anlatır', async () => {
    const no = refused(await man.post('/api/agency/join', { code: await codeOf(T.id), method: 'link' }), 403, 'erkek yayıncı olamaz');
    assert.match(no.error, /ajans asistanı/i);
    assert.equal(ok(await man.get('/api/wallet/cash-out')).code, 'men_no_cashout', 'asistan değilken çekemez');
  });

  test('ID ile arama: ajans dışındakini bulur, başka ajansa bağlı olanın nedenini söyler; ad aramasında görünmez', async () => {
    const byName = ok(await owner.get(`/api/agency/assistants/candidates?id=${T.id}&q=${encodeURIComponent('Erkek')}`)).users;
    assert.equal(byName.length, 0, 'ad araması yalnız ajansın kendi insanları');
    const one = ok(await owner.get(`/api/agency/assistants/candidates?id=${T.id}&no=${await noOf(man)}`)).users;
    assert.equal(one.length, 1);
    assert.deepEqual([one[0].id, one[0].relation, one[0].role, one[0].why], [man.id, 'outside', 'outside', null]);
    assert.match(one[0].no, /^\d{8}$/);
    const why = async (u) => ok(await owner.get(`/api/agency/assistants/candidates?id=${T.id}&no=${await noOf(u)}`)).users[0].why;
    assert.match(await why(s2), /yayıncı/, 'başka ajansın yayıncısı');
    assert.match(await why(owner2), /sahibi/, 'başka ajansın sahibi');
    assert.match(await why(staff2), /ekibinde/, 'başka ajansın ekibi');
    assert.match(await why(owner), /sahibi kendi asistanı olamaz/);
    assert.deepEqual(ok(await owner.get(`/api/agency/assistants/candidates?id=${T.id}&no=99999999`)).users, [], 'olmayan ID');
    refused(await owner.get(`/api/agency/assistants/candidates?id=${T.id}&no=abc`), 400, 'ID rakam olmalı');
    refused(await man.get(`/api/agency/assistants/candidates?id=${T.id}&no=${await noOf(s1)}`), 403, 'yalnız sahip arar');
    // The same refusals on the offer itself.
    for (const [u, re] of [[s2, /yayıncı/], [owner2, /sahibi/], [staff2, /ekibinde/]]) {
      const r = refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: u.id, pct: 50 }), 409, u.name);
      assert.match(r.error, re);
    }
  });

  test('teklif → onay: yalnız "Asistan"; ekip yetkisi yok, sayılır, liste ve kendi kartı doğru', async () => {
    M = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: man.id, pct: 80 }), 'erkeğe teklif').assistant;
    assert.deepEqual([M.pending, M.outside, M.relation, M.member], [true, true, 'outside', true]);
    assert.equal((await q('SELECT outside FROM agency_assistants WHERE id = $1', [M.id]))[0].outside, true);
    M = ok(await man.post('/api/agency/assistants/offer/answer', { assistantId: M.id, answer: 'accept' }), 'onay').assistant;
    assert.deepEqual([M.active, M.member, M.outside], [true, true, true]);
    const list = ok(await owner.get(`/api/agency/assistants?id=${T.id}`));
    assert.equal(list.open, 1, 'ajans dışından asistan yer tutar');
    assert.equal(list.assistants[0].relation, 'outside');
    // No team rights: no agency screens of the owner's, no staff row.
    refused(await man.get(`/api/agency/overview?id=${T.id}`), 403, 'ajansın paneli yok');
    refused(await man.get(`/api/agency/assistants?id=${T.id}`), 403, 'asistan listesi yok');
    refused(await man.get(`/api/agency/streamers?id=${T.id}`), 403, 'yayıncı listesi yok');
    assert.equal((await q('SELECT count(*)::int AS n FROM staff_assignments WHERE user_id = $1', [man.id]))[0].n, 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_streamers WHERE streamer_id = $1', [man.id]))[0].n, 0, 'yayıncı değil');
    const me = ok(await man.get('/api/agency/me')).assistant;
    assert.deepEqual([me.active, me.member, me.relation, me.agency.id], [true, true, 'outside', T.id]);
    // Another add runs endGone: the outside assistant is not "gone".
    ok(await s1.post('/api/agency/join', { code: M.code, method: 'link' }), 'yayıncı erkeğin koduyla katılır');
    refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: s1.id, pct: 10 }), 409, 'en fazla 1');
    assert.equal((await q('SELECT ended_at FROM agency_assistants WHERE id = $1', [M.id]))[0].ended_at, null, 'bitmez');
  });

  test('getirdiği yayıncının kazancından pay: 100 elmas, %20 komisyon, %80 pay = 16 elmas; çekebilir', async () => {
    assert.equal((await q('SELECT invited_by FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [s1.id]))[0].invited_by, man.id);
    const before = await diamondsOf(man);
    const r = ok(await admin.post('/api/admin/agency/income', { streamer: s1.id, type: 'gift', diamonds: 100, ref: `t${rnd(8)}` }), 'gelir');
    const share = (await q('SELECT amount, wallet, user_id FROM agency_assistant_ledger WHERE commission_id = $1', [r.commission.id]))[0];
    assert.deepEqual([Number(share.amount), Number(share.wallet), share.user_id], [16, 16, man.id]);
    assert.equal(await diamondsOf(man), before + 16);
    // Cash out (owners, 15 Dec 2026): an assistant may take out what they earn, man or not.
    const c = await cashOut(man);
    assert.deepEqual([c.allowed, c.code], [true, null]);
    // His own commission: none (he isn't a streamer).
    assert.equal((await q('SELECT count(*)::int AS n FROM income_events WHERE streamer_id = $1', [man.id]))[0].n, 0);
  });

  test('başka ajansa bağlanamaz: ekip olamaz, ajans kuramaz', async () => {
    const st = refused(await owner2.post('/api/agency/staff/set', { id: T2.id, user: man.id, extra: [] }), 409, 'başka ajansın ekibi');
    assert.match(st.error, /asistanı/);
    const ap = refused(await man.post('/api/agency/apply', { name: 'Erkek Ajansı' }), 409, 'ajans kuramaz');
    assert.match(ap.error, /asistanı/);
    refused(await owner2.post('/api/agency/assistants/add', { id: T2.id, user: man.id, pct: 50 }), 409, 'tek ajansın asistanı');
  });

  test('çıkarma onayla: biter, pay ve çekim hakkı durur', async () => {
    const r = ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: M.id, ask: true })).request;
    assert.equal((await q('SELECT ended_at FROM agency_assistants WHERE id = $1', [M.id]))[0].ended_at, null, 'onaysız bitmez');
    ok(await man.post('/api/agency/assistants/removal/answer', { requestId: r.id, answer: 'accept' }));
    assert.equal((await q('SELECT end_reason FROM agency_assistants WHERE id = $1', [M.id]))[0].end_reason, 'owner');
    const before = await diamondsOf(man);
    ok(await admin.post('/api/admin/agency/income', { streamer: s1.id, type: 'gift', diamonds: 100, ref: `t${rnd(8)}` }));
    assert.equal(await diamondsOf(man), before, 'pay yazılmaz');
    assert.equal((await cashOut(man)).code, 'men_no_cashout', 'çekim hakkı biter');
    assert.equal(ok(await owner.get(`/api/agency/assistants?id=${T.id}`)).open, 0, 'yer boşalır');
  });

  test('ajans dışından kadın asistan başka ajansa yayıncı olunca biter', async () => {
    const W = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: woman.id, pct: 40 })).assistant;
    assert.equal(W.outside, true);
    ok(await woman.post('/api/agency/assistants/offer/answer', { assistantId: W.id, answer: 'accept' }));
    ok(await woman.post('/api/agency/join', { code: await codeOf(T2.id), method: 'link' }), 'komşu ajansa katılır');
    const row = (await q('SELECT ended_at, end_reason FROM agency_assistants WHERE id = $1', [W.id]))[0];
    assert.equal(row.end_reason, 'left');
    assert.notEqual(row.ended_at, null);
    const notes = await q("SELECT title FROM agency_notices WHERE agency_id = $1 AND title LIKE '%artık ajans asistanı değil'", [T.id]);
    assert.ok(notes.length >= 1, 'ajansa bildirim');
  });

  test('teklif bekliyorken ajans kurdu: onaylayamaz; hesap silinince biter', async () => {
    const O = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: man3.id, pct: 30 })).assistant;
    ok(await admin.post('/api/admin/agency/create', { name: 'Erkek Üç Ajansı', owner: man3.id }), 'teklif beklerken ajans sahibi olur');
    const no = refused(await man3.post('/api/agency/assistants/offer/answer', { assistantId: O.id, answer: 'accept' }), 409, 'sahip olunca onay yok');
    assert.match(no.error, /sahibisin/);
    ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: O.id, ask: true }), 'teklif geri alınır');
    // Account deletion ends an outside assignment as any other.
    const [, extra] = await Promise.all([null, account('Erkek Dört')]);
    await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [extra.id]);
    const E = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: extra.id, pct: 30 })).assistant;
    ok(await extra.post('/api/agency/assistants/offer/answer', { assistantId: E.id, answer: 'accept' }));
    ok(await call('DELETE', '/api/me', null, extra.session), 'hesap silinir');
    assert.equal((await q('SELECT end_reason FROM agency_assistants WHERE id = $1', [E.id]))[0].end_reason, 'deleted');
  });
});
