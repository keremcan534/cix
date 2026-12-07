// Starting over for launch (reset-data.mjs): the test period's accounts and money go, the staff's settings stay, ids go
// on (the finance panel's keys), the guards are back on, and the server works on the emptied database.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { KEEP, KEPT_ACCOUNT, WIPE, resetData, unclassified } from '../reset-data.mjs';
import { PANEL_ACTOR } from '../panel.mjs';
import { everHadPlayMoney } from '../wallet.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ LOCK_DAYS_STORE: '0', TEST_TOPUP_DAILY: '1000000', AGENCY_JOBS: '0' });
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, JSON.stringify(j));
  return j;
};
const one = async (sql, args) => (await h.sql.query(sql, args)).rows[0];

describe('yayın için sıfırlama', () => {
  test('her tablo ya kalır ya silinir; ikisinde birden olan yok', async () => {
    assert.equal(KEPT_ACCOUNT, PANEL_ACTOR);
    const tables = (await h.sql.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)).rows.map((r) => r.tablename);
    const { missing, unknown } = unclassified(tables);
    assert.deepEqual(missing, [], 'reset-data.mjs KEEP ya da WIPE_EXTRA listesine eklenmeli');
    assert.deepEqual(unknown, [], 'reset-data.mjs listesinde olmayan tablo');
    for (const t of Object.keys(KEEP)) assert.ok(!WIPE.includes(t), `${t} iki listede`);
  });

  test('test dönemi silinir, ayarlar kalır, numaralar sürer', async () => {
    const [fan, host, admin] = await Promise.all(['Hayran', 'Yayıncı', 'Yönetici'].map((n) => h.signUp(n)));
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    await h.sql.query("UPDATE users SET gender = 'Kadın' WHERE id = $1", [host.user.id]);
    await ok(h.call('POST', '/api/wallet/test-topup', { amount: 100_000, ref: `t${rnd(8)}` }, fan.session));
    await ok(h.call('POST', '/api/gifts/send', { to: host.user.id, giftId: 'g8', count: 5, ref: `g${rnd(8)}` }, fan.session));
    await ok(h.call('POST', '/api/wallet/withdraw', { diamonds: 10_000, method: 'iban', details: { holder: 'Ada Yılmaz', account: 'GB82 WEST 1234 5698 7654 32' }, ref: `w${rnd(8)}` }, host.session));
    // A setting saved by a staff member who goes with the reset: it stays, now in the kept account's name.
    await h.setLive({ family_found_min_level: 0 });
    await h.sql.query(`UPDATE live_settings SET set_by = $1 WHERE id = (SELECT max(id) FROM live_settings)`, [admin.user.id]).catch(() => {});
    const before = {
      ledger: Number((await one('SELECT max(id) AS m FROM ledger')).m),
      withdrawal: Number((await one('SELECT max(id) AS m FROM withdrawals')).m),
      settings: Number((await one('SELECT count(*) AS n FROM live_settings')).n),
      gifts: Number((await one('SELECT count(*) AS n FROM custom_gifts')).n),
    };
    assert.ok(before.ledger > 0 && before.withdrawal > 0 && before.settings > 0);
    assert.equal(await everHadPlayMoney(h.sql), true);

    // As on the server: the API is stopped first. Its sweeps writing while the TRUNCATE takes its locks could deadlock.
    await h.stop();
    const c = await h.sql.connect();
    let r;
    try {
      r = await resetData(c);
    } finally {
      c.release();
    }
    assert.ok(r.emptied.users >= 3);
    assert.ok(r.emptied.ledger > 0);
    await h.restart();

    assert.equal(Number((await one('SELECT count(*) AS n FROM users')).n), 1);
    assert.equal((await one('SELECT id FROM users')).id, KEPT_ACCOUNT);
    for (const t of ['ledger', 'coin_lots', 'gift_events', 'withdrawals', 'sessions', 'purchases', 'audit_events'])
      assert.equal(Number((await one(`SELECT count(*) AS n FROM ${t}`)).n), 0, t);
    assert.equal(Number((await one('SELECT count(*) AS n FROM live_settings')).n), before.settings);
    assert.equal(Number((await one('SELECT count(*) AS n FROM custom_gifts')).n), before.gifts);
    assert.equal(Number((await one('SELECT count(*) AS n FROM live_settings WHERE set_by <> $1', [KEPT_ACCOUNT])).n), 0);
    assert.equal(await everHadPlayMoney(h.sql), false, 'temiz veritabanında para çekme ödenebilir');
    const mc = await one('SELECT * FROM money_check_from WHERE id = 1');
    assert.equal(Number(mc.ledger_id), 0);

    // The guards are on again.
    await assert.rejects(h.sql.query('TRUNCATE ledger'));
    await assert.rejects(h.sql.query('TRUNCATE live_settings'));

    // The server works on it, and new ids go on past the old ones (the finance panel's keys stay unique).
    const fresh = await h.signUp('Yeni');
    await ok(h.call('POST', '/api/wallet/test-topup', { amount: 1000, ref: `t${rnd(8)}` }, fresh.session));
    assert.ok(Number((await one('SELECT min(id) AS m FROM ledger')).m) > before.ledger);
    const me = await ok(h.call('GET', '/api/me', null, fresh.session));
    assert.equal(me.user.coins, 1000);
  });

  // The workflow resets the finance panel with the app (the panel repo's server/tools/reset-app-data.ts), so its
  // figures don't keep the test period: while the API is still stopped, with the panel stopped, and only when it runs.
  test('sıfırlama işi finans panelini de API kapalıyken sıfırlar; panel çalışmıyorsa atlar', () => {
    const wf = readFileSync(new URL('../../../.github/workflows/reset.yml', import.meta.url), 'utf8');
    const at = (s) => {
      const i = wf.indexOf(s);
      assert.ok(i >= 0, s);
      return i;
    };
    const check = at('test -f server/tools/reset-app-data.ts');
    const backup = at('pg_dump');
    const appReset = at('node reset-data.mjs --confirm SIFIRLA');
    const panelReset = at('run --rm --no-deps -T finance node server/tools/reset-app-data.ts --confirm SIFIRLA');
    const apiStart = at('docker compose start api || ');
    const panelCheck = at('exec -T finance node server/tools/reset-app-data.ts --check');
    assert.ok(check < backup, 'panelin aracı silmeden önce denetlenir');
    assert.ok(check < panelCheck && panelCheck < backup, 'panelin kural denetimi yedekten ve silmeden önce');
    // set -e must not leave the API down: the panel's stop/start and the money check report instead of exiting.
    assert.match(wf, /if ! docker compose stop finance; then/);
    assert.match(wf, /docker compose start finance \|\| echo/);
    assert.ok(at('money_failed=1') < at('if [ -n "$panel_failed" ]'), 'para denetimi hatası panel mesajını yutmaz');
    assert.ok(appReset < panelReset && panelReset < apiStart, 'panel, uygulamadan sonra ve API açılmadan önce');
    assert.ok(at('docker compose stop finance') < panelReset && panelReset < at('docker compose start finance'));
    assert.match(wf, /grep -qx finance/);
    assert.match(wf, /::warning::Finans paneli çalışmıyor/);
  });
});
