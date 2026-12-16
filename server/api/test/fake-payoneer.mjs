// A stand-in for Payoneer's Mass Payout API (payoneer-api.mjs) for the tests: its token, payee registration links and
// statuses, payouts with their statuses, cancelling and the program's balance. A test sets what Payoneer "does"
// (activates a payee, transfers or fails a payout) and what goes wrong (a refusal, no answer). Closed in after().
import { after } from 'node:test';
import crypto from 'node:crypto';
import http from 'node:http';

export const PROGRAM = 'prog100';
export const CLIENT_ID = 'client-a';
export const CLIENT_SECRET = 'secret-a';

export async function fakePayoneer() {
  const fake = {
    payees: new Map(), // payee_id → status word ('Active', 'Inactive', 'Declined'); absent = not registered yet
    links: [], // registration-link bodies
    payouts: new Map(), // client_reference_id → { payee_id, amount, currency, description, status, reasons }
    submits: [], // every masspayouts body
    tokens: 0,
    refuse: null, // a refusal message for the next masspayouts (400)
    hang: null, // 'taken': records the payout, answers too late; 'lost': answers too late, records nothing
    down: false, // 503 on every API call
    balance: 1234.5,
  };
  const send = (res, code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/token') {
        const ok = req.headers.authorization === `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`;
        if (!ok) return send(res, 401, { error: 'invalid_client' });
        fake.tokens++;
        return send(res, 200, { access_token: `tok-${crypto.randomBytes(6).toString('hex')}`, token_type: 'Bearer', expires_in: 3600 });
      }
      if (!/^Bearer tok-/.test(req.headers.authorization ?? '')) return send(res, 401, { error: 'unauthorized' });
      if (fake.down) return send(res, 503, { error: 'down' });
      const base = `/v4/programs/${PROGRAM}`;
      const body = raw ? JSON.parse(raw) : {};
      let m;
      if (req.method === 'POST' && url.pathname === `${base}/payees/registration-link`) {
        fake.links.push(body);
        return send(res, 200, { result: { registration_link: `https://payouts.sandbox.payoneer.com/partners/lp.aspx?token=${crypto.randomBytes(6).toString('hex')}` } });
      }
      if (req.method === 'GET' && (m = new RegExp(`^${base}/payees/([^/]+)/status$`).exec(url.pathname))) {
        const st = fake.payees.get(decodeURIComponent(m[1]));
        if (!st) return send(res, 404, { error: 'Not Found', error_description: 'Payee was not found', error_details: { code: 10005 } });
        return send(res, 200, { result: { status: { type: 1, description: st } } });
      }
      if (req.method === 'POST' && url.pathname === `${base}/masspayouts`) {
        fake.submits.push(body);
        if (fake.refuse) {
          const said = fake.refuse;
          fake.refuse = null;
          return send(res, 400, { error: 'Bad Request', error_description: said, error_details: { code: 2005 } });
        }
        const hang = fake.hang;
        fake.hang = null;
        for (const p of body.Payments ?? []) {
          if (fake.payouts.has(p.client_reference_id)) return send(res, 400, { error_description: 'Payment with this client reference id already exists' });
          if (hang !== 'lost') fake.payouts.set(p.client_reference_id, { ...p, status: 'Pending', reasons: [] });
        }
        if (hang) return void setTimeout(() => send(res, 200, { result: 'Payments Created' }), 1500);
        return send(res, 200, { result: 'Payments Created' });
      }
      if (req.method === 'GET' && (m = new RegExp(`^${base}/payouts/([^/]+)/status$`).exec(url.pathname))) {
        const p = fake.payouts.get(decodeURIComponent(m[1]));
        if (!p) return send(res, 404, { error: 'Not Found', error_description: 'Payout not found', error_details: { code: 2306 } });
        return send(res, 200, { result: { status: p.status, reasons: p.reasons } });
      }
      if ((req.method === 'POST' || req.method === 'PUT') && (m = new RegExp(`^${base}/payouts/([^/]+)/cancel$`).exec(url.pathname))) {
        const p = fake.payouts.get(decodeURIComponent(m[1]));
        if (!p) return send(res, 404, { error_description: 'Payout not found', error_details: { code: 2306 } });
        if (p.status !== 'Pending') return send(res, 400, { error_description: 'Payout cannot be cancelled' });
        p.status = 'Cancelled';
        return send(res, 200, { result: { status: 'Cancelled' } });
      }
      if (req.method === 'GET' && url.pathname === `${base}/balance`) return send(res, 200, { result: { balance: fake.balance, currency: 'USD' } });
      return send(res, 404, { error: 'unknown route' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  after(() => server.close());
  const at = `http://127.0.0.1:${server.address().port}`;
  fake.env = (mode) => ({
    PAYONEER_ENV: mode,
    PAYONEER_PROGRAM_ID: PROGRAM,
    PAYONEER_CLIENT_ID: CLIENT_ID,
    PAYONEER_CLIENT_SECRET: CLIENT_SECRET,
    PAYONEER_API_URL: at,
    PAYONEER_AUTH_URL: `${at}/token`,
    PAYONEER_JOBS: '0',
    PAYONEER_TIMEOUT_MS: '700',
    PAYONEER_NOTIFY_KEY: 'n'.repeat(40),
  });
  /** The payout Payoneer got for a request's newest transfer. */
  fake.last = () => [...fake.payouts.values()].at(-1);
  return fake;
}
