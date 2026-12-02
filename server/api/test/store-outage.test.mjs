// A store that cannot be reached (Google Play or the App Store down, DR drill Dec 2026): the purchase answers 503
// with a sentence the buyer understands and code 'store_unavailable', not 500; nothing is credited, nothing is
// recorded, and the API keeps answering. Against a real Postgres (harness.mjs); the store addresses point at a
// closed local port.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { startApi } from './harness.mjs';

const key = () => crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const google = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const closed = 'http://127.0.0.1:1';
const h = startApi({
  GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'play@test.iam.gserviceaccount.com', private_key: google }),
  GOOGLE_API_URL: closed,
  GOOGLE_TOKEN_URL: `${closed}/token`,
  APPLE_IAP_KEY_ID: 'KEY123',
  APPLE_IAP_ISSUER_ID: 'issuer',
  APPLE_IAP_PRIVATE_KEY: key(),
  APPLE_API_URL: `${closed}/apple-prod`,
  APPLE_SANDBOX_API_URL: `${closed}/apple-sandbox`,
  GOOGLE_VOIDED_POLL_MIN: '0',
  VIP_RECHECK_MIN: '0',
});
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;

describe('mağaza ulaşılamıyor', () => {
  test('jeton ve abonelik alımı 503 store_unavailable; jeton yüklenmez, kayıt yazılmaz, sunucu ayakta', async () => {
    const buyer = await h.account('Alıcı');
    const tries = [
      ['/api/wallet/purchase', { platform: 'android', productId: 'coins_1000', token: 'outage-token-0123456789abcdef' }],
      ['/api/wallet/purchase', { platform: 'ios', productId: 'coins_1000', transactionId: '400000001' }],
      ['/api/vip/subscribe', { platform: 'android', productId: 'vip_30d', token: 'outage-token-0123456789abcdef' }],
    ];
    for (const [path, body] of tries) {
      const [st, j] = await call('POST', path, body, buyer.session);
      assert.equal(st, 503, `${path} ${body.platform}: ${JSON.stringify(j)}`);
      assert.equal(j.code, 'store_unavailable');
      assert.match(j.error, /Ödemen kaybolmadı/);
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM purchases')).at(0).n, 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM ledger WHERE user_id = $1', [buyer.user.id])).at(0).n, 0);
    assert.equal((await call('GET', '/api/health'))[0], 200);
  });
});
