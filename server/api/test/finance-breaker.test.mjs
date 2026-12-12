// Ödeme güvenliği when the books themselves are wrong (finance-guard.mjs, docs/PARA_DENETIMI.md › Ödeme güvenliği): a
// balance changed outside the ledger, a finance log row changed with its triggers off. Nothing is paid for books
// that don't add up: the payout's own verification refuses it and blocks the account; the money checks open the
// breaker for everyone; the finance log's chain shows the changed row. And the sweep: an unusual rise in diamonds in
// an hour puts the account's cash-outs under review. This file breaks the books on purpose, so the money checks after
// it skip the balance and the finance log.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

const stores = await fakeStores();
const h = startApi(
  { ...stores.env, ALLOW_DEV_AUTH: undefined, ALLOW_TEST_TOPUP: '0', LOCK_DAYS_STORE: '0', AGENCY_JOBS: '0', ALERT_CACHE_S: '0', ALERT_DISK_FREE_PCT: '0', ALERT_5XX_15M: '0', FINANCE_SWEEP_MS: '300' },
  { moneyCheck: { skip: ['balance', 'financelog'], why: 'bakiye ve finans kaydı bilerek bozuluyor' } },
);
const { call } = h;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail('beklenen durum gelmedi');
};
const IBAN = () => {
  const bban = Array.from({ length: 18 }, () => Math.floor(Math.random() * 10)).join('');
  const digits = `${bban}DE00`.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return `DE${String(98 - rest).padStart(2, '0')}${bban}`;
};
const ask = (who, diamonds) => call('POST', '/api/wallet/withdraw', { diamonds, method: 'iban', details: { holder: 'Ada Yılmaz', account: who.iban }, ref: `b${rnd(8)}` }, who.session);
const start = (id, who, extra = {}) => call('POST', '/api/admin/withdrawals/start', { id, ...extra }, who.session);
const host = async (name, diamonds = 500_000) => {
  const a = await h.account(name);
  await q("UPDATE users SET gender = 'Kadın', woman_verified_at = now(), created_at = now() - interval '60 days' WHERE id = $1", [a.user.id]);
  await h.credit(a.user.id, diamonds, { currency: 'diamond' });
  return { ...a, iban: IBAN() };
};
const guard = async () => ok(call('GET', '/api/admin/finance/guard', null, admin.session));

let admin, admin2;

describe('Ödeme güvenliği: kayıtlar bozulunca', () => {
  test('hazırlık', async () => {
    [admin, admin2] = await Promise.all([h.account('Finans 1', 'admin'), h.account('Finans 2', 'admin')]);
  });

  test('ödeme öncesi doğrulama tutmazsa ödenmez; hesabın nakde çevirmesi kapanır, yöneticiler duyar', async () => {
    const ada = await host('Ada');
    const w = (await ok(ask(ada, 100_000))).withdrawal;
    // Diamonds made outside the ledger (a bug, or a hand in the database): the balance no longer is the last row's.
    await q('UPDATE users SET diamonds = diamonds + 777777 WHERE id = $1', [ada.user.id]);
    const [st, j] = await start(w.id, admin);
    assert.deepEqual([st, j.code], [409, 'verify_failed']);
    assert.equal(j.problems[0].code, 'balance');
    const lim = await ok(call('GET', `/api/admin/finance/limits?user=${ada.user.id}`, null, admin.session));
    assert.deepEqual([lim.limits.blocked, lim.limits.source], [true, 'verify']);
    assert.equal((await q("SELECT count(*)::int AS n FROM finance_log WHERE action = 'verify.failed' AND target = $1", [ada.user.id]))[0].n, 1);
    // Blocked: no new request, no start even with force; the request stays unpaid.
    assert.equal((await start(w.id, admin, { force: true, note: 'Yine de' }))[1].code, 'payout_blocked');
    assert.equal((await q('SELECT processing_at FROM withdrawals WHERE id = $1', [w.id]))[0].processing_at, null);
  });

  test('para denetimi tutarsızlık bulunca bütün ödemeler kendiliğinden durur; temizlenmeden açılmaz', async () => {
    const bea = await host('Bea');
    const w = (await ok(ask(bea, 50_000))).withdrawal;
    // The money check now (the hourly run, waited for): Ada's balance doesn't add up.
    const m = await ok(call('GET', '/api/admin/money-check', null, admin.session));
    assert.ok(m.problems.some((p) => p.code === 'balance'));
    await until(async () => (await guard()).breaker.open);
    const g = await guard();
    assert.equal(g.breaker.source, 'money_check');
    assert.ok((await ok(call('GET', '/api/health'))).warnings.includes('payouts_paused'));
    const [st, j] = await start(w.id, admin);
    assert.deepEqual([st, j.code], [409, 'payouts_paused']);
    // Not lifted while the books are still wrong, unless a super admin forces it with a reason.
    const [st2, j2] = await call('POST', '/api/admin/finance/breaker', { open: false, reason: 'Kontrol edildi' }, admin.session);
    assert.deepEqual([st2, j2.code], [409, 'still_mismatch']);
    const forced = await ok(call('POST', '/api/admin/finance/breaker', { open: false, reason: 'Ada hesabı ayrıca incelenecek', force: true }, admin.session));
    assert.equal(forced.breaker.open, false);
    const [close] = await q("SELECT detail FROM finance_log WHERE action = 'breaker.close'");
    assert.equal(close.detail.forced, true);
    await ok(start(w.id, admin), 'zorla açıldıktan sonra');
  });

  test('finans kaydında elle değiştirilen satır zincirden bulunur', async () => {
    let l = await ok(call('GET', '/api/admin/finance/log', null, admin.session));
    assert.equal(l.chain.ok, true);
    // Only with the table's triggers switched off (a database superuser) can a row be changed at all.
    await q('ALTER TABLE finance_log DISABLE TRIGGER finance_log_append_only');
    await q(`UPDATE finance_log SET detail = '{"silindi": true}' WHERE id = (SELECT min(id) FROM finance_log)`);
    await q('ALTER TABLE finance_log ENABLE TRIGGER finance_log_append_only');
    l = await ok(call('GET', '/api/admin/finance/log', null, admin.session));
    assert.equal(l.chain.ok, false);
    assert.equal(l.chain.problems[0].code, 'financelog');
    const a = await ok(call('POST', '/api/admin/finance/audit', { wait: true }, admin.session));
    assert.ok(a.audit.problems.some((p) => p.code === 'financelog'));
    assert.ok(a.audit.problems.some((p) => p.code === 'balance'));
  });

  test('bir saatte olağan dışı elmas artışı: hesabın nakde çevirmesi incelemeye alınır', async () => {
    await h.setLive({ diamond_spike_hour: 100_000 });
    const cem = await host('Cem', 10_000);
    await h.credit(cem.user.id, 150_000, { currency: 'diamond' });
    await until(async () => (await ok(call('GET', `/api/admin/finance/limits?user=${cem.user.id}`, null, admin.session))).limits?.review === true);
    const lim = (await ok(call('GET', `/api/admin/finance/limits?user=${cem.user.id}`, null, admin.session))).limits;
    assert.equal(lim.source, 'anomaly');
    assert.ok(new Date(lim.until).getTime() > Date.now() + 6 * 86_400_000);
    // Even a small request is reviewed now; a staff member releases it.
    const w = (await ok(ask(cem, 20_000))).withdrawal;
    assert.equal(w.underReview, true);
    await ok(call('POST', '/api/admin/withdrawals/release', { id: w.id, note: 'Büyük PK gecesi, gelir gerçek' }, admin2.session), 'inceleme');
    await ok(start(w.id, admin), 'serbest bırakılan');
    // Once only: the sweep doesn't flag the same rise again.
    await new Promise((r) => setTimeout(r, 700));
    assert.equal((await q("SELECT count(*)::int AS n FROM payout_limits WHERE user_id = $1 AND source = 'anomaly'", [cem.user.id]))[0].n, 1);
  });
});
