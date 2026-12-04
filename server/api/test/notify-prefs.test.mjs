// Ayarlar › Bildirimler on the account (notify-prefs.mjs): the choices are read and saved, a muted category or a
// snooze stops the push (Firebase stand-in), the live line still tells the open app, required kinds are never
// muted, and every push kind the server sends has its category.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { rnd, startApi } from './harness.mjs';

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const sent = [];
const google = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  res.setHeader('content-type', 'application/json');
  if (req.url === '/token') return res.end(JSON.stringify({ access_token: 'ya29.test', expires_in: 3600 }));
  sent.push(JSON.parse(body));
  res.end(JSON.stringify({ name: 'projects/sc/messages/1' }));
});
await new Promise((r) => google.listen(0, '127.0.0.1', r));
google.unref();
const base = `http://127.0.0.1:${google.address().port}`;
const account = { type: 'service_account', project_id: 'similar-test', client_email: 'push@similar-test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: `${base}/token` };

const h = startApi({ PUSH_ENABLED: '1', FCM_URL: base, FCM_SERVICE_ACCOUNT_B64: Buffer.from(JSON.stringify(account)).toString('base64') });
const { call, signUp } = h;
const until = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};
const fcmToken = () => `f${rnd(20)}:APA91b${rnd(40)}`;

describe('Bildirim tercihleri', () => {
  test('okunur ve kaydedilir; geçersiz istekler reddedilir', async () => {
    const a = await signUp('Tercihli');
    assert.equal((await call('GET', '/api/me/notify'))[0], 401);
    const [st, j] = await call('GET', '/api/me/notify', null, a.session);
    assert.equal(st, 200);
    assert.deepEqual(j.notify, { social: true, live: true, invites: true, agency: true, snoozeUntil: null });

    const bad = async (body, why) => assert.equal((await call('PATCH', '/api/me/notify', body, a.session))[0], 400, why);
    await bad({}, 'boş');
    await bad({ payment: false }, 'ödeme kapatılamaz');
    await bad({ toString: false }, 'bilinmeyen anahtar');
    await bad({ social: 'no' }, 'boolean değil');
    await bad({ snoozeHours: 200 }, 'çok uzun erteleme');
    await bad({ snoozeHours: 1.5 }, 'tam sayı değil');
    await bad({ snoozeHours: -1 }, 'negatif');
    await bad([], 'dizi');

    const [s2, j2] = await call('PATCH', '/api/me/notify', { social: false, agency: false }, a.session);
    assert.equal(s2, 200, j2.error);
    assert.deepEqual([j2.notify.social, j2.notify.live, j2.notify.invites, j2.notify.agency], [false, true, true, false]);
    const [, j3] = await call('PATCH', '/api/me/notify', { snoozeHours: 8 }, a.session);
    const left = Date.parse(j3.notify.snoozeUntil) - Date.now();
    assert.ok(left > 7.9 * 3600_000 && left <= 8 * 3600_000 + 5000, `8 saat ertelendi (${left})`);
    assert.equal(j3.notify.social, false, 'erteleme öbürlerini değiştirmez');
    const [, j4] = await call('PATCH', '/api/me/notify', { snoozeHours: 0, social: true }, a.session);
    assert.deepEqual(j4.notify, { social: true, live: true, invites: true, agency: false, snoozeUntil: null });
    assert.deepEqual((await call('GET', '/api/me/notify', null, a.session))[1].notify, j4.notify);

    // The data copy carries them.
    const mine = await h.sql.query('SELECT agency FROM notify_settings WHERE user_id = $1', [a.user.id]);
    assert.equal(mine.rows[0].agency, false);
  });

  test('kapalı kategori ve erteleme bildirimi durdurur; açılınca yine gelir', async () => {
    const a = await signUp('Sessiz Telefon');
    const token = fcmToken();
    await call('POST', '/api/push/register', { token, platform: 'android', kind: 'fcm' }, a.session);
    const follows = () => sent.filter((m) => m.message.token === token && m.message.data.type === 'follow').length;
    const follow = async () => {
      const b = await signUp('Takipçi');
      await call('POST', '/api/follow', { to: a.user.id }, b.session);
    };

    await call('PATCH', '/api/me/notify', { social: false }, a.session);
    await follow();
    await call('PATCH', '/api/me/notify', { social: true, snoozeHours: 1 }, a.session);
    await follow();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(follows(), 0, 'kapalıyken ve ertelenmişken bildirim yok');
    // The follows themselves happened.
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM follows WHERE followee = $1', [a.user.id])).rows[0].n, 2);

    await call('PATCH', '/api/me/notify', { snoozeHours: 0 }, a.session);
    await follow();
    assert.ok(await until(() => follows() === 1), 'açılınca bildirim gelir');
  });

  test('zorunlu bildirimler kapanmaz ve ertelenmez', async () => {
    const { pushMuteSql, categoryOf, PUSH_CATEGORY } = await import('../notify-prefs.mjs');
    const a = await signUp('Her Şey Kapalı');
    await call('PATCH', '/api/me/notify', { social: false, live: false, invites: false, agency: false, snoozeHours: 24 }, a.session);
    const b = await signUp('Her Şey Açık');
    const mutedFor = async (kind) => {
      const m = pushMuteSql(kind, 'u.id');
      if (!m) return [];
      return (await h.sql.query(`SELECT u.id FROM users u WHERE u.id = ANY($1::uuid[]) AND ${m}`, [[a.user.id, b.user.id]])).rows.map((x) => x.id);
    };
    for (const kind of ['call', 'withdrawal', 'support', 'team', 'room_password', 'level_drop', 'family_removed', 'bilinmeyen']) {
      assert.deepEqual(await mutedFor(kind), [], `${kind} hiç susmaz`);
    }
    for (const kind of ['message', 'gift', 'room_open', 'room_invite', 'agency_assistant', 'event']) {
      assert.deepEqual(await mutedFor(kind), [a.user.id], `${kind} yalnızca kapatana susar`);
    }
    // Without the snooze, only the switches count: events have no switch here (events.mjs keeps it).
    await call('PATCH', '/api/me/notify', { snoozeHours: 0, social: true }, a.session);
    assert.deepEqual(await mutedFor('event'), []);
    assert.deepEqual(await mutedFor('message'), []);
    assert.deepEqual(await mutedFor('room_open'), [a.user.id]);
    assert.equal(categoryOf('toString'), 'required');
    assert.ok(Object.values(PUSH_CATEGORY).every((c) => ['social', 'live', 'invite', 'agency', 'event', 'required'].includes(c)));
  });

  test('sunucunun gönderdiği her bildirim türünün kategorisi var', async () => {
    const { PUSH_CATEGORY } = await import('../notify-prefs.mjs');
    const dir = path.join(import.meta.dirname, '..');
    const missing = [];
    let calls = 0;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.mjs'))) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const m of src.matchAll(/\bnotify\(/g)) {
        // The call's own text (to its closing parenthesis at depth 0).
        let depth = 0;
        let i = m.index + 'notify'.length;
        for (; i < src.length; i++) {
          if (src[i] === '(') depth++;
          else if (src[i] === ')' && --depth === 0) break;
        }
        const text = src.slice(m.index, i);
        if (/^notify\(userIds/.test(text) || f === 'push.mjs') continue;
        const kinds = [...text.matchAll(/\b(?:type|kind): '([a-z_]+)'/g)].map((x) => x[1]);
        // Every call names its type in the call itself, even when the text is built elsewhere (DROP_TEXT, g.text).
        if (!kinds.length) missing.push(`${f}: türü olmayan bildirim: ${text.slice(0, 60)}`);
        calls++;
        for (const k of kinds) if (!Object.hasOwn(PUSH_CATEGORY, k)) missing.push(`${f}: ${k}`);
      }
    }
    assert.ok(calls > 40, `bildirim çağrıları bulundu (${calls})`);
    assert.deepEqual(missing, []);
  });

  test('asistanlık teklifi Ajans anahtarına, aile susturması zorunluya bağlı', async () => {
    const { categoryOf } = await import('../notify-prefs.mjs');
    const dir = path.join(import.meta.dirname, '..');
    const line = (f, needle) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').find((l) => l.includes('notify(') && l.includes(needle));
    const kindOf = (l) => (l.match(/\bkind: '([a-z_]+)'/) ?? l.match(/\btype: '([a-z_]+)'/))[1];
    const offer = line('agency-assistants.mjs', 'seni asistan yapmak istiyor');
    assert.ok(offer, 'teklif bildirimi bulundu');
    assert.match(offer, /type: 'assistant_removal'/, 'eski uygulamalar için tür aynı');
    assert.equal(categoryOf(kindOf(offer)), 'agency');
    const mute = line('family-chat.mjs', 'susturuldun');
    assert.ok(mute, 'susturma bildirimi bulundu');
    assert.match(mute, /type: 'family_chat'/, 'eski uygulamalar için tür aynı');
    assert.equal(categoryOf(kindOf(mute)), 'required');
  });
});
