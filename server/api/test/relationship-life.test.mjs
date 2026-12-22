// İlişki Merkezi's contents (relationship-life.mjs, 154; docs/ILISKI_SISTEMI_PLAN.md, Faz 4) against a real Postgres:
// shared tasks done only by both (once each, their İDP and the ranking's count), Anılarımız (Lv3, the partner's yes,
// the system's cards, privacy, removal), anniversaries once each, the couple's cover and motto by agreement, the
// collection, and the panel's memory routes.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ BOND_SWEEP_MS: '300', REL_XP_MS: '200', REL_RANK_MS: '300' });
const { call } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const adult = async (name) => {
  const u = await h.signUp(name);
  await h.sql.query("UPDATE users SET birth_date = '1996-03-03', created_at = now() - interval '10 days' WHERE id = $1", [u.user.id]);
  return u;
};
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j?.error ?? ''}`);
  return j;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const v = await fn();
    if (v) return v;
  }
  assert.fail(`beklenen olmadı: ${what}`);
}
let admin = null;
async function adminSession() {
  if (!admin) {
    admin = await h.signUp('Yönetici');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  }
  return admin.session;
}
async function couple(name = 'Ç') {
  const [a, b] = await Promise.all([adult(`${name}1`), adult(`${name}2`)]);
  const r = await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, a.session), 'teklif');
  await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, b.session), 'kabul');
  return { a, b, id: r.bond.id };
}
const me = async (u) => (await ok(call('GET', '/api/relationships/me', null, u.session))).relationship;
const task = (rel, key) => rel.tasks.tasks.find((t) => t.key === key);
const settled = (id) => until(async () => (await q('SELECT count(*)::int AS n FROM relationship_xp_events WHERE bond_id = $1 AND granted IS NULL', [id]))[0].n === 0 && true, 'olaylar işlendi');
const toLevel3 = async (c) => {
  await ok(call('POST', '/api/admin/relationships/xp', { id: c.id, amount: 1500, reason: 'Anı defteri testi' }, await adminSession()));
  await until(async () => (await q('SELECT heart_level FROM bonds WHERE id = $1', [c.id]))[0].heart_level >= 3, 'Lv3');
};

describe('İlişki Merkezi içerikleri', () => {
  test('görevler: tek taraf yetmez; ikisi yapınca bir kez biter, İDP ve sıralama sayısı bir kez', async () => {
    const c = await couple('Gör');
    let rel = await me(c.a);
    assert.deepEqual(rel.tasks.tasks.map((t) => t.key), ['visit', 'chat', 'room', 'memory', 'week_days', 'week_room', 'week_fun', 'week_story', 'week_xp']);
    assert.equal(task(rel, 'week_fun').ready, false, 'kaynağı olmayan görev yakında');
    assert.equal(task(rel, 'memory').locked, true, 'anı görevi Lv3 ister');
    await ok(call('POST', '/api/relationships/visit', {}, c.a.session));
    await wait(600);
    rel = await me(c.a);
    assert.deepEqual([task(rel, 'visit').me, task(rel, 'visit').partner, task(rel, 'visit').done], [1, 0, false], 'tek ziyaret yetmez');
    await ok(call('POST', '/api/relationships/visit', {}, c.b.session));
    await settled(c.id);
    await until(async () => (await q("SELECT 1 FROM relationship_task_done WHERE bond_id = $1 AND task = 'visit'", [c.id])).length === 1, 'ziyaret görevi');
    await ok(call('POST', '/api/relationships/visit', {}, c.b.session));
    await settled(c.id);
    rel = await me(c.b);
    assert.equal(task(rel, 'visit').done, true);
    assert.deepEqual([task(rel, 'visit').me, task(rel, 'visit').partner], [1, 1]);
    const ev = await q("SELECT granted FROM relationship_xp_events WHERE bond_id = $1 AND source = 'task'", [c.id]);
    assert.deepEqual(ev.map((e) => e.granted), [20], 'görev İDP’si bir kez');
    const day = (await q("SELECT tasks, xp_task FROM relationship_days WHERE bond_id = $1 AND day = (now() AT TIME ZONE 'Europe/Istanbul')::date", [c.id]))[0];
    assert.deepEqual([day.tasks, day.xp_task], [1, 20], 'sıralamada bir görev');
    // Tasks off: nothing more is done.
    const s = await adminSession();
    const [, view] = await call('GET', '/api/admin/live-settings', null, s);
    await ok(call('POST', '/api/admin/live-settings', { changes: { rel_tasks_on: 0 }, reason: 'görev testi', baseV: view.v, confirm: true }, s));
    assert.equal((await me(c.a)).tasks.on, false);
    const [, view2] = await call('GET', '/api/admin/live-settings', null, s);
    await ok(call('POST', '/api/admin/live-settings', { changes: { rel_tasks_on: 1 }, reason: 'görev testi', baseV: view2.v, confirm: true }, s));
  });

  test('anılar: Lv3 ister; partner onaylar; sistem kartları; paylaşılmadıkça başkası göremez; ikisi de kaldırabilir', async () => {
    const c = await couple('Anı');
    const other = await adult('Bakan');
    // The start card is there from the first day.
    let page = await ok(call('GET', '/api/relationships/memories', null, c.a.session));
    assert.deepEqual(page.memories.map((m) => m.kind), ['start']);
    const ref = rnd(8);
    assert.equal((await call('POST', '/api/relationships/memories', { text: 'İlk akşam', cover: 'deniz', ref }, c.a.session))[0], 403, 'Lv1 yazamaz');
    await toLevel3(c);
    // A level-up card (Lv3) is added too.
    await until(async () => (await ok(call('GET', '/api/relationships/memories', null, c.a.session))).memories.some((m) => m.kind === 'level' && m.data.level === 3), 'seviye kartı');
    assert.equal((await call('POST', '/api/relationships/memories', { text: 'beni 05321234567 ara', cover: 'gul', ref: rnd(8) }, c.a.session))[0], 400, 'iletişim bilgisi');
    const w = await ok(call('POST', '/api/relationships/memories', { text: 'İlk akşam yürüyüşümüz', cover: 'deniz', ref }, c.a.session), 'yaz');
    const again = await ok(call('POST', '/api/relationships/memories', { text: 'İlk akşam yürüyüşümüz', cover: 'deniz', ref }, c.a.session), 'tekrar');
    assert.equal(again.memory.id, w.memory.id, 'aynı istek bir kez');
    assert.deepEqual([w.memory.by, w.memory.approved, w.memory.cover], ['me', false, 'deniz']);
    assert.equal((await call('POST', '/api/relationships/memories/approve', { id: w.memory.id }, c.a.session))[0], 409, 'kendi anısını onaylayamaz');
    const seenB = await ok(call('GET', '/api/relationships/memories', null, c.b.session));
    assert.equal(seenB.memories.find((m) => m.id === w.memory.id).by, 'partner');
    const ap = await ok(call('POST', '/api/relationships/memories/approve', { id: w.memory.id }, c.b.session), 'onay');
    assert.equal(ap.memory.approved, true);
    await settled(c.id);
    assert.equal((await q("SELECT granted FROM relationship_xp_events WHERE bond_id = $1 AND source = 'memory'", [c.id]))[0].granted, 15);
    await until(async () => (await q("SELECT 1 FROM relationship_task_done WHERE bond_id = $1 AND task = 'memory'", [c.id])).length === 1, 'anı görevi');
    // Someone else: nothing until both share (then only approved ones, no author).
    assert.equal((await call('GET', `/api/relationships/memories?user=${c.a.user.id}`, null, other.session))[0], 403);
    await ok(call('PATCH', '/api/relationships/prefs', { shareMemories: true }, c.a.session));
    assert.equal((await call('GET', `/api/relationships/memories?user=${c.a.user.id}`, null, other.session))[0], 403, 'biri paylaşmıyor');
    await ok(call('PATCH', '/api/relationships/prefs', { shareMemories: true }, c.b.session));
    await ok(call('POST', '/api/relationships/memories', { text: 'Onaysız bekleyen', cover: 'gul', ref: rnd(8) }, c.b.session));
    const pub = await ok(call('GET', `/api/relationships/memories?user=${c.a.user.id}`, null, other.session));
    assert.ok(pub.memories.some((m) => m.id === w.memory.id));
    assert.equal(pub.memories.some((m) => m.body === 'Onaysız bekleyen'), false, 'onaysız görünmez');
    assert.ok(pub.memories.every((m) => m.by === null));
    assert.equal((await ok(call('GET', `/api/relationships/of?user=${c.a.user.id}`, null, other.session))).relationship.memories, true);
    // Either removes it, for both.
    await ok(call('POST', '/api/relationships/memories/delete', { id: w.memory.id }, c.b.session));
    assert.equal((await ok(call('GET', '/api/relationships/memories', null, c.a.session))).memories.some((m) => m.id === w.memory.id), false);
    assert.equal((await call('POST', '/api/relationships/memories/delete', { id: w.memory.id }, c.a.session))[0], 404);
    // A third person can't touch theirs.
    assert.equal((await call('POST', '/api/relationships/memories/approve', { id: w.memory.id }, other.session))[0], 404);
    // The panel: the written memories by 8-digit ID, removal with a reason (audited).
    const s = await adminSession();
    const list = await ok(call('GET', '/api/admin/relationships/memories', null, s));
    const row = list.memories.find((m) => m.body === 'Onaysız bekleyen');
    assert.ok(row && /^\d{8}$/.test(row.by.publicNo));
    assert.equal(JSON.stringify(list).includes(c.a.user.id), false, 'sunucu kimliği yok');
    assert.equal((await call('POST', '/api/admin/relationships/memories/delete', { id: row.id, reason: 'x' }, s))[0], 400);
    await ok(call('POST', '/api/admin/relationships/memories/delete', { id: row.id, reason: 'Kurallara aykırı' }, s));
    assert.equal((await q("SELECT deleted_by FROM relationship_memories WHERE id = $1", [row.id]))[0].deleted_by, 'staff');
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'relationship.memory_delete'"))[0].n, 1);
  });

  test('yıldönümleri bir kez; kapak ve söz partner onayıyla; koleksiyon', async () => {
    const c = await couple('Yıl');
    // 31 days together: 7 and 30 are reached, once each (a card and a notice to both).
    await q("UPDATE bonds SET accepted_at = now() - interval '30 days' WHERE id = $1", [c.id]);
    await until(async () => (await q('SELECT count(*)::int AS n FROM relationship_anniversaries WHERE bond_id = $1', [c.id]))[0].n === 2, 'yıldönümleri');
    const told = async () => (await q('SELECT count(*)::int AS n FROM team_notices WHERE ref = $1', [`rel-anniv:${c.id}:30`]))[0].n;
    await until(async () => (await told()) === 2, 'ikisine de bildirim');
    await wait(700);
    assert.equal((await q('SELECT count(*)::int AS n FROM relationship_anniversaries WHERE bond_id = $1', [c.id]))[0].n, 2);
    assert.equal(await told(), 2);
    const cards = (await ok(call('GET', '/api/relationships/memories', null, c.a.session))).memories.filter((m) => m.kind === 'anniversary');
    assert.deepEqual(cards.map((m) => m.data.days).sort((x, y) => x - y), [7, 30]);
    const rel = await me(c.a);
    assert.deepEqual([rel.anniversary.next.days, rel.anniversary.recent], [100, 30]);
    // Cover and motto: one asks, the other says yes.
    assert.equal((await call('POST', '/api/relationships/profile', { cover: 'mor' }, c.a.session))[0], 400);
    const asked = await ok(call('POST', '/api/relationships/profile', { cover: 'gece', motto: 'Birlikte her yer güzel' }, c.a.session));
    assert.deepEqual([asked.profile.cover, asked.profile.pending.cover, asked.profile.pending.mine], [null, 'gece', true]);
    assert.equal((await call('POST', '/api/relationships/profile', { cover: 'deniz' }, c.b.session))[0], 409, 'önce yanıt');
    assert.equal((await call('POST', '/api/relationships/profile/answer', { yes: true }, c.a.session))[0], 409, 'kendi önerisini onaylayamaz');
    const yes = await ok(call('POST', '/api/relationships/profile/answer', { yes: true }, c.b.session));
    assert.deepEqual([yes.profile.cover, yes.profile.motto, yes.profile.pending], ['gece', 'Birlikte her yer güzel', null]);
    const other = await adult('Gören');
    const seen = await ok(call('GET', `/api/relationships/of?user=${c.b.user.id}`, null, other.session));
    assert.deepEqual([seen.relationship.cover, seen.relationship.motto], ['gece', 'Birlikte her yer güzel']);
    await ok(call('POST', '/api/relationships/profile', { motto: '' }, c.b.session));
    await ok(call('POST', '/api/relationships/profile/answer', { yes: false }, c.a.session));
    assert.equal((await me(c.a)).profile.motto, 'Birlikte her yer güzel', 'reddedilen değişmez');
    // The collection: the anniversaries reached (no rings sent yet).
    const col = await ok(call('GET', '/api/relationships/collection', null, c.a.session));
    assert.deepEqual([col.rings, col.anniversaries.map((a) => a.days)], [[], [7, 30]]);
    assert.equal((await call('GET', '/api/relationships/collection', null, other.session))[0], 404);
  });
});
