// SMS_PROVIDER=twilio-verify (sms.mjs): Twilio Verify makes and checks the code. A stand-in for Twilio runs here
// (TWILIO_VERIFY_URL): WhatsApp first, SMS when WhatsApp is refused; a wrong code is "Kod yanlış" and counts a try;
// the right one signs in once; Twilio being down is a 502, not a wrong code.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { startApi } from './harness.mjs';

const SID = 'ACtest';
const TOKEN = 'secret-token';
const SERVICE = 'VAtest';
const RIGHT = '481516';
const sent = []; // { to, channel }
const pending = new Set();
let down = false;

const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(body));
    const out = (st, j) => (res.writeHead(st, { 'content-type': 'application/json' }), res.end(JSON.stringify(j)));
    if (req.headers.authorization !== `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString('base64')}`) return out(401, { message: 'auth' });
    if (down) return out(503, { message: 'down' });
    if (req.url === `/v2/Services/${SERVICE}/Verifications`) {
      sent.push({ to: f.To, channel: f.Channel });
      if (f.Channel === 'whatsapp') return out(400, { message: 'no WhatsApp sender' });
      pending.add(f.To);
      return out(201, { status: 'pending', channel: f.Channel });
    }
    if (req.url === `/v2/Services/${SERVICE}/VerificationCheck`) {
      if (!pending.has(f.To)) return out(404, { message: 'not found' });
      if (f.Code !== RIGHT) return out(200, { status: 'pending' });
      pending.delete(f.To);
      return out(200, { status: 'approved' });
    }
    out(404, {});
  });
});
const PORT = 21000 + (process.pid % 2000);
fake.listen(PORT, '127.0.0.1');
after(() => new Promise((r) => fake.close(r)));

const h = startApi({
  SMS_PROVIDER: 'twilio-verify',
  PHONE_SIGN_IN: '1',
  TWILIO_SID: SID,
  TWILIO_TOKEN: TOKEN,
  TWILIO_VERIFY_SID: SERVICE,
  TWILIO_VERIFY_CHANNELS: 'whatsapp,sms',
  TWILIO_VERIFY_URL: `http://127.0.0.1:${PORT}`,
});
const { call } = h;
const phoneNo = () => `+90532${String(crypto.randomInt(0, 1e7)).padStart(7, '0')}`;
const handset = () => ({ installId: crypto.randomBytes(10).toString('hex'), hardwareId: crypto.randomBytes(4).toString('hex'), platform: 'android' });

describe('Twilio Verify ile telefon kodu', () => {
  test('WhatsApp olmazsa SMS; yanlış kod sayılır; doğru kod bir kez girer', async () => {
    const phone = phoneNo();
    const [st, j] = await call('POST', '/api/auth/otp/start', { phone });
    assert.equal(st, 200, j.error);
    assert.deepEqual(
      sent.filter((s) => s.to === phone).map((s) => s.channel),
      ['whatsapp', 'sms'],
    );
    const { challenge } = j;
    const [ws, w] = await call('POST', '/api/auth/otp/verify', { phone, code: '000000', challenge });
    assert.deepEqual([ws, w.error], [400, 'Kod yanlış']);
    assert.equal((await h.sql.query('SELECT attempts FROM otp_codes WHERE target = $1', [phone])).rows[0].attempts, 1);
    const [vs, v] = await call('POST', '/api/auth/otp/verify', { phone, code: RIGHT, challenge, name: 'Verify', deviceInfo: handset() });
    assert.equal(vs, 200, v.error);
    assert.equal(v.user.phone, phone);
    assert.equal((await call('POST', '/api/auth/otp/verify', { phone, code: RIGHT, challenge }))[0], 400, 'kod bir kez kullanılır');
  });

  test('Twilio cevap vermezse 502; yanlış deneme sayılmaz', async () => {
    const phone = phoneNo();
    const [, j] = await call('POST', '/api/auth/otp/start', { phone });
    down = true;
    try {
      const [st, e] = await call('POST', '/api/auth/otp/verify', { phone, code: RIGHT, challenge: j.challenge });
      assert.deepEqual([st, e.error], [502, 'Kod şu an kontrol edilemedi, biraz sonra tekrar dene']);
      assert.equal((await h.sql.query('SELECT attempts FROM otp_codes WHERE target = $1', [phone])).rows[0].attempts, 0);
      const [ss, s] = await call('POST', '/api/auth/otp/start', { phone: phoneNo() });
      assert.deepEqual([ss, s.error], [502, 'SMS gönderilemedi, biraz sonra tekrar dene']);
    } finally {
      down = false;
    }
  });

  test('/api/config telefonla girişi açık söyler', async () => {
    const [, cfg] = await call('GET', '/api/config');
    assert.equal(cfg.verify.sms, true);
    assert.equal(cfg.signIn.phone, true);
  });
});
