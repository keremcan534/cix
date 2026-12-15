// Panel › Kullanıcılar › Aile beklemesi (owners, 15 Dec 2026): a person's wait after leaving a family (families.mjs
// leave: everyone 24 hours, a streamer 90 days for other families) is shown in the users list (familyWait) and lifted by
// staff with a reason (POST /api/admin/families/cooldown/reset, family-admin.mjs); an audit row keeps the old values.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', LIVE_POLL_MS: '100' });
const { call, signUp } = h;
const ref = () => `t${rnd(8)}`;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, msg = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = async (p, code, match) => {
  const [st, j] = await p;
  assert.equal(st, code, JSON.stringify(j).slice(0, 200));
  if (match) assert.match(j.error, match);
  return j;
};
/** A family led by `owner`, open to anyone. */
async function familyOf(owner) {
  await h.credit(owner.user.id, 5000, { channel: 'google' });
  const f = await ok(call('POST', '/api/families', { name: `Aile ${rnd(3)}`, ref: ref(), price: 5000 }, owner.session));
  await q("UPDATE families SET join_mode = 'open' WHERE id = $1", [f.family.id]);
  return f.family;
}
const reset = (body, s) => call('POST', '/api/admin/families/cooldown/reset', body, s.session);
const listed = async (s) => (await ok(call('GET', `/api/admin/users?q=${s.user.id}`, null, admin.session))).users.find((u) => u.id === s.user.id);

let admin, f1, f2;
describe('aile beklemesini sıfırlama', () => {
  test('hazırlık', async () => {
    admin = await signUp('Merkez');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    await h.setLive({ family_found_min_level: 0, family_found_min_days: 0, family_rejoin_hours: 24 });
    f1 = await familyOf(await signUp('Lider A'));
    f2 = await familyOf(await signUp('Lider B'));
  });

  test('ayrılan bekler; yetkisiz ve nedensiz sıfırlama reddedilir; sıfırlanınca katılabilir ve denetimde eski değerler kalır', async () => {
    const a = await signUp('Kişi A');
    await ok(call('POST', '/api/family/join', { id: f1.id }, a.session));
    await ok(call('POST', '/api/family/leave', {}, a.session));
    await refused(call('POST', '/api/family/join', { id: f2.id }, a.session), 409, /katılamazsın/);
    const shown = (await listed(a)).familyWait;
    assert.equal(shown.until, null);
    assert.ok(new Date(shown.anyUntil) > new Date(Date.now() + 23 * 3600_000));
    assert.equal(shown.family.id, String(f1.id));

    const other = await signUp('Sıradan');
    await refused(reset({ user: a.user.id, reason: 'Yanlış aile' }, other), 403);
    await refused(reset({ user: a.user.id }, admin), 400, /Gerekçe/);
    await refused(reset({ user: a.user.id, reason: '  ' }, admin), 400, /Gerekçe/);
    await refused(reset({ user: '00000000', reason: 'Yanlış aile' }, admin), 404);
    assert.equal((await q('SELECT count(*)::int AS n FROM family_cooldowns WHERE user_id = $1', [a.user.id]))[0].n, 1, 'red bir şey silmez');

    const r = await ok(reset({ user: a.user.id, reason: 'Yanlış aileye girdi' }, admin));
    assert.equal(r.reset, true);
    assert.deepEqual({ ...r.before, anyUntil: !!r.before.anyUntil }, { family: { id: String(f1.id), name: f1.name }, until: null, anyUntil: true });
    const au = (await q("SELECT actor, target, detail FROM audit_events WHERE action = 'family.cooldown_reset' AND target = $1", [a.user.id]))[0];
    assert.equal(au.actor, admin.user.id);
    assert.equal(au.detail.reason, 'Yanlış aileye girdi');
    assert.deepEqual(au.detail.before, r.before);
    assert.equal(au.detail.after, null);
    assert.equal((await listed(a)).familyWait, null);
    await ok(call('POST', '/api/family/join', { id: f2.id }, a.session), 'sıfırlandıktan sonra');

    // Nothing left: a plain answer, no audit row.
    assert.deepEqual(await ok(reset({ user: a.user.id, reason: 'Yine' }, admin)), { reset: false, before: null });
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'family.cooldown_reset' AND target = $1", [a.user.id]))[0].n, 1);
  });

  test('yayıncının 90 günü 8 haneli ID ile sıfırlanır; süresi geçmiş satır "bekleme yok" sayılır', async () => {
    const b = await signUp('Kişi B');
    // A streamer's row as families.mjs leave writes it (the streamer rule itself is streamer-rule.test.mjs's).
    await q("INSERT INTO family_cooldowns (user_id, family_id, until, any_until) VALUES ($1, $2, now() + interval '90 days', now() - interval '1 hour')", [b.user.id, f1.id]);
    const shown = (await listed(b)).familyWait;
    assert.ok(new Date(shown.until) > new Date(Date.now() + 89 * 86400_000));
    assert.equal(shown.anyUntil, null, 'geçmiş kısım gösterilmez');
    await refused(call('POST', '/api/family/join', { id: f2.id }, b.session), 409, /başka bir aileye/);
    const no = String((await q('SELECT public_no FROM users WHERE id = $1', [b.user.id]))[0].public_no);
    const r = await ok(reset({ user: no, reason: 'Kendi ailesine dönecek' }, admin));
    assert.equal(r.reset, true);
    assert.ok(r.before.until && r.before.anyUntil);
    await ok(call('POST', '/api/family/join', { id: f2.id }, b.session));

    const c = await signUp('Kişi C');
    await q("INSERT INTO family_cooldowns (user_id, family_id, until, any_until) VALUES ($1, $2, now() - interval '1 day', now() - interval '1 day')", [c.user.id, f1.id]);
    assert.equal((await listed(c)).familyWait, null);
    const r2 = await ok(reset({ user: c.user.id, reason: 'Temizlik' }, admin));
    assert.equal(r2.reset, false, 'süresi geçmiş bekleme sıfırlanmış sayılmaz');
    assert.ok(r2.before);
    assert.equal((await q('SELECT count(*)::int AS n FROM family_cooldowns WHERE user_id = $1', [c.user.id]))[0].n, 0);
  });
});
