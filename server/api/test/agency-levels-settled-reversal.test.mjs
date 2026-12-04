// The centre's reversal of a commission after its week was settled (agency-admin.mjs commissions/reverse,
// agency-levels.mjs correctSettledWeek) against a real Postgres: the week's level is worked out again without it,
// and the level top-up, the assistant's share of it, the BD's part and the referral parent's share all come back
// in new rows (append-only), so every party ends where the week without the reversed income would have left it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0', AGENCY_LEVELS_TEST_CLOCK: '1' });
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
const num = Number;
const ref = () => `t${rnd(8)}`;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

const agencySum = async (id) => num((await q('SELECT coalesce(sum(amount), 0) AS n FROM agency_ledger WHERE agency_id = $1', [id]))[0].n);
const assistantSum = async (userId) => num((await q('SELECT coalesce(sum(amount), 0) AS n FROM agency_assistant_ledger WHERE user_id = $1', [userId]))[0].n);
const bdSum = async (bdId) => num((await q('SELECT coalesce(sum(amount), 0) AS n FROM bd_ledger WHERE bd_id = $1', [bdId]))[0].n);
const diamondsOf = async (id) => num((await q('SELECT diamonds FROM users WHERE id = $1', [id]))[0].diamonds);

describe('Kapanmış haftanın gelirine ters kayıt', () => {
  let admin, stranger, P, A, B, helper, bd, s1, s2, b1, b2, legit, fake, bLegit, bFake, L, bdL, l1, lFake;

  test('kurulum: seviyeler, referans ajans, BD, asistan; hafta kapanır', async () => {
    admin = await account('Merkez', null);
    stranger = await account('Yetkisiz', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: {
          min_active: 1,
          active_usd: 1,
          new_weeks: 0,
          new_level: 'gonul',
          levels: [
            { key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false },
            { key: 'ust', name: 'Üst', rate: 0.5, from: 10_000, shown: true },
            { key: 'zirve', name: 'Zirve', rate: 0.6, from: 500_000, shown: true },
          ],
        },
        reason: 'Test',
      }),
    );
    // The parent gets 5 % of the referral agency's week from its first week on; the BD 5 % of the pool (default).
    ok(await admin.post('/api/admin/agency/settings', { key: 'referral_policy', value: { pct: 0.05, free_weeks: 0, weeks: 4 }, reason: 'Test' }));
    const pOwner = await account('Üst sahibi', null);
    P = ok(await admin.post('/api/admin/agency/create', { name: `Üst ${rnd(3)}`, owner: pOwner.id })).agency;
    const owner = await account('Sahip', null);
    A = ok(await admin.post('/api/admin/agency/create', { name: `Referans ${rnd(3)}`, owner: owner.id, parentId: P.id })).agency;
    bd = await account('BD', null);
    ok(await admin.post('/api/admin/agency/bd', { agencyId: A.id, bd: bd.id }), 'BD');
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
    // The assistant (50 %) brings s1 with her own code; s2 joins with the agency's.
    helper = await account('Asistan');
    ok(await helper.post('/api/agency/join', { code, method: 'code' }));
    let H = ok(await owner.post('/api/agency/assistants/add', { id: A.id, user: helper.id, pct: 50 })).assistant;
    H = ok(await helper.post('/api/agency/assistants/offer/answer', { assistantId: H.id, answer: 'accept' })).assistant;
    [s1, s2] = [await account('Yayıncı Bir'), await account('Yayıncı İki')];
    ok(await s1.post('/api/agency/join', { code: H.code, method: 'code' }), 'asistanın koduyla');
    ok(await s2.post('/api/agency/join', { code, method: 'code' }));
    const income = async (who, diamonds) => ok(await admin.post('/api/admin/agency/income', { streamer: who.id, type: 'gift', diamonds, ref: ref() }), 'gelir').commission;
    legit = await income(s1, 12_000);
    fake = await income(s2, 1_000_000);

    // A second agency, for two reversals at once.
    const owner2 = await account('Sahip İki', null);
    B = ok(await admin.post('/api/admin/agency/create', { name: `İkinci ${rnd(3)}`, owner: owner2.id })).agency;
    const code2 = (await q('SELECT code FROM agencies WHERE id = $1', [B.id]))[0].code;
    [b1, b2] = [await account('Be Bir'), await account('Be İki')];
    for (const s of [b1, b2]) ok(await s.post('/api/agency/join', { code: code2, method: 'code' }));
    bLegit = await income(b1, 20_000);
    bFake = await income(b2, 600_000);

    // A third agency, for an income of its week calculated after the week closed (a late one), with its own BD.
    const owner3 = await account('Sahip Üç', null);
    L = ok(await admin.post('/api/admin/agency/create', { name: `Geç ${rnd(3)}`, owner: owner3.id })).agency;
    bdL = await account('BD İki', null);
    ok(await admin.post('/api/admin/agency/bd', { agencyId: L.id, bd: bdL.id }), 'BD');
    const code3 = (await q('SELECT code FROM agencies WHERE id = $1', [L.id]))[0].code;
    const l2 = await account('Le İki');
    l1 = await account('Le Bir');
    for (const s of [l1, l2]) ok(await s.post('/api/agency/join', { code: code3, method: 'code' }));
    await income(l1, 20_000);
    lFake = await income(l2, 600_000);

    ok(await admin.post('/api/admin/agency/levels/run', { at: new Date(Date.now() + 7 * 86400e3).toISOString() }));
    const [w] = await q('SELECT level_key, adjustment FROM agency_level_weeks WHERE agency_id = $1', [A.id]);
    // Zirve (60 %): 12.000 × 30 % + 1.000.000 × 30 % on top of level 0's 30 %.
    assert.deepEqual([w.level_key, num(w.adjustment)], ['zirve', 303_600]);
    // A: (3.600 + 300.000) × 2 − the assistant's 1.800 × 2. Assistant: 50 % of s1's 7.200. BD: 5 % of 607.200.
    // P: 5 % of A's week, 607.200.
    assert.equal(await agencySum(A.id), 603_600);
    assert.equal(await assistantSum(helper.id), 3_600);
    assert.equal(await bdSum(bd.id), 30_360);
    assert.equal(await agencySum(P.id), 30_360);
  });

  test('yetkisi olmayan ters kayıt yapamaz', async () => {
    refused(await stranger.post('/api/admin/agency/commissions/reverse', { commissionId: fake.id, reason: 'Sahte gelir' }), 403);
    assert.equal(await agencySum(A.id), 603_600, 'hiçbir şey değişmedi');
  });

  test('sahte gelirin ters kaydı haftanın seviyesini, asistanı, BD’yi ve üst ajansı düzeltir', async () => {
    const r = ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: fake.id, reason: 'Sahte gelir' }), 'ters kayıt');
    // Without it the week is Üst (50 %): s1's top-up 2.400 instead of 3.600, the fake one's 300.000 back.
    assert.deepEqual(
      [r.week.rateBefore, r.week.rateAfter, r.week.levelAfter, r.week.level, r.week.assistant, r.week.bd, r.week.referral, r.bd],
      [0.6, 0.5, 'ust', -301_200, -600, -15_060, -30_060, -15_000],
    );
    // Every party where a week of s1's 12.000 alone at 50 % leaves it: A 6.000 − the assistant's half.
    assert.equal(await agencySum(A.id), 3_000);
    assert.equal(await assistantSum(helper.id), 3_000);
    assert.equal(await diamondsOf(helper.id), 3_000, 'asistanın cüzdanı');
    assert.equal(await bdSum(bd.id), 300);
    assert.equal(await agencySum(P.id), 300);
    const [w] = await q('SELECT level_key, rate, adjustment FROM agency_level_weeks WHERE agency_id = $1', [A.id]);
    assert.deepEqual([w.level_key, num(w.rate), num(w.adjustment)], ['ust', 0.5, 2_400]);
    // Append-only: the week's rows are all still there, new ones beside them.
    assert.equal((await q("SELECT 1 FROM agency_ledger WHERE agency_id = $1 AND kind = 'level'", [A.id])).length, 2);
    const notes = (await q("SELECT title FROM agency_notices WHERE agency_id = ANY($1::uuid[])", [[A.id, P.id]])).map((n) => n.title);
    assert.ok(notes.some((t) => /Haftalık seviyen düzeltildi/.test(t)));
    assert.ok(notes.some((t) => /Referans ajans komisyonu düzeltildi/.test(t)));
    const [au] = await q("SELECT after FROM agency_audit WHERE action = 'commission.reverse' AND target_id = $1", [String(fake.id)]);
    assert.equal(au.after.week.rateAfter, 0.5);
  });

  test('aynı ters kayıt ikinci kez yapılmaz; hiçbir şey ikinci kez geri alınmaz', async () => {
    refused(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: fake.id, reason: 'Tekrar' }), 404);
    assert.deepEqual([await agencySum(A.id), await assistantSum(helper.id), await bdSum(bd.id), await agencySum(P.id)], [3_000, 3_000, 300, 300]);
  });

  test('kalan gelirin de ters kaydı: herkes sıfıra iner', async () => {
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: legit.id, reason: 'O da hatalı' }));
    assert.deepEqual([await agencySum(A.id), await assistantSum(helper.id), await bdSum(bd.id), await agencySum(P.id)], [0, 0, 0, 0]);
    assert.equal(await diamondsOf(helper.id), 0);
    const [w] = await q('SELECT level_key, adjustment FROM agency_level_weeks WHERE agency_id = $1', [A.id]);
    assert.deepEqual([w.level_key, num(w.adjustment)], ['gonul', 0]);
  });

  test('aynı haftanın iki gelirine aynı anda ters kayıt: fark bir kez', async () => {
    // B's week: 620.000 at Zirve. Both reversed at once: nothing left, whatever order they run in.
    assert.equal(await agencySum(B.id), 620_000 * 0.6);
    const both = await Promise.all([bLegit, bFake].map((k) => admin.post('/api/admin/agency/commissions/reverse', { commissionId: k.id, reason: 'Aynı anda' })));
    for (const x of both) ok(x, 'ikisi de');
    assert.equal(await agencySum(B.id), 0);
    const [w] = await q('SELECT level_key, adjustment FROM agency_level_weeks WHERE agency_id = $1', [B.id]);
    assert.deepEqual([w.level_key, num(w.adjustment)], ['gonul', 0]);
  });

  test('hafta kapandıktan sonra hesaplanan gelir de yeni seviyeye iner (ajans ve BD)', async () => {
    // L's week settled at Zirve (60 %): 20.000 and 600.000. A late income of that week is written at 60 % at once.
    const late = ok(await admin.post('/api/admin/agency/income', { streamer: l1.id, type: 'gift', diamonds: 3_000, ref: ref() }), 'geç gelir').commission;
    assert.equal(late.totalRate, 0.6);
    assert.equal((await q('SELECT level_week FROM agency_commissions WHERE id = $1', [late.id]))[0].level_week, null);
    assert.equal(await agencySum(L.id), 620_000 * 0.6 + 1_800);
    const r = ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: lFake.id, reason: 'Sahte gelir' }), 'ters kayıt');
    // Üst (50 %) without it: the late income's 1.800 comes down to 1.500 too.
    assert.deepEqual([r.week.rateAfter, r.week.level, r.week.late, r.week.lateIncomes], [0.5, -182_000, -300, 1]);
    assert.equal(await agencySum(L.id), 20_000 * 0.5 + 3_000 * 0.5);
    // The BD: 5 % of what is left (11.500).
    assert.equal(await bdSum(bdL.id), 575);
    const notes = (await q('SELECT body FROM agency_notices WHERE agency_id = $1', [L.id])).map((n) => n.body);
    assert.ok(notes.some((b) => /hafta kapandıktan sonra hesaplanan/.test(b)), 'bildirimde geç gelirin farkı');
    // Once only.
    refused(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: lFake.id, reason: 'Tekrar' }), 404);
    assert.equal(await agencySum(L.id), 11_500);
  });
});
