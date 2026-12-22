// The phone's language (i18n.mjs, docs/DIL.md): an app that names none gets the Turkish answers byte for byte, one that
// names English or Azerbaijani gets them in its language, pushes come in each phone's own, and the rows stay in Turkish.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { answer, pushIn, say } from '../i18n.mjs';
import { rnd, startApi } from './harness.mjs';

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const sent = [];
const google = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  res.setHeader('content-type', 'application/json');
  if (req.url === '/token') return res.end(JSON.stringify({ access_token: 'ya29.test', expires_in: 3600 }));
  sent.push(JSON.parse(body).message);
  res.end(JSON.stringify({ name: 'projects/sc/messages/1' }));
});
await new Promise((r) => google.listen(0, '127.0.0.1', r));
google.unref();
const base = `http://127.0.0.1:${google.address().port}`;
const account = { type: 'service_account', project_id: 'similar-test', client_email: 'push@similar-test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: `${base}/token` };
const h = startApi({ PUSH_ENABLED: '1', FCM_URL: base, FCM_SERVICE_ACCOUNT_B64: Buffer.from(JSON.stringify(account)).toString('base64') });
const { call, signUp } = h;

describe('Sözler', () => {
  test('tam söz, değerli söz, tarih ve sayı; bulunmayan ve Türkçe olduğu gibi', () => {
    assert.equal(say('Kod yanlış', 'en'), 'Wrong code');
    assert.equal(say('Kod yanlış', 'tr'), 'Kod yanlış');
    assert.equal(say('Kod yanlış', undefined), 'Kod yanlış');
    assert.equal(say('Sözlükte olmayan bir cümle', 'en'), 'Sözlükte olmayan bir cümle');
    for (const l of ['en', 'az']) {
      const s = say('Ayşe Gül seni takip etmeye başladı', l);
      assert.ok(s.includes('Ayşe Gül') && !s.includes('takip etmeye'), s);
    }
    // A Coins Bank's incoming exchange, with the seller's name and number kept.
    for (const l of ['en', 'az']) {
      const s = say('Ayşe Gül (ID 10000001) sana 1.000 elmas bozdurdu. Ödeyeceğin tutar 49,00 TL. Ödemeyi yapınca Coins Bank › Gelen bozdurmalar bölümünde Kabul et.', l);
      assert.ok(s.includes('Ayşe Gül (ID 10000001)') && !s.includes('bozdurdu') && !s.includes('Kabul et'), s);
    }
    assert.equal(say('constructor', 'en'), 'constructor');
    assert.equal(say('', 'en'), '');
  });

  test('yanıt: insanların yazdığı alanlara dokunmaz, veriyi değiştirmez', () => {
    const data = { error: 'Kod yanlış', code: 'x' };
    assert.equal(answer(data, 'tr', '/api/me'), JSON.stringify(data));
    assert.deepEqual(JSON.parse(answer(data, 'en', '/api/me')), { error: 'Wrong code', code: 'x', errorTr: 'Kod yanlış' });
    assert.equal(data.error, 'Kod yanlış');
    const talk = { messages: [{ body: 'Kod yanlış', name: 'Üye' }] };
    assert.equal(answer(talk, 'en', '/api/messages/10000001'), JSON.stringify(talk));
    const row = { rows: [{ id: 1, amount: 5, balance: 9, reason: 'Hediye alındı: Gül ×5', ref: 'a' }] };
    const out = JSON.parse(answer(row, 'en', '/api/wallet')).rows[0];
    assert.equal(out.reason, 'Hediye alındı: Gül ×5');
    assert.ok(out.reasonShown && !out.reasonShown.includes('alındı'), out.reasonShown);
  });

  test('kişinin kendi mesajı bildirimde olduğu gibi kalır', () => {
    const n = pushIn({ title: 'Ayşe', body: 'Kod yanlış', data: { type: 'message' } }, 'en');
    assert.deepEqual([n.title, n.body], ['Ayşe', 'Kod yanlış']);
  });
});

describe('İstek ve bildirim', () => {
  const refusal = async (headers) => {
    const r = await fetch(`${h.base}/api/me`, { headers });
    return [r.status, await r.text()];
  };

  test('dil söylemeyen uygulama bugünküyle aynı yanıtı alır', async () => {
    const [st, tr] = await refusal({});
    assert.equal(st, 401);
    const { error, ...rest } = JSON.parse(tr);
    assert.ok(error && !('errorTr' in rest));
    for (const l of ['tr', 'de', '../en', 'EN-us']) assert.equal((await refusal({ 'X-App-Lang': l }))[1], tr, l);
    for (const l of ['en', 'az']) {
      const j = JSON.parse((await refusal({ 'X-App-Lang': l }))[1]);
      assert.equal(j.errorTr, error);
      assert.notEqual(j.error, error);
    }
  });

  test('her telefon bildirimi kendi dilinde alır; eski uygulamanın kaydı Türkçe', async () => {
    const [a, b] = [await signUp('Alan'), await signUp('Ayşe Gül')];
    const tokens = {};
    for (const lang of [undefined, 'en', 'az', 'xx']) {
      const token = `f${rnd(20)}:APA91b${rnd(40)}`;
      tokens[lang ?? 'eski'] = token;
      const [st, j] = await call('POST', '/api/push/register', { token, platform: 'android', kind: 'fcm', ...(lang && { lang }) }, a.session);
      assert.equal(st, 200, j.error);
    }
    const kept = await h.sql.query('SELECT token, lang FROM push_tokens WHERE user_id = $1', [a.user.id]);
    assert.deepEqual(Object.fromEntries(Object.entries(tokens).map(([k, t]) => [k, kept.rows.find((r) => r.token === t)?.lang])), { eski: 'tr', en: 'en', az: 'az', xx: 'tr' });
    sent.length = 0;
    const [st, j] = await call('POST', '/api/follow', { to: a.user.id }, b.session);
    assert.equal(st, 200, j.error);
    for (let i = 0; i < 120 && sent.length < 4; i++) await new Promise((r) => setTimeout(r, 25));
    const text = (k) => {
      const m = sent.find((x) => x.token === tokens[k]);
      return `${m?.notification?.title ?? m?.data?.title}|${m?.notification?.body ?? m?.data?.body ?? m?.data?.message}`;
    };
    assert.equal(sent.length, 4);
    assert.equal(text('eski'), text('xx'));
    assert.equal(new Set(['eski', 'en', 'az'].map(text)).size, 3, ['eski', 'en', 'az'].map(text).join('\n'));
    for (const k of ['eski', 'en', 'az']) assert.ok(text(k).includes('Ayşe Gül'), text(k));
  });
});
