// Cinsiyet doğrulaması (owners, 13 Dec 2026: "profil fotoğrafı ile eşleştirmeyi şu an istemiyoruz; yayıncı olacak
// kişinin cinsiyetini doğrulamak istiyoruz. Kadında kadın, erkekse erkek"): with DIDIT_LIVENESS_WORKFLOW the face
// check is a live selfie whose gender is read and compared with the account's. No profile photo is sent or matched,
// no blue badge; a woman whose selfie shows a woman counts as one (her gender sign shows), a mismatch goes to staff.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { CONSENT, GENDER_CONSENT } from '../verify-rules.mjs';
import { startApi } from './harness.mjs';

const SECRET = 'whsec-gender-secret';
const FACE = '22222222-2222-4222-8222-222222222222';
const LIVE = '33333333-3333-4333-8333-333333333333';
const SELFIE = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(300)]);

const didit = { sessions: new Map(), decisions: new Map(), estimates: [], gender: 'female' };
const PORT = 16000 + (process.pid % 800);
const pic = `http://127.0.0.1:${PORT}/pic/selfie.jpg`;
const provider = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  const send = (code, j) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(j));
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' && u.pathname === '/v3/age-estimation/') {
    didit.estimates.push(Buffer.concat(chunks));
    const entities = didit.gender === 'none' ? [] : [{ age: 27, gender: didit.gender, confidence: 0.99 }];
    return send(200, { age_estimation: { status: 'Approved', user_image: { entities } } });
  }
  if (req.method === 'GET' && u.pathname === '/pic/selfie.jpg') return res.writeHead(200, { 'content-type': 'image/jpeg' }).end(SELFIE);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
  if (req.method === 'POST' && u.pathname === '/v3/session/') {
    const id = crypto.randomUUID();
    didit.sessions.set(id, body);
    return send(201, { session_id: id, url: `https://verify.didit.me/session/${id}`, status: 'Not Started' });
  }
  let m = /^\/v3\/session\/([^/]+)\/decision\/$/.exec(u.pathname);
  if (req.method === 'GET' && m) return send(200, didit.decisions.get(m[1]) ?? { session_id: m[1], status: 'In Progress' });
  m = /^\/v3\/session\/([^/]+)\/delete\/$/.exec(u.pathname);
  if (req.method === 'DELETE' && m) return send(200, {});
  send(404, { detail: 'no route' });
});
provider.listen(PORT, '127.0.0.1');
after(() => provider.close());

const h = startApi({
  DIDIT_API_URL: `http://127.0.0.1:${PORT}`,
  DIDIT_API_KEY: 'didit-test-key',
  DIDIT_WEBHOOK_SECRET: SECRET,
  DIDIT_FACE_WORKFLOW: FACE,
  DIDIT_LIVENESS_WORKFLOW: LIVE,
  AGENCY_JOBS: '0',
  LIVE_POLL_MS: '100',
});
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${st} ${j.error}`);
  return j;
};
async function person(name, gender) {
  const s = await signUp(name);
  await ok(call('PATCH', '/api/me', { gender, birthDate: '1995-04-02' }, s.session), 'profil');
  await q("UPDATE users SET avatar_url = 'https://cdn.example.com/avatar/x.jpg' WHERE id = $1", [s.user.id]);
  return s;
}
async function webhook(sessionId, status) {
  const at = Math.floor(Date.now() / 1000);
  const raw = JSON.stringify({ event_id: crypto.randomUUID(), webhook_type: 'status.updated', session_id: sessionId, status, timestamp: at, vendor_data: 'x' });
  const mac = crypto.createHmac('sha256', SECRET).update(raw).digest('hex');
  return call('POST', '/api/verify/webhook', raw, null, { 'x-timestamp': String(at), 'x-signature': mac });
}
/** A gender check opened and approved by Didit, the selfie's gender being `selfie` ('female' | 'male' | 'none'). */
async function check(s, selfie, { picture = true, warnings } = {}) {
  didit.gender = selfie;
  const j = await ok(call('POST', '/api/verify/start', { kind: 'face', consent: GENDER_CONSENT.version }, s.session), 'başlat');
  const sid = j.url.split('/').pop();
  didit.decisions.set(sid, { session_id: sid, status: 'Approved', liveness_checks: [{ status: 'Approved', ...(picture ? { reference_image: pic } : {}), ...(warnings ? { warnings } : {}) }] });
  await ok(webhook(sid, 'Approved'), 'webhook');
  return sid;
}
const row = async (sid) => (await q('SELECT status, reasons, gender_estimate, avatar_url FROM identity_checks WHERE session_id = $1', [sid])).rows[0];
const user = async (s) => (await q('SELECT woman_verified_at, verified_avatar FROM users WHERE id = $1', [s.user.id])).rows[0];
const state = (s) => ok(call('GET', '/api/verify', null, s.session), 'durum');

describe('Cinsiyet doğrulaması', () => {
  test('rıza metni cinsiyet doğrulamasının; profil fotoğrafının metni geçmez', async () => {
    const s = await person('Metin', 'Kadın');
    const v = await state(s);
    assert.equal(v.consent.face.version, GENDER_CONSENT.version);
    assert.equal(v.genderCheck, true);
    assert.match(GENDER_CONSENT.lines.join(' '), /Profil fotoğrafınla karşılaştırma yapılmaz/);
    const [st, j] = await call('POST', '/api/verify/start', { kind: 'face', consent: CONSENT.face.version }, s.session);
    assert.equal(st, 409);
    assert.equal(j.code, 'consent_changed');
  });

  test('kadın, selfie kadın: onay, kadın simgesi; profil fotoğrafı gitmez, rozet yok', async () => {
    const s = await person('Kadın Yayıncı', 'Kadın');
    const n = didit.estimates.length;
    const sid = await check(s, 'female');
    const sent = didit.sessions.get(sid);
    assert.equal(sent.workflow_id, LIVE);
    assert.equal(sent.portrait_image, undefined);
    assert.deepEqual(await row(sid), { status: 'approved', reasons: [], gender_estimate: 'female', avatar_url: null });
    assert.equal(didit.estimates.length, n + 1);
    assert.ok(didit.estimates.at(-1).includes(SELFIE.subarray(0, 64)), 'selfie gider');
    const u = await user(s);
    assert.ok(u.woman_verified_at);
    assert.equal(u.verified_avatar, null);
    const v = await state(s);
    assert.equal(v.genderVerified, true);
    assert.equal(v.verified, false);
    const [st, j] = await call('POST', '/api/verify/start', { kind: 'face', consent: GENDER_CONSENT.version }, s.session);
    assert.equal(st, 409);
    assert.equal(j.code, 'already');
  });

  test('uygulama platformu, sürümü ve tarayıcıyı yazar; bozuk değer ve eski uygulama boş', async () => {
    const s = await person('Android A', 'Kadın');
    const j = await ok(call('POST', '/api/verify/start', { kind: 'face', consent: GENDER_CONSENT.version, client: 'android 1.2.5 com.android.chrome' }, s.session), 'başlat');
    const sid = j.url.split('/').pop();
    assert.equal((await q('SELECT client FROM identity_checks WHERE session_id = $1', [sid])).rows[0].client, 'android 1.2.5 com.android.chrome');
    for (const [name, client] of [['Android B', 'android; DROP TABLE'], ['Android C', 'x'.repeat(81)], ['Eski D', undefined], ['Sayı E', 5]]) {
      const t = await person(name, 'Kadın');
      const r = await ok(call('POST', '/api/verify/start', { kind: 'face', consent: GENDER_CONSENT.version, ...(client !== undefined && { client }) }, t.session), name);
      assert.equal((await q('SELECT client FROM identity_checks WHERE session_id = $1', [r.url.split('/').pop()])).rows[0].client, null, name);
    }
  });

  test('erkek, selfie erkek: onay; kadın sayılmaz', async () => {
    const s = await person('Erkek Yayıncı', 'Erkek');
    const sid = await check(s, 'male');
    assert.equal((await row(sid)).status, 'approved');
    assert.equal((await user(s)).woman_verified_at, null);
    assert.equal((await state(s)).genderVerified, true);
  });

  test('cinsiyet uyuşmaz, yüz bulunamaz ya da selfie yok: ekibe düşer, doğrulanmaz', async () => {
    for (const [gender, selfie, picture] of [['Kadın', 'male', true], ['Erkek', 'female', true], ['Kadın', 'none', true], ['Kadın', 'female', false]]) {
      const s = await person(`Uyuşmaz ${gender} ${selfie} ${picture}`, gender);
      const sid = await check(s, selfie, { picture });
      const r = await row(sid);
      assert.equal(r.status, 'review', `${gender} ${selfie} ${picture}`);
      assert.deepEqual(r.reasons, ['gender_unsure']);
      assert.equal((await user(s)).woman_verified_at, null);
      assert.equal((await state(s)).genderVerified, false);
    }
  });

  test('aynı yüz ikinci hesapta yayıncı olamaz: başka hesabın yüzü reddedilir, belki aynıysa ekibe düşer', async () => {
    const first = await person('İlk Yüz', 'Kadın');
    const firstSid = await check(first, 'female');
    assert.equal((await row(firstSid)).status, 'approved');
    const second = await person('İkinci Hesap', 'Kadın');
    const n = didit.estimates.length;
    const sid = await check(second, 'female', { warnings: [{ risk: 'DUPLICATED_FACE', additional_data: { duplicated_session_id: firstSid } }] });
    const r = (await q('SELECT status, reasons, dup_user_id FROM identity_checks WHERE session_id = $1', [sid])).rows[0];
    assert.deepEqual(r, { status: 'declined', reasons: ['duplicate_face'], dup_user_id: first.user.id });
    assert.equal(didit.estimates.length, n, 'aynı yüzde cinsiyete bakılmaz');
    assert.equal((await user(second)).woman_verified_at, null);
    const third = await person('Belki Aynı', 'Kadın');
    const sid3 = await check(third, 'female', { warnings: [{ risk: 'POSSIBLE_DUPLICATED_FACE' }] });
    assert.deepEqual((await row(sid3)).reasons, ['possible_duplicate_face']);
  });
});

