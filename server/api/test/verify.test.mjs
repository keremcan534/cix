// Kimlik ve yüz doğrulaması (verify.mjs) against a real Postgres, a stand-in Didit and a stand-in bucket: who may open
// which check, the consent's version, the provider's session (our mark for the person, never their id; the profile
// photo as the reference portrait), the signed webhook and the decision read back from the provider, the rules that
// send a check to staff (sex, age, the same document twice), the badge on profiles and its drop with a new photo,
// money out with Canlı ayarlar requiring the ID check (Para Çek, the account holder against the document), staff
// decisions (audited) and the manual check, a withdrawn consent, the budget, the daily tries, the provider down, two
// taps at once, the data copy, the sweep that deletes the provider's copy and account deletion.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { CONSENT, canonicalJson, holderMatches, idReasons, nameWords, readDecision, readGender, signatureOk, stateOf } from '../verify-rules.mjs';
import { istanbulDay } from '../live-registry.mjs';
import { rnd, startApi } from './harness.mjs';

const SECRET = 'whsec-test-secret';
const CDN = 'https://cdn.example.com';
const KYC = '11111111-1111-4111-8111-111111111111';
const FACE = '22222222-2222-4222-8222-222222222222';

// --- The stand-in Didit: sessions made, decisions set by the test, deletions seen ----------------------------
const didit = { sessions: new Map(), decisions: new Map(), deleted: [], created: [], down: false, keys: [], gender: 'female', estimates: [], reuse: false };
const DIDIT_PORT = 30000 + (process.pid % 900);
const provider = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  didit.keys.push(req.headers['x-api-key']);
  const send = (code, j) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(j));
  if (didit.down) return send(500, { detail: 'down' });
  const u = new URL(req.url, 'http://x');
  // The gender estimate (standalone age estimation): a multipart form with the photo.
  if (req.method === 'POST' && u.pathname === '/v3/age-estimation/') {
    const raw = Buffer.concat(chunks);
    didit.estimates.push({ type: req.headers['content-type'] ?? '', raw });
    if (didit.gender === 'down') return send(503, { detail: 'down' });
    const entities = didit.gender === 'none' ? [] : [{ age: 27, gender: didit.gender, confidence: 0.99 }];
    return send(200, { request_id: crypto.randomUUID(), age_estimation: { status: 'Approved', method: 'PASSIVE', score: 97, age_estimation: entities.length ? 27 : null, user_image: { entities }, warnings: [] } });
  }
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
  if (req.method === 'POST' && u.pathname === '/v3/session/') {
    // As the real one: an unfinished session of the same workflow and person is handed back instead of a new one.
    const same = didit.reuse && [...didit.sessions].find(([k, x]) => x.workflow_id === body.workflow_id && x.vendor_data === body.vendor_data && !didit.decisions.has(k));
    if (same) return send(201, { session_id: same[0], url: `https://verify.didit.me/session/${same[0]}`, status: 'Not Started', vendor_data: body.vendor_data });
    const id = crypto.randomUUID();
    didit.sessions.set(id, body);
    didit.created.push({ id, body, idem: req.headers['idempotency-key'] });
    return send(201, { session_id: id, url: `https://verify.didit.me/session/${id}`, status: 'Not Started', vendor_data: body.vendor_data });
  }
  let m = /^\/v3\/session\/([^/]+)\/decision\/$/.exec(u.pathname);
  if (req.method === 'GET' && m) return send(200, didit.decisions.get(m[1]) ?? { session_id: m[1], status: 'In Progress' });
  // The pictures a decision names (GET /api/admin/verify/photos fetches them).
  if (req.method === 'GET' && u.pathname.startsWith('/pic/')) return res.writeHead(200, { 'content-type': u.pathname.endsWith('.txt') ? 'text/plain' : 'image/jpeg' }).end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  m = /^\/v3\/session\/([^/]+)\/delete\/$/.exec(u.pathname);
  if (req.method === 'DELETE' && m) {
    if (!didit.sessions.has(m[1])) return send(404, { detail: 'not found' });
    didit.sessions.delete(m[1]);
    didit.deleted.push(m[1]);
    return send(200, { face_retention_outcome: 'deleted' });
  }
  send(404, { detail: 'no route' });
});
provider.listen(DIDIT_PORT, '127.0.0.1');
after(() => provider.close());

// --- The stand-in bucket (profile photos) ------------------------------------------------------------------
const stored = new Map();
const S3_PORT = 15000 + (process.pid % 900);
const bucket = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.searchParams.get('X-Amz-Signature')) return res.writeHead(403).end();
  if (req.method === 'GET' && u.pathname === '/media' && u.searchParams.get('list-type') === '2') {
    const keys = [...stored.keys()].filter((k) => k.startsWith(u.searchParams.get('prefix') ?? ''));
    return res.writeHead(200).end(`<?xml version="1.0"?><ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}<IsTruncated>false</IsTruncated></ListBucketResult>`);
  }
  const key = decodeURIComponent(u.pathname.replace(/^\/media\//, ''));
  if (req.method === 'DELETE') return stored.delete(key), res.writeHead(204).end();
  const f = stored.get(key);
  if (!f) return res.writeHead(404).end();
  const head = { 'content-length': String(f.length), 'content-type': 'image/jpeg' };
  if (req.method === 'HEAD') return res.writeHead(200, head).end();
  if (req.method === 'GET') return res.writeHead(200, head).end(f);
  res.writeHead(400).end();
});
bucket.listen(S3_PORT, '127.0.0.1');
after(() => bucket.close());

const h = startApi({
  DIDIT_API_URL: `http://127.0.0.1:${DIDIT_PORT}`,
  DIDIT_API_KEY: 'didit-test-key',
  DIDIT_WEBHOOK_SECRET: SECRET,
  DIDIT_KYC_WORKFLOW: KYC,
  DIDIT_FACE_WORKFLOW: FACE,
  VERIFY_SWEEP_MS: '150',
  S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`,
  S3_BUCKET: 'media',
  S3_KEY: 'testkey',
  S3_SECRET: 'testsecret',
  S3_PUBLIC_URL: CDN,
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
const refused = async (p, status, code, what) => {
  const [st, j] = await p;
  assert.equal(st, status, `${what}: ${st} ${j.error}`);
  if (code) assert.equal(j.code, code, `${what}: ${j.error}`);
  return j;
};
const wait = async (fn, what, ms = 4000) => {
  for (let t = 0; t < ms; t += 50) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`beklenmedi: ${what}`);
};

async function person(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await ok(call('PATCH', '/api/me', { gender, birthDate: '1995-04-02' }, s.session), 'profil');
  return s;
}
let admin;
async function staff() {
  if (admin) return admin;
  admin = await signUp('Doğrulama Yöneticisi');
  await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  return admin;
}
async function setLive(changes) {
  const a = await staff();
  const view = await ok(call('GET', '/api/admin/live-settings', null, a.session), 'ayarlar');
  await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Doğrulama testi', baseV: view.v, confirm: true }, a.session), 'ayar');
}
const start = (s, kind, consent = CONSENT[kind].version) => call('POST', '/api/verify/start', { kind, consent }, s.session);
/** A webhook as Didit sends it: signed over the raw body (X-Signature) or, with v2, over the sorted JSON. */
async function webhook(sessionId, status, { v2 = false, secret = SECRET, at = Math.floor(Date.now() / 1000) } = {}) {
  const raw = JSON.stringify({ event_id: crypto.randomUUID(), webhook_type: 'status.updated', session_id: sessionId, status, timestamp: at, vendor_data: 'x' });
  const mac = crypto.createHmac('sha256', secret).update(v2 ? canonicalJson(JSON.parse(raw)) : raw).digest('hex');
  return call('POST', '/api/verify/webhook', raw, null, { 'x-timestamp': String(at), [v2 ? 'x-signature-v2' : 'x-signature']: mac });
}
const idDecision = (sid, { name = 'AYŞE YILMAZ', gender = 'F', dob = '1995-04-02', number = rnd(9), country = 'TUR', status = 'Approved', extra = {} } = {}) => ({
  session_id: sid,
  status,
  id_verifications: [{ status, full_name: name, gender, date_of_birth: dob, document_number: number, issuing_state: country, document_type: 'Identity Card' }],
  liveness_checks: [{ status: 'Approved', score: 98 }],
  face_matches: [{ status: 'Approved', score: 91 }],
  ...extra,
});
/** A woman whose ID check went through: { s, sid, number }. */
async function verifiedWoman(name, opts = {}) {
  const s = await person(name);
  const j = await ok(start(s, 'id'), 'başlat');
  const sid = j.url.split('/').pop();
  const number = opts.number ?? rnd(9);
  didit.decisions.set(sid, idDecision(sid, { ...opts, number }));
  await ok(webhook(sid, 'Approved'), 'webhook');
  return { s, sid, number };
}
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(400)]);
async function withPhoto(s, bytes = JPEG) {
  const key = `avatar/${s.user.id}/${rnd(6)}.jpg`;
  stored.set(key, bytes);
  await q('UPDATE users SET avatar_url = $2 WHERE id = $1', [s.user.id, `${CDN}/${key}`]);
  return `${CDN}/${key}`;
}

describe('Doğrulama kuralları', () => {
  test('sağlayıcının durumu, kimlikteki bilgiler, incelemeye düşme sebepleri', () => {
    assert.deepEqual(['Approved', 'Declined', 'In Review', 'Expired', 'Abandoned', 'Not Started', 'In Progress', 'Resubmitted', null].map(stateOf), ['approved', 'declined', 'review', 'expired', 'expired', 'pending', 'pending', 'pending', 'pending']);
    const r = readDecision(idDecision('s', { name: 'ŞEYMA NUR ÖZTÜRK', gender: 'F', dob: '2010-01-01', number: '12 345-678' }), new Date('2026-11-26'));
    assert.deepEqual([r.name, r.sex, r.adult, r.country, r.docNo, r.duplicateFace], ['ŞEYMA NUR ÖZTÜRK', 'F', false, 'TUR', '12345678', false]);
    // An older single-object shape, and nothing at all, never throw.
    assert.equal(readDecision({ status: 'Approved', id_verification: { first_name: 'Ali', last_name: 'Kaya', gender: 'M', age: 30 } }).name, 'Ali Kaya');
    assert.deepEqual(readDecision(null), {
      status: null,
      name: null,
      sex: null,
      adult: null,
      country: null,
      docNo: null,
      duplicateFace: false,
      faceDuplicate: false,
      facePossibleDuplicate: false,
      duplicateSessionId: null,
      manual: false,
    });
    // Kadın yüz doğrulaması: Didit's own duplicate codes, the session it matched, and the gender estimate's answer.
    const dup = readDecision({ liveness_checks: [{ warnings: [{ risk: 'DUPLICATED_FACE', additional_data: { duplicated_session_id: 'abc-1' } }] }] });
    assert.deepEqual([dup.faceDuplicate, dup.facePossibleDuplicate, dup.duplicateSessionId], [true, false, 'abc-1']);
    const maybe = readDecision({ liveness_checks: [{ warnings: [{ risk: 'POSSIBLE_DUPLICATED_FACE' }] }] });
    assert.deepEqual([maybe.faceDuplicate, maybe.facePossibleDuplicate], [false, true]);
    // Didit names every linked-records kind, empty ones too: an empty same_face is no match (live answer, 11 Dec 2026).
    const none = readDecision({ status: 'Approved', linked_records: { same_face: { count: 0, best_match: null }, earlier_verifications: null, networks: null } });
    assert.deepEqual([none.duplicateFace, none.faceDuplicate, none.facePossibleDuplicate, none.duplicateSessionId], [false, false, false, null]);
    const same = readDecision({ linked_records: { same_face: { count: 1, best_match: { session_id: 'old-9' } }, earlier_verifications: null, networks: null } });
    assert.deepEqual([same.faceDuplicate, same.duplicateSessionId], [true, 'old-9']);
    assert.equal(readGender({ age_estimation: { user_image: { entities: [{ gender: 'female' }] } } }), 'female');
    assert.equal(readGender({ age_estimation: { user_image: { entities: [{ gender: 'Male' }] } } }), 'male');
    for (const x of [null, {}, { age_estimation: { user_image: { entities: [] } } }, { age_estimation: { user_image: { entities: [{ gender: 'x' }] } } }]) assert.equal(readGender(x), 'none');
    assert.equal(readDecision({ warnings: [{ risk: 'POSSIBLE_MATCH_FOUND' }] }).duplicateFace, true);
    assert.equal(readDecision({ linked_records: { same_face: [{ session_id: 'x' }] } }).duplicateFace, true);
    assert.deepEqual(idReasons({ adult: true, sex: 'M', name: 'X Y' }, 'Kadın', false), ['sex_mismatch']);
    assert.deepEqual(idReasons({ adult: false, sex: null, name: null }, 'Kadın', true), ['under_18', 'no_name', 'no_sex', 'duplicate_document']);
    // An agency owner who never said a gender: the document's sex isn't compared.
    assert.deepEqual(idReasons({ adult: true, sex: 'M', name: 'X Y' }, null, false), []);
  });

  test('hesap sahibinin adı kimlikteki adla', () => {
    assert.deepEqual(nameWords('ŞEYMA  Nur-Öztürk'), ['seyma', 'nur', 'ozturk']);
    assert.deepEqual(nameWords('IRMAK İNCE'), ['irmak', 'ince']);
    assert.equal(holderMatches('Şeyma Öztürk', 'SEYMA NUR OZTURK'), true);
    assert.equal(holderMatches('seyma nur ozturk', 'ŞEYMA NUR ÖZTÜRK'), true);
    assert.equal(holderMatches('Ahmet Öztürk', 'ŞEYMA NUR ÖZTÜRK'), false);
    assert.equal(holderMatches('Şeyma', 'ŞEYMA NUR ÖZTÜRK'), false);
    assert.equal(holderMatches('Şeyma Öztürk', null), null);
  });

  test('webhook imzası: ham gövde ya da sıralı JSON, 5 dakika, sabit süreli karşılaştırma', () => {
    const now = Date.now();
    const at = String(Math.floor(now / 1000));
    const raw = '{"b":1,"a":"ğ"}';
    const mac = (s, k = SECRET) => crypto.createHmac('sha256', k).update(s).digest('hex');
    assert.equal(signatureOk(raw, { 'x-timestamp': at, 'x-signature': mac(raw) }, SECRET, now), true);
    assert.equal(signatureOk(raw, { 'x-timestamp': at, 'x-signature-v2': mac('{"a":"ğ","b":1}') }, SECRET, now), true);
    assert.equal(signatureOk(raw, { 'x-timestamp': at, 'x-signature': mac(raw, 'other') }, SECRET, now), false);
    assert.equal(signatureOk(raw, { 'x-timestamp': String(Math.floor(now / 1000) - 400), 'x-signature': mac(raw) }, SECRET, now), false);
    assert.equal(signatureOk(raw, { 'x-timestamp': at }, SECRET, now), false);
    assert.equal(signatureOk(raw, { 'x-timestamp': at, 'x-signature': mac(raw) }, '', now), false);
  });
});

describe('Kimlik doğrulaması', () => {
  test('kim açabilir; rızanın sürümü; sağlayıcıya giden oturum', async () => {
    const man = await person('Doğrulama Erkek', 'Erkek');
    await refused(start(man, 'id'), 403, 'men_no_cashout', 'erkek');
    const none = await person('Doğrulama Cinsiyetsiz', null);
    await refused(start(none, 'id'), 403, 'gender_needed', 'cinsiyet yok');
    const w = await person('Doğrulama Kadın');
    const changed = await refused(start(w, 'id', 'id-eski'), 409, 'consent_changed', 'eski metin');
    assert.equal(changed.consent.id.version, CONSENT.id.version);
    await refused(call('POST', '/api/verify/start', { kind: 'yuz', consent: 'x' }, w.session), 400, null, 'tür');

    const view = await ok(call('GET', '/api/verify', null, w.session), 'durum');
    assert.deepEqual([view.on, view.id, view.face, view.verified, view.idVerified, view.payoutNeedsId], [{ id: true, face: true }, null, null, false, false, false]);
    assert.equal(view.consent.id.lines.length > 3, true);

    const before = didit.created.length;
    const j = await ok(start(w, 'id'), 'başlat');
    assert.match(j.url, /^https:\/\/verify\.didit\.me\/session\//);
    assert.equal(j.check.status, 'pending');
    const sent = didit.created.at(-1);
    assert.equal(didit.created.length, before + 1);
    assert.equal(sent.body.workflow_id, KYC);
    assert.equal(sent.body.language, 'tr');
    assert.equal(sent.body.callback, 'similarclub://kimlik-dogrulama');
    assert.equal(sent.body.portrait_image, undefined);
    // The provider gets a stable mark, never our id for the person.
    assert.match(sent.body.vendor_data, /^u-[0-9a-f]{32}$/);
    assert.ok(!sent.body.vendor_data.includes(w.user.id));
    assert.match(sent.idem, /^similar-check-\d+$/);
    assert.ok(didit.keys.every((k) => k === 'didit-test-key'));
    // A second tap: the same page, no new session.
    const again = await ok(start(w, 'id'), 'tekrar');
    assert.equal(again.url, j.url);
    assert.equal(didit.created.length, before + 1);
    const row = (await q('SELECT consent_version, consent_ip, status FROM identity_checks WHERE user_id = $1', [w.user.id])).rows;
    assert.equal(row.length, 1);
    assert.equal(row[0].consent_version, CONSENT.id.version);
    assert.ok(row[0].consent_ip);
  });

  test('imzalı webhook: karar sağlayıcıdan okunur; imzasız ya da eski olan reddedilir', async () => {
    const w = await person('Webhook Kadın');
    const j = await ok(start(w, 'id'), 'başlat');
    const sid = j.url.split('/').pop();
    didit.decisions.set(sid, idDecision(sid, { name: 'AYŞE YILMAZ' }));
    await refused(webhook(sid, 'Approved', { secret: 'yanlis' }), 401, null, 'yanlış imza');
    await refused(webhook(sid, 'Approved', { at: Math.floor(Date.now() / 1000) - 600 }), 401, null, 'eski');
    assert.equal((await q('SELECT status FROM identity_checks WHERE session_id = $1', [sid])).rows[0].status, 'pending');
    // A webhook for a session we never opened is answered and ignored.
    await ok(webhook(crypto.randomUUID(), 'Approved'), 'başkasının');
    await ok(webhook(sid, 'Approved', { v2: true }), 'imzalı (v2)');
    const r = (await q('SELECT * FROM identity_checks WHERE session_id = $1', [sid])).rows[0];
    assert.deepEqual([r.status, r.doc_name, r.doc_sex, r.doc_adult, r.doc_country, r.reasons], ['approved', 'AYŞE YILMAZ', 'F', true, 'TUR', []]);
    assert.match(r.doc_hash, /^[0-9a-f]{64}$/);
    assert.ok(r.decided_at);
    assert.equal(r.session_url, null);
    const view = await ok(call('GET', '/api/verify', null, w.session), 'durum');
    assert.deepEqual([view.idVerified, view.id.status], [true, 'approved']);
    await refused(start(w, 'id'), 409, 'already', 'zaten');
  });

  test('uygulama tarayıcıdan dönünce sağlayıcıya sorar', async () => {
    const w = await person('Dönen Kadın');
    const j = await ok(start(w, 'id'), 'başlat');
    const sid = j.url.split('/').pop();
    let r = await ok(call('POST', '/api/verify/refresh', { kind: 'id' }, w.session), 'yarım');
    assert.equal(r.check.status, 'pending');
    didit.decisions.set(sid, idDecision(sid, { status: 'Declined' }));
    r = await ok(call('POST', '/api/verify/refresh', { kind: 'id' }, w.session), 'red');
    assert.deepEqual([r.check.status, r.idVerified], ['declined', false]);
  });

  test('incelemeye düşenler: cinsiyet, yaş, aynı kimlik iki hesapta', async () => {
    const first = await verifiedWoman('İlk Sahip', { number: 'TR-AYNI-1' });
    assert.equal((await q('SELECT status FROM identity_checks WHERE session_id = $1', [first.sid])).rows[0].status, 'approved');
    const second = await verifiedWoman('İkinci Sahip', { number: 'TR-AYNI-1' });
    const dup = (await q('SELECT status, reasons FROM identity_checks WHERE session_id = $1', [second.sid])).rows[0];
    assert.deepEqual([dup.status, dup.reasons], ['review', ['duplicate_document']]);
    const male = await verifiedWoman('Erkek Kimlikli', { gender: 'M' });
    assert.deepEqual((await q('SELECT status, reasons FROM identity_checks WHERE session_id = $1', [male.sid])).rows[0].reasons, ['sex_mismatch']);
    const young = await verifiedWoman('Küçük Kimlikli', { dob: '2012-05-05' });
    const y = (await q('SELECT status, reasons, doc_adult FROM identity_checks WHERE session_id = $1', [young.sid])).rows[0];
    assert.deepEqual([y.status, y.reasons, y.doc_adult], ['review', ['under_18'], false]);
    // An 18+ app: staff hear of it (the uptime check e-mails on any warning).
    const alerts = await ok(call('GET', '/api/admin/alerts', null, (await staff()).session), 'alarmlar');
    const minor = (alerts.alerts ?? alerts.warnings ?? []).find((x) => x.code === 'verify_minor');
    assert.ok(minor, JSON.stringify(alerts).slice(0, 300));
    assert.ok(minor.details.some((d) => d.user === young.s.user.id));
    // The person sees why it waits, never that another account has the same document.
    const mine = await ok(call('GET', '/api/verify', null, second.s.session), 'durum');
    assert.deepEqual([mine.id.status, mine.id.reasons, mine.idVerified], ['review', [], false]);
    // The provider's own review.
    const w = await person('Sağlayıcı İncelemesi');
    const j = await ok(start(w, 'id'), 'başlat');
    const sid = j.url.split('/').pop();
    didit.decisions.set(sid, idDecision(sid, { status: 'In Review' }));
    await ok(webhook(sid, 'In Review'), 'webhook');
    assert.deepEqual((await q('SELECT status, reasons FROM identity_checks WHERE session_id = $1', [sid])).rows[0].reasons, ['provider_review']);
  });

  test('yönetim: karar, sıfırlama, yüz taramasız elle doğrulama; denetim kaydı', async () => {
    const a = await staff();
    const male = await verifiedWoman('Kararı Yönetimde', { gender: 'M' });
    const row = (await q('SELECT id FROM identity_checks WHERE session_id = $1', [male.sid])).rows[0];
    await refused(call('GET', '/api/admin/verify?status=review', null, male.s.session), 403, null, 'yönetici değil');
    const list = await ok(call('GET', '/api/admin/verify?status=review&kind=id', null, a.session), 'liste');
    const seen = list.checks.find((x) => x.id === Number(row.id));
    assert.deepEqual([seen.user.id, seen.doc.sex, seen.reasonLabels[0], seen.sessionId], [male.s.user.id, 'M', 'Kimlikteki cinsiyet hesaptakiyle uyuşmuyor', male.sid]);
    await refused(call('POST', '/api/admin/verify/decide', { id: Number(row.id), approve: 'evet' }, a.session), 400, null, 'approve');
    const d = await ok(call('POST', '/api/admin/verify/decide', { id: Number(row.id), approve: true, note: 'Kimlik elle bakıldı' }, a.session), 'onay');
    assert.equal(d.check.status, 'approved');
    // A later provider update doesn't override staff.
    didit.decisions.set(male.sid, idDecision(male.sid, { status: 'Declined' }));
    await ok(webhook(male.sid, 'Declined'), 'webhook');
    const after = (await q('SELECT status, decided_by, provider_status FROM identity_checks WHERE id = $1', [row.id])).rows[0];
    assert.deepEqual([after.status, after.decided_by, after.provider_status], ['approved', a.user.id, 'Declined']);
    const audit = (await q("SELECT detail FROM audit_events WHERE action = 'verify.decide' AND target = $1", [male.s.user.id])).rows[0].detail;
    assert.deepEqual([audit.before.status, audit.after.status, audit.note], ['review', 'approved', 'Kimlik elle bakıldı']);

    await ok(call('POST', '/api/admin/verify/reset', { user: male.s.user.id, kind: 'id', note: 'Yeniden' }, a.session), 'sıfırla');
    assert.equal((await ok(call('GET', '/api/verify', null, male.s.session), 'durum')).idVerified, false);
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action = 'verify.reset' AND target = $1", [male.s.user.id])).rowCount);

    const w = await person('Elle Doğrulanan');
    await refused(call('POST', '/api/admin/verify/manual', { user: w.user.id, docName: 'Elif Kaya', docSex: 'F', adult: true }, a.session), 400, null, 'not yok');
    await refused(call('POST', '/api/admin/verify/manual', { user: w.user.id, docName: 'Elif Kaya', docSex: 'F', adult: false, note: 'x' }, a.session), 400, null, '18 altı');
    const m = await ok(call('POST', '/api/admin/verify/manual', { user: w.user.id, docName: 'Elif Kaya', docSex: 'F', adult: true, note: 'Görüntülü görüşmede kimliğe bakıldı' }, a.session), 'elle');
    assert.deepEqual([m.check.status, m.check.provider], ['approved', 'manual']);
    assert.equal((await ok(call('GET', '/api/verify', null, w.session), 'durum')).idVerified, true);
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action = 'verify.manual' AND target = $1", [w.user.id])).rowCount);
  });
});

describe('Para çekmede yüz doğrulaması şartı', () => {
  // Owners, 11 Dec 2026: money out needs the face check (the live selfie), not the ID document.
  test('şart kapalıyken bir şey değişmez; açıkken yüzü doğrulanmamış çekemez, doğrulanan çeker; ajans sahibi de', async () => {
    const plain = await person('Şartsız Kadın');
    assert.equal((await ok(call('GET', '/api/wallet/cash-out', null, plain.session), 'kapalı')).allowed, true);
    await setLive({ verify_payout_required: 1 });
    try {
      const no = await ok(call('GET', '/api/wallet/cash-out', null, plain.session), 'şart');
      assert.deepEqual([no.allowed, no.code], [false, 'id_required']);
      assert.match(no.why, /yüz doğrulamasını yap/);
      const st = await ok(call('GET', '/api/verify', null, plain.session), 'durum');
      assert.deepEqual([st.payoutNeedsFace, st.payoutNeedsId, st.kinds], [true, false, ['face']]);
      await h.credit(plain.user.id, 20_000, { currency: 'diamond' });
      const r = await refused(
        call('POST', '/api/wallet/withdraw', { diamonds: 10_000, method: 'iban', details: { holder: 'Ayşe Yılmaz', account: 'TR330006100519786457841326' }, ref: `wd-${rnd(10)}` }, plain.session),
        403,
        'id_required',
        'doğrulamasız çekim',
      );
      assert.match(r.error, /yüz doğrulamasını yap/);
      assert.equal(Number((await q('SELECT diamonds FROM users WHERE id = $1', [plain.user.id])).rows[0].diamonds), 20_000);
      // An approved ID check alone is not it any more.
      const { s } = await verifiedWoman('Kimlikli Kadın', { name: 'ŞEYMA NUR ÖZTÜRK' });
      await q('UPDATE users SET woman_verified_at = NULL WHERE id = $1', [s.user.id]);
      assert.equal((await ok(call('GET', '/api/wallet/cash-out', null, s.session), 'yalnız kimlik')).code, 'id_required');
      // Her face check approved: she takes money out.
      await withPhoto(plain);
      const fc = await ok(start(plain, 'face'), 'yüz başlat');
      const fsid = fc.url.split('/').pop();
      didit.decisions.set(fsid, { session_id: fsid, status: 'Approved', liveness_checks: [{ status: 'Approved' }], face_matches: [{ status: 'Approved', score: 90 }] });
      await ok(webhook(fsid, 'Approved'), 'yüz onay');
      assert.equal((await ok(call('GET', '/api/wallet/cash-out', null, plain.session), 'yüzü doğrulanmış')).allowed, true);
      const a = await ok(call('POST', '/api/wallet/withdraw', { diamonds: 10_000, method: 'iban', details: { holder: 'Ayşe Yılmaz', account: 'TR330006100519786457841326' }, ref: `wd-${rnd(10)}` }, plain.session), 'çekim');
      await ok(call('POST', '/api/wallet/withdrawals/cancel', { id: a.withdrawal.id }, plain.session), 'iptal');
      // A woman's verification counts as the face check.
      const wv = await person('Kadın Doğrulanmış');
      await q('UPDATE users SET woman_verified_at = now() WHERE id = $1', [wv.user.id]);
      assert.equal((await ok(call('GET', '/api/wallet/cash-out', null, wv.session), 'kadın doğrulaması')).allowed, true);

      // An agency's payout: its owner's face check (a man's account owns this one: the cash-out rule lets agency owners).
      const owner = await person('Ajans Sahibi Doğrulama', 'Erkek');
      const [ag] = (await q("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, 'Doğrulama Ajansı', 1, 'approved', $2) RETURNING id", [`D${rnd(3).toUpperCase()}`, owner.user.id])).rows;
      const pay = () => call('POST', '/api/agency/payouts/request', { id: ag.id, currency: 'USD', ref: `ap-${rnd(10)}` }, owner.session);
      const p1 = await refused(pay(), 403, 'id_required', 'sahibi doğrulanmamış');
      assert.match(p1.error, /ajans sahibi yüz doğrulamasını/);
      await withPhoto(owner);
      const oc = await ok(start(owner, 'face'), 'sahip başlatır');
      const osid = oc.url.split('/').pop();
      didit.decisions.set(osid, { session_id: osid, status: 'Approved', liveness_checks: [{ status: 'Approved' }], face_matches: [{ status: 'Approved', score: 90 }] });
      await ok(webhook(osid, 'Approved'), 'sahip onay');
      assert.equal((await q('SELECT status FROM identity_checks WHERE session_id = $1', [osid])).rows[0].status, 'approved');
      // Past the face check now: what stops it is the agency's own rule (nothing to pay yet).
      const [code, j] = await pay();
      assert.notEqual(j.code, 'id_required', `${code} ${j.error}`);
    } finally {
      await setLive({ verify_payout_required: 0 });
    }
  });
});

describe('Yüz doğrulaması ve mavi rozet', () => {
  test('profil fotoğrafı referans; onayda rozet, fotoğraf değişince düşer; rıza geri alınınca silinir', async () => {
    const s = await person('Rozetli Kişi', 'Erkek');
    await refused(start(s, 'face'), 409, 'no_photo', 'fotoğraf yok');
    await withPhoto(s, Buffer.from('GIF89a not a photo'));
    await refused(start(s, 'face'), 409, 'photo_type', 'tür');
    const photo = await withPhoto(s);
    const j = await ok(start(s, 'face'), 'başlat');
    const sent = didit.created.at(-1).body;
    assert.equal(sent.workflow_id, FACE);
    assert.equal(Buffer.from(sent.portrait_image, 'base64').equals(JPEG), true);
    const sid = j.url.split('/').pop();
    didit.decisions.set(sid, { session_id: sid, status: 'Approved', liveness_checks: [{ status: 'Approved' }], face_matches: [{ status: 'Approved', score: 88 }] });
    await ok(webhook(sid, 'Approved'), 'webhook');
    const me = await ok(call('GET', '/api/me', null, s.session), 'ben');
    assert.equal(me.user.verified, true);
    const other = await signUp('Bakan');
    assert.equal((await ok(call('GET', `/api/user?id=${s.user.id}`, null, other.session), 'profil')).user.verified, true);
    assert.equal((await q('SELECT verified_avatar FROM users WHERE id = $1', [s.user.id])).rows[0].verified_avatar, photo);
    assert.equal((await ok(call('GET', '/api/verify', null, s.session), 'durum')).verified, true);
    await refused(start(s, 'face'), 409, 'already', 'zaten');

    // A new photo: the badge drops by itself.
    await withPhoto(s);
    assert.equal((await ok(call('GET', '/api/me', null, s.session), 'ben')).user.verified, false);

    // Consent withdrawn: the rows go, the provider's copy is deleted at once.
    await ok(call('POST', '/api/verify/withdraw', { kind: 'face' }, s.session), 'geri al');
    assert.equal((await q("SELECT count(*)::int AS n FROM identity_checks WHERE user_id = $1 AND kind = 'face'", [s.user.id])).rows[0].n, 0);
    assert.ok(didit.deleted.includes(sid));
    assert.equal((await q('SELECT verified_avatar FROM users WHERE id = $1', [s.user.id])).rows[0].verified_avatar, null);
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action = 'verify.withdraw' AND actor = $1", [s.user.id])).rowCount);
  });

  test('rıza geri alınırken sağlayıcıya ulaşılamazsa: kişinin hiçbir bilgisi kalmaz, silme sonra tekrar denenir', async () => {
    const { s, sid } = await verifiedWoman('Geri Alan Kadın', { name: 'DERYA AK' });
    didit.down = true;
    try {
      const r = await ok(call('POST', '/api/verify/withdraw', { kind: 'id' }, s.session), 'geri al');
      assert.equal(r.idVerified, false);
      const left = (await q('SELECT status, reasons, doc_name, doc_hash, doc_sex, provider_deleted_at FROM identity_checks WHERE session_id = $1', [sid])).rows[0];
      assert.deepEqual([left.status, left.reasons, left.doc_name, left.doc_hash, left.doc_sex, left.provider_deleted_at], ['expired', ['withdrawn'], null, null, null, null]);
      const view = await ok(call('GET', '/api/verify', null, s.session), 'durum');
      assert.deepEqual([view.id, view.idVerified], [null, false]);
      // A late webhook for it brings nothing of hers back.
      didit.down = false;
      await ok(webhook(sid, 'Approved'), 'geç webhook');
      const still = (await q('SELECT status, doc_name FROM identity_checks WHERE session_id = $1', [sid])).rows[0];
      if (still) assert.deepEqual([still.status, still.doc_name], ['expired', null]);
    } finally {
      didit.down = false;
    }
    await wait(async () => (await q('SELECT count(*)::int AS n FROM identity_checks WHERE session_id = $1', [sid])).rows[0].n === 0, 'sonradan silinir');
    assert.ok(didit.deleted.includes(sid));
  });

  test('yönetim rozeti sıfırlar', async () => {
    const s = await person('Sıfırlanan Rozet', 'Erkek');
    await withPhoto(s);
    const j = await ok(start(s, 'face'), 'başlat');
    const sid = j.url.split('/').pop();
    didit.decisions.set(sid, { session_id: sid, status: 'Approved' });
    await ok(call('POST', '/api/verify/refresh', { kind: 'face' }, s.session), 'dönüş');
    assert.equal((await ok(call('GET', '/api/me', null, s.session), 'ben')).user.verified, true);
    await ok(call('POST', '/api/admin/verify/reset', { user: s.user.id, kind: 'face', note: 'Çalıntı fotoğraf şikâyeti' }, (await staff()).session), 'sıfırla');
    assert.equal((await ok(call('GET', '/api/me', null, s.session), 'ben')).user.verified, false);
  });
});

describe('Kadın yüz doğrulaması', () => {
  const DAY = 86_400_000;
  /** woman_verify_from written by hand (the 30-day rule is the panel's); waits until the API has read it. */
  async function setDay(day) {
    const a = await staff();
    await q("INSERT INTO live_settings (batch, key, value, reason, set_by) VALUES (gen_random_uuid(), 'woman_verify_from', $1, 'Test', $2)", [JSON.stringify(day ?? ''), a.user.id]);
    await wait(async () => (await ok(call('GET', '/api/verify', null, a.session), 'durum')).womanVerifyFrom === (day || null), 'gün okundu');
  }
  const userRow = async (s) => (await q('SELECT woman_verified_at, woman_check_open, woman_staff_only, verified_avatar FROM users WHERE id = $1', [s.user.id])).rows[0];
  const checkRow = async (sid) => (await q('SELECT status, reasons, gender_estimate, dup_user_id FROM identity_checks WHERE session_id = $1', [sid])).rows[0];
  /** A face check opened and decided by Didit as `decision` (status Approved unless said). */
  async function faceCheck(s, decision = {}) {
    await withPhoto(s);
    const j = await ok(start(s, 'face'), 'başlat');
    const sid = j.url.split('/').pop();
    didit.decisions.set(sid, { session_id: sid, status: 'Approved', liveness_checks: [{ status: 'Approved' }], face_matches: [{ status: 'Approved', score: 90 }], ...decision });
    await ok(webhook(sid, decision.status ?? 'Approved'), 'webhook');
    return sid;
  }

  test('rıza metni yeni sürümde: kadın hesaplar için cinsiyet tahmini ve aynı yüz araması yazar', async () => {
    assert.equal(CONSENT.face.version, 'face-2026-12-01');
    assert.match(CONSENT.face.lines.join(' '), /cinsiyet/);
    assert.match(CONSENT.face.lines.join(' '), /başka bir hesapta/);
    await refused(start(await person('Eski Metin'), 'face', 'face-2026-11-26'), 409, 'consent_changed', 'eski metin');
  });

  test('yapay zekâ kadın der: onay, kadın doğrulaması ve rozet; fotoğraf gönderilir, istek saklanmaz', async () => {
    didit.gender = 'female';
    const n = didit.estimates.length;
    const s = await person('Kadın Onaylı');
    const sid = await faceCheck(s);
    assert.deepEqual(await checkRow(sid), { status: 'approved', reasons: [], gender_estimate: 'female', dup_user_id: null });
    const u = await userRow(s);
    assert.ok(u.woman_verified_at);
    assert.equal(u.woman_check_open, false);
    assert.ok(u.verified_avatar);
    assert.equal(didit.estimates.length, n + 1);
    const sent = didit.estimates.at(-1);
    assert.match(sent.type, /^multipart\/form-data/);
    assert.ok(sent.raw.includes(JPEG.subarray(0, 64)), 'profil fotoğrafı gider');
    assert.match(sent.raw.toString('latin1'), /name="save_api_request"\r\n\r\nfalse/);
    const v = await ok(call('GET', '/api/verify', null, s.session), 'durum');
    assert.equal(v.womanVerified, true);
    // A second webhook doesn't ask again.
    await ok(webhook(sid, 'Approved'), 'tekrar');
    assert.equal(didit.estimates.length, n + 1);

    // photo change keeps woman: the badge goes, the woman check stays.
    await withPhoto(s);
    const after = await userRow(s);
    assert.ok(after.woman_verified_at);
    assert.equal((await ok(call('GET', '/api/me', null, s.session), 'ben')).user.verified, false);

    // withdraw clears woman.
    await ok(call('POST', '/api/verify/withdraw', { kind: 'face' }, s.session), 'geri al');
    assert.equal((await userRow(s)).woman_verified_at, null);
  });

  test('yapay zekâ erkek der ya da yüz bulamaz ya da ulaşılamaz: incelemeye düşer, kadın sayılmaz ama süresi işlemez', async () => {
    for (const [gender, estimate] of [['male', 'male'], ['none', 'none'], ['down', 'none']]) {
      didit.gender = gender;
      const s = await person(`Belirsiz ${gender}`);
      const sid = await faceCheck(s);
      assert.deepEqual(await checkRow(sid), { status: 'review', reasons: ['gender_unsure'], gender_estimate: estimate, dup_user_id: null }, gender);
      const u = await userRow(s);
      // Only a review the AI didn't call male keeps her counted as a woman while staff look.
      assert.deepEqual([u.woman_verified_at, u.woman_check_open, u.verified_avatar], [null, estimate !== 'male', null], gender);
      // The person sees only that the team looks at it.
      const v = await ok(call('GET', '/api/verify', null, s.session), 'durum');
      assert.deepEqual([v.face.status, v.face.reasons], ['review', ['gender_unsure']]);
    }
    didit.gender = 'female';
  });

  test('aynı yüz başka hesapta: reddedilir, öbür hesap kaydedilir; belki aynı: incelemeye', async () => {
    didit.gender = 'female';
    const first = await person('İlk Hesap');
    const firstSid = await faceCheck(first);
    const second = await person('İkinci Hesap');
    const sid = await faceCheck(second, { liveness_checks: [{ status: 'Approved', warnings: [{ risk: 'DUPLICATED_FACE', additional_data: { duplicated_session_id: firstSid } }] }] });
    assert.deepEqual(await checkRow(sid), { status: 'declined', reasons: ['duplicate_face'], gender_estimate: null, dup_user_id: first.user.id });
    assert.equal((await userRow(second)).woman_verified_at, null);
    // The person isn't told about the other account.
    assert.deepEqual((await ok(call('GET', '/api/verify', null, second.session), 'durum')).face.reasons, []);
    const third = await person('Belki Aynı');
    const sid3 = await faceCheck(third, { liveness_checks: [{ status: 'Approved', warnings: [{ risk: 'POSSIBLE_DUPLICATED_FACE' }] }] });
    assert.deepEqual((await checkRow(sid3)).reasons, ['possible_duplicate_face']);
    assert.equal((await checkRow(sid3)).status, 'review');
    // Approved by a person in Didit's console: their decision stands over "possibly the same face" (11 Dec 2026).
    const fourth = await person('Konsolda Onaylı');
    const sid4 = await faceCheck(fourth, { liveness_checks: [{ status: 'Approved', warnings: [{ risk: 'POSSIBLE_DUPLICATED_FACE' }] }], decision_trace: { decided_by: 'manual' } });
    assert.deepEqual([(await checkRow(sid4)).status, (await checkRow(sid4)).reasons], ['approved', []]);
    // The pictures Didit took, for staff (owners, 11 Dec 2026): fetched inline, each address once, a non-image left out.
    const pic = (n) => `http://127.0.0.1:${DIDIT_PORT}/pic/${n}`;
    didit.decisions.set(sid4, { ...didit.decisions.get(sid4), liveness_checks: [{ status: 'Approved', reference_image: pic('a.jpg') }], face_matches: [{ status: 'Approved', source_image: pic('a.jpg'), target_image: pic('b.jpg') }], id_verifications: [{ front_image: pic('c.txt') }] });
    const row4 = (await q('SELECT id FROM identity_checks WHERE session_id = $1', [sid4])).rows[0];
    const owner = await staff();
    const ph = await ok(call('GET', `/api/admin/verify/photos?id=${row4.id}`, null, owner.session), 'fotoğraflar');
    assert.deepEqual(ph.photos.map((x) => x.label), ['Canlılık fotoğrafı', 'Çekilen yüz']);
    assert.match(ph.photos[0].src, /^data:image\/jpeg;base64,/);
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'verify.photos_view'")).rows[0].n, 1);
    await refused(call('GET', `/api/admin/verify/photos?id=${row4.id}`, null, fourth.session), 403, null, 'üye göremez');
    // Didit's empty linked records (every kind named, none matched) are no duplicate.
    const fifth = await person('Boş Bağlantı');
    const sid5 = await faceCheck(fifth, { linked_records: { same_face: { count: 0, best_match: null }, earlier_verifications: null, networks: null } });
    assert.deepEqual([(await checkRow(sid5)).status, (await checkRow(sid5)).reasons], ['approved', []]);
  });

  test('kendi önceki oturumu aynı yüz sayılmaz; tanınmayan oturum incelemeye düşer', async () => {
    didit.gender = 'female';
    const s = await person('Yeniden Doğrulayan');
    const firstSid = await faceCheck(s);
    // A new photo, a new check: Didit names her own earlier session.
    const sid = await faceCheck(s, { liveness_checks: [{ status: 'Approved', warnings: [{ risk: 'DUPLICATED_FACE', additional_data: { duplicated_session_id: firstSid } }] }] });
    assert.deepEqual([(await checkRow(sid)).status, (await checkRow(sid)).reasons], ['approved', []]);
    const t = await person('Bilinmeyen Eş');
    const sid2 = await faceCheck(t, { liveness_checks: [{ status: 'Approved', warnings: [{ risk: 'DUPLICATED_FACE', additional_data: { duplicated_session_id: 'baska-uygulama' } }] }] });
    assert.deepEqual([(await checkRow(sid2)).status, (await checkRow(sid2)).reasons], ['review', ['possible_duplicate_face']]);
  });

  test('ekibin reddettiği hesap: yapay zekâ kadın dese de incelemeye düşer', async () => {
    didit.gender = 'female';
    const s = await person('Ekip Kararı');
    await q('UPDATE users SET woman_staff_only = true WHERE id = $1', [s.user.id]);
    const sid = await faceCheck(s);
    assert.deepEqual([(await checkRow(sid)).status, (await checkRow(sid)).reasons], ['review', ['staff_only']]);
    assert.equal((await userRow(s)).woman_verified_at, null);
    // Waiting for staff doesn't make her count as a woman meanwhile: the team refused this account before.
    assert.equal((await userRow(s)).woman_check_open, false);
  });

  test('erkek hesap: cinsiyet tahmini istenmez, rozet olur, kadın doğrulaması olmaz', async () => {
    const n = didit.estimates.length;
    const s = await person('Erkek Rozet', 'Erkek');
    const sid = await faceCheck(s);
    assert.deepEqual(await checkRow(sid), { status: 'approved', reasons: [], gender_estimate: null, dup_user_id: null });
    assert.equal(didit.estimates.length, n);
    assert.equal((await userRow(s)).woman_verified_at, null);
  });

  test('rozeti olan ama kadın doğrulaması olmayan kadın yeniden doğrulayabilir', async () => {
    didit.gender = 'female';
    const s = await person('Eski Rozet');
    const photo = await withPhoto(s);
    await q('UPDATE users SET verified_avatar = $2 WHERE id = $1', [s.user.id, photo]);
    assert.equal((await ok(call('GET', '/api/verify', null, s.session), 'durum')).womanNeeded, true);
    const j = await ok(start(s, 'face'), 'başlat');
    assert.ok(j.url);
    assert.equal((await ok(call('GET', '/api/verify', null, (await person('Erkek Durum', 'Erkek')).session), 'durum')).womanNeeded, false);
  });

  test('ekip kararı: kadın olarak onay; ret; reddet ve cinsiyeti Erkek yap; denetim kaydı', async () => {
    const a = await staff();
    const decide = (body) => call('POST', '/api/admin/verify/decide', body, a.session);
    const idOf = async (sid) => Number((await q('SELECT id FROM identity_checks WHERE session_id = $1', [sid])).rows[0].id);
    const list = async (s) => (await ok(call('GET', `/api/admin/verify?user=${s.user.id}`, null, a.session), 'liste')).checks[0];

    didit.gender = 'male';
    const yes = await person('Ekip Onaylar');
    const sid = await faceCheck(yes);
    const row = await list(yes);
    assert.deepEqual([row.genderEstimate, row.womanVerified, row.staffOnly, row.duplicateOf], ['male', false, false, null]);
    // The photo it was checked against and the one the person has now: the same until they change it.
    assert.deepEqual([row.photoChanged, row.currentAvatarUrl === row.avatarUrl, !!row.avatarUrl], [false, true, true]);
    await ok(decide({ id: await idOf(sid), approve: true, note: 'Fotoğraflar kadın' }), 'onay');
    const u = await userRow(yes);
    assert.ok(u.woman_verified_at);
    assert.deepEqual([u.woman_check_open, u.woman_staff_only, !!u.verified_avatar], [false, false, true]);
    assert.equal((await list(yes)).womanVerified, true);
    const changed = await withPhoto(yes);
    assert.deepEqual([(await list(yes)).photoChanged, (await list(yes)).currentAvatarUrl], [true, changed]);

    const no = await person('Ekip Reddeder');
    const sid2 = await faceCheck(no);
    await ok(decide({ id: await idOf(sid2), approve: false, note: 'Emin değiliz' }), 'ret');
    assert.deepEqual([(await userRow(no)).woman_staff_only, (await userRow(no)).woman_check_open], [true, false]);
    assert.equal((await q('SELECT gender FROM users WHERE id = $1', [no.user.id])).rows[0].gender, 'Kadın');
    assert.equal((await list(no)).staffOnly, true);

    const man = await person('Aslında Erkek');
    const sid3 = await faceCheck(man);
    await refused(decide({ id: await idOf(sid3), approve: true, setGender: 'Erkek' }), 400, null, 'onayla birlikte olmaz');
    await refused(decide({ id: await idOf(sid3), approve: false, setGender: 'Kadın' }), 400, null, 'yalnız Erkek');
    await ok(decide({ id: await idOf(sid3), approve: false, setGender: 'Erkek', note: 'Selfie erkek' }), 'erkek yap');
    assert.equal((await q('SELECT gender FROM users WHERE id = $1', [man.user.id])).rows[0].gender, 'Erkek');
    assert.equal((await userRow(man)).woman_staff_only, true);
    const audit = (await q("SELECT detail FROM audit_events WHERE action = 'verify.decide' AND target = $1 ORDER BY id DESC LIMIT 1", [man.user.id])).rows[0].detail;
    assert.deepEqual([audit.before.gender, audit.after.gender], ['Kadın', 'Erkek']);
    // Once a man, his profile says so to others.
    const other = await signUp('Bakan Kişi');
    assert.equal((await ok(call('GET', `/api/user?id=${man.user.id}`, null, other.session), 'profil')).user.gender, 'Erkek');

    // An ID check can't change the gender.
    const { s: idw, sid: idSid } = await verifiedWoman('Kimlikli Ret', { name: 'SEDA KAYA' });
    await refused(decide({ id: await idOf(idSid), approve: false, setGender: 'Erkek' }), 400, null, 'kimlikte olmaz');
    assert.ok(idw);
    didit.gender = 'female';
  });

  test('yönetimin elle kimlik doğrulaması (belgede K) kadın doğrulaması sayılır', async () => {
    const a = await staff();
    const s = await person('Elle Doğrulanan');
    await ok(call('POST', '/api/admin/verify/manual', { user: s.user.id, docName: 'AYLA DEMİR', docSex: 'F', adult: true, note: 'Ofiste kimliğine bakıldı' }, a.session), 'elle');
    assert.ok((await userRow(s)).woman_verified_at);
  });

  test('aynı yüzün sahibi silinmişse yönetim "silinmiş hesap" görür', async () => {
    const a = await staff();
    didit.gender = 'female';
    const first = await person('Silinecek İlk');
    const firstSid = await faceCheck(first);
    const second = await person('Sonraki Hesap');
    await faceCheck(second, { liveness_checks: [{ status: 'Approved', warnings: [{ risk: 'DUPLICATED_FACE', additional_data: { duplicated_session_id: firstSid } }] }] });
    const row = async () => (await ok(call('GET', `/api/admin/verify?user=${second.user.id}`, null, a.session), 'liste')).checks[0];
    const publicNo = (await q('SELECT public_no FROM users WHERE id = $1', [first.user.id])).rows[0].public_no;
    assert.equal((await row()).duplicateOf, String(publicNo));
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [first.user.id]);
    assert.equal((await row()).duplicateOf, 'silinmiş hesap');
  });

  test('gün ayarlıyken kadınların doğrulaması aylık bütçeye takılmaz; diğerleri takılır; harcanana tahmin eklenir', async () => {
    await setDay(istanbulDay(Date.now() + 40 * DAY));
    await setLive({ verify_monthly_usd: 1 });
    try {
      await withPhoto(await person('Bütçe Erkek', 'Erkek'));
      const man = await person('Bütçe Erkek 2', 'Erkek');
      await withPhoto(man);
      await refused(start(man, 'face'), 503, 'budget', 'erkek bütçe');
      const woman = await person('Bütçe Kadın');
      await withPhoto(woman);
      await ok(start(woman, 'face'), 'kadın bütçeye takılmaz');
    } finally {
      await setLive({ verify_monthly_usd: 100 });
      await setDay('');
    }
  });
});

describe('Sınırlar ve hatalar', () => {
  test('günlük deneme, bütçe, sağlayıcıya ulaşılamaması, aynı anda iki dokunuş', async () => {
    const w = await person('Sınır Kadın');
    // Ten sessions a day (three until 25 Dec 2026, owners): each stale one (older than an hour) is closed and its provider copy deleted.
    for (let i = 0; i < 4; i++) {
      await ok(start(w, 'id'), `deneme ${i + 1}`);
      await q("UPDATE identity_checks SET created_at = now() - interval '2 hours' + make_interval(secs => $2) WHERE user_id = $1 AND status = 'pending'", [w.user.id, i]);
    }
    // The next six as rows: a phone opens at most five a minute.
    await q("INSERT INTO identity_checks (user_id, kind, consent_version, status, provider) SELECT $1, 'id', 'x', 'expired', 'didit' FROM generate_series(1, 6)", [w.user.id]);
    await q("UPDATE identity_checks SET created_at = now() - interval '2 hours' WHERE user_id = $1", [w.user.id]);
    await refused(start(w, 'id'), 429, 'tries', 'on birinci');
    const closed = (await q('SELECT status, provider_deleted_at FROM identity_checks WHERE user_id = $1 ORDER BY id', [w.user.id])).rows;
    assert.deepEqual(closed.slice(0, 2).map((x) => [x.status, !!x.provider_deleted_at]), [['expired', true], ['expired', true]]);

    const down = await person('Ulaşılamayan Kadın');
    didit.down = true;
    try {
      await refused(start(down, 'id'), 502, null, 'sağlayıcı yok');
    } finally {
      didit.down = false;
    }
    assert.equal((await q('SELECT count(*)::int AS n FROM identity_checks WHERE user_id = $1', [down.user.id])).rows[0].n, 0);

    const twice = await person('İki Dokunuş');
    const both = await Promise.all([start(twice, 'id'), start(twice, 'id')]);
    const urls = both.filter(([st]) => st === 200).map(([, j]) => j.url);
    assert.ok(urls.length >= 1, JSON.stringify(both));
    assert.ok(both.every(([st, j]) => st === 200 || (st === 409 && j.code === 'opening')), JSON.stringify(both));
    assert.equal((await q("SELECT count(*)::int AS n FROM identity_checks WHERE user_id = $1 AND status = 'pending'", [twice.user.id])).rows[0].n, 1);

    await setLive({ verify_monthly_usd: 0 });
    try {
      const v = await ok(call('GET', '/api/verify', null, twice.session), 'durum');
      assert.deepEqual(v.on, { id: false, face: false });
      await refused(start(await person('Bütçesiz'), 'id'), 503, 'verify_off', 'kapalı');
    } finally {
      await setLive({ verify_monthly_usd: 100 });
    }
    await setLive({ verify_monthly_usd: 1 });
    try {
      // Spent this month by the tests above is past 1 USD.
      await refused(start(await person('Bütçe Doldu'), 'id'), 503, 'budget', 'bütçe');
    } finally {
      await setLive({ verify_monthly_usd: 100 });
    }
  });
});

describe('Yarım kalan doğrulama', () => {
  test('günler sonra yeniden başlar: sağlayıcı aynı oturumu geri verse de "zaten açılıyor" denmez (22 Ara 2026)', async () => {
    const w = await person('Yarıda Kalan');
    didit.reuse = true;
    try {
      const first = await ok(start(w, 'id'), 'ilk');
      const sid = first.url.split('/').pop();
      await q("UPDATE identity_checks SET created_at = now() - interval '3 days' WHERE user_id = $1", [w.user.id]);
      await wait(async () => (await q('SELECT status FROM identity_checks WHERE user_id = $1', [w.user.id])).rows[0].status === 'expired', 'yarım kapanır');

      const again = await ok(start(w, 'id'), 'yeniden');
      assert.equal(again.url, first.url, 'sağlayıcının geri verdiği sayfa');
      const rows = (await q('SELECT status, session_id FROM identity_checks WHERE user_id = $1 ORDER BY id', [w.user.id])).rows;
      assert.deepEqual(rows.map((r) => [r.status, r.session_id]), [['expired', null], ['pending', sid]], 'oturum yeni denemenin');
      // Finished now: the answer reaches the new try, not the closed one.
      didit.decisions.set(sid, { session_id: sid, status: 'Declined' });
      await ok(webhook(sid, 'Declined'), 'webhook');
      assert.deepEqual((await q('SELECT status FROM identity_checks WHERE user_id = $1 ORDER BY id', [w.user.id])).rows.map((r) => r.status), ['expired', 'declined']);
    } finally {
      didit.reuse = false;
    }
  });

  test('karara bağlanmış bir denemenin oturumu yeni denemeye geçmez', async () => {
    const w = await person('Kararı Olan');
    didit.reuse = true;
    try {
      const sid = (await ok(start(w, 'id'), 'ilk')).url.split('/').pop();
      await q("UPDATE identity_checks SET status = 'declined', decided_at = now() WHERE session_id = $1", [sid]);
      await refused(start(w, 'id'), 409, 'opening', 'başkasının oturumu');
      assert.deepEqual((await q('SELECT status, session_id FROM identity_checks WHERE user_id = $1', [w.user.id])).rows, [{ status: 'declined', session_id: sid }]);
    } finally {
      didit.reuse = false;
    }
  });
});

describe('Veri: kopya, saklama süresi, hesap silme', () => {
  test('veri kopyasında; karardan 30 gün sonra sağlayıcıdaki kopya silinir; yarım kalan kapanır', async () => {
    const { s, sid } = await verifiedWoman('Kopyası Olan', { name: 'ELİF KAYA' });
    const copy = await ok(call('GET', '/api/me/export', null, s.session), 'kopya');
    const c = copy.identityChecks.find((x) => x.kind === 'id');
    assert.deepEqual([c.status, c.document.name, c.document.sex, c.consent.version], ['approved', 'ELİF KAYA', 'F', CONSENT.id.version]);
    assert.equal(JSON.stringify(copy.identityChecks).includes(sid), false);

    await q("UPDATE identity_checks SET decided_at = now() - interval '31 days' WHERE session_id = $1", [sid]);
    await wait(async () => (await q('SELECT provider_deleted_at FROM identity_checks WHERE session_id = $1', [sid])).rows[0].provider_deleted_at, 'sağlayıcıdan silme');
    assert.ok(didit.deleted.includes(sid));
    // The outcome stays: she is still verified.
    assert.equal((await ok(call('GET', '/api/verify', null, s.session), 'durum')).idVerified, true);

    const w = await person('Yarım Bırakan');
    await ok(start(w, 'id'), 'başlat');
    await q("UPDATE identity_checks SET created_at = now() - interval '3 days' WHERE user_id = $1", [w.user.id]);
    await wait(async () => (await q('SELECT status FROM identity_checks WHERE user_id = $1', [w.user.id])).rows[0].status === 'expired', 'yarım kapanır');
  });

  test('hesap silinince kimlik bilgisi hemen gider, sağlayıcıdaki kopya ve satırlar ardından', async () => {
    const { s, sid } = await verifiedWoman('Silinen Kadın');
    didit.down = true;
    try {
      await ok(call('DELETE', '/api/me', null, s.session), 'sil');
      const r = (await q('SELECT doc_name, doc_hash, doc_sex FROM identity_checks WHERE session_id = $1', [sid])).rows[0];
      assert.deepEqual([r.doc_name, r.doc_hash, r.doc_sex], [null, null, null]);
      // A late webhook for a deleted account writes nothing back.
      didit.down = false;
      await ok(webhook(sid, 'Approved'), 'geç webhook');
      const after = (await q('SELECT doc_name FROM identity_checks WHERE session_id = $1', [sid])).rows[0];
      if (after) assert.equal(after.doc_name, null);
    } finally {
      didit.down = false;
    }
    await wait(async () => (await q('SELECT count(*)::int AS n FROM identity_checks WHERE user_id = $1', [s.user.id])).rows[0].n === 0, 'satırlar gider');
    assert.ok(didit.deleted.includes(sid));
  });
});
