// Yayıncıyı eski ajansına geri al (agency-admin.mjs POST /api/admin/agency/reclaim) against a real Postgres: a streamer
// who joined another agency with another account goes back to her earlier agency as of a day; what the other agency
// got from her since then is reversed and computed again for the earlier one, once, and the finance panel is told.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '1' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg} ${JSON.stringify(j)}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const num = Number;
const ref = () => `t${rnd(8)}`;
const HOUR = 3600e3;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

const balance = async (agencyId) => num((await q('SELECT coalesce(sum(amount), 0) AS a FROM agency_ledger WHERE agency_id = $1', [agencyId]))[0].a);

describe('Yayıncıyı eski ajansına geri al', () => {
  test('kazancı o tarihten beri eski ajansa geçer, öncesi yeni ajansta kalır; bir kez olur', async () => {
    const admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const [oldOwner, newOwner] = [await account('Eski Sahip', null), await account('Yeni Sahip', null)];
    const s = await account('Yayıncı');
    const A = ok(await admin.post('/api/admin/agency/create', { name: `Eski ${rnd(3)}`, owner: oldOwner.id })).agency;
    const B = ok(await admin.post('/api/admin/agency/create', { name: `Yeni ${rnd(3)}`, owner: newOwner.id })).agency;
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [B.id]))[0].code;
    ok(await s.post('/api/agency/join', { code, method: 'code' }), 'yeni ajansa girdi');
    await q("UPDATE agency_streamers SET joined_at = now() - interval '5 hours' WHERE streamer_id = $1", [s.id]);
    const income = async (diamonds, hoursAgo, type = 'gift') =>
      ok(await admin.post('/api/admin/agency/income', { streamer: s.id, type, diamonds, ref: ref(), occurredAt: new Date(Date.now() - hoursAgo * HOUR).toISOString() }), 'gelir');
    const early = (await income(4_000, 4)).commission; // before the day: stays with B
    const late1 = (await income(10_000, 2)).commission;
    const late2 = (await income(6_000, 1)).commission;
    const back = (await income(-1_000, 0.5, 'refund')).commission;
    const gone = (await income(50_000, 0.4)).commission;
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: gone.id, reason: 'Sahte gelir' }), 'merkez daha önce ters kaydetti');
    const bBefore = await balance(B.id);
    assert.ok(bBefore > 0);

    // Not allowed: a stranger, the agency she is in, too far back, no evidence.
    const stranger = await account('Yabancı', null);
    const since = new Date(Date.now() - 3 * HOUR).toISOString();
    const body = { streamer: s.id, agencyId: A.id, since, reason: 'Ajanslar kanıt gönderdi: aynı kişi iki hesap', ref: ref() };
    refused(await stranger.post('/api/admin/agency/reclaim', body), 403, 'yetkisiz');
    refused(await admin.post('/api/admin/agency/reclaim', { ...body, agencyId: B.id }), 409, 'zaten bu ajansta');
    refused(await admin.post('/api/admin/agency/reclaim', { ...body, since: new Date(Date.now() - 40 * 86400e3).toISOString() }), 400, 'çok eski');
    refused(await admin.post('/api/admin/agency/reclaim', { ...body, since: new Date(Date.now() + HOUR).toISOString() }), 400, 'ileri tarih');
    refused(await admin.post('/api/admin/agency/reclaim', { ...body, reason: '' }), 400, 'gerekçesiz');

    const r = ok(await admin.post('/api/admin/agency/reclaim', body), 'geri al');
    assert.equal(r.moved, 3, 'iki gelir ve bir iade taşındı; ters kaydı yapılan taşınmadı');
    assert.equal(r.diamonds, 15_000);
    const rate = num(late1.agencyAmount) / 10_000;
    assert.equal(num(r.fromAmount), num(late1.agencyAmount) + num(late2.agencyAmount) + num(back.agencyAmount), 'yeni ajansın aldığı geri alındı');
    assert.equal(num(r.toAmount), 15_000 * rate, 'eski ajansa kendi oranıyla yazıldı');

    // Balances: B keeps only the income before the day; A has the rest.
    assert.equal(await balance(B.id), num(early.agencyAmount));
    assert.equal(await balance(A.id), num(r.toAmount));

    // Links: B's ends at the day, A's starts then; she is A's streamer now.
    const links = await q('SELECT agency_id, joined_at, ended_at, end_reason FROM agency_streamers WHERE streamer_id = $1 ORDER BY id', [s.id]);
    assert.deepEqual(links.map((l) => [l.agency_id, l.end_reason]), [[B.id, 'reclaimed'], [A.id, null]]);
    assert.equal(links[0].ended_at.toISOString(), since);
    assert.equal(links[1].joined_at.toISOString(), since);
    assert.equal(links[1].ended_at, null);

    // One live commission per income: the old ones kept, marked; the new ones are A's.
    const live = await q('SELECT agency_id, base_diamonds FROM agency_commissions WHERE streamer_id = $1 AND reclaimed_at IS NULL ORDER BY income_event_id', [s.id]);
    assert.deepEqual(live.map((k) => [k.agency_id, num(k.base_diamonds)]), [[B.id, 4_000], [A.id, 10_000], [A.id, 6_000], [A.id, -1_000], [B.id, 50_000]]);
    const marked = await q('SELECT id FROM agency_commissions WHERE reclaim_id = $1 ORDER BY id', [r.id]);
    assert.deepEqual(marked.map((k) => num(k.id)), [late1.id, late2.id, back.id].map(num));

    // Both agencies are told; the finance panel gets one event.
    const notices = await q("SELECT agency_id, title FROM agency_notices WHERE kind = 'transfer' AND agency_id IN ($1, $2) ORDER BY id", [A.id, B.id]);
    assert.deepEqual(notices.map((n) => n.agency_id).sort(), [A.id, B.id].sort());
    const [ev] = await q('SELECT event FROM finance_outbox WHERE key = $1', [`agency-reclaim-${r.id}`]);
    assert.deepEqual([ev.event.type, ev.event.publisher_ref, ev.event.from_agency_ref, ev.event.agency_ref, ev.event.since], ['agency_move', s.id, B.id, A.id, since]);

    // Sent again: nothing more moves.
    const again = ok(await admin.post('/api/admin/agency/reclaim', body), 'tekrar');
    assert.equal(again.replay, true);
    assert.equal(await balance(A.id), num(r.toAmount));
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_reclaims WHERE streamer_id = $1', [s.id]))[0].n, 1);

    // A new gift is A's.
    const after = (await income(2_000, 0)).commission;
    assert.equal((await q('SELECT agency_id FROM agency_commissions WHERE id = $1', [after.id]))[0].agency_id, A.id);

    // The list shows it with the streamer's public number.
    const list = ok(await admin.get(`/api/admin/agency/reclaims?streamer=${s.id}`)).reclaims;
    assert.equal(list.length, 1);
    assert.equal(list[0].fromName, B.name);
    assert.equal(list[0].toName, A.name);
    assert.ok(list[0].streamerNo);
  });

  test('yeni ajansa tarihten sonra girdiyse arada ajanssız geçen gelir de eski ajansa yazılır', async () => {
    const admin = await account('Merkez 2', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const A = ok(await admin.post('/api/admin/agency/create', { name: `Eski ${rnd(3)}`, owner: (await account('S1', null)).id })).agency;
    const B = ok(await admin.post('/api/admin/agency/create', { name: `Yeni ${rnd(3)}`, owner: (await account('S2', null)).id })).agency;
    const s = await account('Yayıncı 2');
    const solo = ok(await admin.post('/api/admin/agency/income', { streamer: s.id, type: 'gift', diamonds: 3_000, ref: ref(), occurredAt: new Date(Date.now() - 2 * HOUR).toISOString() }));
    assert.equal(solo.status, 'no_agency');
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [B.id]))[0].code;
    ok(await s.post('/api/agency/join', { code, method: 'code' }));
    await income2(admin, s, 7_000);
    const r = ok(await admin.post('/api/admin/agency/reclaim', { streamer: s.id, agencyId: A.id, since: new Date(Date.now() - 3 * HOUR).toISOString(), reason: 'Kanıtlı çoklu hesap', ref: ref() }));
    assert.equal(r.moved, 2);
    assert.equal(r.diamonds, 10_000);
    assert.equal(await balance(B.id), 0);
    const [b] = await q('SELECT joined_at, ended_at FROM agency_streamers WHERE streamer_id = $1 AND agency_id = $2', [s.id, B.id]);
    assert.equal(b.ended_at.getTime(), b.joined_at.getTime(), 'yeni ajanstaki bağdan bir şey kalmaz');
  });
});

async function income2(admin, s, diamonds) {
  const [st, j] = await admin.post('/api/admin/agency/income', { streamer: s.id, type: 'gift', diamonds, ref: ref() });
  assert.equal(st, 200, j?.error);
  return j;
}
