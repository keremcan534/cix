// Web mağazası on a real-money server (ALLOW_TEST_TOPUP=0): the mock provider doesn't exist, whatever the settings or
// .env say, so no payment can make coins; the store can't be opened without a provider approved for real money. And
// the finance panel's staff: each store route's permission (app.store, app.store_manage, app.store_money), a recent
// step-up (stepUpAt) for every change, the super admin for anything that lets more money in, and an audit row naming
// the panel user.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { mockSignature } from '../payments/mock.mjs';
import { SECRET, buyer, login, orderBody, storeCall } from './web-store-kit.mjs';

const KEY = 'p'.repeat(64);
// Everything that could switch the mock on is set: none of it may, on a server without play money.
const h = startApi({
  ALLOW_TEST_TOPUP: '0',
  STORE_MOCK: '1',
  STORE_MOCK_SECRET: SECRET,
  STORE_PROVIDERS_APPROVED: 'mock',
  STORE_TEST_FAULT: 'after_credit',
  STORE_RECONCILE_MS: '0',
  STORE_SETTINGS_CACHE_MS: '0',
  PANEL_API_KEY: KEY,
});
const q = async (s, p = []) => (await h.sql.query(s, p)).rows;

const user = (who) => Buffer.from(JSON.stringify(who)).toString('base64url');
async function panel(method, path, body, who) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': user(who) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return [r.status, await r.json()];
}
const now = () => Date.now();
const VIEW = { id: 51, email: 'izle@panel.test', name: 'İzleyen', role: 'support', perms: ['app.store'] };
const MANAGE = { id: 52, email: 'yonet@panel.test', name: 'Yönetici', role: 'ops_manager', perms: ['app.store', 'app.store_manage'] };
const MONEY = { id: 53, email: 'para@panel.test', name: 'Finans', role: 'finance_manager', perms: ['app.store', 'app.store_money'] };
const SUPER = { id: 54, email: 'super@panel.test', name: 'Süper', role: 'super_admin', perms: [] };
const NONE = { id: 55, email: 'yok@panel.test', name: 'Yetkisiz', role: 'support', perms: ['app.users'] };

describe('Gerçek para sunucusu: test sağlayıcısı yok', () => {
  let admin;

  test('mock sağlayıcı yok; mağaza açılamaz; sunucu gerçek para sunucusu olarak görünür', async () => {
    admin = await h.account('Sahip', 'admin');
    const [st, view] = await h.call('GET', '/api/admin/store/settings', null, admin.session);
    assert.equal(st, 200, view.error);
    // No mock here; Stripe is listed but takes nothing without its keys (and a live key also needs the owners' approval).
    assert.deepEqual(
      view.providers.map((x) => [x.name, x.usable, x.blockedWhy]),
      [['stripe', false, 'not_configured']],
    );
    assert.equal(view.server.playMoney, false);
    assert.deepEqual([view.store.open, view.store.reason], [false, 'disabled']);
    const [s2, j2] = await h.call('POST', '/api/admin/store/settings', { changes: { enabled: true }, reason: 'Açılış denemesi', baseV: view.v, confirm: true }, admin.session);
    assert.deepEqual([s2, j2.code], [409, 'no_provider']);
    assert.equal((await q("SELECT count(*)::int AS n FROM store_settings_log")).at(0).n, 0);
  });

  test('ayar satırı elle açılsa bile sağlayıcısız mağaza sipariş almaz', async () => {
    await q(`INSERT INTO store_settings (id, value, v) VALUES (1, '{"enabled": true, "provider": "mock"}', 99) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value, v = EXCLUDED.v`);
    const [, cat] = await storeCall(h, 'GET', '/api/store/catalog');
    assert.deepEqual([cat.store.open, cat.store.reason], [false, 'no_provider']);
    const b = await buyer(h, 'Gerçek Alıcı');
    const c = await login(h, b);
    const p = cat.packages.find((x) => x.code === '500');
    const [st, j] = await storeCall(h, 'POST', '/api/store/orders', orderBody(p, b), c);
    assert.deepEqual([st, j.code], [503, 'store_closed']);
    assert.equal((await q('SELECT count(*)::int AS n FROM store_orders')).at(0).n, 0);
  });

  test('mock uçları ve sayfası yok; imzalı sahte bildirim hiçbir şey yapmaz', async () => {
    const b = await buyer(h, 'Deneyen');
    const c = await login(h, b);
    assert.equal((await storeCall(h, 'POST', '/api/store/mock/settle', { id: 'mpay_x', outcome: 'paid' }, c))[0], 404);
    assert.equal((await storeCall(h, 'GET', '/api/store/mock/payment?id=mpay_x', null, c))[0], 404);
    const raw = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', created: Math.floor(Date.now() / 1000), data: { status: 'paid', paymentId: 'mpay_x', amountKurus: 10000, currency: 'TRY', sandbox: true } });
    const r = await fetch(`${h.base}/api/store/webhook/mock`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mock-signature': mockSignature(raw, undefined, SECRET) }, body: raw });
    assert.equal(r.status, 404);
    const pg = await fetch(`${h.base}/store/mock-checkout/mpay_x`, { headers: { cookie: c }, redirect: 'manual' });
    assert.equal(pg.status, 404);
    // No "test server" strip on a real one.
    assert.doesNotMatch(await (await fetch(`${h.base}/store`)).text(), /test-strip/);
    assert.equal((await q('SELECT count(*)::int AS n FROM store_webhook_events')).at(0).n, 0);
    assert.equal((await q("SELECT count(*)::int AS n FROM purchases WHERE platform = 'web'")).at(0).n, 0);
  });
});

describe('Finans paneli: yetki, yeniden doğrulama, süper yönetici', () => {
  test('yetkisi olmayan hiçbir mağaza ucunu göremez; app.store yalnız görür', async () => {
    const [s1, j1] = await panel('GET', '/api/admin/store/summary', undefined, NONE);
    assert.deepEqual([s1, j1.code], [403, 'no_permission']);
    assert.equal((await panel('GET', '/api/admin/store/summary', undefined, VIEW))[0], 200);
    assert.equal((await panel('GET', '/api/admin/store/orders', undefined, VIEW))[0], 200);
    const [s2, j2] = await panel('POST', '/api/admin/store/settings', { changes: { company: { name: 'X' } }, reason: 'Deneme', baseV: 0 }, { ...VIEW, stepUpAt: now() });
    assert.deepEqual([s2, j2.code], [403, 'no_permission']);
    const [s3, j3] = await panel('POST', '/api/admin/store/actions/request', { orderNo: 'SC-0123456789', kind: 'refund', reason: 'Deneme' }, { ...VIEW, stepUpAt: now() });
    assert.deepEqual([s3, j3.code], [403, 'no_permission']);
    // The CSV of every sale is a change of hands of personal data: step-up too.
    const [s4, j4] = await panel('GET', '/api/admin/store/orders-csv?from=2026-01-01&to=2026-12-31', undefined, VIEW);
    assert.deepEqual([s4, j4.code], [403, 'step_up_required']);
    assert.equal((await panel('GET', '/api/admin/store/orders-csv?from=2026-01-01&to=2026-12-31', undefined, { ...VIEW, stepUpAt: now() }))[0], 200);
  });

  test('her değişiklik son 10 dakikada yeniden doğrulama ister; gelecekteki zaman geçmez', async () => {
    const [, view] = await panel('GET', '/api/admin/store/settings', undefined, MANAGE);
    const body = { changes: { company: { name: 'Similar Club A.Ş.' } }, reason: 'Şirket adı', baseV: view.v };
    for (const stepUpAt of [undefined, now() - 11 * 60_000, now() + 5 * 60_000, 'dün']) {
      const [st, j] = await panel('POST', '/api/admin/store/settings', body, { ...MANAGE, stepUpAt });
      assert.deepEqual([st, j.code], [403, 'step_up_required'], String(stepUpAt));
    }
    const [st, j] = await panel('POST', '/api/admin/store/settings', body, { ...MANAGE, stepUpAt: now() - 60_000 });
    assert.equal(st, 200, j.error);
    assert.deepEqual(j.changed, ['company.name']);
    // On record: who in the panel, before and after.
    const a = await q("SELECT detail FROM audit_events WHERE action LIKE 'store.%' ORDER BY id DESC LIMIT 1");
    assert.equal(a[0].detail.panelUser.email, MANAGE.email);
  });

  test('güvenlik sınırını gevşeten değişiklik yalnız süper yöneticiden ve onayla', async () => {
    const [, view] = await panel('GET', '/api/admin/store/settings', undefined, MANAGE);
    const body = { changes: { limits: { ordersPerHour: 8 } }, reason: 'Limit artışı', baseV: view.v };
    const [s1, j1] = await panel('POST', '/api/admin/store/settings', body, { ...MANAGE, stepUpAt: now() });
    assert.deepEqual([s1, j1.code], [403, 'super_admin_required']);
    const [s2, j2] = await panel('POST', '/api/admin/store/settings', body, { ...SUPER, stepUpAt: now() });
    assert.deepEqual([s2, j2.code], [409, 'confirm_required']);
    const [s3, j3] = await panel('POST', '/api/admin/store/settings', { ...body, confirm: true }, { ...SUPER, stepUpAt: now() });
    assert.equal(s3, 200, j3.error);
    // Tightening it back is anyone's with store_manage.
    const [, v2] = await panel('GET', '/api/admin/store/settings', undefined, MANAGE);
    assert.equal((await panel('POST', '/api/admin/store/settings', { changes: { limits: { ordersPerHour: 5 } }, reason: 'Geri', baseV: v2.v }, { ...MANAGE, stepUpAt: now() }))[0], 200);
    // A stale form (someone else saved meanwhile) is refused, never silently overwritten.
    const [s4] = await panel('POST', '/api/admin/store/settings', { changes: { limits: { ordersPerHour: 4 } }, reason: 'Eski form', baseV: view.v }, { ...MANAGE, stepUpAt: now() });
    assert.equal(s4, 409);
    // The app's card option (Google Play billing choice) is a risky change: a super admin, with the confirm.
    const [, v3] = await panel('GET', '/api/admin/store/settings', undefined, MANAGE);
    const links = { changes: { appLinks: true }, reason: 'Play Console kaydı tamam', baseV: v3.v };
    const [s5, j5] = await panel('POST', '/api/admin/store/settings', links, { ...SUPER, stepUpAt: now() });
    assert.deepEqual([s5, j5.code], [409, 'confirm_required']);
    const [s6, j6] = await panel('POST', '/api/admin/store/settings', { ...links, confirm: true }, { ...SUPER, stepUpAt: now() });
    assert.equal(s6, 200, j6.error);
    const [, v4] = await panel('GET', '/api/admin/store/settings', undefined, MANAGE);
    assert.equal(v4.settings.appLinks, true);
    assert.equal((await panel('POST', '/api/admin/store/settings', { changes: { appLinks: false }, reason: 'Geri', baseV: v4.v }, { ...MANAGE, stepUpAt: now() }))[0], 200);
  });

  test('acil durdurma: herkes anında açar; yalnız süper yönetici, doğrulayıp onaylayarak kaldırır', async () => {
    assert.equal((await panel('POST', '/api/admin/store/emergency', { on: true, reason: 'Şüpheli' }, VIEW))[0], 200);
    const [s1, j1] = await panel('POST', '/api/admin/store/emergency', { on: false, reason: 'Kontrol edildi', confirm: true }, { ...MANAGE, stepUpAt: now() });
    assert.deepEqual([s1, j1.code], [403, 'super_admin_required']);
    const [s2, j2] = await panel('POST', '/api/admin/store/emergency', { on: false, reason: 'Kontrol edildi', confirm: true }, SUPER);
    assert.deepEqual([s2, j2.code], [403, 'step_up_required']);
    assert.equal((await panel('POST', '/api/admin/store/emergency', { on: false, reason: 'Kontrol edildi', confirm: true }, { ...SUPER, stepUpAt: now() }))[0], 200);
  });

  test('para işlemi app.store_money ister ve sipariş olmadan bir şey yapmaz', async () => {
    const [s1, j1] = await panel('POST', '/api/admin/store/actions/request', { orderNo: 'SC-0123456789', kind: 'refund', reason: 'Deneme' }, { ...MANAGE, stepUpAt: now() });
    assert.deepEqual([s1, j1.code], [403, 'no_permission']);
    assert.equal((await panel('POST', '/api/admin/store/actions/request', { orderNo: 'SC-0123456789', kind: 'refund', reason: 'Deneme' }, MONEY))[1].code, 'step_up_required');
    assert.equal((await panel('POST', '/api/admin/store/actions/request', { orderNo: 'SC-0123456789', kind: 'refund', reason: 'Deneme' }, { ...MONEY, stepUpAt: now() }))[0], 404);
  });

  test("uygulamadaki yöneticinin oturumu 10 dakikadan eskiyse değişiklik yeniden giriş ister", async () => {
    const a = await h.account('Eski Oturum', 'admin');
    const [, view] = await h.call('GET', '/api/admin/store/settings', null, a.session);
    await q("UPDATE sessions SET created_at = now() - interval '11 minutes' WHERE user_id = $1", [a.user.id]);
    const [st, j] = await h.call('POST', '/api/admin/store/settings', { changes: { company: { phone: '02120000000' } }, reason: 'Telefon', baseV: view.v }, a.session);
    assert.deepEqual([st, j.code], [403, 'step_up_required']);
    // Reading is fine.
    assert.equal((await h.call('GET', '/api/admin/store/summary', null, a.session))[0], 200);
  });
});
