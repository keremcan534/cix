// Remote control from .env (features.mjs): the public app config, switched-off features refused on the server
// while reads stay open, and quiet health warnings / admin alerts when nothing is wrong.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { FEATURES, configOf as baseOf, signInOf } from '../features.mjs';

/** The config with the sign-in methods, as GET /api/config returns it (without the live version). */
const configOf = (e) => ({ ...baseOf(e), ...signInOf(e) });
import { rnd, startApi } from './harness.mjs';

const h = startApi({
  APP_MIN_VERSION: '1.2.0',
  APP_UPDATE_URL: 'https://example.com/similar.apk',
  APP_UPDATE_URL_IOS: 'https://apps.apple.com/app/id1',
  APP_NOTICE: '  Bu gece 02:00–02:15 bakım var.  ',
  // Written by the deploy (server.yml) once the finance panel has Yönetim's pages.
  ADMIN_SITE: ' https://panel.ornek.com ',
  FEATURES_OFF: 'gifts, Topup,dm,rooms,exchange,jeton,purchases,withdraw,unknown',
  // Nothing should warn here: no disk check, and the refused features must not count as server errors.
  ALERT_DISK_FREE_PCT: '0',
  ALERT_5XX_15M: '0',
  ALERT_CACHE_S: '0',
  LIVE_POLL_MS: '200',
});
const { call } = h;

describe('app config', () => {
  test('GET /api/config: public, from .env, cacheable 30 s', async () => {
    const r = await fetch(`${h.base}/api/config`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'public, max-age=30');
    assert.deepEqual(await r.json(), {
      minVersion: '1.2.0',
      updateUrl: 'https://example.com/similar.apk',
      // iPhone's own: the APK above can't be opened there.
      updateUrlIos: 'https://apps.apple.com/app/id1',
      notice: 'Bu gece 02:00–02:15 bakım var.',
      // Canlı ayarlar › Odalar › Odaya girişte SimilarClub uyarısı: the default.
      roomRules: 'Müstehcen, şiddet içeren ve yasa dışı içerik yasak. Görürsen kişinin kartından şikâyet et.',
      // Canlı ayarlar › Yönetim sitesi not saved: the deploy's ADMIN_SITE, so the staff's Yönetim opens the site.
      adminSite: 'https://panel.ornek.com',
      // Görüntülü mikrofonlar: off by default (Yakında).
      videoSeats: false,
      featuresOff: ['gifts', 'topup', 'dm', 'rooms', 'exchange', 'jeton', 'purchases', 'withdraw'],
      v: 0,
      // The harness turns on development sign-in only; e-mail, Google, SMS and WhatsApp are unset.
      signIn: { dev: true, google: false, apple: false, email: false, phone: false, password: true },
      verify: { sms: false, whatsapp: false },
    });
  });

  test('an iPhone goes to its own store page, its older apps too (1.2.1 and 1.2.2 open updateUrl there as well)', async () => {
    const r = await fetch(`${h.base}/api/config`, { headers: { 'user-agent': 'SimilarClub/1 CFNetwork/3860.700.1 Darwin/25.6.0' } });
    const c = await r.json();
    assert.deepEqual([c.minVersion, c.updateUrl, c.updateUrlIos], ['1.2.0', 'https://apps.apple.com/app/id1', 'https://apps.apple.com/app/id1']);
  });

  test('configOf: bad values are dropped, empty means nothing set', () => {
    const none = { signIn: { dev: false, google: false, apple: false, email: false, phone: false, password: true }, verify: { sms: false, whatsapp: false } };
    assert.deepEqual(configOf({}), { minVersion: null, updateUrl: null, updateUrlIos: null, notice: null, featuresOff: [], ...none });
    assert.deepEqual(configOf({ APP_MIN_VERSION: 'v1', APP_UPDATE_URL: 'http://insecure', APP_UPDATE_URL_IOS: 'http://insecure', FEATURES_OFF: ' ,dm,dm,games' }), { minVersion: null, updateUrl: null, updateUrlIos: null, notice: null, featuresOff: ['dm'], ...none });
    assert.equal(configOf({ APP_NOTICE: 'x'.repeat(400) }).notice.length, 300);
    // Sign-in and phone-check methods: a mail provider needs its key and MAIL_FROM, WhatsApp its number and secret.
    const on = { ALLOW_DEV_AUTH: '1', GOOGLE_CLIENT_IDS: 'x.apps.googleusercontent.com', MAIL_PROVIDERS: 'brevo', BREVO_API_KEY: 'k', SMS_PROVIDER: 'netgsm', WHATSAPP_NUMBER: '+90 555 000 00 00', WHATSAPP_APP_SECRET: 's' };
    assert.deepEqual(configOf(on).signIn, { dev: true, google: true, apple: false, email: false, phone: false, password: true }, 'MAIL_FROM missing');
    assert.deepEqual(configOf({ ...on, MAIL_FROM: 'Similar Club <kod@example.com>' }).signIn, { dev: true, google: true, apple: false, email: true, phone: false, password: true });
    assert.equal(configOf({ ...on, APPLE_CLIENT_IDS: ' com.similarclub.app ' }).signIn.apple, true);
    assert.equal(configOf({ ...on, APPLE_CLIENT_IDS: ' , ' }).signIn.apple, false);
    assert.deepEqual(configOf(on).verify, { sms: true, whatsapp: true });
    assert.deepEqual(configOf({ ...on, SMS_PROVIDER: 'nope', WHATSAPP_APP_SECRET: ' ' }).verify, { sms: false, whatsapp: false });
    // Phone sign-in needs PHONE_SIGN_IN=1 and SMS; OTP_GLOBAL_PER_HOUR=0 turns SMS off, empty keeps the default.
    assert.equal(configOf({ ...on, PHONE_SIGN_IN: '1' }).signIn.phone, true);
    assert.deepEqual(configOf({ ...on, PHONE_SIGN_IN: '1', OTP_GLOBAL_PER_HOUR: '0' }).signIn.phone, false);
    assert.deepEqual(configOf({ ...on, OTP_GLOBAL_PER_HOUR: '0' }).verify, { sms: false, whatsapp: true });
    assert.deepEqual(configOf({ ...on, OTP_GLOBAL_PER_HOUR: ' ' }).verify, { sms: true, whatsapp: true });
  });
});

describe('switched-off features', () => {
  test('money, messages and rooms are refused with 503; reads keep working', async () => {
    const a = await h.signUp();
    const b = await h.signUp();
    const off = [
      ['POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }],
      ['POST', '/api/gifts/send', { to: b.user.id, giftId: 'g1', count: 1, ref: rnd(6) }],
      ['POST', '/api/wallet/gift', { to: b.user.id, amount: 10, ref: rnd(6) }],
      ['POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_1000', transactionId: rnd(6) }],
      ['POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 1000, ref: rnd(6) }],
      ['POST', '/api/jeton/transfer', { to: b.user.id, coins: 10, ref: rnd(6) }],
      ['POST', '/api/jeton/sell-diamonds', { bank: b.user.id, diamonds: 1000, ref: rnd(6) }],
      ['POST', '/api/messages', { to: b.user.id, text: 'selam', ref: rnd(6) }],
      ['POST', '/api/rooms', { title: 'Oda' }],
      ['GET', '/token?room=oda-r1'],
      ['POST', '/api/wallet/withdraw', { diamonds: 50_000, method: 'other', details: { holder: 'Ada Yılmaz', account: 'hesap 12345' }, ref: rnd(6) }],
    ];
    for (const [m, p, body] of off) {
      const [st, j] = await call(m, p, body, a.session);
      assert.equal(st, 503, `${m} ${p}`);
      assert.equal(j.error, 'Bu özellik geçici olarak kapalı');
      // Refused before the route ran: the app treats it as a clean refusal, not a lost answer.
      assert.equal(j.code, 'feature_off', `${m} ${p}`);
      assert.ok(FEATURES.includes(j.feature), `${m} ${p}: ${j.feature}`);
    }
    // Nothing moved.
    const [, me] = await call('GET', '/api/me', null, a.session);
    assert.equal(me.user.coins, 0);
    for (const p of ['/api/ledger', '/api/rooms', '/api/conversations', '/api/wallet/earnings', '/api/wallet/withdrawals', '/api/catalog']) assert.equal((await call('GET', p, null, a.session))[0], 200, p);
    // Spending on in-app items is not one of the switches.
    assert.equal((await call('POST', '/api/wallet/spend', { amount: 5, reason: 'VIP', ref: rnd(6) }, a.session))[0], 409);
  });

  test('e-mail, SMS and WhatsApp stay off until configured: 503 naming the feature', async () => {
    const a = await h.signUp();
    const off = [
      ['POST', '/api/auth/otp/start', { phone: '+905321112233' }, 'phone'],
      ['POST', '/api/auth/otp/verify', { phone: '+905321112233', code: '123456' }, 'phone'],
      ['POST', '/api/auth/email/start', { email: 'ali@example.com' }, 'email'],
      ['POST', '/api/auth/email/verify', { email: 'ali@example.com', code: '123456' }, 'email'],
      ['POST', '/api/me/email/start', { email: 'ali@example.com' }, 'email'],
      ['POST', '/api/me/email/verify', { email: 'ali@example.com', code: '123456' }, 'email'],
      ['POST', '/api/me/phone/start', { phone: '+905321112233' }, 'sms'],
      ['POST', '/api/me/phone/verify', { phone: '+905321112233', code: '123456' }, 'sms'],
      ['POST', '/api/me/phone/whatsapp', null, 'whatsapp'],
      ['GET', '/api/me/phone/status', null, 'whatsapp'],
      ['GET', '/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1', null, 'whatsapp'],
      ['POST', '/api/webhooks/whatsapp', { entry: [] }, 'whatsapp'],
    ];
    for (const [m, p, body, feature] of off) {
      const [st, j] = await call(m, p, body, a.session);
      assert.equal(st, 503, `${m} ${p}`);
      assert.equal(j.feature, feature, `${m} ${p}`);
    }
  });
});

describe('alarms when all is well', () => {
  test('health has an empty warnings list, and refused features are not server errors', async () => {
    const [st, j] = await call('GET', '/api/health');
    assert.equal(st, 200);
    assert.equal(j.ok, true);
    assert.deepEqual(j.warnings, []);
  });

  test('GET /api/admin/alerts: admins only', async () => {
    const u = await h.signUp();
    assert.equal((await call('GET', '/api/admin/alerts'))[0], 401);
    assert.equal((await call('GET', '/api/admin/alerts', null, u.session))[0], 403);
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [u.user.id]);
    const [st, j] = await call('GET', '/api/admin/alerts', null, u.session);
    assert.equal(st, 200);
    assert.deepEqual(j.warnings, []);
    assert.equal(j.thresholds.diamonds1h, 500_000);
    assert.equal(j.financeSync, false);
  });
});

describe('Yönetim sitesi from the deploy (ADMIN_SITE)', () => {
  test("the deploy's address is the default; saved empty brings Yönetim back to the app; back to the address asks twice", async () => {
    const A = await h.account('Ayşe Yönetici', 'admin');
    const SETTINGS = '/api/admin/live-settings';
    const view = async () => (await call('GET', SETTINGS, null, A.session))[1];
    const save = async (changes, extra = {}) => call('POST', SETTINGS, { changes, reason: 'Test değişikliği', baseV: (await view()).v, ...extra }, A.session);
    const adminSite = async () => (await (await fetch(`${h.base}/api/config`)).json()).adminSite;
    const until = async (want) => {
      for (let i = 0; i < 50 && (await adminSite()) !== want; i++) await new Promise((r) => setTimeout(r, 100));
      return adminSite();
    };
    const row = async () => (await view()).settings.find((s) => s.key === 'admin_site');
    const { default: d, value, effective } = await row();
    assert.deepEqual({ d, value, effective }, { d: 'https://panel.ornek.com', value: null, effective: 'https://panel.ornek.com' });

    // Saved empty (the panel sends '' for an emptied field): Yönetim is in the app again, no second question.
    const [st, j] = await save({ admin_site: '' });
    assert.equal(st, 200, j.error);
    assert.equal(await until(null), null);
    const empty = await row();
    assert.deepEqual({ value: empty.value, effective: empty.effective }, { value: '', effective: null });

    // "Varsayılana dön" closes the in-app screen again: asked twice, like typing the address.
    const [again, a] = await save({ admin_site: null });
    assert.equal(again, 409, 'büyük değişiklik onay ister');
    assert.ok(a.preview ?? a.error);
    const [done, dd] = await save({ admin_site: null }, { confirm: true });
    assert.equal(done, 200, dd.error);
    assert.equal(await until('https://panel.ornek.com'), 'https://panel.ornek.com');
  });
});
