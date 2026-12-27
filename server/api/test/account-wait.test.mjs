// Hesap silmede 7 gün geri dönüş süresi (account-wait.mjs, account-delete.mjs, docs/HESAP_SILME.md): what a waiting
// account keeps and hides, the ways back in (an older app, a newer one, a password), what stays bound meanwhile, and
// the erasure once the days are over. Made-up people and numbers only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { rnd, startApi } from './harness.mjs';

const KEY = 'k'.repeat(64);
const GOOD = 'Mavi-kedi 47';
const h = startApi({
  // The live default (7 days): every other test file erases at once (harness.mjs).
  ACCOUNT_DELETE_DAYS: undefined,
  ACCOUNT_ERASE_SWEEP_MS: '200',
  BOND_SWEEP_MS: '200',
  SMS_PROVIDER: 'log',
  PHONE_SIGN_IN: '1',
  OTP_IP_PER_HOUR: '1000',
  PANEL_API_KEY: KEY,
  AGENCY_JOBS: '0',
  HOST_BONUS_JOBS: '0',
  HOST_BONUS_TEST_CLOCK: '1',
});
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const got = async (p, code, what = '') => {
  const [st, j] = await p;
  assert.equal(st, code, `${what}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
};
const until = async (check, what, ms = 5000) => {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) assert.fail(`zaman aşımı: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
const DAY = 86_400_000;
const phoneNo = () => `+90532${String(crypto.randomInt(0, 1e7)).padStart(7, '0')}`;
const handset = (more = {}) => ({ installId: rnd(24), hardwareId: rnd(8), platform: 'android', model: 'Deneme 5', os: '14', app: '1.2.9', ...more });
let lastIp = 0;
const from = () => ({ 'x-forwarded-for': `10.8.${lastIp >> 8}.${lastIp++ & 255}` });

/** An SMS sign-in as the app makes it: [status, json]. `more`: what a newer app adds to the request. */
async function enter(phone, deviceInfo, more = {}) {
  const headers = from();
  const at = h.logs.length;
  const j = await got(call('POST', '/api/auth/otp/start', { phone }, null, headers), 200, 'kod iste');
  const code = (await h.waitLog(new RegExp(`^otp \\${phone} \\d{6}$`), at)).split(' ')[2];
  await q("UPDATE otp_codes SET sent_at = sent_at - interval '2 minutes' WHERE target = $1", [phone]);
  return call('POST', '/api/auth/otp/verify', { phone, code, challenge: j.challenge, deviceInfo, ...more }, null, headers);
}
async function member(name) {
  const phone = phoneNo();
  const device = handset();
  const v = await got(enter(phone, device), 200, 'üye ol');
  await q('UPDATE users SET name = $2, avatar_url = $3 WHERE id = $1', [v.user.id, name, `https://pub-test.r2.dev/avatar/${v.user.id}/x.jpg`]);
  return { phone, device, session: v.session, id: v.user.id, no: v.user.publicNo, name };
}
const del = (m) => got(call('DELETE', '/api/me', null, m.session), 200, 'hesabı sil');
const row = async (id) => (await q('SELECT * FROM users WHERE id = $1', [id]))[0];
const due = (id) => q("UPDATE users SET erase_at = now() - interval '1 second' WHERE id = $1", [id]);
/** What the account holds: its wallet, messages and follows. */
const holds = async (id) =>
  (
    await q(
      `SELECT u.phone, u.coins, u.diamonds, u.public_no, (SELECT count(*) FROM messages WHERE sender = u.id OR recipient = u.id) AS messages,
              (SELECT count(*) FROM follows WHERE follower = u.id OR followee = u.id) AS follows FROM users u WHERE u.id = $1`,
      [id],
    )
  )[0];
const follow = (a, b) => got(call('POST', '/api/follow', { to: b.id }, a.session), 200, 'takip');
const notices = (id) => q("SELECT title, body FROM team_notices WHERE target = $1 AND category = 'security' ORDER BY id", [id]);

describe('Hesabı sil: 7 gün bekler', () => {
  test('hiçbir şey silinmez, oturum kapanır; başkaları için silinmiş hesap gibidir', async () => {
    const [a, b] = [await member('Bekleyen Ayşe'), await member('Arkadaş Bora')];
    await follow(a, b);
    await follow(b, a);
    await got(call('POST', '/api/messages', { to: b.id, text: 'Selam, yarın görüşelim', ref: rnd(10) }, a.session), 200, 'mesaj');
    await h.credit(a.id, 500);
    const { room } = await got(call('POST', '/api/rooms', { title: 'Ayşe odası', category: 'Sohbet' }, a.session), 200, 'oda aç');
    await q("INSERT INTO push_tokens (token, user_id, platform) VALUES ('ExponentPushToken[bekleyen]', $1, 'android')", [a.id]);

    const before = await holds(a.id);
    assert.ok(Number(before.coins) >= 500 && Number(before.messages) >= 1 && before.follows === '2', 'hazırlık');
    const r = await del(a);
    assert.equal(r.deleted, true, 'eski uygulamanın okuduğu alan');
    assert.ok(Math.abs(Date.parse(r.eraseAt) - Date.now() - 7 * DAY) < 60_000, '7 gün sonra');

    await got(call('GET', '/api/me', null, a.session), 401, 'oturum kapandı');
    assert.equal((await q('SELECT 1 FROM push_tokens WHERE user_id = $1', [a.id])).length, 0, 'bildirim gitmez');
    assert.deepEqual(await holds(a.id), before, 'numara, jeton, mesaj ve takipler yerinde');

    await got(call('GET', `/api/user?id=${a.id}`, null, b.session), 404, 'profil açılmaz');
    await got(call('POST', '/api/messages', { to: a.id, text: 'Neredesin acaba', ref: rnd(10) }, b.session), 404, 'mesaj gitmez');
    for (const [p, what] of [
      ['/api/me/friends', 'arkadaşlar'],
      ['/api/messages', 'mesajlar'],
      [`/api/discover?q=${encodeURIComponent('Bekleyen')}`, 'arama'],
      ['/api/rooms', 'odalar'],
      [`/api/room?id=${room.id}`, 'oda bağlantısı'],
    ]) {
      const [, j] = await call('GET', p, null, b.session);
      assert.equal(JSON.stringify(j).includes('Bekleyen Ayşe'), false, `${what}: adı görünmez`);
      assert.equal(JSON.stringify(j).includes(`avatar/${a.id}`), false, `${what}: fotoğrafı görünmez`);
    }
    const rm = (await q('SELECT closed_at, paused_at FROM rooms WHERE id = $1', [room.id]))[0];
    assert.equal(rm.closed_at, null, 'oda kalıcı kapanmaz');
    assert.ok(rm.paused_at, 'oda dinlenir');
  });

  test('eski uygulamadan giriş hesabı olduğu gibi geri getirir ve bunu söyler', async () => {
    const [a, b] = [await member('Dönen Deniz'), await member('Bekleyen Can')];
    await follow(b, a);
    await h.credit(a.id, 300);
    const { room } = await got(call('POST', '/api/rooms', { title: 'Deniz odası', category: 'Sohbet' }, a.session), 200, 'oda aç');
    const before = await holds(a.id);
    await del(a);
    const v = await got(enter(a.phone, a.device), 200, 'yeniden giriş');
    assert.deepEqual([v.isNew, v.user.id, v.user.name, v.user.publicNo, v.user.coins], [false, a.id, a.name, a.no, Number(before.coins)]);
    assert.deepEqual(await holds(a.id), before);
    const u = await row(a.id);
    assert.deepEqual([u.deleted_at, u.erase_at, u.erase_hold], [null, null, null]);
    assert.match(u.avatar_url, /\/x\.jpg$/, 'fotoğrafı döner');
    const seen = await got(call('GET', `/api/user?id=${a.id}`, null, b.session), 200, 'profil yine açık');
    assert.deepEqual([seen.user.name, seen.user.isFollowing], [a.name, true]);
    await got(call('POST', '/api/rooms/open', { room: room.id }, v.session), 200, 'odası açılır');
    const n = await notices(a.id);
    assert.equal(n.length, 1);
    assert.match(n[0].title, /iptal/);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal((await row(a.id)).name, a.name, 'silme taraması dokunmaz');
  });

  test('geri alınca yeniden silmek 7 günü baştan başlatır', async () => {
    const a = await member('Kararsız Kaan');
    await del(a);
    await q("UPDATE users SET erase_at = now() + interval '1 day' WHERE id = $1", [a.id]);
    const v = await got(enter(a.phone, a.device), 200, 'giriş');
    const again = await del({ session: v.session });
    assert.ok(Math.abs(Date.parse(again.eraseAt) - Date.now() - 7 * DAY) < 60_000);
  });

  test('askıdaki hesap girişle geri gelmez', async () => {
    const a = await member('Askıda Alp');
    await del(a);
    await q(
      "INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, expires_at, created_role) VALUES ($1, 'account_ban', 'account', 'spam', 'Spam', now() + interval '30 days', 'moderator')",
      [a.id],
    );
    const j = await got(enter(a.phone, a.device), 403, 'askıda');
    assert.equal(j.code, 'account_banned');
    assert.ok((await row(a.id)).erase_at, 'silinmeyi beklemeye devam eder');
  });
});

describe('Aynı anda iki istek', () => {
  test('iki silme isteği tek bekleme başlatır; adı kaybolmaz', async () => {
    const a = await member('İki Kez İpek');
    const r = await Promise.all([1, 2, 3].map(() => call('DELETE', '/api/me', null, a.session)));
    for (const [st] of r) assert.ok(st === 200 || st === 401, `yanıt ${st}`);
    assert.equal(r.some(([st]) => st === 200), true);
    const v = await got(enter(a.phone, a.device), 200, 'giriş');
    assert.equal(v.user.name, a.name);
  });
});

describe('Yeni uygulama: önce sorar', () => {
  test('giriş hesabı geri getirmez, tarihi ve geri alma anahtarını verir; Hesabımı geri al oturum açar', async () => {
    const a = await member('Soran Selin');
    const { eraseAt } = await del(a);
    const j = await got(enter(a.phone, a.device, { askRestore: true }), 403, 'soruyor');
    assert.deepEqual([j.code, j.eraseAt, typeof j.restoreToken], ['delete_pending', eraseAt, 'string']);
    assert.equal(j.session, undefined);
    assert.ok((await row(a.id)).erase_at, 'hâlâ bekliyor');
    await got(call('GET', '/api/me', null, j.restoreToken), 401, 'anahtar oturum değildir');

    const keys = await q("SELECT expires_at < now() + interval '25 hours' AS a_day FROM sessions WHERE user_id = $1", [a.id]);
    assert.deepEqual(keys.map((x) => x.a_day), [true], 'tek anahtar, bir gün geçerli');
    await got(call('POST', '/api/auth/restore', { restoreToken: rnd(24) }), 401, 'uydurma anahtar');
    const v = await got(call('POST', '/api/auth/restore', { restoreToken: j.restoreToken, deviceInfo: a.device, device: 'Deneme 5' }), 200, 'geri al');
    assert.deepEqual([v.user.id, v.user.name, v.isNew], [a.id, a.name, false]);
    await got(call('GET', '/api/me', null, v.session), 200, 'oturum açık');
    assert.equal((await got(call('POST', '/api/auth/restore', { restoreToken: j.restoreToken }), 401, 'ikinci kez')).code, 'restore_expired');
  });

  test('beklemeyen hesapta askRestore hiçbir şeyi değiştirmez', async () => {
    const a = await member('Sıradan Sude');
    const v = await got(enter(a.phone, a.device, { askRestore: true }), 200, 'giriş');
    assert.equal(v.user.id, a.id);
  });

  test('şifreyle giriş de sorar', async () => {
    const a = await member('Şifreli Şule');
    await got(call('POST', '/api/me/password', { password: GOOD }, a.session), 200, 'şifre');
    await del(a);
    const body = { login: a.no, password: GOOD, deviceInfo: a.device };
    const j = await got(call('POST', '/api/auth/password', { ...body, askRestore: true }, null, from()), 403, 'soruyor');
    assert.equal(j.code, 'delete_pending');
    assert.equal((await got(call('POST', '/api/auth/password', { ...body, password: 'Yanlış-sifre 1' }, null, from()), 400, 'yanlış şifre')).code, 'wrong_password');
    const v = await got(call('POST', '/api/auth/password', body, null, from()), 200, 'eski uygulama');
    assert.equal(v.user.id, a.id);
  });

  test('aynı anda iki giriş hesabı bir kez geri alır', async () => {
    const a = await member('Çift Çınar');
    await got(call('POST', '/api/me/password', { password: GOOD }, a.session), 200, 'şifre');
    await del(a);
    const body = { login: a.no, password: GOOD, deviceInfo: a.device };
    const r = await Promise.all([1, 2, 3].map(() => call('POST', '/api/auth/password', body, null, from())));
    assert.deepEqual(r.map(([st]) => st), [200, 200, 200]);
    assert.equal((await notices(a.id)).filter((n) => /iptal/.test(n.title)).length, 1);
  });
});

describe('Beklerken ona bağlı kalanlar', () => {
  test('aynı telefonda başka numarayla yeni hesap açılmaz, silinme günü söylenir; silinince açılır', async () => {
    const a = await member('Telefonlu Tuna');
    const { eraseAt } = await del(a);
    const j = await got(enter(phoneNo(), a.device), 409, 'ikinci hesap');
    assert.equal(j.code, 'device_has_account');
    assert.equal(j.eraseAt, eraseAt);
    assert.match(j.error, /silinmeyi bekle/);
    await due(a.id);
    await until(async () => (await row(a.id)).erase_at === null, 'silinme');
    const v = await got(enter(phoneNo(), a.device), 200, 'yeni hesap');
    assert.equal(v.isNew, true);
  });

  test('soran her giriş önceki anahtarı geçersiz kılar', async () => {
    const a = await member('Yeniden Yeliz');
    await del(a);
    const one = await got(enter(a.phone, a.device, { askRestore: true }), 403, 'ilk');
    const two = await got(enter(a.phone, a.device, { askRestore: true }), 403, 'ikinci');
    await got(call('POST', '/api/auth/restore', { restoreToken: one.restoreToken }), 401, 'eski anahtar');
    await got(call('POST', '/api/auth/restore', { restoreToken: two.restoreToken }), 200, 'yeni anahtar');
  });

  test('hafta beklerken kapanırsa haftalık bonus yine yazılır', async () => {
    const [admin, host, gifter] = [await member('Merkez Mine'), await member('Yayıncı Yasemin'), await member('Hediyeci Hakan')];
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    // Yönetim yayıncısı: a woman in no agency, signed up 5 days ago (host-bonus.test.mjs).
    await q("UPDATE users SET gender = 'Kadın', created_at = now() - interval '5 days' WHERE id = $1", [host.id]);
    await h.credit(gifter.id, 60_000);
    await got(call('POST', '/api/gifts/send', { to: host.id, giftId: 'g5', count: 50, ref: rnd(10) }, gifter.session), 200, 'hediye');
    await del(host);
    const at = new Date(Date.now() + 7 * DAY).toISOString();
    await got(call('POST', '/api/admin/host-bonus/run', { at }, admin.session), 200, 'hafta kapanır');
    assert.equal((await q('SELECT 1 FROM host_bonuses WHERE user_id = $1', [host.id])).length, 1);
    const v = await got(enter(host.phone, host.device), 200, 'geri döner');
    assert.equal(v.user.diamonds, Number((await holds(host.id)).diamonds));
    assert.equal((await q("SELECT 1 FROM team_notices WHERE target = $1 AND title LIKE '%Haftalık Bonus%'", [host.id])).length, 1, 'bonus mesajı da döner');
  });

  test('bağ sürer; hesap silinince biter', async () => {
    const [a, b] = [await member('Bağlı Bade'), await member('Bağlı Barış')];
    await h.credit(a.id, 50_000);
    const bond = (await got(call('POST', '/api/bonds/request', { to: b.id, kind: 'kanka', ref: rnd(8) }, a.session), 200, 'bağ iste')).bond.id;
    await got(call('POST', '/api/bonds/respond', { id: bond, accept: true }, b.session), 200, 'kabul');
    await del(a);
    await new Promise((r) => setTimeout(r, 700));
    assert.equal((await q('SELECT status FROM bonds WHERE id = $1', [bond]))[0].status, 'active', 'beklerken bitmez');
    await due(a.id);
    await until(async () => (await q('SELECT status FROM bonds WHERE id = $1', [bond]))[0].status === 'ended', 'silinince biter');
  });
});

describe('7 gün dolunca', () => {
  test('bugünkü silme çalışır; aynı numara yeni ve boş hesap açar', async () => {
    const [a, b] = [await member('Giden Gizem'), await member('Kalan Kerem')];
    await follow(a, b);
    await got(call('POST', '/api/messages', { to: b.id, text: 'Hoşça kal, görüşürüz', ref: rnd(10) }, a.session), 200, 'mesaj');
    await del(a);
    await due(a.id);
    await until(async () => (await row(a.id)).erase_at === null, 'silinme');
    const u = await row(a.id);
    assert.deepEqual([u.name, u.phone, u.avatar_url, u.erase_hold], ['Silinmiş hesap', null, null, null]);
    assert.ok(u.deleted_at);
    assert.equal((await q('SELECT 1 FROM messages WHERE sender = $1', [a.id])).length, 0);
    assert.equal((await q('SELECT 1 FROM follows WHERE follower = $1', [a.id])).length, 0);
    const v = await got(enter(a.phone, a.device), 200, 'aynı numara');
    assert.equal(v.isNew, true);
    assert.notEqual(v.user.id, a.id);
  });

  test('süresi dolmuş hesaba tam o anda giriş: ya geri gelir ya yeni hesap açılır, yarım kalmaz', async () => {
    for (let i = 0; i < 4; i++) {
      const a = await member(`Yarış ${i}`);
      await got(call('POST', '/api/me/password', { password: GOOD }, a.session), 200, 'şifre');
      await del(a);
      const [, [st]] = await Promise.all([due(a.id), call('POST', '/api/auth/password', { login: a.no, password: GOOD, deviceInfo: a.device }, null, from())]);
      await new Promise((r) => setTimeout(r, 400));
      const u = await row(a.id);
      if (st === 200) assert.deepEqual([u.name, u.deleted_at, u.phone], [`Yarış ${i}`, null, a.phone], 'geri geldi');
      else assert.deepEqual([u.name, u.phone, u.erase_at], ['Silinmiş hesap', null, null], `silindi (${st})`);
    }
  });
});

describe('Panel', () => {
  const SUPER = { id: 71, email: 'super@panel.test', name: 'Süper Kişi', role: 'super_admin', perms: ['app.users'] };
  const panel = async (method, path, body) => {
    const r = await fetch(h.base + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify(SUPER)).toString('base64url') },
      body: body ? JSON.stringify(body) : undefined,
    });
    return [r.status, await r.json()];
  };

  test('bekleyenler: kim, ne zaman istedi, ne zaman silinecek, neyi var; sırası gelen önce', async () => {
    const [a, b] = [await member('Listede Lale'), await member('Listede Levent')];
    await h.credit(a.id, 250);
    const { coins } = await holds(a.id);
    await del(a);
    await del(b);
    await q("UPDATE users SET erase_at = now() + interval '2 days' WHERE id = $1", [b.id]);
    const j = await got(panel('GET', '/api/admin/users/deleting'), 200, 'liste');
    const mine = j.users.filter((x) => [a.no, b.no].includes(x.publicNo));
    assert.deepEqual(mine.map((x) => x.name), ['Listede Levent', 'Listede Lale']);
    const x = mine[1];
    assert.equal(x.coins, Number(coins));
    assert.ok(Date.parse(x.requestedAt) <= Date.now() && Date.parse(x.eraseAt) > Date.now());
    assert.deepEqual([x.diamonds, x.agency, x.family, x.withdrawals], [0, null, null, 0]);
    assert.ok(j.total >= 2);
    assert.equal(j.days, 7);
    const plain = await member('Sıradan Üye');
    await got(call('GET', '/api/admin/users/deleting', null, plain.session), 403, 'üyeye kapalı');
  });

  test('yöneticinin sildiği hesap beklemez', async () => {
    const a = await member('Yönetici Sildi');
    await got(panel('POST', '/api/admin/users/delete', { id: a.id }), 200, 'panelden sil');
    const u = await row(a.id);
    assert.deepEqual([u.name, u.phone, u.erase_at], ['Silinmiş hesap', null, null]);
  });
});
