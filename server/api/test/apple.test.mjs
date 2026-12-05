// Sign in with Apple (auth.mjs, apple.mjs) against a real Postgres (harness.mjs). Apple is played by a local key
// pair and a JWKS server on 127.0.0.1 (APPLE_JWKS_URL, honoured only for local addresses).
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const BUNDLE = 'com.similarclub.app';

const apple = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'apple-key-1';
let jwksHits = 0;
const jwks = http.createServer((req, res) => {
  jwksHits++;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'public, max-age=3600');
  res.end(JSON.stringify({ keys: [{ ...apple.publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }] }));
});
await new Promise((r) => jwks.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => jwks.close(r)));

const h = startApi({ APPLE_CLIENT_IDS: ` ${BUNDLE} `, APPLE_JWKS_URL: `http://127.0.0.1:${jwks.address().port}/auth/keys` });
const { call, signUp } = h;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const appleSub = () => `00${crypto.randomInt(1e5, 9e5)}.${crypto.randomBytes(16).toString('hex')}.${crypto.randomInt(1000, 9999)}`;
/** The app's nonce for one sign-in; Apple gets its hash, the server the original. */
const newNonce = () => crypto.randomBytes(24).toString('base64url');

/** An identity token as Apple would sign it, with `nonce` hashed into it; `over` changes claims. */
function idToken(nonce, over = {}, { kid = KID, alg = 'RS256', key = apple.privateKey } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: 'https://appleid.apple.com',
    aud: BUNDLE,
    sub: appleSub(),
    email: `${rnd(6)}@privaterelay.appleid.com`,
    email_verified: 'true',
    is_private_email: 'true',
    nonce: sha256(nonce),
    nonce_supported: true,
    auth_time: now,
    iat: now,
    exp: now + 600,
    ...over,
  };
  const head = `${b64({ alg, kid })}.${b64(claims)}`;
  return `${head}.${crypto.sign('RSA-SHA256', Buffer.from(head), key).toString('base64url')}`;
}
/** A sign-in the way the app makes it: a fresh nonce, a token for it, the name Apple gave (first time only). */
function signIn(over = {}, body = {}, opts) {
  const nonce = newNonce();
  return call('POST', '/api/auth/apple', { idToken: idToken(nonce, over, opts), nonce, device: 'iPhone', ...body });
}

describe('Apple ile giriş', () => {
  test('yeni hesap Apple\'ın verdiği adla açılır; aynı Apple hesabı aynı hesaba döner, anahtarlar önbellekte', async () => {
    const sub = appleSub();
    const [st, j] = await signIn({ sub }, { name: 'Elif' });
    assert.equal(st, 200, j.error);
    assert.equal(j.isNew, true);
    assert.equal(j.user.name, 'Elif');
    assert.equal(j.user.coins, 0);
    assert.deepEqual(j.user.identities, ['apple']);
    assert.equal(j.user.email, null, 'e-posta girişi değil');
    const [meSt, me] = await call('GET', '/api/me', null, j.session);
    assert.equal(meSt, 200);
    assert.equal(me.user.id, j.user.id);

    // Apple sends the name only the first time; later sign-ins carry none (or another) and never rename.
    const [st2, again] = await signIn({ sub, email: undefined, email_verified: undefined, is_private_email: undefined });
    assert.equal(st2, 200, again.error);
    assert.equal(again.isNew, false);
    assert.equal(again.user.id, j.user.id);
    assert.equal(again.user.name, 'Elif');
    assert.notEqual(again.session, j.session);
    assert.equal((await signIn({ sub }, { name: 'Başka' }))[1].user.name, 'Elif');
    assert.equal(jwksHits, 1, 'anahtarlar bir kez alınır');

    const row = (await h.sql.query("SELECT * FROM auth_identities WHERE provider = 'apple' AND subject = $1", [sub])).rows[0];
    assert.equal(row.user_id, j.user.id);
    assert.match(row.email, /@privaterelay\.appleid\.com$/, 'gizli adres saklanır, adres gelmeyince silinmez');
  });

  test('adı ve adresi olmayan Apple hesabı "Yeni üye" olur; uygunsuz ad alınmaz', async () => {
    const [st, j] = await signIn({ email: undefined, email_verified: undefined, is_private_email: undefined });
    assert.equal(st, 200, j.error);
    assert.equal(j.user.name, 'Yeni üye');
    const sub = (await h.sql.query("SELECT subject, email FROM auth_identities WHERE provider = 'apple' AND user_id = $1", [j.user.id])).rows[0];
    assert.equal(sub.email, null);
    const [st2, j2] = await signIn({}, { name: 'Similar Club' });
    assert.equal(st2, 200, j2.error);
    assert.equal(j2.user.name, 'Yeni üye', 'şirketin adı alınmaz');
    const [st3, j3] = await signIn({}, { name: { first: 'x' } });
    assert.equal(st3, 200, j3.error);
    assert.equal(j3.user.name, 'Yeni üye');
  });

  test('geçersiz token ya da nonce reddedilir', async () => {
    const now = Math.floor(Date.now() / 1000);
    const nonce = newNonce();
    const cases = {
      'başka uygulama': [idToken(nonce, { aud: 'com.example.other' }), nonce],
      'başka yayıncı': [idToken(nonce, { iss: 'https://accounts.google.com' }), nonce],
      'süresi dolmuş': [idToken(nonce, { exp: now - 3600, iat: now - 4000 }), nonce],
      'gelecekte verilmiş': [idToken(nonce, { iat: now + 3600 }), nonce],
      'başka anahtarla imzalı': [idToken(nonce, {}, { key: stranger.privateKey }), nonce],
      'bilinmeyen anahtar': [idToken(nonce, {}, { kid: 'nope' }), nonce],
      HS256: [idToken(nonce, {}, { alg: 'HS256' }), nonce],
      'nonce yanlış': [idToken(nonce), newNonce()],
      'nonce yok': [idToken(nonce), undefined],
      'tokende nonce yok': [idToken(nonce, { nonce: undefined }), nonce],
      'nonce özeti gönderilmiş': [idToken(nonce), sha256(nonce)],
      'kısa nonce': [idToken('kisa'), 'kisa'],
      'bozuk kimlik': [idToken(nonce, { sub: 'a b' }), nonce],
      'imzasız': [`${b64({ alg: 'none', kid: KID })}.${b64({ iss: 'https://appleid.apple.com', aud: BUNDLE, sub: '1', exp: 9e9, nonce: sha256(nonce) })}.`, nonce],
      bozuk: ['not.a.token', nonce],
      boş: ['', nonce],
      'token yok': [undefined, nonce],
    };
    for (const [what, [t, n]] of Object.entries(cases)) {
      const [st, j] = await call('POST', '/api/auth/apple', { idToken: t, nonce: n });
      assert.equal(st, 401, `${what}: ${JSON.stringify(j)}`);
      assert.equal(j.error, 'Apple girişi doğrulanamadı, tekrar dene');
    }
    // Changed claims: the signature no longer holds.
    const [head, , sig] = idToken(nonce).split('.');
    const forged = `${head}.${b64({ iss: 'https://appleid.apple.com', aud: BUNDLE, sub: '42', exp: 9e9, nonce: sha256(nonce) })}.${sig}`;
    assert.equal((await call('POST', '/api/auth/apple', { idToken: forged, nonce }))[0], 401);
    assert.equal((await h.sql.query("SELECT count(*)::int AS n FROM auth_identities WHERE subject = '42'")).rows[0].n, 0);
    // A Google token is no Apple token.
    assert.equal((await call('POST', '/api/auth/google', { idToken: idToken(nonce) }))[0], 503, 'Google bu sunucuda kapalı');
  });

  test('cihazdaki geliştirme hesabına bağlanır, bakiye korunur; ikinci Apple hesabı aynı telefonda hesap açamaz', async () => {
    const dev = await signUp('Test Kişi');
    await h.credit(dev.user.id, 5000);

    const [st, j] = await signIn({}, { deviceKey: dev.deviceKey, name: 'Apple Adı' });
    assert.equal(st, 200, j.error);
    assert.equal(j.isNew, false);
    assert.equal(j.user.id, dev.user.id);
    assert.equal(j.user.coins, 5000);
    assert.equal(j.user.name, 'Test Kişi', 'hesabın adı değişmez');
    assert.deepEqual(j.user.identities, ['apple']);

    // ONE_ACCOUNT_PER_DEVICE (default on): this phone's account already signs in with an Apple account.
    const [st2, other] = await signIn({}, { deviceKey: dev.deviceKey });
    assert.equal(st2, 409, other.error);
    assert.deepEqual([other.code, other.method], ['device_has_account', 'apple']);

    // An invalid device key is ignored.
    const [st3, third] = await signIn({}, { deviceKey: 'short' });
    assert.equal(st3, 200, third.error);
    assert.equal(third.isNew, true);
  });

  test('yeniden kurulum: aynı iPhone\'da ikinci Apple hesabı 409; Google hesabı olan telefonda da', async () => {
    const hw = rnd(8);
    const handset = () => ({ installId: rnd(20), hardwareId: hw, platform: 'ios' });
    const [st, j] = await signIn({}, { deviceKey: rnd(24), deviceInfo: handset() });
    assert.equal(st, 200, j.error);
    assert.equal(j.isNew, true);
    const [st2, j2] = await signIn({}, { deviceInfo: handset() });
    assert.equal(st2, 409, j2.error);
    assert.deepEqual([j2.code, j2.method], ['device_has_account', 'apple']);

    // A phone whose account signs in with Google: no Apple account beside it.
    const hw2 = rnd(8);
    const g = await signUp('Google Kişi');
    await h.sql.query("INSERT INTO auth_identities (provider, subject, user_id, email) VALUES ('google', $1, $2, 'g@gmail.com')", [rnd(10), g.user.id]);
    const [dst] = await call('POST', '/api/auth/dev', { deviceKey: g.deviceKey, deviceInfo: { installId: rnd(20), hardwareId: hw2, platform: 'ios' } });
    assert.equal(dst, 200);
    const [st3, j3] = await signIn({}, { deviceInfo: { installId: rnd(20), hardwareId: hw2, platform: 'ios' } });
    assert.equal(st3, 409, j3.error);
    assert.deepEqual([j3.code, j3.method], ['device_has_account', 'google']);
  });

  test('e-posta koduyla giren hesabın adresini taşıyan Apple hesabı 409 use_email, birleşmez', async () => {
    const u = await h.account('E-posta Kişi');
    const email = `ali.${rnd(3)}@example.com`;
    await h.sql.query("INSERT INTO auth_identities (provider, subject, user_id, email) VALUES ('email', $1, $2, $1)", [email, u.user.id]);
    const [st, j] = await signIn({ email: email.toUpperCase(), is_private_email: 'false' });
    assert.equal(st, 409, j.error);
    assert.equal(j.code, 'use_email');
    assert.equal((await h.sql.query("SELECT count(*)::int AS n FROM auth_identities WHERE provider = 'apple' AND user_id = $1", [u.user.id])).rows[0].n, 0);
  });

  test('aynı Apple hesabı aynı anda iki kez: tek hesap', async () => {
    const sub = appleSub();
    const both = await Promise.all([signIn({ sub }), signIn({ sub }), signIn({ sub })]);
    for (const [st, j] of both) assert.equal(st, 200, j.error);
    assert.equal(new Set(both.map(([, j]) => j.user.id)).size, 1);
    assert.equal((await h.sql.query("SELECT count(*)::int AS n FROM auth_identities WHERE provider = 'apple' AND subject = $1", [sub])).rows[0].n, 1);
  });

  test('askıya alınmış hesap giremez; yasaklı cihaz yeni hesap açamaz', async () => {
    const sub = appleSub();
    const [, j] = await signIn({ sub });
    await h.sql.query(
      "INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, expires_at, is_permanent, created_role) VALUES ($1, 'account_ban', 'account', 'other', 'test', now() + interval '2 days', false, 'admin')",
      [j.user.id],
    );
    const [st, err] = await signIn({ sub });
    assert.equal(st, 403);
    assert.equal(err.code, 'account_banned');
    assert.ok(err.appealSession, 'itiraz için kısıtlı oturum');

    // A banned device: no new account by Apple from it.
    const info = { installId: rnd(20), hardwareId: rnd(8), platform: 'ios' };
    const [st1, first] = await signIn({}, { deviceInfo: info });
    assert.equal(st1, 200, first.error);
    const device = (await h.sql.query('SELECT device_id FROM device_accounts WHERE user_id = $1', [first.user.id])).rows[0].device_id;
    const ban = (
      await h.sql.query(
        "INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, is_permanent, created_role) VALUES ($1, 'device_ban', 'device', 'other', 'test', true, 'admin') RETURNING id",
        [first.user.id],
      )
    ).rows[0].id;
    await h.sql.query('INSERT INTO device_bans (sanction_id, device_registry_id, related_user_id) VALUES ($1, $2, $3)', [ban, device, first.user.id]);
    const before = (await h.sql.query("SELECT count(*)::int AS n FROM auth_identities WHERE provider = 'apple'")).rows[0].n;
    const [st2, err2] = await signIn({}, { deviceInfo: info });
    assert.equal(st2, 403, err2.error);
    assert.equal(err2.code, 'device_banned');
    assert.equal((await h.sql.query("SELECT count(*)::int AS n FROM auth_identities WHERE provider = 'apple'")).rows[0].n, before);
  });

  test('hesap silinince Apple bağlantısı kalkar, aynı Apple hesabı yeni hesap açar', async () => {
    const sub = appleSub();
    const [, j] = await signIn({ sub }, { name: 'Silinen' });
    assert.equal((await call('DELETE', '/api/me', null, j.session))[0], 200);
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM auth_identities WHERE user_id = $1', [j.user.id])).rows[0].n, 0);
    const [st, fresh] = await signIn({ sub });
    assert.equal(st, 200, fresh.error);
    assert.equal(fresh.isNew, true);
    assert.notEqual(fresh.user.id, j.user.id);
  });

  test('hesap verisi kopyasında Apple girişi görünür', async () => {
    const sub = appleSub();
    const [, j] = await signIn({ sub });
    const [st, data] = await call('GET', '/api/me/export', null, j.session);
    assert.equal(st, 200, data.error);
    assert.equal(JSON.stringify(data).includes(sub), true);
  });
});
