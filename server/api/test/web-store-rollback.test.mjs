// Web mağazası when things break half way. A crediting that fails after the coins were written (STORE_TEST_FAULT,
// test servers only) leaves nothing behind: no purchase, no coin, no ledger row; the provider's retry after the fix
// credits once. The money check finds a web order whose coins and purchase disagree. And the migration's undo
// (migrations/down/235_web_store.down.sql) refuses once real money came in, and otherwise removes the store cleanly
// and can be applied again.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { startApi } from './harness.mjs';
import { checkMoney } from '../money-check.mjs';
import { mockSignature } from '../payments/mock.mjs';
import { SECRET, buyer, coinsOf, login, order, orderNow, pkg, setStore, settle, staffOf } from './web-store-kit.mjs';

const h = startApi({ STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', STORE_TEST_FAULT: 'after_credit', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' });
const q = async (s, p = []) => (await h.sql.query(s, p)).rows;
const MIGRATIONS = path.join(import.meta.dirname, '..', 'migrations');

let b;
let cookie;
let o;
let orderId;

describe('Web mağazası: yarıda kalan işlem', () => {
  test('yükleme yarıda hata verirse hiçbir şey kalmaz: satın alma, jeton, defter satırı yok', async () => {
    const admin = await staffOf(h);
    await setStore(h, admin, { enabled: true, risk: { holdScore: 500, blockScore: 600 } });
    b = await buyer(h, 'Yarıda Kalan');
    cookie = await login(h, b);
    o = await order(h, cookie, await pkg(h, '500'), b);
    orderId = (await q('SELECT id FROM store_orders WHERE order_no = $1', [o.order.no]))[0].id;
    // The provider says paid; the webhook's crediting fails after the coins were written.
    await settle(h, cookie, o.paymentId, 'paid');
    const hooks = await q('SELECT outcome, error FROM store_webhook_events WHERE provider = $1', ['mock']);
    assert.equal(hooks.length, 1);
    assert.equal(hooks[0].outcome, 'error');
    assert.match(hooks[0].error, /test fault/);
    // The return page asks the provider too: the same fault, the same nothing.
    await fetch(`${h.base}/api/store/order?no=${o.order.no}`, { headers: { cookie, 'x-store-request': '1' } });
    assert.equal((await q('SELECT status FROM store_orders WHERE id = $1', [orderId]))[0].status, 'pending');
    assert.equal(await coinsOf(h, b.user.id), 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM purchases WHERE user_id = $1', [b.user.id]))[0].n, 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM ledger WHERE user_id = $1', [b.user.id]))[0].n, 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM coin_lots WHERE user_id = $1', [b.user.id]))[0].n, 0);
    assert.equal((await q("SELECT count(*)::int AS n FROM store_order_events WHERE order_id = $1 AND to_status = 'credited'", [orderId]))[0].n, 0);
  });

  test('düzeltmeden sonra sağlayıcının tekrar denemesi bir kez yükler; sonraki kopyalar hiçbir şey yapmaz', async () => {
    delete h.env.STORE_TEST_FAULT;
    await h.restart();
    // The provider retries the same event (same id) a few times, as providers do after a 500.
    const ev = (await q('SELECT event_id FROM store_webhook_events WHERE provider = $1', ['mock']))[0].event_id;
    const raw = JSON.stringify({ id: ev, type: 'payment.succeeded', created: Math.floor(Date.now() / 1000), data: { status: 'paid', paymentId: o.paymentId, orderRef: o.order.no, amountKurus: 10_000, currency: 'TRY', sandbox: true } });
    const send = () => fetch(`${h.base}/api/store/webhook/mock`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mock-signature': mockSignature(raw, undefined, SECRET) }, body: raw }).then(async (r) => [r.status, await r.json()]);
    const answers = await Promise.all(Array.from({ length: 10 }, send));
    assert.ok(answers.every(([st]) => st === 200), JSON.stringify(answers));
    const outcomes = answers.flatMap(([, j]) => j.results);
    assert.equal(outcomes.filter((x) => x === 'credited').length, 1, outcomes.join());
    assert.equal((await orderNow(h, cookie, o.order.no)).status, 'credited');
    assert.equal(await coinsOf(h, b.user.id), 500);
    assert.equal((await q('SELECT count(*)::int AS n FROM ledger WHERE ref = $1', [`web:${orderId}`]))[0].n, 1);
    assert.equal((await q("SELECT count(*)::int AS n FROM purchases WHERE user_id = $1 AND platform = 'web'", [b.user.id]))[0].n, 1);
  });

  test('para denetimi: siparişle satın alma ya da defter tutmazsa yakalar', async () => {
    assert.deepEqual(await checkMoney(h.sql, { only: ['webstore'] }), []);
    const c = await h.sql.connect();
    try {
      await c.query('BEGIN');
      // Someone edits the order's bonus by hand: the coins credited no longer match.
      await c.query('UPDATE store_orders SET bonus_coins = 50 WHERE id = $1', [orderId]);
      const p1 = await checkMoney(c, { only: ['webstore'] });
      assert.equal(p1.length, 1);
      assert.equal(p1[0].code, 'webstore');
      await c.query('ROLLBACK');
      await c.query('BEGIN');
      // A credited order without its purchase.
      await c.query("UPDATE store_orders SET purchase_id = NULL WHERE id = $1", [orderId]);
      assert.equal((await checkMoney(c, { only: ['webstore'] })).length, 1);
      await c.query('ROLLBACK');
      await c.query('BEGIN');
      // The purchase refunded while the order still says credited.
      await c.query("UPDATE purchases SET status = 'refunded' WHERE platform = 'web' AND user_id = $1", [b.user.id]);
      assert.equal((await checkMoney(c, { only: ['webstore'] })).length, 1);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
    assert.deepEqual(await checkMoney(h.sql, { only: ['webstore'] }), []);
  });
});

describe('Göç 235 geri alınabilir', () => {
  const sqlOf = (file) =>
    fs
      .readFileSync(file, 'utf8')
      .replace(/^\s*BEGIN;\s*$/m, '')
      .replace(/^\s*COMMIT;\s*$/m, '');
  const down = sqlOf(path.join(MIGRATIONS, 'down', '235_web_store.down.sql'));
  const up = sqlOf(path.join(MIGRATIONS, '235_web_store.sql'));
  const exists = async (c, t) => (await c.query('SELECT to_regclass($1) IS NOT NULL AS x', [t])).rows[0].x;

  test('gerçek web satışı varken geri alma reddedilir ve hiçbir şey değişmez', async () => {
    await h.stop();
    const c = await h.sql.connect();
    try {
      await c.query('BEGIN');
      await c.query("UPDATE purchases SET sandbox = false WHERE platform = 'web' AND user_id = $1", [b.user.id]);
      await c.query('SAVEPOINT s');
      await assert.rejects(c.query(down), /Gerçek web satışı var/);
      await c.query('ROLLBACK TO SAVEPOINT s');
      assert.equal(await exists(c, 'store_orders'), true);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  });

  test('test satışlarıyla: tablolar kalkar, test satın almaları "test" olur, sonra 235 yeniden uygulanır', async () => {
    const c = await h.sql.connect();
    try {
      await c.query('BEGIN');
      await c.query(down);
      for (const t of ['store_orders', 'store_packages', 'store_settings', 'store_webhook_events', 'store_mock_payments', 'store_actions', 'store_reviews', 'store_login_codes']) assert.equal(await exists(c, t), false, t);
      assert.equal((await c.query("SELECT count(*)::int AS n FROM purchases WHERE platform = 'web'")).rows[0].n, 0);
      assert.equal((await c.query("SELECT count(*)::int AS n FROM purchases WHERE platform = 'test' AND user_id = $1", [b.user.id])).rows[0].n, 1);
      assert.equal((await c.query("SELECT count(*)::int AS n FROM sessions WHERE scope = 'store'")).rows[0].n, 0);
      assert.equal((await c.query("SELECT count(*)::int AS n FROM schema_migrations WHERE name = '235_web_store.sql'")).rows[0].n, 0);
      // The old constraints are back: a 'web' purchase can't be written any more.
      await c.query('SAVEPOINT s');
      await assert.rejects(c.query("UPDATE purchases SET platform = 'web' WHERE user_id = $1", [b.user.id]), /purchases_platform_check/);
      await c.query('ROLLBACK TO SAVEPOINT s');
      // And forward again, as the API's start would.
      await c.query(up);
      assert.equal(await exists(c, 'store_orders'), true);
      assert.equal((await c.query('SELECT count(*)::int AS n FROM store_packages')).rows[0].n > 0, true);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
    // Nothing of this stayed.
    assert.equal((await q("SELECT count(*)::int AS n FROM purchases WHERE platform = 'web'"))[0].n, 1);
  });
});
