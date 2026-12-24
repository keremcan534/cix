// Taking the Apple sign-in permission back when an account is erased (apple-tokens.mjs, docs/HESAP_SILME.md) against a
// real Postgres. Apple is played by a server on 127.0.0.1: its keys, POST /auth/token and POST /auth/revoke.
import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const BUNDLE = 'com.similarclub.app';
const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const p8 = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** What our server asked Apple: { path, form }. */
let asked = [];
/** code → { sub, token }; a code works once. */
const codes = new Map();
/** Overrides for one path: () => [status, json] or 'hang up'. */
let answer = {};
/** Apple's check of our client_secret: ES256 with our key, the claims its documentation asks for. */
function secretOk(jwt) {
  const [h, p, s] = String(jwt).split('.');
  const head = JSON.parse(Buffer.from(h, 'base64url'));
  const c = JSON.parse(Buffer.from(p, 'base64url'));
  const now = Date.now() / 1000;
  return (
    crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: p8.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')) &&
    head.alg === 'ES256' && head.kid === 'SIGNKEY123' && c.iss === 'TEAM123456' && c.aud === 'https://appleid.apple.com' && c.sub === BUNDLE &&
    c.iat <= now + 5 && c.exp > now && c.exp < now + 15_777_000
  );
}
const apple = http.createServer(async (req, res) => {
  const send = (st, j) => (res.writeHead(st, { 'content-type': 'application/json' }), res.end(j === undefined ? '' : JSON.stringify(j)));
  if (req.url === '/auth/keys') return send(200, { keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] });
  let body = '';
  for await (const x of req) body += x;
  const form = Object.fromEntries(new URLSearchParams(body));
  const path = req.url.replace('/auth/', '');
  asked.push({ path, form });
  const over = answer[path]?.(form);
  if (over === 'hang up') return req.socket.destroy();
  if (over) return send(...over);
  if (form.client_id !== BUNDLE || !secretOk(form.client_secret)) return send(400, { error: 'invalid_client' });
  if (path === 'revoke') return send(200);
  const c = codes.get(form.code);
  codes.delete(form.code);
  if (!c || form.grant_type !== 'authorization_code') return send(400, { error: 'invalid_grant' });
  send(200, { access_token: 'a', token_type: 'Bearer', expires_in: 3600, refresh_token: c.token, id_token: `x.${b64({ sub: c.sub })}.y` });
});
await new Promise((r) => apple.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (apple.close(r), apple.closeAllConnections())));
const APPLE = `http://127.0.0.1:${apple.address().port}/auth`;

const h = startApi({
  APPLE_CLIENT_IDS: BUNDLE,
  APPLE_JWKS_URL: `${APPLE}/keys`,
  APPLE_AUTH_URL: APPLE,
  APPLE_SIGNIN_KEY_B64: Buffer.from(p8.privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64'),
  APPLE_SIGNIN_KEY_ID: 'SIGNKEY123',
  // No APPLE_SIGNIN_TEAM_ID: the push key's team is the same one.
  APPLE_SIGNIN_TEAM_ID: '',
  APNS_TEAM_ID: 'TEAM123456',
  APPLE_REVOKE_SWEEP_MS: '200',
  // The live default (7 days): every other test file erases at once (harness.mjs).
  ACCOUNT_DELETE_DAYS: undefined,
  ACCOUNT_ERASE_SWEEP_MS: '200',
});
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 50))) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) assert.fail(`zaman aşımı: ${what}`);
  }
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const newSub = () => `00${crypto.randomInt(1e5, 9e5)}.${crypto.randomBytes(16).toString('hex')}.${crypto.randomInt(1000, 9999)}`;
/** One sign-in as the app makes it; `code: null` is an older app, which sends none. Returns { session, id, token }. */
async function signIn(sub, { code = `c.${rnd(12)}`, codeOf = sub, body = {}, want = 200 } = {}) {
  const nonce = crypto.randomBytes(24).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: 'https://appleid.apple.com', aud: BUNDLE, sub, nonce: sha256(nonce), iat: now, exp: now + 600 })}`;
  const idToken = `${head}.${crypto.sign('RSA-SHA256', Buffer.from(head), rsa.privateKey).toString('base64url')}`;
  const token = `r.${rnd(24)}`;
  if (code) codes.set(code, { sub: codeOf, token });
  const [st, j] = await call('POST', '/api/auth/apple', { idToken, nonce, ...(code ? { authorizationCode: code } : {}), ...body });
  assert.equal(st, want, JSON.stringify(j));
  return { j, session: j.session, id: j.user?.id, token };
}
const rowOf = async (sub) => (await q('SELECT * FROM apple_tokens WHERE subject_hash = $1', [sha256(sub)]))[0] ?? null;
/** Waits until the token of the latest sign-in is kept. */
const kept = (sub, not = null) => until(async () => ((r) => r && r.token_enc !== not && r)(await rowOf(sub)), 'izin saklanmadı');
const revoked = () => asked.filter((x) => x.path === 'revoke').map((x) => x.form.token);
const askDelete = async (session) => assert.equal((await call('DELETE', '/api/me', null, session))[0], 200);
const daysOver = (id) => q("UPDATE users SET erase_at = now() - interval '1 second' WHERE id = $1", [id]);
/** A failed try's wait, over. */
const tryAgain = (sub) => q("UPDATE apple_tokens SET revoke_at = now() WHERE subject_hash = $1 AND revoke_at > now()", [sha256(sub)]);

beforeEach(() => {
  asked = [];
  answer = {};
});

describe('Hesap silinince Apple izni geri alınır', () => {
  test('kod bir kez değişilir, izin şifreli saklanır; 7 gün beklerken durur, silinince geri alınır', async () => {
    const sub = newSub();
    const a = await signIn(sub);
    const row = await kept(sub);
    assert.deepEqual([row.user_id, row.client_id, row.revoke_at], [a.id, BUNDLE, null]);
    assert.equal(JSON.stringify(row).includes(a.token), false, 'izin açık yazılmaz');
    assert.equal(JSON.stringify(row).includes(sub), false, 'Apple kimliği açık yazılmaz');
    const [ask] = asked;
    assert.deepEqual([ask.path, ask.form.grant_type, 'redirect_uri' in ask.form], ['token', 'authorization_code', false]);

    await askDelete(a.session);
    await pause(700);
    assert.deepEqual(revoked(), [], 'beklerken izin geri alınmaz');
    assert.equal((await rowOf(sub)).user_id, a.id);

    await daysOver(a.id);
    await until(async () => !(await rowOf(sub)), 'izin geri alınmadı');
    assert.deepEqual(revoked(), [a.token]);
    const r = asked.find((x) => x.path === 'revoke').form;
    assert.deepEqual([r.client_id, r.token_type_hint], [BUNDLE, 'refresh_token']);
    assert.equal(h.logs.join('\n').includes(a.token), false, 'kayda yazılmaz');
  });

  test('hesabını geri alanın izni durur; geri almadan bakanın yeni izni de silinince gider', async () => {
    const sub = newSub();
    const a = await signIn(sub);
    const first = await kept(sub);
    await askDelete(a.session);
    // The newer app: asked first, no session; the code it sent is used up, so its token is the one to keep.
    const seen = await signIn(sub, { body: { askRestore: true }, want: 403 });
    assert.equal(seen.j.code, 'delete_pending');
    const second = await kept(sub, first.token_enc);
    assert.deepEqual([second.user_id, second.revoke_at], [a.id, null]);
    // The older app: back as it was.
    const back = await signIn(sub, { code: null });
    assert.equal(back.id, a.id);
    await pause(500);
    assert.deepEqual(revoked(), []);
    await askDelete(back.session);
    await daysOver(a.id);
    await until(async () => !(await rowOf(sub)), 'izin geri alınmadı');
    assert.deepEqual(revoked(), [seen.token]);
  });

  test('yöneticinin sildiği hesabın izni hemen geri alınır', async () => {
    const sub = newSub();
    const a = await signIn(sub);
    await kept(sub);
    const boss = await h.signUp('Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [boss.user.id]);
    const [st, j] = await call('POST', '/api/admin/users/delete', { id: a.id }, boss.session);
    assert.equal(st, 200, JSON.stringify(j));
    await until(async () => !(await rowOf(sub)), 'izin geri alınmadı');
    assert.deepEqual(revoked(), [a.token]);
  });

  test("Apple'a ulaşılamazsa hesap yine silinir, izin sonra yeniden denenir", async () => {
    for (const [what, bad] of [
      ['bağlantı kopuyor', () => 'hang up'],
      ['Apple 500', () => [500, { error: 'server_error' }]],
      ['anahtarımız kabul edilmiyor', () => [400, { error: 'invalid_client' }]],
    ]) {
      asked = [];
      const sub = newSub();
      const a = await signIn(sub);
      await kept(sub);
      answer = { revoke: bad };
      await askDelete(a.session);
      await daysOver(a.id);
      const row = await until(async () => ((r) => r?.tries === 1 && r)(await rowOf(sub)), `${what}: denenmedi`);
      const u = (await q('SELECT name, deleted_at, erase_at FROM users WHERE id = $1', [a.id]))[0];
      assert.deepEqual([u.name, !!u.deleted_at, u.erase_at], ['Silinmiş hesap', true, null], `${what}: hesap silindi`);
      assert.equal(row.user_id, null, 'satır artık kimseye bağlı değil');
      assert.ok(row.revoke_at - Date.now() > 4 * 60_000, 'hemen üst üste denenmez');
      await tryAgain(sub);
      const later = await until(async () => ((r) => r?.tries === 2 && r)(await rowOf(sub)), `${what}: ikinci deneme`);
      assert.ok(later.revoke_at - Date.now() > 9 * 60_000, 'aralık açılır');
      answer = {};
      await tryAgain(sub);
      await until(async () => !(await rowOf(sub)), `${what}: sonunda geri alınmadı`);
      assert.deepEqual(new Set(revoked()), new Set([a.token]));
    }
  });

  test("Apple izni zaten geçersiz sayarsa bir daha sorulmaz", async () => {
    const sub = newSub();
    const a = await signIn(sub);
    await kept(sub);
    answer = { revoke: () => [400, { error: 'invalid_grant' }] };
    await askDelete(a.session);
    await daysOver(a.id);
    await until(async () => asked.some((x) => x.path === 'revoke') && !(await rowOf(sub)), 'satır kalktı');
    await pause(500);
    assert.equal(revoked().length, 1);
  });

  test('iptal beklerken aynı Apple hesabı yeniden gelirse izin yeni hesabındır, geri alınmaz', async () => {
    const sub = newSub();
    const a = await signIn(sub);
    await kept(sub);
    answer = { revoke: () => 'hang up' };
    await askDelete(a.session);
    await daysOver(a.id);
    await until(async () => (await rowOf(sub))?.tries === 1, 'denenmedi');
    // An older app: no code, so the token kept before is the only one there is.
    const b = await signIn(sub, { code: null });
    assert.equal(b.j.isNew, true);
    await until(async () => (await rowOf(sub))?.user_id === b.id, 'yeni hesaba geçmedi');
    asked = [];
    answer = {};
    await pause(600);
    assert.deepEqual(revoked(), []);
    await askDelete(b.session);
    await daysOver(b.id);
    await until(async () => !(await rowOf(sub)), 'izin geri alınmadı');
    assert.deepEqual(revoked(), [a.token]);
  });

  test("hesap, Apple'ın cevabı gelmeden silinirse gelen izin hemen geri alınır", async () => {
    const sub = newSub();
    let go;
    const gate = new Promise((r) => (go = r));
    const wait = codes.get.bind(codes);
    const code = `c.${rnd(12)}`;
    // Apple answers this code only when told to.
    const emit = apple.listeners('request')[0];
    apple.removeAllListeners('request');
    apple.on('request', async (req, res) => {
      if (req.url === '/auth/token') await gate;
      return emit(req, res);
    });
    try {
      const a = await signIn(sub, { code });
      assert.ok(wait(code), 'kod henüz kullanılmadı');
      await askDelete(a.session);
      await daysOver(a.id);
      await until(async () => (await q('SELECT 1 FROM users WHERE id = $1 AND erase_at IS NULL', [a.id])).length, 'silinmedi');
      go();
      await until(() => revoked().includes(a.token), 'geç gelen izin geri alınmadı');
      await until(async () => !(await rowOf(sub)), 'satır kaldı');
    } finally {
      go();
      apple.removeAllListeners('request');
      apple.on('request', emit);
    }
  });
});

describe('Giriş izinden etkilenmez', () => {
  test('eski uygulama, bozuk ya da kullanılmış kod ve ulaşılamayan Apple: giriş çalışır, izin saklanmaz', async () => {
    const cases = {
      'kod yok': { code: null },
      'kod metin değil': { code: null, body: { authorizationCode: { x: 1 } } },
      'kod çok uzun': { code: null, body: { authorizationCode: 'a'.repeat(3000) } },
      'bilinmeyen kod': { code: null, body: { authorizationCode: 'c.kullanilmis' } },
      'başkasının kodu': { codeOf: newSub() },
    };
    for (const [what, o] of Object.entries(cases)) {
      const sub = newSub();
      const a = await signIn(sub, o);
      assert.ok(a.session, what);
      await pause(250);
      assert.equal(await rowOf(sub), null, what);
    }
    answer = { token: () => 'hang up' };
    const sub = newSub();
    const a = await signIn(sub);
    await until(() => asked.some((x) => x.path === 'token' && x.form.code.startsWith('c.')), 'soruldu');
    await pause(250);
    assert.equal(await rowOf(sub), null);
    // Nothing to take back: the erasure works as before.
    await askDelete(a.session);
    await daysOver(a.id);
    await until(async () => (await q('SELECT 1 FROM users WHERE id = $1 AND erase_at IS NULL', [a.id])).length, 'silinmedi');
  });

  test('sonraki giriş izni yeniler: hesap başına tek satır, en son izin', async () => {
    const sub = newSub();
    const a = await signIn(sub);
    const first = await kept(sub);
    const b = await signIn(sub);
    await kept(sub, first.token_enc);
    assert.equal((await q('SELECT 1 FROM apple_tokens WHERE user_id = $1', [a.id])).length, 1);
    await askDelete(b.session);
    await daysOver(a.id);
    await until(async () => !(await rowOf(sub)), 'izin geri alınmadı');
    assert.deepEqual(revoked(), [b.token]);
  });
});
