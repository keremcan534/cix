// Komisyon dönemi Aylık → Haftalık (owners, 13 Dec 2026) against a real Postgres: the agencies' earnings already in
// the open month move to their weeks at once (agency-lib.mjs alignOpenPeriods), so a week that has ended closes and its
// money can be asked for, instead of waiting for the month. Closed periods and earnings in a payout never move; the
// jobs move a row written later in the old kind (a weekly level from incomes of the old period).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { periodOf, weekStart } from '../agency-lib.mjs';

// Test top-ups on: the centre may date an income (occurredAt) into last week.
const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '1' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ref = () => `t${rnd(8)}`;
const DAY = 86400e3;

async function account(name, gender = null) {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Komisyon dönemi değişince açık kazanç yeni döneme geçer', () => {
  let admin, owner, A, lastWeek, oldMonth;

  test('kurulum: aylık dönemde geçen haftanın kazancı ay dönemine yazılır', async () => {
    [admin, owner] = await Promise.all(['Merkez', 'Sahip'].map((n) => account(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const set = (key, value) => admin.post('/api/admin/agency/settings', { key, value, reason: 'Test' });
    ok(await set('weekly_levels', { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul', levels: [{ key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false }] }));
    ok(await set('payout_policy', { min_diamonds: 100 }));
    ok(await set('commission_period', 'month'));
    ok(await set('period_close_days', 0));
    A = ok(await admin.post('/api/admin/agency/create', { name: `Dönem ${rnd(3)}`, owner: owner.id })).agency;
    const star = await account('Yayıncı', 'Kadın');
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
    ok(await star.post('/api/agency/join', { code, method: 'link' }));
    // She (and the agency) have been there a month: last week's income is the agency's.
    await q("UPDATE agency_streamers SET joined_at = now() - interval '30 days' WHERE streamer_id = $1", [star.id]);
    await q("UPDATE agencies SET created_at = now() - interval '31 days', approved_at = now() - interval '31 days' WHERE id = $1", [A.id]).catch(() => {});
    // The income was earned 8 days ago: its week has ended, its month (most days) has not.
    const at = new Date(Date.now() - 8 * DAY);
    lastWeek = periodOf(at, 'week');
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 2000, ref: ref(), occurredAt: at.toISOString() }), 'gelir');
    const rows = await q('SELECT period FROM agency_ledger WHERE agency_id = $1', [A.id]);
    assert.ok(rows.length > 0, 'komisyon yazıldı');
    assert.ok(rows.every((r) => /^\d{4}-\d{2}$/.test(r.period)), `ay dönemi: ${JSON.stringify(rows)}`);
    // An older month already closed: its row stays where it is.
    oldMonth = '2001-01';
    await q("INSERT INTO agency_periods (period) VALUES ($1)", [oldMonth]);
    await q("INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, note) VALUES ($1, 'adjustment', 5, $2, $3, 'eski')", [A.id, ref(), oldMonth]);
  });

  test('Haftalık seçilince açık ayın kazancı kendi haftasına geçer; kapanmış dönem yerinde kalır', async () => {
    const r = ok(await admin.post('/api/admin/agency/settings', { key: 'commission_period', value: 'week', reason: 'Bundan sonra haftalık' }));
    assert.ok(r.moved > 0, `taşınan satır: ${r.moved}`);
    const rows = await q('SELECT l.period, l.ref FROM agency_ledger l WHERE l.agency_id = $1 AND l.ref IS DISTINCT FROM $2 ORDER BY l.id', [A.id, 'x']);
    assert.ok(rows.filter((x) => x.period !== oldMonth).every((x) => x.period === lastWeek), `hafta ${lastWeek}: ${JSON.stringify(rows)}`);
    assert.equal(rows.filter((x) => x.period === oldMonth).length, 1, 'kapanmış ay değişmez');
    const audit = await q("SELECT detail FROM audit_events WHERE action = 'settings.set' AND target_id = 'commission_period' ORDER BY id DESC LIMIT 1").catch(() => []);
    if (audit.length) assert.equal(audit[0].detail?.moved, r.moved);
  });

  test('biten hafta kapanır, kazanç ödeme talebine açılır', async () => {
    // Twice: the first run may settle last week's level from incomes written in the month (moved on the next run).
    ok(await admin.post('/api/admin/agency/jobs/run', {}));
    ok(await admin.post('/api/admin/agency/jobs/run', {}));
    assert.equal((await q('SELECT 1 FROM agency_periods WHERE period = $1', [lastWeek])).length, 1, 'hafta kapandı');
    const p = ok(await owner.get(`/api/agency/payouts?id=${A.id}`));
    assert.ok(p.balances.available >= 600, `çekilebilir: ${JSON.stringify(p.balances)}`);
    assert.equal(p.balances.calculating, 0);
  });

  test('sonradan eski türde yazılan satırı iş kendisi taşır; tekrar çalışmak bir şey değiştirmez', async () => {
    const month = periodOf(new Date(Date.now() - 8 * DAY), 'month');
    // The week's Monday as a date in Türkiye (weekStart is its 00:00 there, 21:00 the day before in UTC).
    const week = new Date(weekStart(new Date(Date.now() - 8 * DAY)).getTime() + 3 * 3600e3).toISOString().slice(0, 10);
    await q("INSERT INTO agency_ledger (agency_id, kind, amount, rate, period, note, ref) VALUES ($1, 'level', 7, 0.3, $2, 'seviye', $3)", [A.id, month, `level:${week}:${month}:0`]);
    const first = ok(await admin.post('/api/admin/agency/jobs/run', {}));
    assert.ok(first.aligned >= 1, `iş taşıdı: ${first.aligned}`);
    assert.equal((await q("SELECT period FROM agency_ledger WHERE agency_id = $1 AND kind = 'level'", [A.id]))[0].period, lastWeek);
    assert.equal(ok(await admin.post('/api/admin/agency/jobs/run', {})).aligned, 0);
  });

  test('Aylık’a dönülünce açık haftalar ay dönemine geçer', async () => {
    // A fresh income this week: its week is still open.
    await q("INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, note) VALUES ($1, 'adjustment', 3, $2, $3, 'bu hafta')", [A.id, 'tw', periodOf(new Date(), 'week')]);
    const r = ok(await admin.post('/api/admin/agency/settings', { key: 'commission_period', value: 'month', reason: 'Geri' }));
    assert.equal(r.moved, 1);
    assert.equal((await q('SELECT period FROM agency_ledger WHERE agency_id = $1 AND ref = $2', [A.id, 'tw']))[0].period, periodOf(new Date(), 'month'));
    ok(await admin.post('/api/admin/agency/settings', { key: 'commission_period', value: 'week', reason: 'Haftalık' }));
  });

  test('defter yine değişmez: tutar, kapanmış dönemin ya da ödemedeki satırın dönemi', async () => {
    const refusedSql = async (sql, vals, what) => assert.rejects(() => q(sql, vals), /never changed/, what);
    const [open] = await q('SELECT id FROM agency_ledger WHERE agency_id = $1 AND ref = $2', [A.id, 'tw']);
    await refusedSql('UPDATE agency_ledger SET amount = amount + 1 WHERE id = $1', [open.id], 'tutar');
    const [closed] = await q('SELECT id FROM agency_ledger WHERE agency_id = $1 AND period = $2', [A.id, oldMonth]);
    await refusedSql("UPDATE agency_ledger SET period = '2001-W02' WHERE id = $1", [closed.id], 'kapanmış dönem');
    await refusedSql("UPDATE agency_ledger SET period = '2001-W02', payout_id = 1 WHERE id = $1", [open.id], 'ödemeye giren');
  });
});
