// Sıfırlanan telefon (device-marks.mjs, docs/BANLI_TELEFON.md): a banned phone that comes back with all new ids after a
// factory reset is known by Apple's or Google's mark, or by its DRM id; a lifted or ended ban frees it; nobody is kept
// out when Apple or Google can't answer, when the mark fits more than one phone, or by an older app.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const PKG = 'com.similarclub.app';
// Stand-ins for Apple and Google: what each keeps for a phone, by the phone's own name in its token.
const apple = { bits: new Map(), down: false, calls: 0, auth: '' };
const google = { bits: new Map(), down: false, writes: 0, decodes: 0 };
const phoneIn = (token) => JSON.parse(Buffer.from(token, 'base64').toString());
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  const send = (status, j) => ((res.statusCode = status), res.end(typeof j === 'string' ? j : JSON.stringify(j)));
  if (req.url === '/token') return send(200, { access_token: 'itok', expires_in: 3600 });
  const j = JSON.parse(body);
  if (req.url.startsWith('/apple/v1/')) {
    apple.calls++;
    apple.auth = req.headers.authorization ?? '';
    if (apple.down) return send(503, 'Service Unavailable');
    const { phone } = phoneIn(j.device_token);
    assert.ok(j.transaction_id && Math.abs(Date.now() - j.timestamp) < 60_000);
    if (req.url.endsWith('/query_two_bits')) return apple.bits.has(phone) ? send(200, { bit0: apple.bits.get(phone), bit1: false, last_update_time: '2026-12' }) : send(200, 'Failed to find bit state');
    if (req.url.endsWith('/update_two_bits')) return apple.bits.set(phone, j.bit0), send(200, '');
  }
  if (google.down) return send(503, {});
  if (req.url === `/v1/${PKG}:decodeIntegrityToken`) {
    google.decodes++;
    const t = phoneIn(j.integrity_token);
    return send(200, { tokenPayloadExternal: { requestDetails: { requestPackageName: PKG, nonce: t.nonce, timestampMillis: String(Date.now()) }, deviceRecall: t.unlicensed ? { values: {}, writeDates: {} } : { values: { bitFirst: !!google.bits.get(t.phone), bitSecond: false, bitThird: false }, writeDates: {} } } });
  }
  if (req.url === `/v1/${PKG}/deviceRecall:write`) return google.writes++, google.bits.set(phoneIn(j.integrityToken).phone, j.newValues.bitFirst), send(200, {});
  send(404, {});
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
after(() => server.close());
const base = `http://127.0.0.1:${server.address().port}`;
const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });

const h = startApi({
  GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'play@test.iam.gserviceaccount.com', private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
  GOOGLE_TOKEN_URL: `${base}/token`,
  PLAY_INTEGRITY_URL: base,
  DEVICECHECK_URL: `${base}/apple`,
  DEVICECHECK_KEY_B64: Buffer.from(ec.privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64'),
  DEVICECHECK_KEY_ID: 'DCKEY12345',
  APNS_TEAM_ID: 'TEAM123456',
});
const { call } = h;

const drmOf = () => crypto.randomBytes(32).toString('hex');
/** A phone: `reset()` gives it new ids and keeps what a factory reset can't touch (its name at Apple / Google, the DRM id). */
function phone(platform, model, { drm = platform === 'android' ? drmOf() : undefined } = {}) {
  const p = { name: rnd(10), platform, model, drm };
  p.reset = () => Object.assign(p, { install: rnd(20), hw: platform === 'android' ? rnd(10) : undefined, kc: rnd(20) });
  p.body = (more = {}) => {
    const step = Math.floor(Date.now() / 600_000);
    const nonce = crypto.createHash('sha256').update(`similarclub-signin:${p.install}:${step}`).digest('base64url');
    const token = Buffer.from(JSON.stringify({ phone: p.name, nonce, unlicensed: p.unlicensed })).toString('base64');
    return { deviceInfo: { installId: p.install, hardwareId: p.hw, keychainId: p.kc, drmId: p.drm, platform, model, os: '18', app: '1.2.13' }, ...(platform === 'ios' ? { markToken: token } : { integrity: { token, step } }), ...more };
  };
  return p.reset();
}
const signIn = (p, key = rnd(24), more) => call('POST', '/api/auth/dev', { deviceKey: key, name: 'Telefon Deneme', ...p.body(more) });
const ok = async (p, key, more) => {
  const [st, j] = await signIn(p, key, more);
  assert.equal(st, 200, j.error);
  return j;
};
let staff;
const admin = async () => (staff ??= await h.account('İşaret Yönetici', 'admin'));
const deviceOf = async (p) => (await h.sql.query("SELECT * FROM device_registry WHERE install_hash = encode(sha256(convert_to('dev-install:' || $1, 'UTF8')), 'hex')", [p.install])).rows[0];
async function ban(p, user, minutes = null) {
  const d = await deviceOf(p);
  const [st, j] = await call('POST', '/api/admin/sanctions', { user: user.id, type: 'device_ban', minutes, deviceIds: [Number(d.id)], reason: 'spam', description: 'Deneme', evidence: [{ kind: 'note', content: 'deneme kanıtı' }] }, (await admin()).session);
  assert.equal(st, 200, j.error);
  return j.sanctions[0];
}
const lift = async (s) => {
  const [st, j] = await call('POST', '/api/admin/sanctions/lift', { id: s.id, reason: 'İtiraz haklı' }, (await admin()).session);
  assert.equal(st, 200, j.error);
};
const until = async (what, f) => {
  for (let i = 0; i < 100; i++) {
    if (await f()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(what);
};
const alertsOf = async (uid) => (await call('GET', '/api/admin/sanctions/evasion', null, (await admin()).session))[1].alerts.filter((a) => a.account.id === uid);

describe('iPhone: Apple işareti', () => {
  test('banlı iPhone sıfırlanınca da giremez; ban kalkınca işaret silinir ve girer', async () => {
    const p = phone('ios', 'Apple iPhone 15 Pro');
    const key = rnd(24);
    const a = await ok(p, key);
    assert.equal(apple.bits.get(p.name), undefined, 'ban yokken işaret yazılmaz');
    const s = await ban(p, a.user);
    // The person opens the app once: refused, and the phone is marked.
    assert.equal((await signIn(p, key))[1].code, 'device_banned');
    assert.equal(apple.bits.get(p.name), true);
    assert.match(apple.auth, /^Bearer /);
    const [head] = apple.auth.slice(7).split('.');
    assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url')), { alg: 'ES256', kid: 'DCKEY12345' });

    p.reset();
    const [st, j] = await signIn(p);
    assert.equal(st, 403);
    assert.equal(j.code, 'device_banned');
    assert.equal(j.sanction.id, s.id, 'kendi banı');
    assert.doesNotMatch(JSON.stringify(j), /işaret|sıfırla|apple/i, 'nasıl tanındığı söylenmez');
    assert.equal(Number((await deviceOf(p)).same_as), Number(s.deviceId));
    const [, r] = await call('GET', '/api/admin/sanctions/env-refusals', null, (await admin()).session);
    assert.ok(r.counts.returned.today >= 1);
    assert.equal(r.refusals.find((x) => x.reason === 'returned').route, 'dev');

    // The old account on the reset phone: refused with an appeal that finds the ban.
    const [st2, j2] = await signIn(p, key);
    assert.equal(st2, 403);
    const [, mine] = await call('GET', '/api/sanctions/mine', null, j2.appealSession);
    assert.ok(mine.sanctions.some((x) => x.id === s.id));
    assert.equal((await call('POST', '/api/sanctions/appeal', { sanction: s.id, text: 'Bu telefonu yeni aldım, bakar mısınız?' }, j2.appealSession))[0], 200);

    await lift(s);
    await ok(p, key);
    assert.equal(apple.bits.get(p.name), false, 'ban kalkınca işaret silinir');
    p.reset();
    await ok(p, key);
  });

  test('ikinci elde alan kişinin eski hesabı da itiraz edebilir', async () => {
    const p = phone('ios', 'Apple iPhone 12 mini');
    const s = await ban(p, (await ok(p)).user);
    await signIn(p);
    const other = phone('ios', 'Apple iPhone SE');
    const key = rnd(24);
    await ok(other, key);
    p.reset();
    const [, j] = await signIn(p, key);
    assert.equal(j.code, 'device_banned');
    const [, mine] = await call('GET', '/api/sanctions/mine', null, j.appealSession);
    assert.ok(mine.sanctions.some((x) => x.id === s.id));
    assert.equal((await call('POST', '/api/sanctions/appeal', { sanction: s.id, text: 'Telefonu ikinci el aldım.' }, j.appealSession))[0], 200);
  });

  test('süreli ban bitince sıfırlanmış telefon girer ve işareti silinir', async () => {
    const p = phone('ios', 'Apple iPhone 11');
    const s = await ban(p, (await ok(p)).user, 1440);
    await signIn(p);
    assert.equal(apple.bits.get(p.name), true);
    await h.sql.query("UPDATE user_sanctions SET start_at = now() - interval '2 days', expires_at = now() - interval '1 minute' WHERE id = $1", [s.id]);
    p.reset();
    await ok(p);
    assert.equal(apple.bits.get(p.name), false);
  });

  test('aynı modelden iki işaretli telefondan birinin banı bittiyse kimse engellenmez, yetkili uyarılır', async () => {
    const model = 'Apple iPhone XR';
    const [p, q] = [phone('ios', model), phone('ios', model)];
    await ban(p, (await ok(p)).user);
    const sq = await ban(q, (await ok(q)).user);
    await signIn(p);
    await signIn(q);
    await lift(sq);
    q.reset();
    const j = await ok(q);
    const al = await alertsOf(j.user.id);
    assert.equal(al.length, 1);
    assert.equal(al[0].why, 'mark');
  });

  test('başka modelin banı bulaşmaz; işareti bilinmeyen telefon girer ama işaretlenir', async () => {
    const p = phone('ios', 'Apple iPhone 16e');
    apple.bits.set(p.name, true);
    await ok(p);
    assert.equal((await deviceOf(p)).risk_status, 'evasion_suspect');
    assert.equal(apple.bits.get(p.name), true, 'kimin olduğu bilinmeyen işaret silinmez');
  });

  test('Apple cevap vermezse kimse dışarıda kalmaz; işaret sonraki girişte yazılır', async () => {
    const p = phone('ios', 'Apple iPhone 13');
    apple.down = true;
    try {
      const a = await ok(p);
      await ban(p, a.user);
      assert.equal((await signIn(p))[1].code, 'device_banned', 'kendi kimliğiyle ban sürer');
      assert.equal(apple.bits.get(p.name), undefined);
    } finally {
      apple.down = false;
    }
    await signIn(p);
    assert.equal(apple.bits.get(p.name), true);
  });

  test('tanınan telefon, yazma hatasında da itirazını yapabilir', async () => {
    const p = phone('ios', 'Apple iPhone 14 Plus');
    const key = rnd(24);
    const s = await ban(p, (await ok(p, key)).user);
    await signIn(p, key);
    p.reset();
    await signIn(p);
    apple.down = true;
    try {
      const [, j] = await signIn(p, key);
      assert.equal(j.code, 'device_banned');
      assert.ok((await call('GET', '/api/sanctions/mine', null, j.appealSession))[1].sanctions.some((x) => x.id === s.id));
    } finally {
      apple.down = false;
    }
  });

  test('eski uygulama (jeton yok) ve kapalı anahtar Apple’a hiç sormaz', async () => {
    const before = apple.calls;
    await ok(phone('ios', 'Apple iPhone 14'), rnd(24), { markToken: undefined });
    await ok(phone('ios', 'Apple iPhone 14'), rnd(24), { markToken: 'bozuk jeton <b>' });
    await h.setLive({ ios_mark_on: 0 });
    try {
      await ok(phone('ios', 'Apple iPhone 14'));
    } finally {
      await h.setLive({ ios_mark_on: 1 });
    }
    assert.equal(apple.calls, before);
  });

  test('config: jetonu yalnız işareti açık olan platform gönderir', async () => {
    const cfg = async (ua) => (await call('GET', '/api/config', null, null, { 'user-agent': ua }))[1].mark;
    assert.equal(await cfg('SimilarClub/1 CFNetwork/1490 Darwin/23'), true);
    assert.equal(await cfg('okhttp/4.12.0'), undefined);
  });
});

describe('Android: Google işareti', () => {
  test('ban anında, uygulama bir daha açılmadan işaretlenir; sıfırlanınca giremez; kalkınca silinir', async () => {
    await h.setLive({ android_mark_on: 1 });
    try {
      const p = phone('android', 'samsung SM-G991B', { drm: null });
      const key = rnd(24);
      const a = await ok(p, key);
      const s = await ban(p, a.user);
      // Our row follows Google's answer; the reset phone is looked up by it.
      await until('işaret yazılmadı', async () => google.bits.get(p.name) === true && (await deviceOf(p)).mark_state === 'set');
      p.reset();
      const [st, j] = await signIn(p);
      assert.equal(st, 403);
      assert.equal(j.sanction.id, s.id);
      await lift(s);
      await until('işaret silinmedi', () => google.bits.get(p.name) === false);
      await ok(p, key);
    } finally {
      await h.setLive({ android_mark_on: 0 });
    }
  });

  test('Google tanımıyorsa ya da kapalıysa giriş serbest; başkasının jetonu işaret okutmaz', async () => {
    await h.setLive({ android_mark_on: 1 });
    try {
      const p = phone('android', 'Xiaomi 2201117TY', { drm: null });
      p.unlicensed = true;
      await ok(p);
      assert.equal((await deviceOf(p)).mark_read_at, null, 'sonraki girişte yine sorulur');
      const q = phone('android', 'Xiaomi 2201117TY', { drm: null });
      const stolen = q.body().integrity;
      await ok(p, rnd(24), { integrity: stolen });
      assert.equal((await deviceOf(p)).mark_read_at, null);
      google.down = true;
      await ok(phone('android', 'Xiaomi 2201117TY', { drm: null }));
    } finally {
      google.down = false;
      await h.setLive({ android_mark_on: 0 });
    }
    const before = google.decodes;
    await ok(phone('android', 'Xiaomi 2201117TY'));
    assert.equal(google.decodes, before);
  });
});

describe('Android: DRM kimliği', () => {
  test('yalnız uyarır; engel açılınca reddeder', async () => {
    const p = phone('android', 'OPPO CPH2219');
    const a = await ok(p);
    const s = await ban(p, a.user);
    p.reset();
    const b = await ok(p);
    const al = await alertsOf(b.user.id);
    assert.equal(al.length, 1);
    assert.equal(al[0].why, 'drm');
    assert.equal(al[0].sanction.id, s.id);
    assert.equal(al[0].sanctioned.id, a.user.id);

    await h.setLive({ drm_block_on: 1 });
    try {
      p.reset();
      const [st, j] = await signIn(p);
      assert.equal(st, 403);
      assert.equal(j.sanction.id, s.id);
    } finally {
      await h.setLive({ drm_block_on: 0 });
    }
  });

  test('hesabı banlı kişinin sıfırlanan telefonu da uyarı verir; uyarı kapatılabilir', async () => {
    const p = phone('android', 'realme RMX3085');
    const a = await ok(p);
    const [st, j] = await call('POST', '/api/admin/sanctions', { user: a.user.id, type: 'account_ban', minutes: 1440, reason: 'spam', description: 'Deneme', evidence: [{ kind: 'note', content: 'deneme kanıtı' }] }, (await admin()).session);
    assert.equal(st, 200, j.error);
    p.reset();
    await h.setLive({ drm_alert_on: 0 });
    const key = rnd(24);
    const b = await ok(p, key);
    assert.equal((await alertsOf(b.user.id)).length, 0);
    await h.setLive({ drm_alert_on: 1 });
    await ok(p, key);
    assert.equal((await alertsOf(b.user.id)).length, 1);
  });

  test('aynı anda kullanılan iki telefon ya da başka model aynı kimliği verirse sayılmaz', async () => {
    await h.setLive({ drm_block_on: 1 });
    try {
      const drm = drmOf();
      const p = phone('android', 'TECNO KI5q', { drm });
      const q = phone('android', 'TECNO KI5q', { drm });
      const kp = rnd(24);
      const a = await ok(p, kp);
      await ok(q);
      await ok(p, kp);
      await ban(p, a.user);
      const c = await ok(phone('android', 'TECNO KI5q', { drm }));
      assert.equal((await alertsOf(c.user.id)).length, 0);

      const r = phone('android', 'vivo V2027');
      await ban(r, (await ok(r)).user);
      await ok(phone('android', 'vivo V2050', { drm: r.drm }));
    } finally {
      await h.setLive({ drm_block_on: 0 });
    }
  });

  test('ham kimlik saklanmaz; bozuk kimlik yok sayılır', async () => {
    const p = phone('android', 'HONOR X8');
    await ok(p);
    const d = await deviceOf(p);
    assert.match(d.drm_hash, /^[0-9a-f]{64}$/);
    assert.notEqual(d.drm_hash, p.drm);
    const q = phone('android', 'HONOR X8', { drm: '<b>'.repeat(10) });
    await ok(q);
    assert.equal((await deviceOf(q)).drm_hash, null);
  });
});

describe('Ret kaydı', () => {
  test('silinmeyi bekleyen hesabı geri alırken verilen ret de yazılır', async () => {
    const write = (route) => h.sql.query("INSERT INTO device_env_refusals (reason, route) VALUES ('emulator', $1)", [route]);
    for (const route of ['dev', 'phone', 'password', 'restore', 'register']) await write(route);
    await assert.rejects(write('uydurma'));
  });
});

describe('Açılış kontrolü', () => {
  test('açık oturumla başlayan banlı telefon işaretlenir', async () => {
    const p = phone('ios', 'Apple iPhone 17');
    const key = rnd(24);
    const a = await ok(p, key, { markToken: undefined });
    const [st, j] = await call('POST', '/api/devices/register', p.body(), a.session);
    assert.equal(st, 200, j.error);
    assert.ok((await deviceOf(p)).mark_read_at);
    await ban(p, a.user);
    const [, c] = await call('POST', '/api/devices/check', p.body());
    assert.equal(c.banned, true);
    assert.equal(apple.bits.get(p.name), true);
  });
});
