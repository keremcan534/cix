// A slow Twilio Verify (sms.mjs checkByProvider) must not hold the database. The code check (auth.mjs checkCode) counts
// the try in one short transaction, asks Twilio with no transaction open, and writes the answer in another: before Dec
// 2026 it asked Twilio inside the transaction that locked the code, so each check held a pool connection for Twilio's
// whole answer (up to 10 s) and a few checks at once left every other request waiting for a connection, then 503. The
// API runs here with as few connections as there are slow checks, and a short wait for a connection.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { startApi } from './harness.mjs';

const SID = 'ACslow';
const TOKEN = 'slow-token';
const SERVICE = 'VAslow';
const RIGHT = '271828';
const pending = new Set();
const checks = []; // { to, code } in the order Twilio receives them
let delayMs = 0;

const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(body));
    const out = (st, j) => (res.writeHead(st, { 'content-type': 'application/json' }), res.end(JSON.stringify(j)));
    if (req.headers.authorization !== `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString('base64')}`) return out(401, { message: 'auth' });
    if (req.url === `/v2/Services/${SERVICE}/Verifications`) {
      pending.add(f.To);
      return out(201, { status: 'pending', channel: f.Channel });
    }
    if (req.url === `/v2/Services/${SERVICE}/VerificationCheck`) {
      checks.push({ to: f.To, code: f.Code });
      // Twilio answers after delayMs: a slow day.
      return setTimeout(() => {
        if (!pending.has(f.To)) return out(404, { message: 'not found' });
        if (f.Code !== RIGHT) return out(200, { status: 'pending' });
        pending.delete(f.To);
        out(200, { status: 'approved' });
      }, delayMs);
    }
    out(404, {});
  });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (fake.close(r), fake.closeAllConnections())));

const h = startApi({
  SMS_PROVIDER: 'twilio-verify',
  PHONE_SIGN_IN: '1',
  TWILIO_SID: SID,
  TWILIO_TOKEN: TOKEN,
  TWILIO_VERIFY_SID: SERVICE,
  TWILIO_VERIFY_URL: `http://127.0.0.1:${fake.address().port}`,
  // Three connections and three slow checks; a request waits at most 2 s for a connection (10 s on a real server).
  PG_POOL: '3',
  PG_CONNECT_TIMEOUT_MS: '2000',
});
const { call } = h;
const phoneNo = () => `+90533${String(crypto.randomInt(0, 1e7)).padStart(7, '0')}`;
const handset = () => ({ installId: crypto.randomBytes(10).toString('hex'), hardwareId: crypto.randomBytes(4).toString('hex'), platform: 'android' });
const attemptsOf = async (phone) => (await h.sql.query('SELECT attempts FROM otp_codes WHERE target = $1', [phone])).rows.map((r) => r.attempts);
const until = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};

describe('Yavaş Twilio Verify', () => {
  test('kod Twilio’da beklerken veritabanı bağlantısı tutulmaz: başka istekler hemen cevap alır', async () => {
    const someone = await h.signUp('Bekleyen');
    const phones = [phoneNo(), phoneNo(), phoneNo()];
    const challenges = [];
    for (const phone of phones) {
      const [st, j] = await call('POST', '/api/auth/otp/start', { phone });
      assert.equal(st, 200, j.error);
      challenges.push(j.challenge);
    }
    delayMs = 4000;
    const from = checks.length;
    let results;
    try {
      const verifying = phones.map((phone, i) =>
        call('POST', '/api/auth/otp/verify', { phone, code: i === 0 ? RIGHT : '000000', challenge: challenges[i], name: 'Yavaş Twilio', deviceInfo: handset() }),
      );
      assert.ok(await until(() => checks.length - from >= 3), 'üç kontrol Twilio’da bekliyor');
      const t0 = Date.now();
      const [hs, health] = await call('GET', '/api/health');
      const [ms, me] = await call('GET', '/api/me', null, someone.session);
      const took = Date.now() - t0;
      assert.equal(hs, 200, JSON.stringify(health));
      assert.equal(ms, 200, me.error);
      assert.ok(took < 1500, `${took} ms`);
      results = await Promise.all(verifying);
    } finally {
      delayMs = 0;
    }
    assert.deepEqual(
      results.map(([st, j]) => [st, j.error ?? null]),
      [
        [200, null],
        [400, 'Kod yanlış'],
        [400, 'Kod yanlış'],
      ],
    );
    assert.equal(results[0][1].user.phone, phones[0]);
    // The right code is used up; each wrong one counted one try and one failure for the day.
    assert.deepEqual(await attemptsOf(phones[0]), []);
    assert.deepEqual(await attemptsOf(phones[1]), [1]);
    assert.deepEqual(await attemptsOf(phones[2]), [1]);
    assert.equal((await call('POST', '/api/auth/otp/verify', { phone: phones[0], code: RIGHT, challenge: challenges[0] }))[0], 400, 'kod bir kez kullanılır');
  });

  test('aynı koda aynı anda sekiz deneme: Twilio’ya en çok beş kontrol gider, gerisi 429', async () => {
    const phone = phoneNo();
    const [, j] = await call('POST', '/api/auth/otp/start', { phone });
    delayMs = 300;
    const from = checks.length;
    let results;
    try {
      results = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/auth/otp/verify', { phone, code: '000000', challenge: j.challenge })));
    } finally {
      delayMs = 0;
    }
    assert.deepEqual(results.map(([st, e]) => `${st} ${e.error}`).sort(), [
      ...Array(5).fill('400 Kod yanlış'),
      ...Array(3).fill('429 Çok fazla yanlış deneme, yeni kod iste'),
    ]);
    assert.equal(checks.slice(from).filter((c) => c.to === phone).length, 5);
    assert.deepEqual(await attemptsOf(phone), [5]);
    // The right code after that is refused too: five tries per code.
    const [st] = await call('POST', '/api/auth/otp/verify', { phone, code: RIGHT, challenge: j.challenge });
    assert.equal(st, 429);
  });
});
