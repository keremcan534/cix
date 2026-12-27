// Haftalık ödeme kontrolü (payday.mjs) against a real Postgres: a week with a bonus streamer, a yönetim yayıncısı, a man
// the rule pays nothing, an agency with an assistant and the parent that referred it. While the week runs everything waits; once it
// closes each amount agrees with a separate calculation and with the wallet. Then the books are broken on purpose, one
// way at a time, and the report names each: a missing bonus, one paid twice, an income without commission, a row that
// differs from its commission, a reward in the wrong week, a balance that is not its ledger's.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { PANEL_ROUTES } from '../panel.mjs';
import { addDays, weekBounds, weekStartOf } from '../host-bonus-rules.mjs';
import { askedWeek, statusOf } from '../payday-rules.mjs';

describe('Haftalık ödeme kuralları', () => {
  const now = Date.parse('2026-12-30T12:00:00+03:00');
  test('hafta seçilmezse son kapanan hafta; pazartesi olmayan, bozuk ve başlamamış hafta reddedilir', () => {
    assert.equal(askedWeek(null, now), '2026-12-21');
    assert.equal(askedWeek('2026-12-28', now), '2026-12-28', 'süren hafta açılır');
    for (const w of ['2026-12-22', 'dün', '2026-02-31', '2027-01-04']) assert.throws(() => askedWeek(w, now), (e) => e.code === 400, w);
  });
  test('durum: iki kayıt mükerrer, az geçen eksik, çok geçen farklı, kapanmamış hafta bekler', () => {
    const s = (x) => statusOf({ due: 10, paid: 10, rows: 1, ready: true, ...x });
    assert.equal(s({}), 'paid');
    assert.equal(s({ paid: 20, rows: 2 }), 'double');
    assert.equal(s({ paid: 0, rows: 0 }), 'missing');
    assert.equal(s({ paid: 9 }), 'missing');
    assert.equal(s({ paid: 11 }), 'differs');
    assert.equal(s({ paid: 0, rows: 0, ready: false }), 'waiting');
    assert.equal(s({ due: 0, paid: 0, rows: 0 }), 'none');
  });
});

const h = startApi({ AGENCY_JOBS: '0', HOST_BONUS_JOBS: '0', HOST_BONUS_TEST_CLOCK: '1', AGENCY_LEVELS_TEST_CLOCK: '1', ALLOW_TEST_TOPUP: '1' }, { moneyCheck: false });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
/** A write the money tables refuse (their guards off): only to break the books on purpose. */
async function force(sql, vals = []) {
  const c = await h.sql.connect();
  try {
    await c.query("SET session_replication_role = 'replica'");
    return await c.query(sql, vals);
  } finally {
    await c.query("SET session_replication_role = 'origin'");
    c.release();
  }
}
async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  const [{ no }] = await q('SELECT public_no::text AS no FROM users WHERE id = $1', [s.user.id]);
  return { id: s.user.id, no, name, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Haftalık ödeme kontrolü', () => {
  const week = weekStartOf();
  let admin, gifter, helper, s1, s2, held, man, A, P, codeA, codeP;
  const gift = async (to, count) => {
    for (const n of [50, 10, 5, 1]) for (; count >= n; count -= n) ok(await gifter.post('/api/gifts/send', { to: to.id, giftId: 'g5', count: n, ref: `t${rnd(8)}` }), 'hediye');
  };
  const report = async (w = week) => ok(await admin.get(`/api/admin/agency/payday?week=${w}&fresh=1`), 'rapor');
  const person = (list, x) => list.rows.find((r) => r.no === x.no);
  const agency = (r, code) => r.agencies.rows.find((x) => x.code === code);
  const check = (r, key) => r.checks.find((c) => c.key === key);

  test('hazırlık', async () => {
    admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const [ownerA, ownerP] = [await account('Sahip A', null), await account('Sahip Ü', null)];
    helper = await account('Asistan Kişi');
    [s1, s2, held, man] = [await account('Yayıncı Bir'), await account('Yayıncı İki'), await account('Yönetim Yayıncısı'), await account('Erkek Kişi', 'Erkek')];
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul', levels: [{ key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false }, { key: 'ust', name: 'Üst', rate: 0.5, from: 10_000, shown: true }] },
        reason: 'Test',
      }),
    );
    ok(await admin.post('/api/admin/agency/settings', { key: 'commission_period', value: 'week', reason: 'Test' }));
    P = ok(await admin.post('/api/admin/agency/create', { name: `Üst ${rnd(3)}`, owner: ownerP.id })).agency;
    A = ok(await admin.post('/api/admin/agency/create', { name: `Alt ${rnd(3)}`, owner: ownerA.id, parentId: P.id })).agency;
    await q('UPDATE agency_parents SET valid_from = valid_from - interval \'7 days\' WHERE agency_id = $1', [A.id]);
    [codeA, codeP] = await Promise.all([A, P].map(async (a) => (await q('SELECT code FROM agencies WHERE id = $1', [a.id]))[0].code));
    ok(await helper.post('/api/agency/join', { code: codeA, method: 'link' }));
    const H = ok(await ownerA.post('/api/agency/assistants/add', { id: A.id, user: helper.id, pct: 15 })).assistant;
    ok(await helper.post('/api/agency/assistants/offer/answer', { assistantId: H.id, answer: 'accept' }));
    ok(await s1.post('/api/agency/join', { code: H.code, method: 'link' }), 'asistanın koduyla');
    ok(await s2.post('/api/agency/join', { code: codeA, method: 'link' }));
    await q("UPDATE users SET created_at = now() - interval '5 days' WHERE id = ANY($1::uuid[])", [[held.id, man.id]]);
    gifter = await account('Hediyeci', null);
    await h.credit(gifter.id, 200_000, { channel: 'google' });
    await gift(s1, 50); // 25.000: tier 20.000 → 10.000
    await gift(s2, 18); // 9.000: below the first tier
    await gift(held, 90); // 45.000: tier 40.000 → 20.000
    await gift(man, 24); // 12.000, a man in no agency
  });

  test('uç yalnız yetkiliye açık ve panelin listesinde', async () => {
    assert.equal((await s1.get('/api/admin/agency/payday'))[0], 403);
    assert.equal((await admin.get('/api/admin/agency/payday?week=2026-12-22'))[0], 400);
    assert.ok(PANEL_ROUTES.has('GET /api/admin/agency/payday'));
  });

  test('hafta sürerken: bonus bekler, ajans hesaplanıyor, sorun yok', async () => {
    const r = await report();
    assert.deepEqual([r.week, r.running, r.closed, r.summary.state], [week, true, false, 'waiting']);
    const x = person(r.streamers, s1);
    assert.deepEqual([x.earned, x.tier, x.due, x.paid, x.status], [25_000, 20_000, 10_000, 0, 'waiting']);
    const a = agency(r, codeA);
    assert.deepEqual([a.commission, a.levelUp, a.assistant, a.status, a.withdrawable], [10_200, 0, -1125, 'waiting', false]);
    assert.equal(r.checks.filter((c) => c.tone === 'bad').length, 0, JSON.stringify(r.checks));
  });

  test('hafta kapanınca: önceki + geçen = sonraki, hepsi yattı, denetimler temiz', async () => {
    const at = new Date(Date.now() + 7 * 86_400_000).toISOString();
    ok(await admin.post('/api/admin/host-bonus/run', { at }));
    ok(await admin.post('/api/admin/agency/levels/run', { at }));
    const r0 = await report();
    await q('INSERT INTO agency_periods (period) VALUES ($1)', [r0.period]);
    const r = await report();
    assert.deepEqual([r.closed, r.summary.state, r.summary.missing.count, r.summary.double.count], [true, 'ok', 0, 0], JSON.stringify(r.checks));
    assert.ok(r.closedAt);

    const x = person(r.streamers, s1);
    assert.deepEqual([x.due, x.paid, x.before, x.after, x.status, x.agency.code], [10_000, 10_000, 25_000, 35_000, 'paid', codeA]);
    assert.ok(x.paidAt);
    assert.deepEqual([person(r.streamers, held).kind, person(r.streamers, held).paid], ['management', 20_000]);
    const m = person(r.streamers, man);
    assert.deepEqual([m.due, m.status, m.reason], [0, 'none', 'Erkek hesap']);
    assert.equal(person(r.streamers, s2), undefined, 'barem altı listede yok');
    assert.deepEqual([r.streamers.totals.due, r.streamers.totals.paid], [30_000, 30_000]);

    // 34.000 at %30, then the level's %20 more; the assistant has %15 of both on s1's 25.000.
    const a = agency(r, codeA);
    assert.deepEqual([a.commission, a.levelUp, a.assistant, a.referral, a.other], [10_200, 6800, -1875, 0, 0]);
    assert.deepEqual([a.due, a.paid, a.before, a.after, a.laterPaid, a.status, a.withdrawable], [15_125, 15_125, 0, 15_125, 0, 'paid', true]);
    const p = agency(r, codeP);
    assert.deepEqual([p.referral, p.due, p.paid, p.status], [850, 850, 850, 'paid'], '17.000’in %5’i');

    const y = person(r.assistants, helper);
    assert.deepEqual([y.pct, y.due, y.paid, y.fraction, y.after - y.before - y.others, y.status], ['%15', 1875, 1875, 0, 1875, 'paid']);
    assert.equal(y.agency.code, codeA);

    const text = JSON.stringify(r);
    assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-/, 'sunucu kimliği gitmez');
  });

  test('ajans bakiyesi: önceki haftanın parası öncekinde, sonradan istenen ödeme ayrı', async () => {
    const before = addDays(week, -7);
    await force("INSERT INTO agency_periods (period, closed_at) VALUES ('2020-W01', now() - interval '3 days')");
    await force("INSERT INTO agency_ledger (agency_id, kind, amount, period, note, ref, created_at) VALUES ($1, 'adjustment', 500.5, '2020-W01', 'Eski', 'eski', now() - interval '4 days')", [A.id]);
    let a = agency(await report(), codeA);
    assert.deepEqual([a.before, a.after, a.now], [500.5, 15_625.5, 15_625.5]);
    const [pay] = (await force("INSERT INTO agency_payouts (agency_id, ref, amount, usd, currency, status, requested_by) SELECT id, 'eski', 500.5, 5, 'USD', 'pending', owner_id FROM agencies WHERE id = $1 RETURNING id", [A.id])).rows;
    await force("UPDATE agency_ledger SET payout_id = $2 WHERE agency_id = $1 AND ref = 'eski'", [A.id, pay.id]);
    a = agency(await report(), codeA);
    assert.deepEqual([a.before, a.after, a.laterPaid, a.now], [500.5, 15_625.5, 500.5, 15_125]);
    // Once a later week closes, what is asked for after that is that week's, not this one's.
    await force("INSERT INTO agency_periods (period, closed_at) VALUES ('2098-W01', clock_timestamp())");
    await force('UPDATE agency_payouts SET requested_at = clock_timestamp() WHERE id = $1', [pay.id]);
    a = agency(await report(), codeA);
    assert.deepEqual([a.after, a.laterPaid, a.payouts.length, a.now], [15_625.5, 0, 0, 15_125]);
    await force("DELETE FROM agency_periods WHERE period = '2098-W01'");
    const old = await report(before);
    assert.deepEqual([old.agencies.rows.length, old.summary.state], [0, 'empty'], 'kazancı olmayan eski hafta sorun sayılmaz');
  });

  test('aynı bonus iki kez: mükerrer', async () => {
    await force("INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail) SELECT id, 'diamond', 10000, diamonds + 10000, 'Haftalık yayıncı bonusu', $2, 'yayinci_bonus', jsonb_build_object('week', $3::text) FROM users WHERE id = $1", [s1.id, `hbonus:${week}:iki`, week]);
    await force('UPDATE users SET diamonds = diamonds + 10000 WHERE id = $1', [s1.id]);
    const r = await report();
    const x = person(r.streamers, s1);
    assert.deepEqual([x.paid, x.status], [20_000, 'double']);
    assert.deepEqual([r.summary.state, r.summary.double.count, r.summary.double.diamonds], ['problem', 1, 10_000]);
    const c = check(r, 'double');
    assert.equal(c.tone, 'bad');
    assert.match(c.items[0].text, /Yayıncı Bir.*iki kez.*10\.000/);
    await force('DELETE FROM ledger WHERE user_id = $1 AND ref = $2', [s1.id, `hbonus:${week}:iki`]);
    await force('UPDATE users SET diamonds = diamonds - 10000 WHERE id = $1', [s1.id]);
    assert.equal((await report()).summary.state, 'ok');
  });

  test('bareme ulaştı, bonusu yok: eksik; kaydı var ama hesaba geçmemişse kayıt–defter farkı', async () => {
    const [row] = (await force('DELETE FROM ledger WHERE user_id = $1 AND ref = $2 RETURNING *', [held.id, `hbonus:${week}:${held.id}`])).rows;
    await force('UPDATE users SET diamonds = diamonds - 20000 WHERE id = $1', [held.id]);
    let r = await report();
    assert.deepEqual([person(r.streamers, held).status, person(r.streamers, held).paid], ['missing', 0]);
    assert.equal(check(r, 'books').tone, 'bad', 'bonus kaydı var, hesap hareketi yok');
    await force('DELETE FROM host_bonuses WHERE user_id = $1', [held.id]);
    r = await report();
    assert.deepEqual([r.summary.missing.count, r.summary.missing.diamonds], [1, 20_000]);
    assert.match(check(r, 'bonus').items[0].text, /Yönetim Yayıncısı.*45\.000.*20\.000/);
    assert.ok(row);
  });

  test('komisyonu yazılmamış gelir: ajans eksik görünür', async () => {
    const [k] = await q('SELECT k.id, k.income_event_id AS ev FROM agency_commissions k WHERE k.streamer_id = $1 AND k.base_diamonds = 5000 LIMIT 1', [s2.id]);
    await force('DELETE FROM agency_ledger WHERE commission_id = $1', [k.id]);
    let r = await report();
    assert.equal(check(r, 'books').tone, 'bad', 'komisyon var, bakiye satırı yok');
    assert.equal(agency(r, codeA).status, 'missing');
    assert.equal(agency(r, codeA).due - agency(r, codeA).paid, 1500);
    await force('DELETE FROM agency_commissions WHERE id = $1', [k.id]);
    await force("UPDATE income_events SET calc_status = 'no_agency' WHERE id = $1", [k.ev]);
    r = await report();
    const c = check(r, 'income');
    assert.deepEqual([c.tone, c.count], ['bad', 1]);
    assert.equal(agency(r, codeA).status, 'missing');
    assert.equal(agency(r, codeA).due - agency(r, codeA).paid, 1500, '5.000 × %50, seviye farkı (1.000) zaten yazılmıştı');
  });

  test('asistan payının haftası ajanstaki satırınınkidir (dönem türü değişince yalnız o taşınır)', async () => {
    await force("UPDATE agency_assistant_ledger SET period = '2026-12' WHERE user_id = $1", [helper.id]);
    assert.equal(person((await report()).assistants, helper).due, 1875);
  });

  test('ödül yanlış haftaya yazılmış ve bakiye defterinden farklı', async () => {
    await force("UPDATE agency_ledger SET period = '2099-W01' WHERE agency_id = $1 AND kind = 'difference'", [P.id]);
    await force('UPDATE users SET diamonds = diamonds + 7 WHERE id = $1', [helper.id]);
    const r = await report();
    assert.equal(check(r, 'week').tone, 'bad');
    assert.match(check(r, 'week').items[0].text, /850/);
    const c = check(r, 'balance');
    assert.equal(c.tone, 'bad');
    assert.match(c.items[0].text, /Asistan Kişi.*7/);
  });

  test('aynı hafta kısa süre saklanır, Yenile yeniden okur', async () => {
    const a = ok(await admin.get(`/api/admin/agency/payday?week=${week}`));
    const b = ok(await admin.get(`/api/admin/agency/payday?week=${week}`));
    assert.equal(a.generatedAt, b.generatedAt);
    assert.notEqual((await report()).generatedAt, b.generatedAt);
    assert.ok(weekBounds(week).from < new Date());
  });
});
