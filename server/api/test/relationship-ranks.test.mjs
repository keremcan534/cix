// Çift Sıralaması (relationship-ranks.mjs, 153; docs/ILISKI_SISTEMI_PLAN.md, Faz 3) against a real Postgres: the weekly
// score (100 at most, the gift's 15 at 30.000 coins and never more), the ties, hidden and ended relationships, blocks,
// the other boards, a week and a month closed once with their awards and notices, and the panel's routes.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ BOND_SWEEP_MS: '300', REL_XP_MS: '200', REL_RANK_MS: '200' });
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
let admin = null;
async function adminSession() {
  if (!admin) {
    admin = await h.signUp('Yönetici');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  }
  return admin.session;
}
async function couple(name) {
  const [a, b] = await Promise.all([adult(`${name}1`), adult(`${name}2`)]);
  const r = await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, a.session), 'teklif');
  await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, b.session), 'kabul');
  return { a, b, id: r.bond.id };
}
/** Days of a couple from `start` (YYYY-MM-DD): each { active, roomMin, chat, gift, xp } for one day. */
async function days(id, start, list) {
  for (const [i, d] of list.entries()) {
    await h.sql.query(
      `INSERT INTO relationship_days (bond_id, day, act_a, act_b, msg_a, msg_b, room_sec, gift_coins, xp, tasks)
       VALUES ($1, $2::date + $3::int, $4, $4, $5, $5, $6, $7, $8, $9)
       ON CONFLICT (bond_id, day) DO UPDATE SET act_a = EXCLUDED.act_a, act_b = EXCLUDED.act_b, msg_a = EXCLUDED.msg_a, msg_b = EXCLUDED.msg_b,
         room_sec = EXCLUDED.room_sec, gift_coins = EXCLUDED.gift_coins, xp = EXCLUDED.xp, tasks = EXCLUDED.tasks`,
      [id, start, i, d.active ?? false, d.chat ? 3 : 0, (d.roomMin ?? 0) * 60, d.gift ?? 0, d.xp ?? 0, d.tasks ?? 0],
    );
  }
}
const periods = async () =>
  (
    await q(`SELECT date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul')::date::text AS week,
                    (date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') - interval '14 days')::date::text AS week2,
                    (date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul') - interval '2 months')::date::text AS month2,
                    (now() AT TIME ZONE 'Europe/Istanbul')::date::text AS today`)
  )[0];
/** The board as `who` sees it, once the server has worked it out again after the last change (however busy it is). */
async function boardOf(who, board) {
  const since = Date.now();
  for (const end = since + 20000; Date.now() < end; await wait(100)) {
    const j = await ok(call('GET', `/api/relationships/rankings?board=${board}`, null, who.session), board);
    if (Date.parse(j.updatedAt) > since) return j;
  }
  assert.fail(`sıralama yeniden hesaplanmadı: ${board}`);
}

describe('Çift Sıralaması', () => {
  test('haftalık puan: altı kriter, hediye en çok 15; eşitlikte hediye dışı puan; gizli, engelli ve biten ilişki listede yok', async () => {
    const p = await periods();
    const c1 = await couple('Bir');
    const c2 = await couple('İki');
    const c3 = await couple('Üç');
    const c4 = await couple('Dört');
    const c5 = await couple('Beş');
    const full = Array.from({ length: 7 }, () => ({ active: true, chat: true, roomMin: 60, gift: 4286, xp: 50 }));
    await days(c1.id, p.week, full); // 20 + 20 + 15 + 0 + 0 + 15 = 70
    await days(c2.id, p.week, [{ active: true, chat: true, roomMin: 210, gift: 1000, xp: 40 }, { active: true, chat: true }, { active: true }]); // 8,6 + 10 + 4,3 + 3,0
    await days(c3.id, p.week, [{ gift: 1_000_000, xp: 100 }]); // the gift alone: 15, never more
    await days(c5.id, p.week, [{ roomMin: 315 }]); // 15, none of it from gifts: above c3
    await days(c4.id, p.week, full); // as c1, but hidden
    await ok(call('PATCH', '/api/relationships/prefs', { showRanking: false }, c4.b.session), 'gizle');

    const w = await boardOf(c1.a, 'week');
    assert.deepEqual(w.period, { start: p.week, end: new Date(Date.parse(`${p.week}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10) });
    assert.deepEqual(
      w.rows.map((r) => [r.rank, r.id, r.score]),
      [
        [1, c1.id, 70],
        [2, c2.id, 25.9],
        [3, c5.id, 15],
        [4, c3.id, 15],
      ],
      'gizli çift yok; eşit puanda hediye dışı puan önde',
    );
    assert.equal(w.rows[0].a.name, 'Bir1');
    assert.equal(w.rows[0].level, 1);
    assert.deepEqual(w.mine, { id: c1.id, rank: 1, score: 70, change: w.mine.change, hidden: false, parts: { days: 20, room: 20, chat: 15, task: 0, event: 0, gift: 15 } });
    assert.deepEqual(w.weights, { days: 20, room: 20, chat: 15, task: 20, event: 10, gift: 15 });
    const hidden = await boardOf(c4.a, 'week');
    assert.deepEqual([hidden.mine.rank, hidden.mine.score, hidden.mine.hidden], [null, 70, true], 'gizli çift kendi puanını görür, sırası yok');
    // A blocked couple leaves my list; the places stay.
    await ok(call('POST', '/api/block', { to: c2.b.user.id }, c1.a.session), 'engel');
    const blocked = await boardOf(c1.a, 'week');
    assert.deepEqual(blocked.rows.map((r) => r.rank), [1, 3, 4]);
    await call('POST', '/api/block', { to: c2.b.user.id, block: false }, c1.a.session);
    // The partners' "Seviyemi göster" hides the level in the list.
    await ok(call('PATCH', '/api/relationships/prefs', { showLevel: false }, c5.a.session), 'seviyeyi gizle');
    // An ended relationship leaves the ranking.
    await ok(call('POST', '/api/bonds/end', { id: c3.id }, c3.b.session), 'bitir');
    const after = await boardOf(c1.a, 'week');
    assert.deepEqual(after.rows.map((r) => r.id), [c1.id, c2.id, c5.id]);
    assert.equal(after.rows[2].level, null, 'seviye gizli');

    // The other boards: lasting İDP, the last 7 days, the oldest.
    await q('UPDATE bonds SET xp = $2 WHERE id = $1', [c2.id, 9000]);
    await q('UPDATE bonds SET xp = $2 WHERE id = $1', [c1.id, 3000]);
    await q("UPDATE bonds SET accepted_at = now() - interval '300 days' WHERE id = $1", [c5.id]);
    const all = await boardOf(c1.a, 'all');
    assert.deepEqual(all.rows.slice(0, 2).map((r) => [r.id, r.score]), [[c2.id, 9000], [c1.id, 3000]]);
    assert.equal(all.weights, null);
    const long = await boardOf(c1.a, 'long');
    assert.equal(long.rows[0].id, c5.id);
    assert.ok(long.rows[0].score >= 300);
    const rising = await boardOf(c1.a, 'rising');
    assert.ok(rising.rows.length >= 1 && rising.rows.every((r, i, l) => i === 0 || l[i - 1].score >= r.score));
    assert.equal((await call('GET', '/api/relationships/rankings?board=yanlis', null, c1.a.session))[0], 400);

    // İlişki Merkezi shows this week's place.
    const me = await ok(call('GET', '/api/relationships/me', null, c2.a.session));
    assert.deepEqual([me.relationship.weekRank.rank, me.relationship.weekRank.score], [2, 25.9]);
    assert.equal(me.relationship.award, null);
  });

  test('hafta ve ay bir kez kapanır: sonuçlar, ödüller (yalnız görünüş) ve bildirimler; panelin uçları', async () => {
    const p = await periods();
    const s = await adminSession();
    const couples = [];
    for (const n of ['K1', 'K2', 'K3', 'K4']) couples.push(await couple(n));
    for (const [i, c] of couples.entries()) {
      await days(c.id, p.week2, Array.from({ length: 4 - i }, () => ({ active: true, chat: true, roomMin: 30 })));
      await days(c.id, p.month2, Array.from({ length: 4 - i }, () => ({ active: true, chat: true, roomMin: 30 })));
    }
    const coinsBefore = await q('SELECT id, coins, diamonds FROM users WHERE id = ANY($1::uuid[]) ORDER BY id', [couples.flatMap((c) => [c.a.user.id, c.b.user.id])]);
    // Refusals: not staff, a period still running, not its first day.
    assert.equal((await call('POST', '/api/admin/relationships/rankings/close', { board: 'week', period: p.week2 }, couples[0].a.session))[0], 403);
    assert.equal((await call('POST', '/api/admin/relationships/rankings/close', { board: 'week', period: p.week }, s))[0], 409);
    const tuesday = new Date(Date.parse(`${p.week2}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    assert.equal((await call('POST', '/api/admin/relationships/rankings/close', { board: 'week', period: tuesday }, s))[0], 400);

    const closed = await ok(call('POST', '/api/admin/relationships/rankings/close', { board: 'week', period: p.week2 }, s), 'kapat');
    assert.equal(closed.closed.awards >= 4, true);
    const again = await ok(call('POST', '/api/admin/relationships/rankings/close', { board: 'week', period: p.week2 }, s), 'yeniden');
    assert.equal(again.closed, null, 'ikinci kapanış bir şey yapmaz');
    const res = await q("SELECT bond_id, rank FROM relationship_rank_results WHERE board = 'week' AND period_start = $1 ORDER BY rank", [p.week2]);
    assert.deepEqual(res.filter((r) => couples.some((c) => c.id === Number(r.bond_id))).map((r) => Number(r.bond_id)), couples.map((c) => c.id));
    const aw = await q("SELECT bond_id, rank, kind, title FROM relationship_awards WHERE board = 'week' AND period_start = $1 ORDER BY rank", [p.week2]);
    const mineAw = (id) => aw.find((x) => Number(x.bond_id) === id);
    assert.equal(aw.length, new Set(aw.map((x) => x.bond_id)).size, 'çift başına bir ödül');
    const r1 = res.find((r) => Number(r.bond_id) === couples[0].id).rank;
    if (r1 === 1) assert.deepEqual([mineAw(couples[0].id).kind, mineAw(couples[0].id).title], ['gold', 'Haftanın Zirve Çifti']);
    // Both partners are told once.
    const notes = await q("SELECT target FROM team_notices WHERE ref = $1", [`rel-rank:week:${p.week2}:${couples[0].id}`]);
    assert.equal(notes.length, 2);
    // The award shows on the relationship (to the two and, with the ranking shown, to others).
    const me = await ok(call('GET', '/api/relationships/me', null, couples[0].a.session));
    assert.ok(me.relationship.award && me.relationship.award.board === 'week');
    const other = await adult('Bakan');
    const seen = await ok(call('GET', `/api/relationships/of?user=${couples[0].a.user.id}`, null, other.session));
    assert.equal(seen.relationship.award.title, me.relationship.award.title);
    await ok(call('PATCH', '/api/relationships/prefs', { showRanking: false }, couples[0].b.session));
    assert.equal((await ok(call('GET', `/api/relationships/of?user=${couples[0].a.user.id}`, null, other.session))).relationship.award, null, 'sıralamayı gizleyen ödülü de gizler');
    // The app's board shows last week's first three.
    const w = await boardOf(couples[1].a, 'week');
    assert.equal(w.last.start, p.week2);
    assert.ok(w.last.rows.length >= 1 && w.last.rows[0].rank === 1);

    // A month: its first three only.
    const m = await ok(call('POST', '/api/admin/relationships/rankings/close', { board: 'month', period: p.month2 }, s), 'ay');
    assert.ok(m.closed.awards <= 3);
    assert.equal((await q("SELECT count(*)::int AS n FROM relationship_awards WHERE board = 'month' AND period_start = $1 AND rank > 3", [p.month2]))[0].n, 0);
    // Nothing moved in anyone's wallet.
    const coinsAfter = await q('SELECT id, coins, diamonds FROM users WHERE id = ANY($1::uuid[]) ORDER BY id', [couples.flatMap((c) => [c.a.user.id, c.b.user.id])]);
    assert.deepEqual(coinsAfter, coinsBefore, 'ödül jeton ya da elmas değildir');
    // The panel: the live board with 12-digit numbers (no server ids), a closed period, audited closings.
    const live = await ok(call('GET', '/api/admin/relationships/rankings?board=week', null, s), 'panel');
    assert.ok(live.closings.some((c) => c.start === p.week2 && c.byHand));
    for (const r of live.rows) assert.match(r.a.publicNo, /^\d{12}$/);
    assert.equal(JSON.stringify(live).includes(couples[0].a.user.id), false, 'sunucu kimliği yok');
    const past = await ok(call('GET', `/api/admin/relationships/rankings?board=week&period=${p.week2}`, null, s), 'geçmiş');
    assert.ok(past.rows.length >= 4 && past.rows.every((r) => r.rank >= 1));
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'relationship.rank_close'"))[0].n, 3, 'iki hafta, bir ay kapanışı');
    // The week before the boards began is not closed (the migration's skip row).
    const skipped = await q("SELECT couples FROM relationship_rank_closings WHERE board = 'week' AND period_start = ($1::date - 7)", [p.week]);
    assert.deepEqual(skipped.map((r) => r.couples), [-1]);
  });
});
