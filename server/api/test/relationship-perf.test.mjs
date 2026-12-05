// İlişki's reads that grow with time (migration 218; relationship-xp.mjs, relationship-ranks.mjs): a store refund's
// lookup of each gift's İDP event and Çift Sıralaması's period sums go through an index, not the whole table; the
// minute tick reads the couples once for its five boards; requests that come while a board is being worked out again
// don't each work it out once more.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

// The API's own tick runs once at start; this file drives the boards in its own process (below).
const h = startApi({ BOND_SWEEP_MS: '300', REL_RANK_MS: '3600000' });
const { call } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j?.error ?? ''}`);
  return j;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const adult = async (name) => {
  const u = await h.signUp(name);
  await h.sql.query("UPDATE users SET birth_date = '1996-03-03', created_at = now() - interval '10 days' WHERE id = $1", [u.user.id]);
  return u;
};

/** The plan Postgres picks for `sql` when it may not read a whole table (an index that fits, or none). */
async function plan(sql, args) {
  const c = await h.sql.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL enable_seqscan = off');
    return (await c.query(`EXPLAIN ${sql}`, args)).rows.map((r) => r['QUERY PLAN']).join('\n');
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
}

describe('İlişki: büyüyen tablolarda okumalar', () => {
  test('iadede hediyenin İDP olayı ve sıralamanın dönem toplamı indeksten okunur', async () => {
    // reverseGiftXp: every refunded gift's event by its key alone (most gifts are not between partners: no row).
    const gift = await plan(
      `SELECT DISTINCT ON (source_key) source_key, bond_id, by_a, day::text AS day FROM relationship_xp_events
        WHERE source = 'gift' AND source_key = ANY($1::text[]) ORDER BY source_key, id`,
      [['gift:1', 'gift:2']],
    );
    assert.match(gift, /relationship_xp_events_gift/, gift);
    // periodSums: a week, a month or the last 7 days, never every day ever written.
    const days = await plan(
      `SELECT bond_id, coalesce(sum(xp), 0)::bigint AS xp FROM relationship_days WHERE day >= $1::date AND day < $2::date GROUP BY bond_id`,
      ['2026-12-01', '2026-12-08'],
    );
    assert.match(days, /relationship_days_day/, days);
  });

  test('dakikalık sıralama çiftleri bir kez okur; aynı anda gelen istekler panoyu bir kez hesaplatır', async () => {
    const [a, b] = await Promise.all([adult('Hız1'), adult('Hız2')]);
    const r = await ok(call('POST', '/api/bonds/request', { to: b.user.id, kind: 'cift', gift: 'free', ref: rnd(6) }, a.session), 'teklif');
    await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, b.session), 'kabul');
    const id = r.bond.id;
    await q(
      `INSERT INTO relationship_days (bond_id, day, act_a, act_b, room_sec, xp)
       VALUES ($1, (now() AT TIME ZONE 'Europe/Istanbul')::date, true, true, 3600, 40)
       ON CONFLICT (bond_id, day) DO UPDATE SET act_a = true, act_b = true, room_sec = 3600, xp = 40`,
      [id],
    );

    // The rank module in this process, on this file's database, every query it sends through the pool counted.
    Object.assign(process.env, { POSTGRES_DB: `similar_test_${process.pid}`, PUSH_ENABLED: '0', REL_RANK_MS: '60000' });
    const { db } = await import('../core.mjs');
    const ranks = await import('../relationship-ranks.mjs');
    const texts = [];
    const query = db.query;
    db.query = function (text, ...rest) {
      texts.push(typeof text === 'string' ? text : (text?.text ?? ''));
      return query.call(this, text, ...rest);
    };
    const couplesRead = () => texts.filter((t) => t.includes('row_to_json(pa) AS a_prefs')).length;
    try {
      // The tick: five boards, one read of the couples.
      ranks.forgetBoards();
      let n = couplesRead();
      const started = Date.now();
      await ranks.rankTick();
      assert.equal(couplesRead() - n, 1, 'beş pano için çiftler bir kez okunur');
      const week = await ranks.board('week');
      assert.deepEqual(week.rows.map((c) => c.id), [id]);
      assert.ok(Date.parse(week.at) >= started - 1000, 'pano bu turda hesaplandı');
      const rising = await ranks.board('rising');
      assert.deepEqual(rising.rows.map((c) => [c.id, c.score]), [[id, 40]]);
      assert.deepEqual((await ranks.board('all')).rows.map((c) => c.id), [], 'İDP yok: genel panoda yok');
      assert.deepEqual((await ranks.board('long')).rows.map((c) => c.id), [id]);

      // No board yet: five requests at once wait for one working out.
      ranks.forgetBoards();
      n = couplesRead();
      const first = await Promise.all(Array.from({ length: 5 }, () => ranks.board('week')));
      assert.equal(couplesRead() - n, 1, 'beş istek, bir hesap');
      assert.ok(first.every((x) => x === first[0]));

      // A board the tick has left a whole tick behind: one request works it out again; the others meanwhile get the
      // last one at once.
      process.env.REL_RANK_MS = '100';
      await wait(250);
      n = couplesRead();
      const again = await Promise.all(Array.from({ length: 5 }, () => ranks.board('week')));
      assert.equal(couplesRead() - n, 1, 'eski pano bir kez yeniden hesaplanır');
      assert.equal(again.filter((x) => x === first[0]).length, 4, 'bekleyenler son panoyu alır');
      assert.notEqual(again[0], first[0]);
      assert.deepEqual(again[0].rows.map((c) => c.id), [id]);
    } finally {
      db.query = query;
      await db.end();
    }
  });
});
