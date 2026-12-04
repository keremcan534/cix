// Centre roles (agency-admin.mjs roles, staff/set) against a real Postgres: someone who is not an admin account and
// holds agencies.roles gives no one, themselves included, a centre permission they don't hold, never changes their own,
// and never gives the protected Süper yönetici role. An admin account still gives anything.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;

async function account(name) {
  const s = await signUp(name);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Merkez rolleri: verilen yetki verende olmalı', () => {
  test('agencies.roles sahibi kendine ya da başkasına sahip olmadığı yetkiyi, korumalı rolü veremez', async () => {
    const [admin, staffer, other] = await Promise.all(['Merkez', 'Rol Yöneticisi', 'Diğer'].map(account));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const roleId = ok(await admin.post('/api/admin/agency/roles', { scope: 'platform', name: `Roller ${rnd(3)}`, permissions: ['agencies.view', 'agencies.roles'] })).id;
    ok(await admin.post('/api/admin/agency/staff/set', { user: staffer.id, roleId }), 'yönetici atar');
    const roles = ok(await staffer.get('/api/admin/agency/roles')).roles;
    const superRole = roles.find((r) => r.scope === 'platform' && r.protected);
    assert.ok(superRole, 'korumalı merkez rolü');

    refused(await staffer.post('/api/admin/agency/staff/set', { user: staffer.id, roleId, extra: ['agencies.ledger'] }), 403, 'kendine yetki');
    refused(await staffer.post('/api/admin/agency/staff/set', { user: staffer.id, roleId: superRole.id }), 403, 'kendine korumalı rol');
    refused(await staffer.post('/api/admin/agency/staff/set', { user: other.id, roleId: superRole.id }), 403, 'başkasına korumalı rol');
    refused(await staffer.post('/api/admin/agency/staff/set', { user: other.id, extra: ['agencies.payouts.pay'] }), 403, 'sahip olmadığı yetki');
    refused(await staffer.post('/api/admin/agency/roles', { scope: 'platform', name: `Para ${rnd(3)}`, permissions: ['agencies.ledger'] }), 403, 'rolde sahip olmadığı yetki');
    refused(await staffer.post('/api/admin/agency/roles', { id: roleId, scope: 'platform', name: 'Roller', permissions: ['agencies.view', 'agencies.roles', 'agencies.settings'] }), 403, 'kendi rolüne yetki eklemek');
    const mine = (await q('SELECT r.permissions, s.extra FROM staff_assignments s JOIN staff_roles r ON r.id = s.role_id WHERE s.user_id = $1 AND s.revoked_at IS NULL', [staffer.id]))[0];
    assert.deepEqual([mine.permissions, mine.extra], [['agencies.view', 'agencies.roles'], []], 'hiçbir şey değişmedi');

    // What they hold they may give, and a role of it.
    ok(await staffer.post('/api/admin/agency/staff/set', { user: other.id, extra: ['agencies.view'] }), 'sahip olduğu yetki');
    ok(await staffer.post('/api/admin/agency/roles', { scope: 'platform', name: `Görüntüleme ${rnd(3)}`, permissions: ['agencies.view'] }), 'sahip olduğu yetkiyle rol');
    // An admin account gives anything.
    ok(await admin.post('/api/admin/agency/staff/set', { user: other.id, roleId: superRole.id }), 'yönetici korumalı rolü verir');
  });
});
