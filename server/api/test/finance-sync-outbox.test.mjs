// Finance Control feed (finance-sync.mjs) on a server with real money only (no test coins, so withdrawals and agency
// payouts can be paid): money events that are no ledger row (finance_outbox: payouts, store subscriptions), and a
// backlog read in one round, with the lag shown as an alert. Rounds every 3 s, 4 ledger rows a batch.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

// The panel stand-in: keeps what it got, answers like the real one (created / duplicate per event).
const panel = { events: [], keys: new Set(), down: false };
const srv = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    if (panel.down) return res.writeHead(503).end('{}');
    const { events } = JSON.parse(raw);
    const results = events.map((e) => {
      if (panel.keys.has(e.idempotency_key)) return { key: e.idempotency_key, status: 'duplicate' };
      panel.keys.add(e.idempotency_key);
      panel.events.push(e);
      return { key: e.idempotency_key, status: 'created' };
    });
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ results }));
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
after(() => srv.close());

const stores = await fakeStores();
const h = startApi({
  ...stores.env,
  ALLOW_DEV_AUTH: undefined,
  ALLOW_TEST_TOPUP: '0',
  LOCK_DAYS_STORE: '0',
  AGENCY_JOBS: '0',
  FINANCE_API_KEY: 'fc_test_key',
  FINANCE_INGEST_URL: `http://127.0.0.1:${srv.address().port}/api/ingest/events`,
  FINANCE_SYNC_MS: '3000',
  FINANCE_SYNC_BATCH: '4',
  ALERT_CACHE_S: '0',
  ALERT_FINANCE_STALE_MIN: '15',
  ALERT_FINANCE_LAG_MIN: '0',
});
const { call } = h;

async function until(fn, ms = 10_000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('zaman aşımı');
    await new Promise((r) => setTimeout(r, 25));
  }
}
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const cursor = async () => Number((await q('SELECT last_id FROM finance_sync WHERE id = 1'))[0].last_id);
const top = async () => Number((await q('SELECT coalesce(max(id), 0) AS n FROM ledger'))[0].n);
const sent = (key) => until(() => panel.events.find((e) => e.idempotency_key === key));
const lagAlert = async (who) => (await ok(call('GET', '/api/admin/alerts', null, who.session), 'uyarılar')).warnings.find((w) => w.code === 'finance_sync_stale');

let admin, admin2;

describe('Finans paneline ledger dışı olaylar ve gecikme', () => {
  test('hazırlık', async () => {
    [admin, admin2] = await Promise.all([h.account('Finans 1', 'admin'), h.account('Finans 2', 'admin')]);
  });

  test('bir tur birikmiş satırların hepsini okur; panel geride kalınca uyarı çıkar', async () => {
    const a = await h.account('Birikim');
    // A good round first (the stale alert stays quiet: the rounds work).
    await until(async () => (await q('SELECT last_ok_at FROM finance_sync WHERE id = 1'))[0].last_ok_at);
    await until(async () => (await cursor()) >= (await top()));
    panel.down = true;
    try {
      // One event (a reward grant), then rows that send nothing (game coins): far less than one event per row.
      await h.credit(a.user.id, 100, { channel: 'odul', reason: 'Görev ödülü: deneme' });
      for (let i = 0; i < 20; i++) await h.credit(a.user.id, 10, { currency: 'game' });
      await until(async () => (await q('SELECT last_error FROM finance_sync WHERE id = 1'))[0].last_error);
      // The last good round is recent, but the rows wait: the alert says how far behind.
      const w = await lagAlert(admin);
      assert.ok(w, 'geride kalma uyarısı');
      assert.ok(w.details.behindSince && w.details.behind >= 21, JSON.stringify(w));
      const status = await ok(call('GET', '/api/admin/finance-sync', null, admin.session), 'durum');
      assert.ok(status.behind >= 21 && status.behindSince, JSON.stringify(status));
    } finally {
      panel.down = false;
    }
    await until(() => panel.events.some((e) => e.user_ref === a.user.id && e.type === 'bonus_grant'));
    // The same round goes on through the backlog: the next round is 3 s away.
    const want = await top();
    await until(async () => (await cursor()) >= want, 1500);
    await until(async () => !(await lagAlert(admin)), 2000);
  });

  test('ödenen para çekme ve ajans ödemesi panele ödeme olarak gider; reddedilen gitmez', async () => {
    const host = await h.account('Ödeme Yayıncı');
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [host.user.id]);
    await h.credit(host.user.id, 500_000, { currency: 'diamond' });
    const request = async (diamonds) =>
      (await ok(call('POST', '/api/wallet/withdraw', { diamonds, method: 'iban', details: { holder: 'Ada Yılmaz', account: 'DE89 3704 0044 0532 0130 00' }, ref: `p${rnd(8)}` }, host.session), 'talep')).withdrawal;
    const w = await request(100_000);
    await ok(call('POST', '/api/admin/withdrawals/start', { id: w.id }, admin.session), 'ödemeye al');
    // Two people (withdraw_two_person): another admin marks it paid.
    const payer = await h.account('Ödeyen Yönetici', 'admin');
    await ok(call('POST', '/api/admin/withdrawals/decide', { id: w.id, approve: true, note: 'Havale yapıldı' }, payer.session), 'ödendi');
    const no = await request(50_000);
    await ok(call('POST', '/api/admin/withdrawals/decide', { id: no.id, approve: false, note: 'Eksik bilgi' }, admin.session), 'ret');
    const row = (await q('SELECT pay_tl, decided_at FROM withdrawals WHERE id = $1', [w.id]))[0];
    assert.deepEqual(await sent(`withdrawal-${w.id}`), {
      type: 'payout',
      idempotency_key: `withdrawal-${w.id}`,
      occurred_at: new Date(row.decided_at).toISOString(),
      beneficiary_type: 'publisher',
      party_ref: host.user.id,
      amount: Number(row.pay_tl).toFixed(2),
      currency: 'TRY',
      diamonds: 100_000,
    });

    const owner = await h.account('Ajans Sahibi');
    const ag = (await q("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, 'Ödeme Ajansı', 1, 'approved', $2) RETURNING id", [`P${rnd(4).toUpperCase().slice(0, 6)}`, owner.user.id]))[0].id;
    const p = (
      await q("INSERT INTO agency_payouts (agency_id, ref, amount, usd, currency, requested_by, status, approved_by, approved_at) VALUES ($1, $2, 5000, 5, 'USD', $3, 'ready', $4, now()) RETURNING id", [
        ag,
        `t${rnd(8)}`,
        owner.user.id,
        admin2.user.id,
      ])
    )[0];
    // The earnings it pays, claimed by it as a real request does (money-check.mjs `payouts`).
    await q("INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, payout_id) VALUES ($1, 'direct', 5000, $2, '2026-11', $3)", [ag, `t${rnd(8)}`, p.id]);
    await ok(call('POST', '/api/admin/agency/payouts/decide', { payoutId: Number(p.id), action: 'pay', paymentRef: `BANKA-${rnd(4)}` }, admin.session), 'ajans ödemesi');
    const paid = (await q('SELECT pay_tl, paid_at FROM agency_payouts WHERE id = $1', [p.id]))[0];
    assert.deepEqual(await sent(`agency-payout-${p.id}`), {
      type: 'payout',
      idempotency_key: `agency-payout-${p.id}`,
      occurred_at: new Date(paid.paid_at).toISOString(),
      beneficiary_type: 'agency',
      party_ref: ag,
      amount: Number(paid.pay_tl).toFixed(2),
      currency: 'TRY',
      diamonds: 5000,
    });
    await until(async () => (await q('SELECT count(*)::int AS n FROM finance_outbox WHERE sent_at IS NULL'))[0].n === 0);
    assert.ok(!panel.keys.has(`withdrawal-${no.id}`), 'reddedilen talep ödeme değildir');
  });

  test('abonelik satışı, yenilemesi ve ters ibrazı; App Store aboneliği mağazanın fiyatıyla', async () => {
    const fan = await h.account('Abone');
    const token = `sub${rnd(24)}`;
    const first = `GPA.${rnd(4)}-${rnd(4)}`;
    stores.subs.set(token, { productId: 'vip_30d', expiry: Date.now() + 30 * 60_000, orderId: first });
    await ok(call('POST', '/api/vip/subscribe', { platform: 'android', productId: 'vip_30d', token }, fan.session), 'abonelik');
    const sale = await sent(`vip-google-${first}`);
    assert.deepEqual(
      [sale.type, sale.user_ref, sale.channel, sale.amount, sale.currency, sale.product_ref, sale.coins],
      ['purchase', fan.user.id, 'google', '285.00', 'TRY', 'vip_30d', undefined],
    );

    // Google renews it (a new order); the renewal check reads it again.
    const renewed = `${first}..0`;
    Object.assign(stores.subs.get(token), { orderId: renewed, expiry: Date.now() + 31 * 86_400_000 });
    await q("UPDATE vip_subscriptions SET checked_at = now() - interval '10 minutes' WHERE store_ref = $1", [token]);
    await ok(call('GET', '/api/vip', null, fan.session), 'abonelik durumu');
    assert.equal((await sent(`vip-google-${renewed}`)).product_ref, 'vip_30d');
    // Read again with nothing new: no second sale.
    await q("UPDATE vip_subscriptions SET checked_at = now() - interval '10 minutes', expires_at = now() + interval '30 minutes' WHERE store_ref = $1", [token]);
    await ok(call('GET', '/api/vip', null, fan.session), 'yine');

    // The renewal's charge is disputed (voidedReason 7): a chargeback of that sale.
    stores.voided.push({ orderId: renewed, purchaseToken: token, voidedTimeMillis: String(Date.now()), voidedReason: 7 });
    await ok(call('POST', '/api/admin/purchases/voided-sync', null, admin.session), 'iade turu');
    const back = await sent(`refund-vip-google-${renewed}`);
    assert.deepEqual([back.type, back.original_key], ['chargeback', `vip-google-${renewed}`]);

    const tx = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    stores.apple.prod.set(tx, { productId: 'vip_7d', expiresDate: Date.now() + 7 * 86_400_000, originalTransactionId: tx, price: 149990, currency: 'TRY' });
    await ok(call('POST', '/api/vip/subscribe', { platform: 'ios', productId: 'vip_7d', transactionId: tx }, fan.session), 'App Store aboneliği');
    const apple = await sent(`vip-apple-${tx}`);
    assert.deepEqual([apple.channel, apple.amount, apple.currency, apple.list_amount, apple.list_currency], ['apple', '149.99', 'TRY', '155.00', 'TRY']);
    await until(async () => (await q('SELECT count(*)::int AS n FROM finance_outbox WHERE sent_at IS NULL'))[0].n === 0);
    assert.equal(panel.events.filter((e) => e.type === 'purchase' && e.user_ref === fan.user.id).length, 3, 'yeniden okuma ikinci satış yazmaz');
  });
});
