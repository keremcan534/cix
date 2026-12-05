// A push to many phones (push.mjs): a room's followers, a family's members. One phone whose request fails on the
// network must not stop the others, a phone Firebase no longer knows is still deleted, Firebase is asked for many
// phones at once (a few at a time, one access token), a Firebase out of reach ends the send soon instead of going
// through every phone, and an Expo batch that fails does not stop the next batch.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Firebase's stand-in: 'reset…' and 'down…' tokens always lose the connection, 'flaky…' ones lose it once, 'gone…'
// ones are unknown phones, the others answer after a short wait (so requests in flight at once can be counted).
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
  if (token.startsWith('reset') || token.startsWith('down') || (token.startsWith('flaky') && seen.get(token) === 1)) return req.socket.destroy();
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

// Expo's stand-in: the first three requests it gets lose the connection (so the first batch fails on both tries and
// the second on its first); the rest are answered.
const expoBatches = [];
const expoAnswered = [];
const expo = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  const batch = JSON.parse(body);
  expoBatches.push(batch.map((m) => m.to));
  if (expoBatches.length <= 3) return req.socket.destroy();
  expoAnswered.push(...batch.map((m) => m.to));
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
    // A failing phone first: sent one by one, it would have been the end of the push. 36 failing phones in all, each
    // after one that answers: more than the 32 in a row that mean Firebase is out of reach, but never in a row. The
    // last 24 phones come after them, so a count that never started again would leave those without a push.
    const resets = Array.from({ length: 36 }, () => fcmToken('reset'));
    const flaky = fcmToken('flaky');
    const live = Array.from({ length: 60 }, () => fcmToken('f'));
    const gone = fcmToken('gone');
    const order = [resets[0], flaky, ...live.flatMap((t, k) => (resets[k + 1] ? [t, resets[k + 1]] : [t])), gone];
    for (const t of order) await register(a, t, 'fcm');

    const b = await signUp('Takip Eden');
    await call('POST', '/api/follow', { to: a.user.id }, b.session);
    assert.ok(await until(() => live.every((t) => delivered.includes(t))), `hepsi bildirim aldı (${live.filter((t) => delivered.includes(t)).length}/${live.length})`);
    assert.ok(await until(async () => !(await stored([gone])).length), 'Firebase’in tanımadığı anahtar silindi');
    assert.ok(await until(() => delivered.includes(flaky)), 'bağlantısı bir kez kopan telefon ikinci denemede aldı');
    assert.ok(await until(() => resets.every((t) => seen.get(t) === 2)), `bağlantısı kopan her telefon bir kez daha denendi, sonra bırakıldı (${resets.filter((t) => seen.get(t) === 2).length}/36)`);
    assert.equal((await stored([...resets, flaky])).length, 37, 'bağlantı hatası anahtarı silmez');
    assert.ok(mostInFlight > 1, `istekler birkaç tane birden gider (en çok ${mostInFlight})`);
    assert.ok(mostInFlight <= 16, `aynı anda en çok 16 istek (${mostInFlight})`);
    assert.equal(grants.length, 1, 'erişim anahtarı bir kez alındı');
  });

  test('Firebase’e hiç ulaşılamıyorsa gönderim art arda 32 telefondan sonra durur, anahtarlar kalır', async () => {
    const e = await signUp('Ulaşılamayan');
    const down = Array.from({ length: 200 }, () => fcmToken('down'));
    for (let i = 0; i < down.length; i += 20) await Promise.all(down.slice(i, i + 20).map((t) => register(e, t, 'fcm')));
    const f = await signUp('Takipçisi');
    await call('POST', '/api/follow', { to: e.user.id }, f.session);
    // Wait until the requests stop coming (half a second without one).
    const tries = () => down.reduce((s, t) => s + (seen.get(t) ?? 0), 0);
    let last = -1;
    let quiet = 0;
    assert.ok(
      await until(() => {
        const n = tries();
        quiet = n > 0 && n === last ? quiet + 1 : 0;
        last = n;
        return quiet >= 20;
      }),
      'gönderim durdu',
    );
    const tried = down.filter((t) => seen.has(t));
    // 32 in a row stop it; the other 15 senders finish the phone they already took.
    assert.ok(tried.length >= 32 && tried.length < 32 + 16, `art arda 32 cevapsız telefondan sonra durdu (${tried.length}/200 denendi)`);
    assert.ok(tried.every((t) => seen.get(t) === 2), 'her biri bir kez daha denendi');
    assert.equal((await stored(down)).length, 200, 'bağlantı hatası anahtar silmez');
  });

  test('Expo: iki denemede de kopan parti sonrakileri durdurmaz; bir kez kopan parti yeniden denenir', async () => {
    const c = await signUp('Eski Telefonlu');
    const tokens = Array.from({ length: 250 }, (_, k) => `ExponentPushToken[${k}x${rnd(8)}]`);
    for (const t of tokens) await register(c, t, 'expo');
    const d = await signUp('Takipçi');
    await call('POST', '/api/follow', { to: c.user.id }, d.session);
    assert.ok(await until(() => expoAnswered.length >= 150), `iki parti gitti (${expoAnswered.length})`);
    await sleep(300);
    assert.equal(expoBatches.length, 5, 'ilk parti iki kez, ikincisi iki kez, üçüncüsü bir kez');
    const [first, firstAgain, second, secondAgain, third] = expoBatches;
    assert.deepEqual(firstAgain, first, 'kopan parti bir kez daha denendi');
    assert.deepEqual(secondAgain, second, 'kopan parti bir kez daha denendi');
    assert.deepEqual([first.length, second.length, third.length], [100, 100, 50]);
    assert.deepEqual(new Set([...first, ...second, ...third]), new Set(tokens), 'her telefon bir partide');
    const got = new Set(expoAnswered);
    assert.equal(first.filter((t) => got.has(t)).length, 0, 'iki denemede de kopan parti gitmedi');
    assert.ok([...second, ...third].every((t) => got.has(t)), 'sonraki iki parti yine gitti');
    assert.equal((await stored(tokens)).length, 250, 'bağlantı hatası anahtar silmez');
  });
});
