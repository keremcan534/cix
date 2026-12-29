// Google Ads for the panel (google-ads.mjs) against a stand-in Google: only a report is asked, with a token for the ads
// scope alone; every page is read; what Google refuses comes back as what the owner has to do; no key in any answer.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { startApi } from './harness.mjs';
import { stateOf } from '../google-ads.mjs';
import { PANEL_ROUTES } from '../panel.mjs';

const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const seen = [];
const state = { refuse: null, broken: false };
const row = (day, micros, x = {}) => ({ campaign: { id: '77', name: 'deneme' }, segments: { date: day }, metrics: { costMicros: micros, impressions: '1000', clicks: '40', biddableAppInstallConversions: 5, ...x } });
const google = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c)).on('end', () => {
    const json = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (req.url === '/token') {
      const scope = JSON.parse(Buffer.from(new URLSearchParams(raw).get('assertion').split('.')[1], 'base64url')).scope;
      seen.push({ token: scope });
      return json(200, { access_token: `t:${scope}`, expires_in: 3600 });
    }
    const body = JSON.parse(raw);
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, ...body });
    if (state.broken) return res.writeHead(502).end('oops');
    if (state.refuse) return json(...state.refuse);
    if (/FROM customer$/.test(body.query)) return json(200, { results: [{ customer: { descriptiveName: 'Deneme hesabı', currencyCode: 'GBP', timeZone: 'Europe/Istanbul' } }] });
    if (body.pageToken) return json(200, { results: [{ campaign: { id: '77', name: 'deneme' }, segments: { date: '2026-12-27' }, metrics: {} }] });
    json(200, { results: [row('2026-12-29', '3100000'), row('2026-12-28', '650000')], nextPageToken: 'p2' });
  });
});
await new Promise((r) => google.listen(0, '127.0.0.1', r));
const root = `http://127.0.0.1:${google.address().port}`;
const h = startApi({ ALLOW_TEST_TOPUP: '1', GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'play@deneme-proje.iam.gserviceaccount.com', private_key: key }), GOOGLE_TOKEN_URL: `${root}/token`, GOOGLE_ADS_API_URL: root, GOOGLE_ADS_CUSTOMER_ID: '123-456-7890' }, { moneyCheck: false });
const refusal = (errorCode) => [403, { error: { code: 403, message: 'gizli 1234567890', details: [{ '@type': 'x.GoogleAdsFailure', errors: [{ errorCode }] }] } }];

describe('Google Ads', () => {
  after(() => google.close());
  let admin;
  const ask = async (q = '?from=2026-12-01', session = admin.session) => {
    const [status, body] = await h.call('GET', `/api/admin/ads/google${q}`, null, session);
    return { status, body };
  };
  before(async () => {
    admin = await h.signUp('Yönetici');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  });

  test('harcama ve sonuçlar gün gün, bütün sayfalar; yalnız rapor adresi, yalnız reklam izniyle', async () => {
    assert.ok(PANEL_ROUTES.has('GET /api/admin/ads/google'));
    const r = await ask();
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { rows, today, ...rest } = r.body;
    assert.deepEqual(rest, { state: 'ok', account: 'Deneme hesabı', currency: 'GBP', zone: 'Europe/Istanbul' });
    assert.match(today, /^\d{4}-\d\d-\d\d$/);
    assert.deepEqual(rows.map((x) => [x.day, x.campaign, x.cost_micros, x.views, x.clicks, x.installs]), [['2026-12-29', 'deneme', '3100000', 1000, 40, 5], ['2026-12-28', 'deneme', '650000', 1000, 40, 5], ['2026-12-27', 'deneme', '0', 0, 0, 0]]);
    const asked = seen.filter((x) => x.url);
    assert.ok(asked.length === 3 && asked.every((x) => x.url === '/v26/customers/1234567890/googleAds:search' && x.auth === 'Bearer t:https://www.googleapis.com/auth/adwords'));
    assert.deepEqual(seen.filter((x) => x.token), [{ token: 'https://www.googleapis.com/auth/adwords' }]);
    assert.match(asked[1].query, new RegExp(`BETWEEN '2026-12-01' AND '${today}'$`));
  });

  test('Google’ın reddi, sahibin yapacağı işe çevrilir; anahtar ve Google’ın sözü yanıtta yok', async () => {
    for (const [refuse, want] of [
      [[403, { error: { details: [{ '@type': 'x.ErrorInfo', reason: 'SERVICE_DISABLED' }] } }], 'api_off'],
      [refusal({ authorizationError: 'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION' }), 'not_approved'],
      [refusal({ authorizationError: 'USER_PERMISSION_DENIED' }), 'no_access'],
      [refusal({ authorizationError: 'CUSTOMER_NOT_ENABLED' }), 'account'],
      [refusal({ quotaError: 'RESOURCE_EXHAUSTED' }), 'busy'],
      [refusal({ queryError: 'X' }), 'down'],
    ]) {
      state.refuse = refuse;
      const r = await ask();
      assert.deepEqual([r.status, r.body], [200, { state: want, email: 'play@deneme-proje.iam.gserviceaccount.com', project: 'deneme-proje' }]);
    }
    state.refuse = null;
    state.broken = true;
    assert.equal((await ask()).body.state, 'down');
    state.broken = false;
    assert.equal(stateOf(429, null), 'busy');
  });

  test('yalnız yönetici; bozuk tarih Google’a gitmez', async () => {
    const other = await h.signUp('Üye');
    assert.equal((await ask('?from=2026-12-01', other.session)).status, 403);
    const n = seen.length;
    for (const from of ['', '2026-13-01', '2026-02-30', "2026-12-01' OR '1", '2001-01-01']) assert.equal((await ask(`?${new URLSearchParams({ from })}`)).status, 400, from);
    assert.equal(seen.length, n);
  });
});
