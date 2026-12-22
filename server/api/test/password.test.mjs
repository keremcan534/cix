// Hesap şifresi (password.mjs, auth.mjs, docs/SIFRE.md): set after an SMS sign-in, signing in with it, how often it may
// be tried, changing it, and where it must never show. Made-up people and numbers only.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { hashPassword, passwordMatches, passwordProblem } from '../password.mjs';
import { rnd, startApi } from './harness.mjs';

const REVIEW_PHONE = '+905000000009';
const REVIEW_CODE = '135791';
const GOOD = 'Mavi-kedi 47';
// Expo's push service, stood in for: [token, body] of every push sent.
const pushes = [];
const expo = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  const batch = JSON.parse(body);
  for (const m of batch) pushes.push([m.to, m.body]);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: rnd(4) })) }));
});
await new Promise((r) => expo.listen(0, '127.0.0.1', r));
after(() => {
  expo.closeAllConnections();
  expo.close();
});
const h = startApi({
  PUSH_ENABLED: '1',
  PUSH_URL: `http://127.0.0.1:${expo.address().port}/push`,
  SMS_PROVIDER: 'log',
  PHONE_SIGN_IN: '1',
  OTP_REVIEW_PHONE: REVIEW_PHONE,
  OTP_REVIEW_CODE: REVIEW_CODE,
  OTP_IP_PER_HOUR: '1000',
  AGENCY_JOBS: '0',
});
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const phoneNo = () => `+90532${String(crypto.randomInt(0, 1e7)).padStart(7, '0')}`;
const handset = (more = {}) => ({ installId: rnd(24), hardwareId: rnd(8), platform: 'android', model: 'Deneme 5', os: '14', app: '1.2.8', ...more });
let lastIp = 0;
/** A connection of its own, so one test's wrong guesses never count in another's. */
const from = (ip = `10.9.${lastIp >> 8}.${lastIp++ & 255}`) => ({ 'x-forwarded-for': ip });

async function sms(phone, deviceInfo, headers = from()) {
  const at = h.logs.length;
  const [st, j] = await call('POST', '/api/auth/otp/start', { phone }, null, headers);
  assert.equal(st, 200, j.error);
  const code = (await h.waitLog(new RegExp(`^otp \\${phone} \\d{6}$`), at)).split(' ')[2];
  // The wait between two codes to one number is not what is tested here.
  await q("UPDATE otp_codes SET sent_at = sent_at - interval '2 minutes' WHERE target = $1", [phone]);
  const [vs, v] = await call('POST', '/api/auth/otp/verify', { phone, code, challenge: j.challenge, deviceInfo }, null, headers);
  assert.equal(vs, 200, v.error);
  return v;
}
/** Someone who signed up by SMS and set GOOD as their password. */
async function member({ password = GOOD } = {}) {
  const phone = phoneNo();
  const device = handset();
  const v = await sms(phone, device);
  if (password) {
    const [st, j] = await call('POST', '/api/me/password', { password }, v.session);
    assert.equal(st, 200, j.error);
  }
  return { phone, device, session: v.session, id: v.user.id, no: v.user.publicNo };
}
const enter = (login, password, deviceInfo = handset(), headers = from()) => call('POST', '/api/auth/password', { login, password, deviceInfo }, null, headers);
const age = (session) => q("UPDATE sessions SET created_at = now() - interval '11 minutes' WHERE token_hash = $1", [sha(session)]);
const notices = async (id) => (await q("SELECT title, body FROM team_notices WHERE target = $1 AND category = 'security' ORDER BY id", [id]));

describe('Hangi şifreler olur', () => {
  const u = { public_no: '10123412', phone: '+905321234567', name: 'Defne Su' };
  test('kısa, yalnız rakam, sıralı, bilinen söz, kendi ID / numara / adı reddedilir', () => {
    for (const p of [undefined, 12345678, '', 'kısa1', 'x'.repeat(65), ' Mavi-kedi 47', '12345678', '01011990', '0532 123 45 67', 'aaaaaaaa', 'abababab', 'abcd1234', 'qwerty123', 'asdfghjkl', '87654321a', 'Password1', 'Pa55w0rd!', 'şifre1234', 'ŞİFRE1234', 'Fenerbahçe1907', 'galatasaray', 'seniseviyorum', 'similarclub1', 'x10123412', 'a5321234567', 'DefneSu1995'])
      assert.ok(passwordProblem(p, u), `kabul edildi: ${p}`);
  });
  test('sıradan iyi şifreler geçer', () => {
    for (const p of [GOOD, 'çayBahçesi9', 'yagmur.damla', 'Kahve2Fincan', 'правда-мир', 'uzun ama kolay bir cümle']) assert.equal(passwordProblem(p, u), null, p);
  });
  test('özet her seferinde ayrı tuzla; doğru şifre tutar, klavye farkı bozmaz, özet yoksa hayır', async () => {
    const [a, b] = await Promise.all([hashPassword('é-bahçe 9x'), hashPassword('é-bahçe 9x')]);
    assert.notEqual(a, b);
    assert.match(a, /^scrypt\$32768\$8\$3\$/);
    assert.equal(await passwordMatches('e\u0301-bahçe 9x', a), true);
    assert.equal(await passwordMatches('e-bahçe 9x', a), false);
    assert.equal(await passwordMatches('é-bahçe 9x', null), false);
  });
});

describe('Şifre belirleme', () => {
  test('SMS girişi şifre ister (needsPassword); belirlenince ID ya da telefonla SMS’siz girilir', async () => {
    const phone = phoneNo();
    const device = handset();
    const v = await sms(phone, device);
    assert.deepEqual([v.isNew, v.needsPassword, v.user.hasPassword], [true, true, false]);
    const [ws, w] = await call('POST', '/api/me/password', { password: 'sifre123' }, v.session);
    assert.deepEqual([ws, w.code], [400, 'weak_password']);
    const [st, j] = await call('POST', '/api/me/password', { password: GOOD }, v.session);
    assert.equal(st, 200, j.error);
    assert.equal(j.user.hasPassword, true);
    assert.equal((await call('GET', '/api/me', null, v.session))[1].user.hasPassword, true, 'oturum sürer');

    const no = v.user.publicNo;
    for (const login of [no, `ID ${no.slice(0, 4)} ${no.slice(4)}`, phone, `0${phone.slice(3)}`, phone.slice(3)]) {
      const [s, r] = await enter(login, GOOD, device);
      assert.equal(s, 200, `${login}: ${r.error}`);
      assert.deepEqual([r.user.id, r.user.hasPassword], [v.user.id, true]);
      assert.equal((await call('GET', '/api/me', null, r.session))[0], 200);
    }
    const again = await sms(phone, device);
    assert.deepEqual([again.isNew, again.needsPassword], [false, false], 'şifresi olana sorulmaz');
  });

  test('inceleme numarasından şifre istenmez, kodu çalışmaya devam eder', async () => {
    const [, j] = await call('POST', '/api/auth/otp/start', { phone: REVIEW_PHONE }, null, from());
    const [st, v] = await call('POST', '/api/auth/otp/verify', { phone: REVIEW_PHONE, code: REVIEW_CODE, challenge: j.challenge, deviceInfo: handset() }, null, from());
    assert.equal(st, 200, v.error);
    assert.equal(v.needsPassword, false);
  });

  test('eski oturum şifre ekleyemez; değiştirmek için eski şifre ya da yeni giriş gerekir', async () => {
    const a = await member({ password: null });
    await age(a.session);
    assert.equal((await call('POST', '/api/me/password', { password: GOOD }, a.session))[1].code, 'reauth_required');

    const b = await member();
    await age(b.session);
    assert.equal((await call('POST', '/api/me/password', { password: 'Yesil-kus 12' }, b.session))[1].code, 'reauth_required');
    const [ws, w] = await call('POST', '/api/me/password', { password: 'Yesil-kus 12', current: 'baska bir sey' }, b.session);
    assert.deepEqual([ws, w.code], [400, 'wrong_password']);
    assert.equal((await call('POST', '/api/me/password', { password: 'Yesil-kus 12', current: GOOD }, b.session))[0], 200);
    assert.equal((await enter(b.no, GOOD, b.device))[0], 400, 'eski şifre bitti');
    assert.equal((await enter(b.no, 'Yesil-kus 12', b.device))[0], 200);
  });

  test('eski şifre denemesi de sınırlı: 10 yanlıştan sonra doğrusu da 429', async () => {
    const a = await member();
    await age(a.session);
    for (let i = 0; i < 10; i++) assert.equal((await call('POST', '/api/me/password', { password: 'Yesil-kus 12', current: `yanlis ${i}` }, a.session))[0], 400);
    assert.equal((await call('POST', '/api/me/password', { password: 'Yesil-kus 12', current: GOOD }, a.session))[0], 429);
  });

  test('değişince diğer oturumlar (site mağazası da) kapanır, bu oturum kalır, bildirim gider', async () => {
    const a = await member();
    const other = rnd(32);
    const store = rnd(32);
    for (const [t, scope] of [[other, 'full'], [store, 'store']]) await q("INSERT INTO sessions (token_hash, user_id, expires_at, scope) VALUES ($1, $2, now() + interval '1 day', $3)", [sha(t), a.id, scope]);
    assert.equal((await call('GET', '/api/me', null, other))[0], 200);
    assert.equal((await call('POST', '/api/me/password', { password: 'Yesil-kus 12', current: GOOD }, a.session))[0], 200);
    assert.equal((await call('GET', '/api/me', null, other))[1].code, 'signed_in_elsewhere');
    assert.equal((await q('SELECT 1 FROM sessions WHERE token_hash = $1', [sha(store)])).length, 0);
    assert.equal((await call('GET', '/api/me', null, a.session))[0], 200);
    const n = await notices(a.id);
    assert.deepEqual(n.map((x) => x.title), ['Şifren hazır', 'Şifren değişti']);
    assert.ok(n[0].body.includes(a.no));
    assert.deepEqual((await q("SELECT action FROM audit_events WHERE actor = $1 AND action LIKE 'password%' ORDER BY id", [a.id])).map((x) => x.action), ['password_set', 'password_changed']);
  });

  test('aynı anda iki değişiklikten biri kalır; kalan şifre çalışır', async () => {
    const a = await member();
    const picks = ['Yesil-kus 12', 'Sari-balik 34'];
    const r = await Promise.all(picks.map((password) => call('POST', '/api/me/password', { password }, a.session)));
    const won = picks.filter((_, i) => r[i][0] === 200);
    assert.ok(won.length >= 1 && r.every(([s]) => s === 200 || s === 409), JSON.stringify(r.map(([s]) => s)));
    const works = await Promise.all(picks.map((p) => enter(a.no, p, a.device)));
    assert.equal(works.filter(([s]) => s === 200).length, 1);
  });
});

describe('Şifreyle giriş', () => {
  test('yanlış şifre, olmayan ID ve şifresiz hesap aynı cevabı alır; boş alan 400', async () => {
    const a = await member();
    const bare = await member({ password: null });
    const answers = await Promise.all([enter(a.no, 'yanlis bir sey'), enter('99999999', 'yanlis bir sey'), enter(bare.no, 'yanlis bir sey'), enter(phoneNo(), 'yanlis bir sey')]);
    for (const x of answers) assert.deepEqual(x, answers[0]);
    assert.deepEqual([answers[0][0], answers[0][1].code], [400, 'wrong_password']);
    for (const [login, password] of [['', GOOD], ['12', GOOD], [null, GOOD], [{ no: 1 }, GOOD], [a.no, ''], [a.no, null], [a.no, ['x']]]) assert.equal((await enter(login, password))[0], 400);
  });

  test('olmayan ID de aynı işi yapar: süreler yakın', async () => {
    const a = await member();
    const time = async (login) => {
      const all = [];
      for (let i = 0; i < 5; i++) {
        const t = performance.now();
        await enter(login, 'yanlis bir sey');
        all.push(performance.now() - t);
      }
      return all.sort((x, y) => x - y)[2];
    };
    const real = await time(a.no);
    const none = await time('99999998');
    assert.ok(none > real / 3 && none < real * 3, `gerçek ${real.toFixed(0)} ms, olmayan ${none.toFixed(0)} ms`);
  });

  test('bir bağlantıdan 10 yanlıştan sonra kilit; başka bağlantı, hesabın kendi telefonu ve SMS açık kalır', async () => {
    const a = await member();
    const bad = from();
    // Sent together: the count comes before the check, so none slips through.
    const r = await Promise.all(Array.from({ length: 14 }, (_, i) => enter(a.no, `yanlis ${i}`, handset(), bad)));
    assert.deepEqual([r.filter(([s]) => s === 400).length, r.filter(([s]) => s === 429).length], [10, 4]);
    const [st, j] = await enter(a.no, GOOD, handset(), bad);
    assert.deepEqual([st, j.code], [429, 'password_locked']);
    assert.match(j.error, /1[45] dakika sonra/);
    assert.equal((await enter(a.no, GOOD, a.device, bad))[0], 200, 'kendi telefonu, aynı bağlantıdan');
    assert.equal((await enter(a.no, GOOD, handset()))[0], 200, 'başka bağlantı');
    assert.equal((await sms(a.phone, a.device, bad)).user.id, a.id, 'SMS ile giriş');
    // An ID nobody has is locked the same way: the lock says nothing about it.
    const bad2 = from();
    for (let i = 0; i < 10; i++) await enter('99999997', `yanlis ${i}`, handset(), bad2);
    assert.equal((await enter('99999997', GOOD, handset(), bad2))[0], 429);
  });

  test('her yerden toplam 50 yanlış hesabı yabancı telefona kapatır, sahibine kapatmaz; telefon numarasındaki kilit ID’de görünmez', async () => {
    const a = await member();
    await Promise.all(Array.from({ length: 5 }, async () => {
      const ip = from();
      for (let i = 0; i < 10; i++) assert.equal((await enter(a.phone, `yanlis ${i}`, handset(), ip))[0], 400);
    }));
    assert.equal((await enter(a.phone, GOOD))[0], 429, 'yabancı telefon');
    assert.equal((await enter(a.no, 'yanlis bir sey'))[0], 400, 'ID ayrı sayılır');
    assert.equal((await enter(a.phone, GOOD, a.device))[0], 200, 'kendi telefonu');
    assert.equal((await sms(a.phone, a.device)).user.id, a.id, 'SMS ile giriş');
    await q("UPDATE otp_failures SET window_start = now() - interval '25 hours' WHERE fails >= 50");
    assert.equal((await enter(a.phone, GOOD))[0], 200, 'bir gün sonra');
  });

  test('bir bağlantıdan çok ID denenirse 60 yanlışta durur; doğru şifre sayılmaz', async () => {
    const a = await member();
    const ip = from();
    for (let i = 0; i < 3; i++) assert.equal((await enter(a.no, GOOD, handset(), ip))[0], 200);
    const r = await Promise.all(Array.from({ length: 62 }, (_, i) => enter(String(88000000 + i), 'yanlis bir sey', handset(), ip)));
    assert.equal(r.filter(([s]) => s === 429).length + r.filter(([s]) => s === 503).length, 2);
    assert.equal((await enter(a.no, GOOD, handset(), ip))[0], 429);
  });

  test('yeni telefondan giriş kod istemez, eski telefonu kapatır, hesaba bildirir; tanınan telefonda bildirim yok', async () => {
    const a = await member();
    const phone = handset({ model: 'Yeni Telefon 9' });
    const [st, r] = await enter(a.no, GOOD, phone);
    assert.equal(st, 200, r.error);
    assert.equal((await call('GET', '/api/me', null, a.session))[1].code, 'signed_in_elsewhere');
    let n = (await notices(a.id)).filter((x) => x.title.includes('yeni bir telefondan'));
    assert.equal(n.length, 1);
    assert.match(n[0].body, /Telefon: Yeni Telefon 9/);
    assert.equal((await enter(a.no, GOOD, phone))[0], 200);
    assert.equal((await enter(a.no, GOOD, a.device))[0], 200);
    n = (await notices(a.id)).filter((x) => x.title.includes('yeni bir telefondan'));
    assert.equal(n.length, 1);
  });

  test('güvenlik bildirimi, yeni girişin kapattığı eski telefona da gelir; daha eskisine gelmez', async () => {
    const a = await member();
    const phone = async (session) => {
      const token = `ExponentPushToken[${rnd(16)}]`;
      const [st, j] = await call('POST', '/api/push/register', { token, platform: 'android' }, session);
      assert.equal(st, 200, j.error);
      return token;
    };
    const old = await phone(a.session);
    const got = async (token, body) => {
      for (let i = 0; i < 100 && !pushes.some((p) => p[0] === token && p[1] === body); i++) await new Promise((r) => setTimeout(r, 30));
      return pushes.some((p) => p[0] === token && p[1] === body);
    };
    const [st, j] = await enter(a.no, GOOD);
    assert.equal(st, 200, j.error);
    assert.ok(await got(old, 'Hesabına yeni bir telefondan giriş yapıldı'));
    await q("UPDATE sessions SET replaced_at = now() - interval '2 days' WHERE token_hash = $1", [sha(a.session)]);
    const now = await phone(j.session);
    assert.equal((await call('POST', '/api/me/password', { password: 'Yesil-defter 42', current: GOOD }, j.session))[0], 200);
    assert.ok(await got(now, 'Şifren değişti'));
    assert.ok(!pushes.some((p) => p[0] === old && p[1] === 'Şifren değişti'));
  });

  test('şifreyle açılan oturum hesabı taşıyamaz, silemez; SMS ile açılan yapabilir', async () => {
    const a = await member();
    const [st, j] = await enter(a.no, GOOD);
    assert.equal(st, 200, j.error);
    for (const [method, path, body] of [
      ['POST', '/api/me/phone/start', { phone: phoneNo() }],
      ['POST', '/api/me/password', { password: 'Yesil-defter 42' }],
      ['DELETE', '/api/me', { confirm: true }],
    ]) {
      const [s, r] = await call(method, path, body, j.session);
      assert.deepEqual([s, r.code], [403, 'reauth_required'], path);
      assert.match(r.error, /SMS koduyla/);
    }
    assert.equal((await call('POST', '/api/me/password', { password: 'Yesil-defter 42', current: GOOD }, j.session))[0], 200, 'eski şifreyi bilen değiştirir');
    const back = await sms(a.phone, a.device);
    assert.equal(back.user.id, a.id, 'sahibi SMS ile hesabını geri alır');
    assert.equal((await call('POST', '/api/me/password', { password: 'Mor-bisiklet 9' }, back.session))[0], 200);
    assert.equal((await call('GET', '/api/me', null, j.session))[0], 401, 'şifreyle girenin oturumu kapanır');
  });

  test('emülatör ve yasak ortak yoldan geçer: emülatör 403, yasaklı hesap yalnız doğru şifreyle yasağını görür', async () => {
    const a = await member();
    const [es, e] = await enter(a.no, GOOD, handset({ emu: ['qemu'] }));
    assert.deepEqual([es, e.code], [403, 'emulator_blocked']);
    assert.equal((await q("SELECT count(*)::int AS n FROM device_env_refusals WHERE user_id = $1 AND route = 'password'", [a.id]))[0].n, 1);
    const admin = await h.account('Yetkili', 'admin');
    const [bs, b] = await call('POST', '/api/admin/ban', { user: a.id, days: 3, reason: 'other' }, admin.session);
    assert.equal(bs, 200, b.error);
    const [ws, w] = await enter(a.no, 'yanlis bir sey');
    assert.deepEqual([ws, w.code], [400, 'wrong_password'], 'yanlış şifre yasağı söylemez');
    const [st, j] = await enter(a.no, GOOD, a.device);
    assert.deepEqual([st, j.code], [403, 'account_banned']);
    assert.ok(j.appealSession);
  });

  test('hesap silinince şifre de silinir; şifre özeti cevaplarda, veri kopyasında ve günlükte yok', async () => {
    const a = await member();
    const { hash } = (await q('SELECT hash FROM user_passwords WHERE user_id = $1', [a.id]))[0];
    const said = [await call('GET', '/api/me', null, a.session), await call('GET', '/api/sessions', null, a.session), await call('GET', '/api/me/export', null, a.session)];
    assert.equal(said[2][0], 200, said[2][1].error);
    const text = JSON.stringify(said) + h.logs.join('\n') + JSON.stringify(await q('SELECT detail FROM audit_events'));
    for (const secret of [GOOD, hash, hash.split('$')[5], 'scrypt$']) assert.equal(text.includes(secret), false);
    assert.equal((await call('DELETE', '/api/me', {}, a.session))[0], 200);
    assert.equal((await q('SELECT 1 FROM user_passwords WHERE user_id = $1', [a.id])).length, 0);
    const [st, j] = await enter(a.no, GOOD);
    assert.deepEqual([st, j.code], [400, 'wrong_password']);
  });
});
