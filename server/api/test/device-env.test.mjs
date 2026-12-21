// Emülatör engeli (device-env.mjs): a device that reports itself as an emulator can't sign in, open an account or keep
// its session at the app's start; staff and the allowed IDs can. Play Integrity, once switched on, refuses only when
// Google answered no. An older app (no `emu`, no `integrity`) is never refused.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const PKG = 'com.similarclub.app';

// A stand-in for Google: the OAuth token and decodeIntegrityToken. A token "ok.<base64url payload>" decodes to that
// payload; "bad…" is a token Google can't read (400); "down…" finds Google in trouble (503).
const google = { decodes: 0 };
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  const send = (status, j) => {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(j));
  };
  if (req.method === 'POST' && req.url === '/token') return send(200, { access_token: 'itok', expires_in: 3600 });
  if (req.method === 'POST' && req.url === `/v1/${PKG}:decodeIntegrityToken`) {
    if (req.headers.authorization !== 'Bearer itok') return send(401, {});
    google.decodes++;
    const t = JSON.parse(body).integrity_token;
    if (t.startsWith('bad')) return send(400, { error: { status: 'INVALID_ARGUMENT' } });
    if (t.startsWith('down')) return send(503, {});
    return send(200, { tokenPayloadExternal: JSON.parse(Buffer.from(t.slice(3), 'base64url').toString()) });
  }
  send(404, {});
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
server.unref();
const gbase = `http://127.0.0.1:${server.address().port}`;
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

const h = startApi({
  GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'play@test.iam.gserviceaccount.com', private_key: key.privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
  GOOGLE_TOKEN_URL: `${gbase}/token`,
  PLAY_INTEGRITY_URL: gbase,
});
const { call } = h;

const device = (emu, installId = rnd(20)) => ({ installId, hardwareId: rnd(10), platform: 'android', model: 'samsung SM-A515F', os: '34', app: '1.2.9', ...(emu ? { emu } : {}) });
const devSignIn = (deviceKey, deviceInfo, more = {}) => call('POST', '/api/auth/dev', { deviceKey, name: 'Emu Deneme', deviceInfo, ...more });
const refusalsOf = async (deviceKey) =>
  (await h.sql.query("SELECT r.* FROM device_env_refusals r JOIN device_registry d ON d.id = r.device_id WHERE d.install_hash = encode(sha256(convert_to('dev-install:' || $1, 'UTF8')), 'hex') ORDER BY r.id", [deviceKey])).rows;
const usersWithKey = async (deviceKey) => (await h.sql.query("SELECT count(*)::int AS n FROM users WHERE device_key_hash = encode(sha256(convert_to('device:' || $1, 'UTF8')), 'hex')", [deviceKey])).rows[0].n;

// The app's nonce (app/src/lib/device-check-core.ts nonceSource, SHA-256 in the native module), written again here.
const nonce = (installId, step) => crypto.createHash('sha256').update(`similarclub-signin:${installId}:${step}`).digest('base64url');
const payload = (installId, step, over = {}) => ({
  requestDetails: { requestPackageName: PKG, nonce: nonce(installId, step), timestampMillis: String(Date.now()), ...over.requestDetails },
  appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED', packageName: PKG, ...over.appIntegrity },
  deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'], ...over.deviceIntegrity },
});
const tokenOf = (p) => `ok.${Buffer.from(JSON.stringify(p)).toString('base64url')}`;

describe('Emülatör engeli', () => {
  test('emülatör bildiren cihaz hesap açamaz; ret kaydedilir, hesap oluşmaz', async () => {
    const k = rnd(20);
    const [st, j] = await devSignIn(k, device(['files', 'x86'], k));
    assert.equal(st, 403);
    assert.equal(j.code, 'emulator_blocked');
    assert.equal(j.error, 'Similar Club emülatörde kullanılamaz.');
    assert.equal(await usersWithKey(k), 0);
    const rows = await refusalsOf(k);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].reason, 'emulator');
    assert.equal(rows[0].route, 'dev');
    assert.equal(rows[0].signs, 'files,x86');
    assert.equal(rows[0].user_id, null);
    assert.equal(rows[0].platform, 'android');
    // Tapping again within the minute adds no row.
    assert.equal((await devSignIn(k, device(['files'], k)))[0], 403);
    assert.equal((await refusalsOf(k)).length, 1);
  });

  test('İngilizce ve Azerbaycanca uygulama reddi kendi dilinde okur', async () => {
    const k = rnd(20);
    const body = { deviceKey: k, name: 'Emu', deviceInfo: device(['qemu'], k) };
    const [, en] = await call('POST', '/api/auth/dev', body, null, { 'x-app-lang': 'en' });
    assert.equal(en.code, 'emulator_blocked');
    assert.equal(en.error, 'Similar Club cannot be used on an emulator.');
    const [, az] = await call('POST', '/api/auth/dev', body, null, { 'x-app-lang': 'az' });
    assert.equal(az.error, 'Similar Club emulyatorda istifadə edilə bilməz.');
  });

  test('yalnız zayıf işaretler, bilinmeyen işaretler ve eski uygulama (emu yok) girer', async () => {
    for (const emu of [[], ['x86', 'no_sensors', 'not_device'], ['bilinmeyen', 42, null]]) {
      const k = rnd(20);
      const [st, j] = await devSignIn(k, device(emu, k));
      assert.equal(st, 200, `${JSON.stringify(emu)} ${j.error}`);
    }
    // An older app: no emu at all, or only the old deviceKey.
    const k = rnd(20);
    assert.equal((await devSignIn(k, device(null, k)))[0], 200);
    assert.equal((await call('POST', '/api/auth/dev', { deviceKey: rnd(20), name: 'Eski' }))[0], 200);
    // Malformed: emu not a list.
    const k2 = rnd(20);
    assert.equal((await devSignIn(k2, { ...device(null, k2), emu: 'files' }))[0], 200);
  });

  test('var olan hesap emülatörde giremez; izinli ID ve personel girer; anahtar kapalıyken herkes girer', async () => {
    const k = rnd(20);
    const [st, made] = await devSignIn(k, device([], k));
    assert.equal(st, 200, made.error);
    const no = (await h.sql.query('SELECT public_no FROM users WHERE id = $1', [made.user.id])).rows[0].public_no;
    assert.ok(no);

    const [st2, j2] = await devSignIn(k, device(['packages'], k));
    assert.equal(st2, 403);
    assert.equal(j2.code, 'emulator_blocked');
    const rows = await refusalsOf(k);
    assert.equal(rows.at(-1).user_id, made.user.id);

    await h.setLive({ emulator_allow_ids: String(no) });
    assert.equal((await devSignIn(k, device(['packages'], k)))[0], 200);
    await h.setLive({ emulator_allow_ids: '' });
    assert.equal((await devSignIn(k, device(['packages'], k)))[0], 403);

    // Staff.
    await h.sql.query("UPDATE users SET role = 'moderator' WHERE id = $1", [made.user.id]);
    assert.equal((await devSignIn(k, device(['hardware'], k)))[0], 200);
    await h.sql.query("UPDATE users SET role = 'user' WHERE id = $1", [made.user.id]);

    await h.setLive({ emulator_block_on: 0 });
    try {
      assert.equal((await devSignIn(k, device(['qemu', 'files'], k)))[0], 200);
      const k2 = rnd(20);
      assert.equal((await devSignIn(k2, device(['qemu'], k2)))[0], 200);
    } finally {
      await h.setLive({ emulator_block_on: 1 });
    }
  });

  test('uygulama açılışında emülatör bildiren oturum kapanır; gerçek telefon kayıt olur', async () => {
    const k = rnd(20);
    const [, a] = await devSignIn(k, device([], k));
    const [st, j] = await call('POST', '/api/devices/register', { deviceInfo: device([], k) }, a.session);
    assert.equal(st, 200, j.error);
    assert.equal((await call('POST', '/api/devices/register', { deviceInfo: device(['x86'], k) }, a.session))[0], 200);

    const [st2, j2] = await call('POST', '/api/devices/register', { deviceInfo: device(['build'], k) }, a.session);
    assert.equal(st2, 403);
    assert.equal(j2.code, 'emulator_blocked');
    assert.equal((await call('GET', '/api/me', null, a.session))[0], 401);
    const rows = await refusalsOf(k);
    assert.equal(rows.at(-1).route, 'register');
    assert.equal(rows.at(-1).user_id, a.user.id);
  });

  test('Play Integrity: kapalıyken sorulmaz; açılınca config söyler', async () => {
    const [, c] = await call('GET', '/api/config');
    assert.equal(c.integrity, undefined);
    const before = google.decodes;
    const k = rnd(20);
    assert.equal((await devSignIn(k, device([], k), { integrity: { token: 'bad'.padEnd(40, 'x'), step: 1 } }))[0], 200);
    assert.equal(google.decodes, before);
  });

  test('Play Integrity açıkken: geçerli cihaz girer, Google hayır derse girmez, Google cevap veremezse girer', async () => {
    await h.setLive({ integrity_on: 1 });
    try {
      // GET /api/config is cached 30 s by phones, not by the server.
      assert.equal((await call('GET', '/api/config'))[1].integrity, true);
      const step = Math.floor(Date.now() / 600_000);

      const k = rnd(20);
      const [st, j] = await devSignIn(k, device([], k), { integrity: { token: tokenOf(payload(k, step)), step } });
      assert.equal(st, 200, j.error);
      const dev = (await h.sql.query("SELECT device_verification_status AS v FROM device_registry WHERE install_hash = encode(sha256(convert_to('dev-install:' || $1, 'UTF8')), 'hex')", [k])).rows[0];
      assert.equal(dev.v, 'verified');

      const no = async (p, why, kk = rnd(20)) => {
        const [s2, j2] = await devSignIn(kk, device([], kk), { integrity: { token: tokenOf(p(kk)), step } });
        assert.equal(s2, 403, why);
        assert.equal(j2.code, 'device_unverified', why);
        assert.match(j2.error, /doğrulanamadı/);
        const r = await refusalsOf(kk);
        assert.equal(r.at(-1).reason, 'integrity');
        assert.equal(r.at(-1).signs, why);
        assert.equal(await usersWithKey(kk), 0);
      };
      await no((kk) => payload(kk, step, { deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_BASIC_INTEGRITY'] } }), 'device');
      await no((kk) => payload(kk, step, { deviceIntegrity: { deviceRecognitionVerdict: [] } }), 'device');
      await no((kk) => payload(kk, step, { appIntegrity: { appRecognitionVerdict: 'UNRECOGNIZED_VERSION' } }), 'app');
      await no(() => payload(rnd(20), step), 'nonce');
      await no((kk) => payload(kk, step + 1), 'nonce');
      await no((kk) => payload(kk, step, { requestDetails: { requestPackageName: 'com.baska.app' } }), 'package');
      await no((kk) => payload(kk, step, { requestDetails: { timestampMillis: String(Date.now() - 11 * 60_000) } }), 'stale');
      // A token Google can't read.
      const kb = rnd(20);
      const [sb, jb] = await devSignIn(kb, device([], kb), { integrity: { token: 'bad'.padEnd(40, 'x'), step } });
      assert.equal(sb, 403);
      assert.equal(jb.code, 'device_unverified');

      // Let in: Play gave the phone no token, Google is down, no field (an older app or one that hadn't read the config).
      for (const integrity of [{ error: '-2', step }, { token: 'down'.padEnd(40, 'x'), step }, undefined]) {
        const kk = rnd(20);
        const [s3, j3] = await devSignIn(kk, device([], kk), integrity ? { integrity } : {});
        assert.equal(s3, 200, `${JSON.stringify(integrity)} ${j3.error}`);
      }

      // An allowed ID with a preview (non-Play) APK.
      const ka = rnd(20);
      const [, made] = await devSignIn(ka, device([], ka));
      const pno = (await h.sql.query('SELECT public_no FROM users WHERE id = $1', [made.user.id])).rows[0].public_no;
      const preview = { integrity: { token: tokenOf(payload(ka, step, { appIntegrity: { appRecognitionVerdict: 'UNRECOGNIZED_VERSION' } })), step } };
      assert.equal((await devSignIn(ka, device([], ka), preview))[0], 403);
      await h.setLive({ emulator_allow_ids: String(pno) });
      assert.equal((await devSignIn(ka, device([], ka), preview))[0], 200);
      await h.setLive({ emulator_allow_ids: '' });
    } finally {
      await h.setLive({ integrity_on: 0 });
    }
  });

  test('personel retleri sayılarıyla görür; personel olmayan göremez', async () => {
    const k = rnd(20);
    await devSignIn(k, device(['pc_games'], k));
    const admin = await h.account('Emu Yönetici', 'admin');
    const [st, j] = await call('GET', '/api/admin/sanctions/env-refusals', null, admin.session);
    assert.equal(st, 200, j.error);
    assert.ok(j.counts.emulator.today >= 1);
    assert.ok(j.counts.emulator.week >= j.counts.emulator.today);
    assert.ok(j.counts.integrity.month >= 1);
    const mine = j.refusals.find((r) => r.signs.includes('pc_games'));
    assert.ok(mine);
    assert.equal(mine.reason, 'emulator');
    assert.equal(mine.platform, 'android');
    assert.equal(mine.account, null);
    const withAccount = j.refusals.find((r) => r.account);
    assert.ok(withAccount);
    assert.match(String(withAccount.account.publicNo), /^\d+$/);

    const user = await h.account('Emu Üye');
    assert.equal((await call('GET', '/api/admin/sanctions/env-refusals', null, user.session))[0], 403);
  });
});
