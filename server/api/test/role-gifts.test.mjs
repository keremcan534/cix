// Ajans rol hediyeleri (role-gifts.mjs, migration 253) against a real Postgres: an agency owner, a team member and an
// assistant find the items the panel tied to their role in Çantam, for good and free, whichever way they got the role
// (the triggers queue them, the sweep gives); never twice; a role lost or a rule taken off takes it back and off if worn,
// unless another role gives the same item; one owned for good another way is neither given nor taken. People already
// in a role when a rule is added get it too. Only admins set the rules.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ ROLE_GIFT_SWEEP_MS: '150', AGENCY_JOBS: '0' });
const { call } = h;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j.error}`);
  if (re) assert.match(j.error, re);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const code = () => `R${rnd(6).toUpperCase().replace(/[^A-Z0-9]/g, 'X')}`.slice(0, 8);
/** The role rows `who` has for `sku` (live and taken back). */
const rows = (who, sku) => q("SELECT price, ends_at, revoked_why, origin FROM entitlements WHERE user_id = $1 AND sku = $2 AND source = 'role' ORDER BY id", [who.user.id, sku]);
const live = async (who, sku) => (await rows(who, sku)).filter((x) => x.revoked_why === null).length;
/** Waits for the sweep: until `fn` holds (it runs every 150 ms here). */
async function until(fn, what) {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`beklenen olmadı: ${what}`);
}
const queueEmpty = async () => (await q('SELECT count(*)::int AS n FROM role_gift_queue'))[0].n === 0;
const agency = async (owner, status = 'approved') =>
  (await q('INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, $2, 1, $3, $4) RETURNING id', [code(), `Rol Ajansı ${rnd(4)}`, status, owner?.user.id ?? null]))[0].id;

let admin;
const rules = {};

describe('Ajans rol hediyeleri', () => {
  test('yalnız yönetici; rol ve eşya denetlenir; aynı kural iki kez olmaz', async () => {
    admin = await h.account(`Rol Yöneticisi ${rnd(2)}`, 'admin');
    const u = await h.signUp('Sıradan Rol');
    await refused(call('GET', '/api/admin/role-gifts', null, u.session), 403);
    await refused(call('POST', '/api/admin/role-gifts', { role: 'agency_owner', sku: 'fr-gold' }, u.session), 403);
    const add = (b) => call('POST', '/api/admin/role-gifts', b, admin.session);
    await refused(add({ role: 'streamer', sku: 'fr-gold' }), 400, /Rol/);
    await refused(add({ role: 'agency_owner', sku: 'yok-boyle' }), 400);
    for (const [role, sku] of [['agency_owner', 'fr-gold'], ['agency_owner', 'fr-ocean'], ['agency_staff', 'fr-rose'], ['agency_assistant', 'fr-rose']]) {
      rules[`${role}:${sku}`] = (await ok(add({ role, sku }), `${role} ${sku}`)).rule;
    }
    await refused(add({ role: 'agency_owner', sku: 'fr-gold' }), 409, /zaten var/);
    const d = await ok(call('GET', '/api/admin/role-gifts', null, admin.session), 'liste');
    assert.deepEqual(Object.keys(d.roles), ['agency_owner', 'agency_staff', 'agency_assistant']);
    assert.equal(d.rules.length, 4);
    assert.ok(d.items.some((x) => x.sku === 'fr-gold'));
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action = 'role_gift.create'")).length >= 4);
  });

  test('ajans sahibi iki çerçeveyi süresiz, ücretsiz alır; tekrar sıraya girse de ikinci kez almaz; ajans kapanınca geri alınır', async () => {
    const owner = await h.signUp('Rol Sahibi');
    const ag = await agency(owner);
    await until(async () => (await live(owner, 'fr-gold')) === 1 && (await live(owner, 'fr-ocean')) === 1, 'sahibin iki çerçevesi');
    for (const sku of ['fr-gold', 'fr-ocean']) {
      const [r] = await rows(owner, sku);
      assert.equal(Number(r.price), 0);
      assert.equal(r.ends_at, null, `${sku} süresiz (mağazada 30 günlük olsa da)`);
      assert.equal(r.origin, 'Ajans sahibi');
    }
    // The bag reads it as a staff gift with the role's name: every app knows that source.
    const bag = await ok(call('GET', '/api/economy', null, owner.session), 'çanta');
    const gold = bag.items.find((x) => x.sku === 'fr-gold');
    assert.deepEqual([gold.source, gold.origin, gold.until], ['admin', 'Ajans sahibi', null]);
    assert.equal(bag.items.some((x) => x.sku === 'fr-rose'), false, 'sahibe asistan çerçevesi gitmez');

    // Queued again (a status written again, a re-run): nothing more.
    await q("UPDATE agencies SET status = 'suspended' WHERE id = $1", [ag]);
    await until(queueEmpty, 'sıra boşaldı');
    assert.equal((await rows(owner, 'fr-gold')).length, 1, 'askıda da sahip: tek satır');

    await q("UPDATE users SET equipped = equipped || '{\"frame\":\"fr-gold\"}'::jsonb WHERE id = $1", [owner.user.id]);
    await q("UPDATE agencies SET status = 'closed', closed_at = now() WHERE id = $1", [ag]);
    await until(async () => (await live(owner, 'fr-gold')) === 0 && (await live(owner, 'fr-ocean')) === 0, 'kapanınca geri alındı');
    assert.deepEqual((await rows(owner, 'fr-gold')).map((x) => x.revoked_why), ['rol bitti']);
    const [u] = await q('SELECT equipped FROM users WHERE id = $1', [owner.user.id]);
    assert.equal(u.equipped.frame, undefined, 'takılıysa çıkarıldı');
  });

  test('ekip ve asistan aynı eşyayı bir kez alır; bir rolü bitince öbürü tuttuğu sürece kalır; bekleyen asistanlık vermez', async () => {
    const [own1, own2, p] = await Promise.all(['Ekip Sahibi', 'Asistan Sahibi', 'Çift Rol'].map((n) => h.signUp(n)));
    const a1 = await agency(own1);
    const a2 = await agency(own2);
    // An offer not accepted yet: no role.
    const [asg] = await q('INSERT INTO agency_assistants (agency_id, user_id, code, assigned_by) VALUES ($1, $2, $3, $4) RETURNING id', [a2, p.user.id, code(), own2.user.id]);
    await until(queueEmpty, 'sıra boşaldı');
    assert.equal(await live(p, 'fr-rose'), 0, 'kabul edilmemiş asistanlık');

    await q('UPDATE agency_assistants SET accepted_at = now() WHERE id = $1', [asg.id]);
    await until(async () => (await live(p, 'fr-rose')) === 1, 'asistan aldı');
    assert.equal((await rows(p, 'fr-rose'))[0].origin, 'Ajans asistanı');
    const [st] = await q('INSERT INTO staff_assignments (user_id, agency_id, granted_by) VALUES ($1, $2, $3) RETURNING id', [p.user.id, a1, own1.user.id]);
    await until(queueEmpty, 'sıra boşaldı');
    assert.equal((await rows(p, 'fr-rose')).length, 1, 'ikinci rol ikinci kez vermez');

    await q("UPDATE agency_assistants SET ended_at = now(), end_reason = 'owner' WHERE id = $1", [asg.id]);
    await until(queueEmpty, 'sıra boşaldı');
    assert.equal(await live(p, 'fr-rose'), 1, 'ekipte olduğu sürece kalır');

    await q('UPDATE staff_assignments SET revoked_at = now() WHERE id = $1', [st.id]);
    await until(async () => (await live(p, 'fr-rose')) === 0, 'ekipten çıkınca geri alındı');

    // Back in the team later: given again, under a new ref.
    await q('INSERT INTO staff_assignments (user_id, agency_id, granted_by) VALUES ($1, $2, $3)', [p.user.id, a1, own1.user.id]);
    await until(async () => (await live(p, 'fr-rose')) === 1, 'yeniden ekipte');
    assert.equal((await rows(p, 'fr-rose')).length, 2);
    assert.equal((await rows(p, 'fr-rose'))[1].origin, 'Ajans ekibi');
  });

  test('başka yoldan süresiz sahip olunan eşya verilmez ve rol bitince alınmaz', async () => {
    const owner = await h.signUp('Zaten Sahip');
    await q("INSERT INTO entitlements (user_id, sku, kind, price, source, ref) VALUES ($1, 'fr-gold', 'frame', 0, 'admin', $2)", [owner.user.id, `admin:${rnd(6)}`]);
    const ag = await agency(owner);
    await until(async () => (await live(owner, 'fr-ocean')) === 1, 'öbür çerçeve geldi');
    assert.equal((await rows(owner, 'fr-gold')).length, 0, 'iki kez verilmez');
    await q("UPDATE agencies SET status = 'closed', closed_at = now() WHERE id = $1", [ag]);
    await until(async () => (await live(owner, 'fr-ocean')) === 0, 'rol çerçevesi geri alındı');
    assert.equal((await q("SELECT count(*)::int AS n FROM entitlements WHERE user_id = $1 AND sku = 'fr-gold' AND revoked_at IS NULL", [owner.user.id]))[0].n, 1, 'kendi çerçevesi kalır');
  });

  test('kural sonradan eklenince roldekiler alır; kaldırılınca çantalarından çıkar', async () => {
    const owner = await h.signUp('Eski Sahip');
    await agency(owner);
    await until(queueEmpty, 'sıra boşaldı');
    assert.equal(await live(owner, 'fr-frost'), 0);
    const { rule } = await ok(call('POST', '/api/admin/role-gifts', { role: 'agency_owner', sku: 'fr-frost' }, admin.session), 'yeni kural');
    await until(async () => (await live(owner, 'fr-frost')) === 1, 'eski sahip de aldı');
    // The sweep gives to one person at a time: the list counts everyone only once the queue is done.
    await until(queueEmpty, 'öbür sahipler de aldı');
    const d = await ok(call('GET', '/api/admin/role-gifts', null, admin.session), 'liste');
    const frost = d.rules.find((x) => x.id === rule.id);
    assert.ok(frost.holders >= 1 && frost.given === frost.holders, `${frost.given}/${frost.holders}`);

    await ok(call('POST', '/api/admin/role-gifts/delete', { id: rule.id }, admin.session), 'kaldır');
    await refused(call('POST', '/api/admin/role-gifts/delete', { id: rule.id }, admin.session), 404);
    await until(async () => (await live(owner, 'fr-frost')) === 0, 'kural kalkınca geri alındı');
    assert.equal(await live(owner, 'fr-gold'), 1, 'öbür kurallar durur');
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action = 'role_gift.delete'")).length);
  });

  test('yönetimin satışta olmayan, bedelsiz kendi çerçevesi de gider', async () => {
    const id = `sf${rnd(4).replace(/[^a-z0-9]/g, 'x')}`;
    await q("INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort) VALUES ($1, 'frame', $2, 1, 0, 0, false, 1)", [id, `Rol ${rnd(4)}`]);
    // The API's copy of the shop picks it up on its next read.
    await until(async () => (await ok(call('GET', '/api/admin/role-gifts', null, admin.session))).items.some((x) => x.sku === id), 'mağazada görünür');
    const { rule } = await ok(call('POST', '/api/admin/role-gifts', { role: 'agency_assistant', sku: id }, admin.session), 'kendi çerçevesi');
    const [o, a] = await Promise.all(['Kendi Sahibi', 'Kendi Asistanı'].map((n) => h.signUp(n)));
    const ag = await agency(o);
    await q('INSERT INTO agency_assistants (agency_id, user_id, code, assigned_by, accepted_at) VALUES ($1, $2, $3, $4, now())', [ag, a.user.id, code(), o.user.id]);
    await until(async () => (await live(a, id)) === 1, 'yönetimin çerçevesi geldi');
    assert.equal((await rows(a, id))[0].ends_at, null);
    await ok(call('POST', '/api/admin/role-gifts/delete', { id: rule.id }, admin.session), 'kaldır');
  });
  // Migration 253's last part, run again here: the owners' three items (as on the live server) become the first rules,
  // and everyone already in a role is queued, so the sweep gives them after the deploy.
  test('göç: sahiplerin üç çerçevesi ilk kurallar olur, roldeki herkes sıraya girer ve alır', async () => {
    await q('UPDATE role_gifts SET deleted_at = now() WHERE deleted_at IS NULL');
    for (const [id, name] of [['sf205', 'Asistan'], ['sf208', 'AjansSahibi1'], ['sf209', 'AjansSahibi2']]) {
      await q("INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort) VALUES ($1, 'frame', $2, 1, 0, 0, false, 1) ON CONFLICT (id) DO NOTHING", [id, name]);
    }
    const [own, asst] = await Promise.all(['Göç Sahibi', 'Göç Asistanı'].map((n) => h.signUp(n)));
    // Already in their roles before the rules: queued, then done with nothing to give.
    const ag = await agency(own);
    await q('INSERT INTO agency_assistants (agency_id, user_id, code, assigned_by, accepted_at) VALUES ($1, $2, $3, $4, now())', [ag, asst.user.id, code(), own.user.id]);
    await until(queueEmpty, 'sıra boşaldı');
    const sql = readFileSync(new URL('../migrations/253_role_gifts.sql', import.meta.url), 'utf8');
    await h.sql.query(sql.slice(sql.indexOf("-- The owners' first rules")));
    const seeded = await q('SELECT role, sku FROM role_gifts WHERE deleted_at IS NULL ORDER BY role, sku');
    assert.deepEqual(seeded.map((x) => `${x.role}:${x.sku}`), ['agency_assistant:sf205', 'agency_owner:sf208', 'agency_owner:sf209', 'agency_staff:sf205']);
    const queued = (await q('SELECT user_id FROM role_gift_queue')).map((x) => x.user_id);
    assert.ok(queued.includes(own.user.id) && queued.includes(asst.user.id), 'roldekiler sırada');
    await until(async () => (await live(own, 'sf208')) === 1 && (await live(own, 'sf209')) === 1 && (await live(asst, 'sf205')) === 1, 'göçle dağıtıldı');
    assert.equal(await live(own, 'sf205'), 0);
    // Run twice (a replay): nothing doubles.
    await h.sql.query(sql.slice(sql.indexOf("-- Everyone in a role now")));
    await until(queueEmpty, 'sıra boşaldı');
    assert.equal((await rows(own, 'sf208')).length, 1);
  });
});
