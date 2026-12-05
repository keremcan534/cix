// A push to many phones (push.mjs): a room's followers, a family's members. One phone whose request fails on the
// network must not stop the others, a phone Firebase no longer knows is still deleted, Firebase is asked for many
// phones at once (a few at a time, one access token), and an Expo batch that fails does not stop the next batch.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Firebase's stand-in: 'reset…' tokens always lose the connection, 'flaky…' ones lose it once, 'gone…' ones are
// unknown phones, the others answer after a short wait (so requests in flight at once can be counted).
const seen = new Map();
const delivered = [];
const grants = [];
let inFlight = 0;
let mostInFlight = 0;
const google = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  res.setHeader('content-type', 'application/json');
  if (req.url === '/token') {
    grants.push(body);
    await sleep(30);
    return res.end(JSON.stringify({ access_token: 'ya29.fanout', expires_in: 3600 }));
  }
  const token = JSON.parse(body).message.token;
  seen.set(token, (seen.get(token) ?? 0) + 1);
  if (token.startsWith('reset') || (token.startsWith('flaky') && seen.get(token) === 1)) return req.socket.destroy();
  if (token.startsWith('gone')) {
    res.statusCode = 404;
    return res.end(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }));
  }
  inFlight++;
  mostInFlight = Math.max(mostInFlight, inFlight);
  await sleep(40);
  inFlight--;
  delivered.push(token);
  res.end(JSON.stringify({ name: 'projects/sc/messages/1' }));
});

// Expo's stand-in: the first batch it gets loses the connection; the rest are answered.
const expoBatches = [];
const expo = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  const batch = JSON.parse(body);
  expoBatches.push(batch.map((m) => m.to));
  if (expoBatches.length === 1) return req.socket.destroy();
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: rnd(4) })) }));
});
await Promise.all([new Promise((r) => google.listen(0, '127.0.0.1', r)), new Promise((r) => expo.listen(0, '127.0.0.1', r))]);
after(() => {
  for (const s of [google, expo]) {
    s.closeAllConnections();
    s.close();
  }
});
const base = `http://127.0.0.1:${google.address().port}`;
const account = { type: 'service_account', project_id: 'similar-test', client_email: 'push@similar-test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: `${base}/token` };

const h = startApi({
  PUSH_ENABLED: '1',
  FCM_URL: base,
  FCM_SERVICE_ACCOUNT_B64: Buffer.from(JSON.stringify(account)).toString('base64'),
  PUSH_URL: `http://127.0.0.1:${expo.address().port}/push`,
});
const { call, signUp } = h;
const until = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
const fcmToken = (p) => `${p}${rnd(20)}:APA91b${rnd(40)}`;
const register = async (who, token, kind) => assert.equal((await call('POST', '/api/push/register', { token, platform: 'android', kind }, who.session))[0], 200);
const stored = async (tokens) => (await h.sql.query('SELECT token FROM push_tokens WHERE token = ANY($1::text[])', [tokens])).rows.map((x) => x.token);

describe('çok telefona bildirim', () => {
  test('bir telefonun bağlantı hatası diğerlerini durdurmaz; tanınmayan silinir; istekler birkaç tane birden gider', async () => {
    const a = await signUp('Kalabalık Oda Sahibi');
    // The failing phone first: sent one by one, it would have been the end of the push.
    const reset = fcmToken('reset');
    const flaky = fcmToken('flaky');
    const live = Array.from({ length: 40 }, () => fcmToken('f'));
    const gone = fcmToken('gone');
    for (const t of [reset, flaky, ...live, gone]) await register(a, t, 'fcm');

    const b = await signUp('Takip Eden');
    await call('POST', '/api/follow', { to: a.user.id }, b.session);
    assert.ok(await until(() => live.every((t) => delivered.includes(t))), `hepsi bildirim aldı (${live.filter((t) => delivered.includes(t)).length}/40)`);
    assert.ok(await until(async () => !(await stored([gone])).length), 'Firebase’in tanımadığı anahtar silindi');
    assert.ok(await until(() => delivered.includes(flaky)), 'bağlantısı bir kez kopan telefon ikinci denemede aldı');
    assert.equal(seen.get(reset), 2, 'bağlantısı kopan telefon bir kez daha denendi, sonra bırakıldı');
    assert.equal((await stored([reset, flaky])).length, 2, 'bağlantı hatası anahtarı silmez');
    assert.ok(mostInFlight > 1, `istekler birkaç tane birden gider (en çok ${mostInFlight})`);
    assert.ok(mostInFlight <= 16, `aynı anda en çok 16 istek (${mostInFlight})`);
    assert.equal(grants.length, 1, 'erişim anahtarı bir kez alındı');
  });

  test('Expo: bağlantısı kopan bir parti sonrakini durdurmaz, bir kez daha denenir', async () => {
    const c = await signUp('Eski Telefonlu');
    const tokens = Array.from({ length: 150 }, (_, k) => `ExponentPushToken[${k}x${rnd(8)}]`);
    for (const t of tokens) await register(c, t, 'expo');
    const d = await signUp('Takipçi');
    await call('POST', '/api/follow', { to: c.user.id }, d.session);
    const got = () => new Set(expoBatches.slice(1).flat());
    assert.ok(await until(() => tokens.every((t) => got().has(t))), `150 telefonun hepsi (${tokens.filter((t) => got().has(t)).length})`);
    assert.equal(expoBatches.length, 3, 'iki parti, koptuğu için biri iki kez');
  });
});
