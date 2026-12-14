// Apple push (push.mjs) against a stand-in for Apple's HTTP/2 address: an iPhone's APNs token registers as 'apns',
// a follow reaches it signed with the team's key (ES256), the app's data travels under `body` (where
// expo-notifications reads it on iPhone), and a token Apple no longer knows is deleted. Until 14 Dec 2026 iPhones
// registered this token as 'fcm' and Firebase could never deliver to it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http2 from 'node:http2';

import { rnd, startApi } from './harness.mjs';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const sent = [];
const apple = http2.createServer();
apple.on('stream', (stream, headers) => {
  let body = '';
  stream.on('data', (c) => (body += c));
  stream.on('end', () => {
    const token = headers[':path'].split('/').pop();
    sent.push({ token, headers, payload: JSON.parse(body) });
    if (token.startsWith('dead')) {
      stream.respond({ ':status': 410 });
      return stream.end(JSON.stringify({ reason: 'Unregistered' }));
    }
    stream.respond({ ':status': 200 });
    stream.end();
  });
});
await new Promise((r) => apple.listen(0, '127.0.0.1', r));
apple.unref();

const h = startApi({
  PUSH_ENABLED: '1',
  APNS_URL: `http://127.0.0.1:${apple.address().port}`,
  APNS_KEY_B64: Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64'),
  APNS_KEY_ID: 'KEY1234567',
  APNS_TEAM_ID: 'TEAM123456',
});
const { call, signUp } = h;
const until = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};
const apnsToken = (p = '') => (p + crypto.randomBytes(32).toString('hex')).slice(0, 64);

describe('iPhone bildirimleri (Apple)', () => {
  test("iPhone anahtarı 'apns' olarak kaydolur, takip bildirimi Apple'a imzalı gider, tanınmayan silinir", async () => {
    const a = await signUp('iPhone Alan');
    const b = await signUp('Takip Eden');
    assert.equal((await call('POST', '/api/push/register', { token: 'kısa', platform: 'ios', kind: 'apns' }, a.session))[0], 400);
    const live = apnsToken();
    const dead = apnsToken('dead');
    assert.equal((await call('POST', '/api/push/register', { token: live, platform: 'ios', kind: 'apns' }, a.session))[1].registered, true);
    await call('POST', '/api/push/register', { token: dead, platform: 'ios', kind: 'apns' }, a.session);

    await call('POST', '/api/follow', { to: a.user.id }, b.session);
    assert.ok(await until(() => sent.some((m) => m.token === live)), "takip bildirimi Apple'a gitti");
    const m = sent.find((x) => x.token === live);
    assert.equal(m.headers[':path'], `/3/device/${live}`);
    assert.equal(m.headers['apns-topic'], 'com.similarclub.app');
    assert.equal(m.headers['apns-push-type'], 'alert');
    assert.equal(m.payload.aps.alert.title, 'Yeni takipçi');
    assert.equal(m.payload.aps.sound, 'default');
    assert.deepEqual([m.payload.body.type, m.payload.body.from], ['follow', b.user.id], 'uygulamanın verisi body altında');

    // Signed with the team's key: ES256, the key id and the team.
    const [head, claims, sig] = m.headers.authorization.replace(/^bearer /, '').split('.');
    assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url')), { alg: 'ES256', kid: 'KEY1234567' });
    assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).iss, 'TEAM123456');
    assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), 'imza ekibin anahtarı');

    assert.ok(await until(async () => (await h.sql.query('SELECT 1 FROM push_tokens WHERE token = $1', [dead])).rowCount === 0), 'Apple’ın tanımadığı anahtar silindi');
    assert.equal((await h.sql.query('SELECT kind FROM push_tokens WHERE token = $1', [live])).rows[0].kind, 'apns');
  });
});
