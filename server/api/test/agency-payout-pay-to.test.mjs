// Ajans ödeme talebinin ödeme bilgisi (agency.mjs payouts/request, migration 311) against a real Postgres: the
// request carries an IBAN or another account and its holder, checked by the withdrawal's rules and kept in plain
// Latin letters without spaces; the holder is compared with the owner's verified ID. An older app sends none and its
// request still opens. Only the owner (and whoever typed it) sees it in the app; the centre's approvers see it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ref = () => `t${rnd(8)}`;
// Made-up IBANs with good check digits (the registry's examples), never a real person's.
const TR_IBAN = 'tr33 0006 1005 1978 6457 8413 26';
const TR_KEY = 'TR330006100519786457841326';
const GB_IBAN = 'GB82 WEST 1234 5698 7654 32';

async function account(name, gender = null) {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const idDoc = (uid, name) => q("INSERT INTO identity_checks (user_id, kind, status, consent_version, doc_name) VALUES ($1, 'id', 'approved', 'test', $2)", [uid, name]);

describe('Ajans ödeme talebinde ödeme bilgisi', () => {
  let admin, admin2, owner, owner2, staffer, A, B;

  test('kurulum: iki ajans, kapanmış dönemde kazanç, sahiplerin kimliği', async () => {
    [admin, admin2, owner, owner2, staffer] = await Promise.all(['Merkez', 'Merkez İki', 'Sahip', 'İkinci sahip', 'Ekip'].map((n) => account(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = ANY($1::uuid[])", [[admin.id, admin2.id]]);
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul', levels: [{ key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false }] },
        reason: 'Test',
      }),
    );
    ok(await admin.post('/api/admin/agency/settings', { key: 'payout_policy', value: { min_diamonds: 100 }, reason: 'Test' }));
    A = ok(await admin.post('/api/admin/agency/create', { name: `Bilgi ${rnd(3)}`, owner: owner.id })).agency;
    B = ok(await admin.post('/api/admin/agency/create', { name: `Başka ${rnd(3)}`, owner: owner2.id })).agency;
    ok(await owner.post('/api/agency/staff/set', { id: A.id, user: staffer.id, extra: ['payouts.request', 'reports.commission'] }));
    for (const [X, name] of [[A, 'Yayıncı'], [B, 'Yayıncı İki']]) {
      const star = await account(name, 'Kadın');
      const code = (await q('SELECT code FROM agencies WHERE id = $1', [X.id]))[0].code;
      ok(await star.post('/api/agency/join', { code, method: 'link' }));
      ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 2000, ref: ref() }), 'gelir');
    }
    for (const { period } of await q('SELECT DISTINCT period FROM agency_ledger')) await q('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
    await idDoc(owner.id, 'ŞÜKRÜ ÖZTÜRK');
    await idDoc(owner2.id, 'AYŞE YILMAZ');
  });

  test('yanlış IBAN, eksik ad ya da bilinmeyen yöntem: talep açılmaz', async () => {
    refused(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', method: 'iban', details: { holder: 'Şükrü Öztürk', account: 'TR330006100519786457841327' }, ref: ref() }), 400, 'IBAN');
    refused(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', method: 'iban', details: { holder: 'Ş', account: TR_IBAN }, ref: ref() }), 400, 'ad');
    refused(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', method: 'payoneer', details: {}, ref: ref() }), 400, 'yöntem');
    refused(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', details: { holder: 'Şükrü Öztürk', account: TR_IBAN }, ref: ref() }), 400, 'yöntemsiz');
    assert.equal((await q('SELECT 1 FROM agency_payouts')).length, 0);
  });

  test('eski uygulama ödeme bilgisi göndermez: talep yine açılır, bilgi boş', async () => {
    const p = ok(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', ref: ref() })).payout;
    assert.equal(p.payTo, null);
    const [row] = await q('SELECT pay_method, pay_holder, pay_account, holder_matches_id FROM agency_payouts WHERE id = $1', [p.id]);
    assert.deepEqual(row, { pay_method: null, pay_holder: null, pay_account: null, holder_matches_id: null });
    const list = ok(await admin.get('/api/admin/agency/payouts?status=pending')).payouts.find((x) => x.id === p.id);
    assert.deepEqual([list.payTo, list.holderMatchesId], [null, null]);
    ok(await owner.post('/api/agency/payouts/cancel', { id: A.id, payoutId: p.id }));
  });

  test('IBAN ve hesap sahibi talebe yazılır: düz Latin harf, boşluksuz; kimlikle tutar', async () => {
    const r0 = ref();
    const p = ok(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', method: 'iban', details: { holder: '  Şükrü   Öztürk ', account: TR_IBAN }, ref: r0 })).payout;
    assert.deepEqual(p.payTo, { method: 'iban', holder: 'Sukru Ozturk', account: TR_KEY });
    const [row] = await q('SELECT pay_method, pay_holder, pay_account, holder_matches_id FROM agency_payouts WHERE id = $1', [p.id]);
    assert.deepEqual(row, { pay_method: 'iban', pay_holder: 'Sukru Ozturk', pay_account: TR_KEY, holder_matches_id: true });
    // A retry of the same request is the same request.
    const again = ok(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', method: 'iban', details: { holder: 'Şükrü Öztürk', account: TR_IBAN }, ref: r0 }));
    assert.deepEqual([again.replay, again.payout.id], [true, p.id]);

    // The owner sees it on the request and as the last details; a team member with the right to see payouts doesn't.
    const mine = ok(await owner.get(`/api/agency/payouts?id=${A.id}`));
    assert.deepEqual(mine.payouts.find((x) => x.id === p.id).payTo, p.payTo);
    assert.deepEqual(mine.lastPayTo, p.payTo);
    const team = ok(await staffer.get(`/api/agency/payouts?id=${A.id}`));
    assert.equal(team.payouts.find((x) => x.id === p.id).payTo, null);
    assert.equal(team.lastPayTo, null);

    // The centre: who and where, before Onayla and Ödendi; both still work as before.
    const row2 = ok(await admin.get('/api/admin/agency/payouts?status=pending')).payouts.find((x) => x.id === p.id);
    assert.deepEqual([row2.payTo, row2.holderMatchesId, row2.idName], [p.payTo, true, null]);
    ok(await admin.post('/api/admin/agency/payouts/decide', { payoutId: p.id, action: 'approve' }), 'onay');
    ok(await admin2.post('/api/admin/agency/payouts/decide', { payoutId: p.id, action: 'pay', paymentRef: 'BANKA-1' }), 'ödeme');
    const paid = ok(await admin.get('/api/admin/agency/payouts?status=paid')).payouts.find((x) => x.id === p.id);
    assert.deepEqual(paid.payTo, p.payTo, 'ödenmiş talepte de görünür');
  });

  test('ekipten biri başka bir hesap yazarsa: kendisi görür, merkez kimlikle tutmadığını görür', async () => {
    // New earnings in a closed period, so A can be asked again.
    const star = await account('Yayıncı Üç', 'Kadın');
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
    ok(await star.post('/api/agency/join', { code, method: 'link' }));
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 1000, ref: ref() }), 'gelir');
    for (const { period } of await q('SELECT DISTINCT period FROM agency_ledger')) await q('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
    const p = ok(await staffer.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', method: 'other', details: { holder: 'Çağrı Işık', account: 'Wise: cagri@example.com' }, ref: ref() })).payout;
    assert.deepEqual(p.payTo, { method: 'other', holder: 'Cagri Isik', account: 'Wise: cagri@example.com' });
    assert.deepEqual(ok(await staffer.get(`/api/agency/payouts?id=${A.id}`)).payouts.find((x) => x.id === p.id).payTo, p.payTo, 'yazan görür');
    assert.deepEqual(ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).payouts.find((x) => x.id === p.id).payTo, p.payTo, 'sahip görür');
    const row = ok(await admin.get('/api/admin/agency/payouts?status=pending')).payouts.find((x) => x.id === p.id);
    assert.deepEqual([row.holderMatchesId, row.idName], [false, 'ŞÜKRÜ ÖZTÜRK']);
  });

  test('kimliği başka adla olan sahip: tutmuyor uyarısı; kendi hesabına aktarma bilgisiz kalır', async () => {
    const p = ok(await owner2.post('/api/agency/payouts/request', { id: B.id, currency: 'USD', method: 'iban', details: { holder: 'Mehmet Demir', account: GB_IBAN }, ref: ref() })).payout;
    assert.equal(p.payTo.account, 'GB82WEST12345698765432');
    const row = ok(await admin.get('/api/admin/agency/payouts?status=pending')).payouts.find((x) => x.id === p.id);
    assert.deepEqual([row.holderMatchesId, row.idName], [false, 'AYŞE YILMAZ']);
    ok(await owner2.post('/api/agency/payouts/cancel', { id: B.id, payoutId: p.id }));
    // Hesabıma aktar: no money from the bank, no details.
    ok(await owner2.post('/api/agency/payouts/self', { id: B.id, ref: ref() }), 'kendi hesabına');
    const [self] = await q('SELECT pay_method, holder_matches_id FROM agency_payouts WHERE agency_id = $1 AND self_transfer', [B.id]);
    assert.deepEqual(self, { pay_method: null, holder_matches_id: null });
  });
});
