// The app statistics the finance panel shows (stats audit Dec 2026), with numbers worked out by hand:
//   - Ajans merkezi's 30-day commission and the report count each gift's commission at its week's final rate (the
//     weekly level top-up, agency-levels.mjs) and leave out a commission the centre reversed; by gift date, so a
//     range gets the top-up of its own gifts and none of a week that closed in it (stats#34, stats#38);
//   - the report's BD share has the BD's share of the top-ups (stats#36);
//   - "Platforma kalan" was the matrah less the commission, which the platform does not keep (the commission and the
//     BD are paid on top of the streamers' diamonds): it is null now, platformPays = matrah + commission + BD (stats#37);
//   - Aileler's weekly leave rate is out of the people in families a week ago, counted once each (stats#39).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ ALLOW_TEST_TOPUP: '0', AGENCY_JOBS: '0', AGENCY_LEVELS_TEST_CLOCK: '1' });
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
let admin;
const get = async (path) => ok(await call('GET', path, null, admin.session), path);
const post = async (path, body) => ok(await call('POST', path, body, admin.session), path);

describe('panelin gösterdiği istatistikler', () => {
  test('hazırlık', async () => {
    admin = await h.account('Merkez', 'admin');
  });

  test('ajans: komisyon seviye farkıyla ve ters kayıtsız, hediye tarihine göre; BD payı seviye farkıyla; platforma kalan yok', async () => {
    await post('/api/admin/agency/settings', {
      key: 'weekly_levels',
      value: {
        min_active: 1,
        active_usd: 1,
        new_weeks: 0,
        new_level: 'gonul',
        levels: [
          { key: 'gonul', name: 'Gönül Bağı', rate: 0.35, from: 0, shown: false },
          { key: 'bronz', name: 'Bronz', rate: 0.6, from: 40_000, shown: true },
        ],
      },
      reason: 'Test seviyeleri',
    });
    const [owner, bd, streamer] = await Promise.all([h.account('Ajans Sahibi'), h.account('BD Kişisi'), h.account('Yayıncı')]);
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [streamer.user.id]);
    const A = (await post('/api/admin/agency/create', { name: `İstatistik ${rnd(3)}`, owner: owner.user.id })).agency;
    // The BD's policy is the default: 5% of the agency's commission (the pool), on the level top-up too.
    await post('/api/admin/agency/bd', { agencyId: A.id, bd: bd.user.id });
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
    ok(await call('POST', '/api/agency/join', { code, method: 'code' }, streamer.session), 'katılım');
    const income = (diamonds) => post('/api/admin/agency/income', { streamer: streamer.user.id, type: 'gift', diamonds, ref: `g${rnd(8)}` });
    // 100.000 diamonds at Gönül Bağı's 35%: 35.000 now (BD 1.750). 20.000 more (7.000, BD 350), then reversed (the BD's
    // 350 with it).
    await income(100_000);
    const bad = (await income(20_000)).commission;
    await post('/api/admin/agency/commissions/reverse', { commissionId: bad.id, reason: 'Sahte gelir' });

    // The week still open: its top-up isn't known yet; the reversed 7.000 is not commission.
    let ov = await get('/api/admin/agency/overview');
    assert.deepEqual([ov.base30, ov.commission30, ov.levelPendingBase30], [120_000, 35_000, 100_000]);
    let rep = await get('/api/admin/agency/report');
    assert.deepEqual([rep.totals.commission, rep.totals.level, rep.totals.reversal, rep.totals.levelPendingBase], [35_000, 0, -7_000, 100_000]);

    // The week closes at Bronz (60%): the level row is 100.000 × (60% − 35%) = 25.000, the BD's 5% of it 1.250,
    // written when the week closes: next Monday 00:00 (Türkiye).
    await post('/api/admin/agency/levels/run', { at: new Date(Date.now() + 7 * 86400e3).toISOString() });
    const [lv] = await q("SELECT amount FROM agency_ledger WHERE agency_id = $1 AND kind = 'level'", [A.id]);
    assert.equal(Number(lv.amount), 25_000);
    const [{ monday }] = await q("SELECT (date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') + interval '7 days') AT TIME ZONE 'Europe/Istanbul' AS monday");
    // (The test clock settles it now; the ledger's guard is off on this one connection to move the rows to then.)
    const c = await h.sql.connect();
    try {
      await c.query('SET session_replication_role = replica');
      await c.query("UPDATE agency_ledger SET created_at = $1 WHERE kind = 'level'", [monday]);
      await c.query('UPDATE bd_ledger SET created_at = $1 WHERE commission_id IS NULL', [monday]);
    } finally {
      await c.query('RESET session_replication_role');
      c.release();
    }

    ov = await get('/api/admin/agency/overview');
    assert.equal(ov.commission30, 60_000, '35.000 + seviye farkı 25.000; ters kaydı yapılan 7.000 yok');
    assert.equal(ov.usd.commission30, 60);
    assert.equal(ov.bd30, 1_750 + 1_250, 'BD: komisyonun satırı ve seviye farkından payı; ters kaydı yapılanın 350 elması geri alındı');
    assert.equal(ov.levelPendingBase30, 0);

    rep = await get('/api/admin/agency/report');
    const t = rep.totals;
    assert.deepEqual(
      [t.base, t.direct, t.level, t.reversal, t.commission, t.bd, t.bdLevel, t.levelPendingBase],
      [120_000, 42_000, 25_000, -7_000, 60_000, 3_000, 1_250, 0],
    );
    assert.equal(t.direct + t.difference + t.transition + t.level + t.reversal, t.commission, 'parçalar toplamı verir');
    // The streamers keep the whole matrah; the commission and the BD are paid on top of it.
    assert.equal(t.platformKeeps, null);
    assert.equal(t.platformPays, 120_000 + 60_000 + 3_000);
    assert.equal(t.usd.platformPays, 183);
    assert.equal(rep.byAgency.find((r) => r.id === A.id).commission, 60_000);
    assert.equal(rep.topStreamers.find((r) => r.id === streamer.user.id).commission, 60_000);
    // One streamer's report has her own top-up too.
    assert.equal((await get(`/api/admin/agency/report?streamer=${streamer.user.id}`)).totals.level, 25_000);
    // The week after the gifts, when the level row was written, has no gift: nothing of theirs is counted there.
    const next = await get(`/api/admin/agency/report?from=${encodeURIComponent(new Date(monday).toISOString())}&to=${encodeURIComponent(new Date(+new Date(monday) + 7 * 86400e3).toISOString())}`);
    assert.deepEqual([next.totals.base, next.totals.level, next.totals.commission, next.totals.bd], [0, 0, 0, 0]);
  });

  test('ajans: bu düzeltmeden önce ters kaydı yapılmış gelirin BD satırı hâlâ BD defterinde: istatistik onu sayar', async () => {
    const [owner, bd, streamer] = await Promise.all([h.account('Eski Sahip'), h.account('Eski BD'), h.account('Eski Yayıncı')]);
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [streamer.user.id]);
    const B = (await post('/api/admin/agency/create', { name: `Eski ${rnd(3)}`, owner: owner.user.id })).agency;
    await post('/api/admin/agency/bd', { agencyId: B.id, bd: bd.user.id });
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [B.id]))[0].code;
    ok(await call('POST', '/api/agency/join', { code, method: 'code' }, streamer.session), 'katılım');
    const k = (await post('/api/admin/agency/income', { streamer: streamer.user.id, type: 'gift', diamonds: 10_000, ref: `g${rnd(8)}` })).commission;
    await post('/api/admin/agency/commissions/reverse', { commissionId: k.id, reason: 'Sahte gelir' });
    const bdOf = async () => (await get(`/api/admin/agency/report?streamer=${streamer.user.id}`)).totals.bd;
    const ledger = async () => (await get(`/api/admin/agency/bd-report?bd=${bd.user.id}`)).ledger.reduce((s, r) => s + r.amount, 0);
    assert.deepEqual([await bdOf(), await ledger()], [0, 0], 'ters kayıt BD payını da geri aldı');
    // A reversal made before this change wrote no BD row: take it out (guard off on this one connection).
    const c = await h.sql.connect();
    try {
      await c.query('SET session_replication_role = replica');
      await c.query('DELETE FROM bd_ledger WHERE ref = $1', [`reversal:${k.id}:${bd.user.id}`]);
    } finally {
      await c.query('RESET session_replication_role');
      c.release();
    }
    // 10.000 × 35 % × 5 % = 175, still in the BD's ledger: the statistics say the same.
    assert.deepEqual([await bdOf(), await ledger()], [175, 175]);
  });

  test('aile: haftalık ayrılma oranı bir hafta önceki üyelerden, her kişi bir kez', async () => {
    const people = await Promise.all(Array.from({ length: 17 }, (_, i) => h.account(`Üye ${i}`)));
    const [leader, ...rest] = people;
    const [f] = await q('INSERT INTO families (name, leader) VALUES ($1, $2) RETURNING id', [`Aile ${rnd(4)}`, leader.user.id]);
    const ago = (days) => new Date(Date.now() - days * 86400e3);
    const join = async (p, at) => {
      await q("INSERT INTO family_log (family_id, kind, actor, target, created_at) VALUES ($1, 'joined', $2, $2, $3)", [f.id, p.user.id, at]);
    };
    const leave = (p, at, kind = 'left') => q('INSERT INTO family_log (family_id, kind, actor, target, created_at) VALUES ($1, $2, $3, $3, $4)', [f.id, kind, p.user.id, at]);
    const member = (p, at) => q('INSERT INTO family_members (user_id, family_id, joined_at) VALUES ($1, $2, $3)', [p.user.id, f.id, at]);
    // A week ago: 10 people (the leader and 9 more), there for 10 days.
    const old = [leader, ...rest.slice(0, 9)];
    for (const p of old) await join(p, ago(10));
    // This week: two of them left (one put out), one left, came back and left again; 7 of the 10 stay.
    await leave(old[1], ago(2));
    await leave(old[2], ago(1), 'removed');
    await leave(old[3], ago(5));
    await join(old[3], ago(4));
    await leave(old[3], ago(1));
    for (const p of old.slice(4).concat(old[0])) await member(p, ago(10));
    // 5 came this week and stay; one came this week and left again (not one of last week's people).
    for (const p of rest.slice(9, 14)) {
      await join(p, ago(3));
      await member(p, ago(3));
    }
    await join(rest[14], ago(3));
    await leave(rest[14], ago(2));
    // Now: 7 + 5 = 12 members. Last week's 10: 3 of them left → 30%. (Before: 5 leave rows / (12 + 5) = 29,4%.)
    const o = (await get('/api/admin/families/overview')).overview;
    assert.equal(o.members, 12);
    assert.equal(o.leaveRate, 30);
    assert.equal(o.leftWeek, 4, 'ayrılan kişi sayısı: dört kişi (beş ayrılma satırı)');
    assert.deepEqual([o.leaveBase, o.leftOfBase], [10, 3]);
  });
});
