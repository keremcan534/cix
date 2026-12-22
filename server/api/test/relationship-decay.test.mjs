// İlişki puanı: the owners' table of 6 Dec 2026 (relationship-decay.mjs, relationship-xp.mjs, 229;
// docs/ILISKI_PUAN_KURALLARI.md): the night's losses for each goal not reached, the level going down with the points,
// 0 ending the relationship, three quiet days ending it (warned the night before), a message at a time, a call's
// minutes, and the history with every gain and loss and its reason.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ BOND_SWEEP_MS: '300', REL_XP_MS: '200', REL_DECAY_MS: '300' });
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
async function couple() {
  const [a, b] = await Promise.all([adult('A'), adult('B')]);
  const r = await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, a.session), 'teklif');
  await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, b.session), 'kabul');
  return { a, b, id: r.bond.id };
}
const bond = async (id) => (await q('SELECT xp::int, heart_level, heart_said, status, end_reason, rel_decayed::text AS decayed FROM bonds WHERE id = $1', [id]))[0];
const YESTERDAY = "(now() AT TIME ZONE 'Europe/Istanbul')::date - 1";
const yesterday = async () => (await q(`SELECT (${YESTERDAY})::text AS d`))[0].d;
const settled = (id) => until(async () => (await q('SELECT count(*)::int AS n FROM relationship_xp_events WHERE bond_id = $1 AND granted IS NULL', [id]))[0].n === 0 && true, 'olaylar işlendi');
/**
 * Puts a couple `daysAgo` days back (its accept day), with `xp` points at their level, yesterday's row as `day`
 * (null: none), and its night not worked out yet: the pass a moment later works it out. First the pass is done with the
 * couple as it is now: one that had read it as new a moment ago would mark the night worked out over this row, with
 * nothing lost (CI, 22 Dec 2026).
 */
async function backdate(id, { daysAgo, xp = 0, day = null }) {
  await decayed(id);
  if (day) {
    const cols = Object.keys(day);
    await h.sql.query(
      `INSERT INTO relationship_days (bond_id, day, ${cols.join(', ')}) VALUES ($1, ${YESTERDAY}, ${cols.map((_, i) => `$${i + 2}`).join(', ')})`,
      [id, ...cols.map((k) => day[k])],
    );
  }
  const level = [0, 500, 1500, 5000, 15000, 45000, 60000, 90000, 135000, 200000].filter((t) => t <= xp).length;
  await h.sql.query(
    `UPDATE bonds SET accepted_at = now() - make_interval(days => $2), xp = $3, heart_level = $4, heart_said = $4, heart_seen_a = $4, heart_seen_b = $4, rel_decayed = NULL, rel_from = NULL
      WHERE id = $1`,
    [id, daysAgo, xp, level],
  );
}
const src = async (id) => (await q("SELECT * FROM relationship_days WHERE bond_id = $1 AND day = (now() AT TIME ZONE 'Europe/Istanbul')::date", [id]))[0] ?? {};
const decayed = (id) => until(async () => (await bond(id)).decayed === (await yesterday()), 'gece işlendi');
const notices = async (uid) => (await q("SELECT title, body FROM team_notices WHERE target = $1 AND category = 'bond' ORDER BY id", [uid]));

describe('İlişki puanı: kazanımlar, gece kayıpları, bitiş', () => {
  test('tamamlanmayan her hedef gece puan kaybettirir; seviye de düşer; geçmişte nedeniyle yazar; bir gece bir kez', async () => {
    const { a, b, id } = await couple();
    // Yesterday: both opened the Merkez (visit 5) and 50 İDP of gifts (≥ 40, protected); nothing else.
    await backdate(id, { daysAgo: 2, xp: 1700, day: { visit_a: true, visit_b: true, act_a: true, act_b: true, xp: 55, xp_visit: 5, xp_gift: 50, gift_coins: 12500 } });
    await decayed(id);
    await settled(id);
    // Lost: aktiflik 10, mesajlaşma 40, görüşme 120, oda 20, görev 40, an 30 = 260.
    const x = await bond(id);
    assert.deepEqual([x.xp, x.heart_level, x.status], [1440, 2, 'active']);
    const rows = await q("SELECT source_key, granted, note FROM relationship_xp_events WHERE bond_id = $1 AND source = 'loss' ORDER BY id", [id]);
    const day = await yesterday();
    assert.deepEqual(
      rows.map((r) => [r.source_key, r.granted]),
      [['day', -10], ['chat', -40], ['call', -120], ['room', -20], ['task', -40], ['memory', -30]].map(([k, n]) => [`loss:${day}:${k}`, n]),
    );
    // The history: each loss its own row with its reason, newest first.
    const [, hist] = await call('GET', '/api/relationships/xp', null, a.session);
    const losses = hist.events.filter((e) => e.source === 'loss');
    assert.equal(losses.length, 6);
    assert.ok(losses.some((e) => e.label === 'Sesli/görüntülü görüşme hedefi tamamlanmadı' && e.xp === -120));
    assert.ok(losses.every((e) => e.xp < 0 && e.day));
    // The level that went down is told to both, once.
    await until(async () => (await notices(b.user.id)).some((n) => n.title.startsWith('💔 Kalp seviyeniz düştü: Lv.2')), 'seviye düştü bildirimi');
    assert.equal((await bond(id)).heart_said, 2);
    // The same night again (the pass runs every 300 ms) takes nothing more.
    await h.sql.query('UPDATE bonds SET rel_decayed = NULL WHERE id = $1', [id]);
    await decayed(id);
    await settled(id);
    assert.equal((await bond(id)).xp, 1440, 'bir gece bir kez');
    // The Merkez: today's goals, what missing them takes, and the "?" text.
    const [, me] = await call('GET', '/api/relationships/me', null, a.session);
    const t = me.relationship.today;
    const call1 = t.sources.find((s) => s.key === 'call');
    assert.deepEqual([call1.cap, call1.goal, call1.loss, call1.losing], [60, 60, 120, true]);
    const gift = t.sources.find((s) => s.key === 'gift');
    assert.deepEqual([gift.cap, gift.goal, gift.loss], [375, 40, 80]);
    assert.equal(t.atRisk, 350, 'bugün hiçbir şey yapılmadıysa gece 350 düşer');
    assert.equal(t.help.title, 'İlişki puanı nasıl işler?');
    assert.ok(t.help.sections.some((s) => s.title.startsWith('Kayıplar') && s.lines.some((l) => l.includes('−80'))));
  });

  test('hediye koruması: 40 İDP\'nin altında −80; puan 0\'a düşerse ilişki biter, ikisine de söylenir', async () => {
    const { a, b, id } = await couple();
    await backdate(id, { daysAgo: 2, xp: 300, day: { act_a: true, act_b: true, xp: 39, xp_gift: 39, gift_coins: 9750 } });
    await decayed(id);
    await settled(id);
    const x = await bond(id);
    assert.deepEqual([x.xp, x.status, x.end_reason], [0, 'ended', 'zero']);
    assert.ok((await q("SELECT 1 FROM relationship_xp_events WHERE bond_id = $1 AND source_key LIKE 'loss:%:gift' AND amount = -80", [id])).length, 'hediye kaybı 80');
    assert.equal((await q('SELECT count(*)::int AS n FROM relationship_members WHERE bond_id = $1', [id]))[0].n, 0, 'ikisi de serbest');
    for (const u of [a, b]) await until(async () => (await notices(u.user.id)).some((n) => n.title === '💔 İlişkiniz sona erdi' && n.body.includes("0'a düştü")), 'bitti bildirimi');
    // A couple already at 0 doesn't end for it (the quiet days rule is theirs).
    const c = await couple();
    await backdate(c.id, { daysAgo: 2, xp: 0, day: { act_a: true, xp: 0 } });
    await decayed(c.id);
    await settled(c.id);
    assert.equal((await bond(c.id)).status, 'active');
  });

  test('3 gün hiçbir şey yapılmazsa ilişki biter; bir gün önce uyarı gider; ilk gün ve kabul günü sayılmaz', async () => {
    // Two quiet whole days: warned.
    const w = await couple();
    await backdate(w.id, { daysAgo: 3 });
    await decayed(w.id);
    assert.equal((await bond(w.id)).status, 'active');
    for (const u of [w.a, w.b]) await until(async () => (await notices(u.user.id)).some((n) => n.title === '⚠️ İlişkiniz bitmek üzere'), 'uyarı');
    // Three: ended.
    const e = await couple();
    await backdate(e.id, { daysAgo: 4 });
    await decayed(e.id);
    const x = await bond(e.id);
    assert.deepEqual([x.status, x.end_reason], ['ended', 'idle']);
    await until(async () => (await notices(e.b.user.id)).some((n) => n.body.includes('3 gündür hiçbir şey yapılmadığı')), 'bitti bildirimi');
    // Accepted yesterday: yesterday was its first day, never worked out.
    const f = await couple();
    await backdate(f.id, { daysAgo: 1, xp: 600 });
    await decayed(f.id);
    await settled(f.id);
    assert.deepEqual([(await bond(f.id)).xp, (await bond(f.id)).status], [600, 'active']);
  });

  test('mesajlaşma: karşılıklı her mesaj 1 İDP, günde en çok 10; görüşmenin her dakikası 2 İDP, günde en çok 60', async () => {
    const { a, b, id } = await couple();
    const send = (s, to) => ok(call('POST', '/api/messages', { to: to.user.id, text: `merhaba ${rnd(4)}`, ref: rnd(6) }, s), 'mesaj');
    await send(a.session, b);
    await send(a.session, b);
    await settled(id);
    assert.equal((await src(id)).xp_chat ?? 0, 0, 'karşılıksız mesaj puan getirmez');
    await send(b.session, a);
    // 3 messages since both wrote: all 3 count (a shared task they finish is relationship-life's).
    await until(async () => (await src(id)).xp_chat === 3, 'mesaj 3');
    for (let i = 0; i < 12; i++) await send(i % 2 ? a.session : b.session, i % 2 ? b : a);
    await until(async () => (await src(id)).xp_chat === 10, 'mesaj en çok 10');
    await settled(id);
    assert.equal((await src(id)).xp_chat, 10);
    // A call between them (two people who follow each other): 7 whole minutes, 14 İDP.
    await ok(call('POST', '/api/follow', { to: b.user.id }, a.session), 'takip');
    await ok(call('POST', '/api/follow', { to: a.user.id }, b.session), 'takip');
    const k = (await ok(call('POST', '/api/calls', { to: b.user.id, mode: 'voice', ref: rnd(6) }, a.session), 'ara')).call;
    await ok(call('POST', '/api/calls/answer', { id: k.id }, b.session), 'aç');
    await h.sql.query("UPDATE calls SET started_at = now() - interval '7 minutes 20 seconds', caller_seen = now(), callee_seen = now() WHERE id = $1", [k.id]);
    await ok(call('POST', '/api/calls/end', { id: k.id }, a.session), 'kapat');
    await until(async () => (await src(id)).xp_call === 14, 'görüşme 14');
    const [, hist] = await call('GET', '/api/relationships/xp', null, a.session);
    assert.deepEqual(
      hist.events.filter((e) => ['chat', 'call'].includes(e.source)).map((e) => [e.label, e.xp]),
      [['Birebir görüşme (7 dk)', 14], ['Mesajlaşma (10 mesaj)', 10]],
      'günün mesajları tek satır',
    );
  });
});
