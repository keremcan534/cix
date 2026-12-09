// Aile seviye düşüşü (family-score.mjs decaySweep, owners 8 Dec 2026; on by default with the family levels) against a
// real Postgres: switched off, a quiet family
// keeps its level; on, Aile Asistanı warns once before the drop, the family then loses one level (its experience at the
// new level's floor, a score event staff can take back), the next drop waits the days again, any experience gained
// starts the count over, and Lv.1 is the floor.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', FAMILY_DECAY_EVERY_MS: '0' });
const { call, signUp } = h;
const q = (sql, args) => h.sql.query(sql, args);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
let staff = null;
const admin = async () => (staff ??= await h.account('Düşüş Yönetimi', 'admin'));
const recount = async () => {
  const a = await admin();
  for (let i = 0; i < 40; i++) {
    const [, j] = await call('POST', '/api/admin/families/recount', {}, a.session);
    if (j.counted > 0) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail('sayım olmadı');
};
const xpOf = async (id) => Number((await q('SELECT xp FROM families WHERE id = $1', [id])).rows[0].xp);
const said = async (id, about) => (await q('SELECT body FROM family_messages WHERE family_id = $1 AND about = $2 ORDER BY id', [id, about])).rows.map((r) => r.body);
/** Everything the family did and got, moved `days` back. */
const quiet = (id, days) =>
  Promise.all([
    q(`UPDATE family_score_events SET created_at = now() - make_interval(days => $2) WHERE family_id = $1`, [id, days]),
    q(`UPDATE families SET xp_seeded_at = now() - make_interval(days => $2) WHERE id = $1`, [id, days]),
    q(`UPDATE family_messages SET created_at = now() - make_interval(days => $2) WHERE family_id = $1`, [id, days]),
  ]);

describe('Aile seviye düşüşü', () => {
  test('uyarı bir kez, sonra bir seviye; sonraki düşüş yine bekler; puan gelince sayaç baştan; Lv.1 taban', async () => {
    await h.setLive({ family_found_min_level: 0, family_found_min_days: 0, family_decay_on: 0 });
    const lead = await signUp('Düşüş Reis');
    await h.credit(lead.user.id, 10_000);
    const { family: f } = await ok(call('POST', '/api/families', { name: `Düşüş ${rnd(3)}`, ref: rnd(6), price: 5000, access: 'open' }, lead.session), 'kur');
    await h.setLive({ family_growth_on: 1 });
    await recount();
    const a = await admin();
    await ok(call('POST', '/api/admin/families/score', { id: f.id, axp: 80_000, reason: 'Test: Lv.5' }, a.session), 'puan');
    assert.equal(await xpOf(f.id), 80_000);

    // Off: eight quiet days change nothing.
    await quiet(f.id, 8);
    await recount();
    assert.equal(await xpOf(f.id), 80_000, 'kapalıyken düşmez');
    assert.deepEqual(await said(f.id, 'decay_warn'), []);

    await h.setLive({ family_decay_on: 1, family_decay_days: 7, family_decay_levels: 1, family_decay_warn_days: 2 });
    // Six quiet days: a warning, once.
    await quiet(f.id, 6);
    await recount();
    await recount();
    const warn = await said(f.id, 'decay_warn');
    assert.equal(warn.length, 1, 'tek uyarı');
    assert.match(warn[0], /6 gündür puan kazanmadı\. 1 gün içinde .* Lv\.4/);
    assert.equal(await xpOf(f.id), 80_000);

    // Eight: Lv.5 → Lv.4, its floor (35.000), told once; the next count leaves it.
    await quiet(f.id, 8);
    await recount();
    assert.equal(await xpOf(f.id), 35_000, 'Lv.4 tabanı');
    await recount();
    assert.equal(await xpOf(f.id), 35_000, 'ikinci düşüş yine 7 gün bekler');
    const dropped = await said(f.id, 'decay');
    assert.equal(dropped.length, 1);
    assert.match(dropped[0], /7 gün puan kazanmadığı için Lv\.4/);
    const fam = await ok(call('GET', '/api/family', null, lead.session), 'aile');
    assert.equal(fam.family.level, 4);
    // Staff see it among the points and can take it back.
    const list = await ok(call('GET', `/api/admin/families/score?id=${f.id}`, null, a.session), 'puanlar');
    const ev = list.events.find((e) => e.metric === 'decay');
    assert.equal(ev.label, 'Seviye düşüşü (puansızlık)');
    assert.equal(ev.axp, -45_000);
    await ok(call('POST', '/api/admin/families/score/reverse', { event: ev.id, reason: 'Test: geri al' }, a.session), 'geri al');
    assert.equal(await xpOf(f.id), 80_000);

    // A point gained starts the count over.
    await quiet(f.id, 8);
    await ok(call('POST', '/api/admin/families/score', { id: f.id, axp: 1, reason: 'Test: katkı' }, a.session), 'katkı');
    await recount();
    assert.equal(await xpOf(f.id), 80_001, 'puan gelince düşmez');

    // Lv.1 is the floor: a family there never drops or is warned.
    await q('UPDATE families SET xp = 100 WHERE id = $1', [f.id]);
    await q("DELETE FROM family_messages WHERE family_id = $1 AND about IN ('decay', 'decay_warn')", [f.id]);
    await quiet(f.id, 30);
    await recount();
    assert.equal(await xpOf(f.id), 100);
    assert.deepEqual([...(await said(f.id, 'decay')), ...(await said(f.id, 'decay_warn'))], []);
  });
});
