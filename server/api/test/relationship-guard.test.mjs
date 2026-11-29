// İlişki Faz 6 (docs/ILISKI_SISTEMI_PLAN.md): security and economy against a real Postgres. Points only from the
// server (no route takes İDP from a phone); the same approval or task raced gives one reward; strangers and former
// partners can't reach a couple's Merkez; Acil durum › İlişki stops new proposals and the Merkez's writes (reads and
// ending stay); the Şüpheli hareketler list for staff (same phone, many relationships, gift-only points, the cap
// every day), by 12-digit IDs only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ REL_XP_MS: '200', REL_RANK_MS: '500', LIVE_POLL_MS: '200' });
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
async function setLive(changes) {
  const s = await adminSession();
  const [, view] = await call('GET', '/api/admin/live-settings', null, s);
  await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Faz 6 testi', baseV: view.v, confirm: true }, s), 'canlı ayar');
}
async function couple(name) {
  const [a, b] = await Promise.all([adult(`${name}1`), adult(`${name}2`)]);
  const r = await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, a.session), 'teklif');
  await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, b.session), 'kabul');
  return { a, b, id: r.bond.id };
}

describe('İlişki Faz 6: güvenlik ve ekonomi', () => {
  test('puan yalnız sunucudan; yarışan onay ve görev bir kez; yabancı ve eski partner giremez', async () => {
    const c = await couple('Güv');
    // No route takes points from a phone.
    for (const [m, p] of [['POST', '/api/relationships/xp'], ['POST', '/api/relationships/tasks/claim'], ['PATCH', '/api/relationships/me']]) {
      assert.equal((await call(m, p, { amount: 1000, xp: 1000 }, c.a.session))[0], 404, `${m} ${p}`);
    }
    assert.equal((await call('POST', '/api/admin/relationships/xp', { id: c.id, amount: 1000, reason: 'kendime puan' }, c.a.session))[0], 403);
    await ok(call('POST', '/api/admin/relationships/xp', { id: c.id, amount: 1500, reason: 'Lv3 için' }, await adminSession()));
    await until(async () => (await q('SELECT heart_level FROM bonds WHERE id = $1', [c.id]))[0].heart_level >= 3, 'Lv3');
    // Ten approvals of one memory at once: one İDP event, one task.
    const m = await ok(call('POST', '/api/relationships/memories', { text: 'Yarışan onay', cover: 'gul', ref: rnd(8) }, c.a.session));
    const answers = await Promise.all(Array.from({ length: 10 }, () => call('POST', '/api/relationships/memories/approve', { id: m.memory.id }, c.b.session)));
    assert.ok(answers.every(([st]) => st === 200 || st === 429), 'onaylar');
    await until(async () => (await q("SELECT count(*)::int AS n FROM relationship_xp_events WHERE bond_id = $1 AND source = 'memory' AND granted IS NOT NULL", [c.id]))[0].n === 1, 'anı puanı');
    await wait(600);
    assert.equal((await q("SELECT count(*)::int AS n FROM relationship_xp_events WHERE bond_id = $1 AND source = 'memory'", [c.id]))[0].n, 1, 'bir anı puanı');
    assert.equal((await q("SELECT count(*)::int AS n FROM relationship_task_done WHERE bond_id = $1 AND task = 'memory'", [c.id]))[0].n, 1, 'bir görev');
    // Both visit at the same moment, many times: one visit task, one visit İDP.
    await Promise.all([...Array.from({ length: 5 }, () => call('POST', '/api/relationships/visit', {}, c.a.session)), ...Array.from({ length: 5 }, () => call('POST', '/api/relationships/visit', {}, c.b.session))]);
    await until(async () => (await q("SELECT count(*)::int AS n FROM relationship_task_done WHERE bond_id = $1 AND task = 'visit'", [c.id]))[0].n === 1, 'ziyaret görevi');
    await wait(600);
    assert.equal((await q("SELECT count(*)::int AS n FROM relationship_xp_events WHERE bond_id = $1 AND source = 'visit'", [c.id]))[0].n, 1);
    assert.equal((await q("SELECT count(*)::int AS n FROM relationship_xp_events WHERE bond_id = $1 AND source = 'task' AND source_key LIKE 'task:visit:%'", [c.id]))[0].n, 1);
    // A stranger reaches nothing of theirs.
    const s = await adult('Yabancı');
    assert.equal((await call('POST', '/api/relationships/memories/delete', { id: m.memory.id }, s.session))[0], 404);
    assert.equal((await call('POST', '/api/relationships/profile/answer', { yes: true }, s.session))[0], 404);
    assert.equal((await call('GET', '/api/relationships/collection', null, s.session))[0], 404);
    // Ended: neither former partner reaches the old Merkez's contents; nothing more is earned.
    await ok(call('POST', '/api/bonds/end', { id: c.id }, c.a.session), 'bitir');
    assert.equal((await call('GET', '/api/relationships/memories', null, c.a.session))[0], 404);
    assert.equal((await call('POST', '/api/relationships/memories', { text: 'Bitmiş', cover: 'gul', ref: rnd(8) }, c.b.session))[0], 404);
    const xp = (await q('SELECT xp::int FROM bonds WHERE id = $1', [c.id]))[0].xp;
    await call('POST', '/api/relationships/visit', {}, c.a.session);
    await wait(700);
    assert.equal((await q('SELECT xp::int FROM bonds WHERE id = $1', [c.id]))[0].xp, xp, 'biten ilişki puan almaz');
  });

  test('Acil durum › İlişki: yeni teklif ve Merkez işlemleri durur; okumak ve bitirmek açık', async () => {
    const c = await couple('Acil');
    const [x, y] = await Promise.all([adult('Acil3'), adult('Acil4')]);
    await setLive({ features_off: ['iliski'] });
    const cfg = (await call('GET', '/api/config'))[1];
    assert.ok(cfg.featuresOff.includes('iliski'));
    const [st, j] = await call('POST', '/api/bonds/request', { to: y.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, x.session);
    assert.equal(st, 503, j.error);
    assert.equal((await call('POST', '/api/relationships/visit', {}, c.a.session))[0], 503);
    assert.equal((await call('POST', '/api/relationships/profile', { cover: 'gece' }, c.a.session))[0], 503);
    await ok(call('GET', '/api/relationships/me', null, c.a.session), 'okumak açık');
    await ok(call('GET', '/api/relationships/rankings?board=week', null, c.a.session), 'sıralama açık');
    await ok(call('PATCH', '/api/relationships/prefs', { notify: false }, c.b.session), 'ayarlar açık');
    await ok(call('POST', '/api/bonds/end', { id: c.id }, c.b.session), 'bitirmek açık');
    await setLive({ features_off: [] });
    await ok(call('POST', '/api/bonds/request', { to: y.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, x.session), 'yeniden açık');
  });

  test('Şüpheli hareketler: aynı telefon, çok ilişki, hediyeyle büyüme, her gün tavan; 12 haneli ID ile', async () => {
    const same = await couple('Tel');
    const dev = (await q("INSERT INTO device_registry (platform, install_hash) VALUES ('android', $1) RETURNING id", [rnd(24)]))[0].id;
    for (const u of [same.a, same.b]) await q('INSERT INTO device_accounts (device_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [dev, u.user.id]);
    const gifts = await couple('Hdy');
    await q("INSERT INTO relationship_days (bond_id, day, xp, xp_gift, gift_coins) VALUES ($1, (now() AT TIME ZONE 'Europe/Istanbul')::date, 400, 380, 38000)", [gifts.id]);
    const capped = await couple('Tvn');
    for (let i = 0; i < 5; i++) await q("INSERT INTO relationship_days (bond_id, day, xp) VALUES ($1, (now() AT TIME ZONE 'Europe/Istanbul')::date - $2::int, 500)", [capped.id, i]);
    const calm = await couple('Sakin');
    await q("INSERT INTO relationship_days (bond_id, day, xp, xp_gift) VALUES ($1, (now() AT TIME ZONE 'Europe/Istanbul')::date, 120, 10)", [calm.id]);
    // Someone who began three relationships this month.
    const hopper = await adult('Gezgin');
    for (let i = 0; i < 2; i++) {
      const p = await adult(`Eski${i}`);
      const r = await ok(call('POST', '/api/bonds/request', { to: p.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, hopper.session));
      await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, p.session));
      await ok(call('POST', '/api/bonds/end', { id: r.bond.id }, hopper.session));
    }
    const third = await adult('Üçüncü');
    const r3 = await ok(call('POST', '/api/bonds/request', { to: third.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, hopper.session), 'üçüncü teklif');
    await ok(call('POST', '/api/bonds/respond', { id: r3.bond.id, accept: true }, third.session));
    const list = (await ok(call('GET', '/api/admin/relationships/suspicious', null, await adminSession()))).couples;
    const reasons = (id) => (list.find((x) => x.id === id)?.reasons ?? []).map((r) => r.reason).sort();
    assert.deepEqual(reasons(same.id), ['same_device']);
    assert.deepEqual(reasons(gifts.id), ['gift_heavy']);
    assert.deepEqual(reasons(capped.id), ['capped']);
    assert.deepEqual(reasons(calm.id), [], 'sakin çift yok');
    assert.deepEqual(reasons(r3.bond.id), ['churn']);
    for (const x of list) assert.match(x.a.publicNo, /^\d{12}$/);
    assert.equal(JSON.stringify(list).includes(gifts.a.user.id), false, 'sunucu kimliği yok');
    assert.equal((await call('GET', '/api/admin/relationships/suspicious', null, gifts.a.session))[0], 403);
  });
});
