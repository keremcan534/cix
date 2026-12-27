// Ana panel › SMS (Twilio) maliyeti (sms-cost.mjs): the balance and the usage as Twilio reports them, to date, this
// month, today, by month and by day. A stand-in for Twilio runs here (TWILIO_API_URL).
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { startApi } from './harness.mjs';
import { PANEL_ROUTES } from '../panel.mjs';
import { usageOf } from '../sms-cost.mjs';

const SID = 'ACtest';
const TOKEN = 'secret-token';
const today = new Date().toISOString().slice(0, 10);
const monthStart = `${today.slice(0, 7)}-01`;
const rec = (category, count, price, start, end = start) => ({ category, count: count === null ? null : String(count), price: String(price), price_unit: 'gbp', start_date: start, end_date: end });
const DATA = {
  'Monthly.json': {
    totalprice: [rec('totalprice', null, 2.5, monthStart, today), rec('totalprice', null, 10, '2000-01-01', '2000-01-31')],
    sms: [rec('sms', 40, 1, monthStart, today), rec('sms', 160, 4, '2000-01-01', '2000-01-31')],
    'authy-phone-verifications': [rec('authy-phone-verifications', 30, 1.5, monthStart, today), rec('authy-phone-verifications', 150, 6, '2000-01-01', '2000-01-31')],
  },
  'Daily.json': { totalprice: [rec('totalprice', null, 0.7006, today)], sms: [rec('sms', 14, 0.3227, today)] },
};
let asked = 0;
let down = false;
const fake = http.createServer((req, res) => {
  asked++;
  const u = new URL(req.url, 'http://x');
  const out = (st, j) => (res.writeHead(st, { 'content-type': 'application/json' }), res.end(JSON.stringify(j)));
  if (req.headers.authorization !== `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString('base64')}`) return out(401, {});
  if (down) return out(503, {});
  const base = `/2010-04-01/Accounts/${SID}/`;
  if (u.pathname === `${base}Balance.json`) return out(200, { account_sid: SID, balance: '20.00269', currency: 'GBP' });
  const rows = DATA[u.pathname.replace(`${base}Usage/Records/`, '')]?.[u.searchParams.get('Category')];
  return rows ? out(200, { usage_records: rows }) : out(404, {});
});
const PORT = 23000 + (process.pid % 2000);
fake.listen(PORT, '127.0.0.1');
after(() => new Promise((r) => fake.close(r)));

const h = startApi(
  { SMS_PROVIDER: 'twilio-verify', TWILIO_SID: SID, TWILIO_TOKEN: TOKEN, TWILIO_VERIFY_SID: 'VAtest', TWILIO_API_URL: `http://127.0.0.1:${PORT}`, SMS_COST_CACHE_MS: '400' },
  { moneyCheck: false },
);
const { call } = h;

describe('SMS maliyeti', () => {
  test('bakiye, bugüne dek, bu ay, bugün, aylar ve günler; tekrar sorulunca Twilio’ya gitmez; hesap kimliği dönmez', async () => {
    assert.ok(PANEL_ROUTES.has('GET /api/admin/economy/sms'));
    const admin = await h.signUp('Yönetici');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const get = (s = admin.session) => call('GET', '/api/admin/economy/sms', null, s);

    // Twilio down: an error that says so, never zeros.
    down = true;
    const [bad, why] = await get();
    assert.equal(bad, 502, JSON.stringify(why));
    assert.match(why.error, /Twilio/);
    down = false;
    await new Promise((r) => setTimeout(r, 500));

    const [st, d] = await get();
    assert.equal(st, 200, JSON.stringify(d));
    assert.equal(d.on, true);
    assert.equal(d.currency, 'GBP');
    assert.equal(d.balance, 20);
    assert.deepEqual(d.total, { cost: 12.5, sms: 200, verified: 180, perSms: 0.0625 });
    assert.deepEqual(d.month, { cost: 2.5, sms: 40, verified: 30, perSms: 0.0625 });
    assert.deepEqual([d.today.cost, d.today.sms], [0.7006, 14]);
    assert.deepEqual(d.months.map((m) => [m.month, m.cost, m.sms]), [[today.slice(0, 7), 2.5, 40], ['2000-01', 10, 160]]);
    assert.deepEqual(d.days.map((x) => [x.day, x.cost, x.sms]), [[today, 0.7006, 14]]);
    assert.equal(d.first, '2000-01-01');
    assert.ok(!JSON.stringify(d).includes(SID), 'no account id');

    const before = asked;
    assert.equal((await get())[0], 200);
    assert.equal(asked, before, 'kept');
    assert.equal((await get((await h.signUp('Biri')).session))[0], 403);
  });

  test('henüz kullanım yoksa sıfır; ortalama yok', () => {
    const d = usageOf({ monthly: { cost: [], sms: [], verified: [] }, daily: { cost: [], sms: [] } }, '2026-12-27');
    assert.deepEqual(d.total, { cost: 0, sms: 0, verified: 0, perSms: null });
    assert.deepEqual([d.first, d.months, d.days], [null, [], []]);
  });
});
