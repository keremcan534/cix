// Adı değiştir (owners, 14 Dec 2026) against a real Postgres: the centre renames an agency under the founding rules
// (2–60 characters, no other open agency has the name, case aside), the new name shows at once where the app shows
// it (Odalar chip, the office), the audit keeps old → new, the agency gets a notice; only agencies.manage may.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};

describe('Ajansın adını değiştirme', () => {
  test('yetkili değiştirir; ad her yerde yenilenir; denetime eski → yeni yazılır; ajansa bildirim gider', async () => {
    const admin = await signUp('Merkez');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const owner = await signUp('Ajans Sahibi');
    const viewer = await signUp('İzleyen');
    const room = (await ok(call('POST', '/api/rooms', { title: 'Ajans Odası' }, owner.session), 'oda')).room;
    const roomNo = (await q('SELECT public_no::text AS no FROM users WHERE id = $1', [owner.user.id]))[0].no;
    const oldName = `Eski ${rnd(4)}`;
    const a = (await ok(call('POST', '/api/admin/agency/create', { name: oldName, owner: owner.user.id, roomNo }, admin.session), 'ajans')).agency;
    const newName = `Yeni ${rnd(4)}`;

    // Only someone holding agencies.manage; the refusal is audited and nothing changes.
    const [st, j] = await call('POST', '/api/admin/agency/rename', { id: a.id, name: newName }, viewer.session);
    assert.equal(st, 403, j.error);
    assert.equal((await q('SELECT name FROM agencies WHERE id = $1', [a.id]))[0].name, oldName);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE result = 'denied' AND target_id LIKE '%/rename%'"))[0].n, 1, 'reddedilen deneme denetimde');

    const r = await ok(call('POST', '/api/admin/agency/rename', { id: a.id, name: `  ${newName}  ` }, admin.session), 'ad değişir');
    assert.equal(r.name, newName, 'boşluklar kırpılır');
    assert.equal((await q('SELECT name FROM agencies WHERE id = $1', [a.id]))[0].name, newName);

    // Where the app shows it: the Odalar chip, the agency's own office; never a copy of the old name.
    const listed = (await ok(call('GET', '/api/rooms', null, viewer.session), 'odalar')).rooms.find((x) => x.id === room.id);
    assert.deepEqual(listed.agency, { id: a.id, name: newName });
    const tree = (await ok(call('GET', '/api/admin/agency/tree', null, admin.session), 'ağaç')).nodes.find((n) => n.id === a.id);
    assert.equal(tree.name, newName);

    const rows = await q("SELECT actor_id, before, after, result FROM agency_audit WHERE action = 'agency.rename' AND target_id = $1", [a.id]);
    assert.deepEqual(rows, [{ actor_id: admin.user.id, before: { name: oldName }, after: { name: newName }, result: 'ok' }]);
    const note = (await q("SELECT title, body FROM agency_notices WHERE agency_id = $1 AND kind = 'name'", [a.id]))[0];
    assert.equal(note.title, `Ajansının adı “${newName}” olarak değiştirildi`);
    assert.equal(note.body, `Eski adı: ${oldName}`);
  });

  test('oluşturmadaki kurallar: uzunluk, başka açık ajansın adı (büyük/küçük harf fark etmez), aynı ad, kapalı ajans', async () => {
    const admin = await signUp('Merkez İki');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const taken = `Dolu ${rnd(4)}`;
    const other = (await ok(call('POST', '/api/admin/agency/create', { name: taken }, admin.session), 'diğer ajans')).agency;
    const a = (await ok(call('POST', '/api/admin/agency/create', { name: `Bizim ${rnd(4)}` }, admin.session), 'ajans')).agency;
    const rename = (name, id = a.id) => call('POST', '/api/admin/agency/rename', { id, name }, admin.session);

    for (const name of ['A', ' ', 'x'.repeat(61), null]) {
      const [st, j] = await rename(name);
      assert.equal(st, 400, String(name));
      assert.match(j.error, /Ajans adı 2–60 karakter/);
    }
    const [s1, j1] = await rename(taken.toUpperCase());
    assert.equal(s1, 409);
    assert.equal(j1.error, 'Bu adla açık bir ajans var');
    assert.equal((await rename(a.name))[0], 400, 'aynı ad');
    // Its own name in other letters is no clash.
    assert.equal((await ok(rename(a.name.toUpperCase()), 'harf değişir')).name, a.name.toUpperCase());

    // A closed agency's name is free again, and a closed agency is not renamed.
    await ok(call('POST', '/api/admin/agency/status', { id: other.id, status: 'closed', reason: 'Kapanış denemesi' }, admin.session), 'kapat');
    assert.equal((await ok(rename(taken.toLowerCase()), 'kapanan ajansın adı')).name, taken.toLowerCase());
    const [s2, j2] = await rename(`Başka ${rnd(4)}`, other.id);
    assert.equal(s2, 409);
    assert.match(j2.error, /Kapalı/);
    assert.equal((await rename('Olmayan Ajans', '00000000-0000-0000-0000-000000000000'))[0], 404);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE action = 'agency.rename' AND target_id = $1", [a.id]))[0].n, 2);
  });
});
