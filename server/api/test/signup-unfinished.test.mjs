// Yarım kalan kayıt (signup-unfinished.mjs, owners, 29 Dec 2026): the account is opened at the sign-in, before the form
// that asks gender and birth date. Left there it is no member: in no count and no list, and erased after 24 hours.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ ACCOUNT_ERASE_SWEEP_MS: '200', PHONE_SIGN_IN: '1', SMS_PROVIDER: 'log', ONE_ACCOUNT_PER_DEVICE: '1', OTP_IP_PER_HOUR: '1000' });
const { call } = h;
const sql = (q, p) => h.sql.query(q, p);
const row = async (id) => (await sql('SELECT * FROM users WHERE id = $1', [id])).rows[0];
const until = async (check, what, ms = 8000) => {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) assert.fail(`zaman aşımı: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
/** The app's phone sign-in: `phone` and the handset are the same person's each time. */
const signIn = async (phone, deviceInfo) => {
  const from = h.logs.length;
  const [st0, start] = await call('POST', '/api/auth/otp/start', { phone });
  assert.equal(st0, 200, start.error);
  const code = (await h.waitLog(new RegExp(`^otp \\${phone} \\d{6}$`), from)).split(' ')[2];
  const [st, j] = await call('POST', '/api/auth/otp/verify', { phone, code, challenge: start.challenge, name: 'Yeni Üye', deviceInfo });
  assert.equal(st, 200, j.error);
  return j;
};
/** Signed up `hours` ago and last seen then, `seen` hours ago. */
const age = async (id, hours, seen = hours) => {
  await sql('UPDATE sessions SET last_seen_at = now() - make_interval(hours => $2) WHERE user_id = $1', [id, seen]);
  await sql('UPDATE device_accounts SET last_seen_at = now() - make_interval(hours => $2) WHERE user_id = $1', [id, seen]);
  await sql('UPDATE users SET created_at = now() - make_interval(hours => $2) WHERE id = $1', [id, hours]);
};
const gone = async (id) => !!(await row(id)).deleted_at;
/** Waits for a sweep that began after now: an account made to go is gone. */
const swept = async () => {
  const x = await h.account('Süpürge');
  await age(x.user.id, 30);
  await until(() => gone(x.user.id), 'tarama');
};

describe('Yarım kalan kayıt', () => {
  test('24 saat dolunca silinir; aynı telefonla yeniden kaydolan yeni hesap ve hoş geldin jetonu alır', async () => {
    const key = `+90532${String(crypto.randomInt(0, 1e7)).padStart(7, '0')}`;
    const dev = { installId: rnd(20), hardwareId: rnd(8), platform: 'android', model: 'Pixel 9', os: 'Android 15', app: '1.2.11' };
    const a = await signIn(key, dev);
    assert.equal(Number((await row(a.user.id)).coins), 100, 'hoş geldin jetonu');
    await age(a.user.id, 23);
    await swept();
    assert.equal(await gone(a.user.id), false, '24 saat dolmadan silinmez');

    await age(a.user.id, 25);
    await until(() => gone(a.user.id), 'yarım kayıt silinsin');
    assert.equal((await call('GET', '/api/me', null, a.session))[0], 401, 'oturumu kapandı');
    const log = await sql("SELECT detail FROM audit_events WHERE action = 'signup_unfinished' AND target = $1", [a.user.id]);
    assert.equal(log.rowCount, 1, 'kaydı tutulur');

    const b = await signIn(key, dev);
    assert.notEqual(b.user.id, a.user.id);
    assert.equal(b.isNew, true);
    assert.equal(Number((await row(b.user.id)).coins), 100, 'ilk hesabı hiç kullanmadı: jetonunu yine alır');
  });

  test('formu dolduran, şu an formda olan ya da uygulamada bir şey yapmış kişi silinmez', async () => {
    const make = async (name, prepare, seen) => {
      const x = await h.account(name);
      await prepare?.(x.user.id);
      await age(x.user.id, 48, seen);
      return [name, x.user.id];
    };
    const other = (await h.account('Öteki')).user.id;
    const kept = [
      await make('Tamam', (id) => sql("UPDATE users SET gender = 'Erkek', birth_date = '1995-01-01' WHERE id = $1", [id])),
      await make('Yalnız cinsiyet', (id) => sql("UPDATE users SET gender = 'Kadın' WHERE id = $1", [id])),
      await make('Yalnız doğum tarihi', (id) => sql("UPDATE users SET birth_date = '1995-01-01' WHERE id = $1", [id])),
      await make('Az önce geldi', null, 0),
      await make('Yetkili', (id) => sql("UPDATE users SET role = 'moderator' WHERE id = $1", [id])),
      await make('Jetonu var', (id) => h.credit(id, 500)),
      await make('Yazmış', (id) => sql("INSERT INTO messages (sender, recipient, body, ref) VALUES ($1, $2, 'selam', 'yarim-1')", [id, other])),
      await make('Odası var', (id) => sql("INSERT INTO rooms (owner, title) VALUES ($1, 'Oda')", [id])),
      await make('Ajansı var', (id) => sql("INSERT INTO agencies (code, name, level, owner_id, status) VALUES ('YRM1', 'Yarım', 1, $1, 'pending')", [id])),
    ];
    await swept();
    await swept();
    for (const [name, id] of kept) assert.equal(await gone(id), false, name);
  });

  test('sayılara girmez, ayrı sayılır; Keşfet ve kullanıcı aramasında ayrılır', async () => {
    const admin = await h.account('Yönetici', 'admin');
    const read = async () => (await call('GET', '/api/admin/users/summary', null, admin.session))[1];
    const before = await read();
    const half = await h.account('Yarım Kişi');
    const full = await h.account('Tam Kişi');
    await sql("UPDATE users SET gender = 'Kadın', birth_date = '1995-01-01' WHERE id = $1", [full.user.id]);
    const after = await read();
    assert.equal(after.users.total - before.users.total, 1);
    assert.equal(after.users.today - before.users.today, 1);
    assert.equal(after.users.unfinished - before.users.unfinished, 1);
    assert.equal(after.active.today - before.active.today, 1);

    const me = await h.account('Bakan');
    await sql("UPDATE users SET gender = 'Erkek', birth_date = '1995-01-01', city = 'İzmir' WHERE id = $1", [me.user.id]);
    await sql("UPDATE users SET city = 'İzmir' WHERE id = ANY($1::uuid[])", [[half.user.id, full.user.id]]);
    for (const list of ['home', 'new', 'near']) {
      const [st, j] = await call('GET', `/api/discover?list=${list}`, null, me.session);
      assert.equal(st, 200, JSON.stringify(j));
      const ids = JSON.stringify(j);
      assert.ok(ids.includes(full.user.id), `${list}: üye görünür`);
      assert.ok(!ids.includes(half.user.id), `${list}: yarım kayıt görünmez`);
    }
    const [, found] = await call('GET', `/api/admin/users?q=${encodeURIComponent('Kişi')}`, null, admin.session);
    assert.deepEqual(Object.fromEntries(found.users.map((u) => [u.name, u.unfinished])), { 'Yarım Kişi': true, 'Tam Kişi': false });
  });
});
