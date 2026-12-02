// Hot lists under load (perf audit, Dec 2026). Keşfet (social.mjs GET /api/discover): 'home' reads a window of the
// most recently seen sessions, 'new' the newest accounts by index, 'featured' the week's scores read once. Mesajlar
// (messages.mjs GET /api/conversations): the latest talks from a window of my newest lines. None looks at every
// account or every line any more; the answers must stay those of the whole query the API ran before, which this file
// runs itself on the same rows: with a full window, with one too narrow, with blocks and deleted accounts.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi();
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const names = (j) => j.users.map((u) => u.name);

/** The whole query, as GET /api/discover ran it before (scores: messages only, as the seed has no calls or gifts). */
async function whole(me, list) {
  const v = (await h.sql.query('SELECT gender, woman_verified_at FROM users WHERE id = $1', [me])).rows[0];
  const featured = list === 'featured';
  const only = !featured ? '' : "AND u.gender = 'Erkek' AND coalesce(f.score, 0) > 0";
  const order = list === 'new' ? 'u.created_at DESC' : featured ? 'score DESC, a.seen DESC NULLS LAST' : 'a.seen DESC NULLS LAST, u.created_at DESC';
  const week = "(date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')";
  const r = await h.sql.query(
    `${featured ? `WITH f AS (SELECT x AS uid, count(*)::numeric AS score FROM messages m CROSS JOIN LATERAL (VALUES (m.sender), (m.recipient)) v(x) WHERE m.created_at >= ${week} AND m.source IN ('manual', 'quick_reply') GROUP BY x) ` : ''}
     SELECT u.name, ${featured ? 'coalesce(f.score, 0)' : '0'} AS score
       FROM users u
       JOIN LATERAL (SELECT max(s.last_seen_at) AS seen FROM sessions s WHERE s.user_id = u.id) a ON true
       ${featured ? 'LEFT JOIN f ON f.uid = u.id' : ''}
      WHERE u.id <> $1 AND u.deleted_at IS NULL
        AND ($2::text IS NULL OR u.gender IS NULL OR u.gender <> $2)
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = u.id) OR (b.blocker = u.id AND b.blocked = $1))
        ${only}
      ORDER BY ${order}
      LIMIT 60`,
    [me, v.gender],
  );
  return r.rows.map((x) => x.name);
}

describe('Keşfet listeleri', () => {
  let man;
  let woman;
  before(async () => {
    man = await h.signUp('Bakan Adam');
    woman = await h.signUp('Bakan Kadın');
    await h.sql.query("UPDATE users SET gender = 'Erkek' WHERE id = $1", [man.user.id]);
    await h.sql.query("UPDATE users SET gender = 'Kadın', woman_verified_at = now() WHERE id = $1", [woman.user.id]);
    // 2600 people, each seen once, k1 most recently. The 2000 seen last are men but for every 50th: a man's window
    // holds 40 women, too few for a page, so his list reads further; a woman's window is full of men.
    await h.sql.query(
      `INSERT INTO users (name, gender, created_at)
       SELECT 'k' || g, CASE WHEN g > 2000 OR g % 50 = 0 THEN 'Kadın' ELSE 'Erkek' END, now() - ((g * 7919) % 2600) * interval '1 minute'
         FROM generate_series(1, 2600) g`,
    );
    await h.sql.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at, last_seen_at)
       SELECT md5('d' || u.id::text), u.id, now() + interval '30 days', now() - substr(u.name, 2)::int * interval '1 second'
         FROM users u WHERE u.name ~ '^k[0-9]+$'`,
    );
    // An older session of some does not move them.
    await h.sql.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at, last_seen_at)
       SELECT md5('e' || u.id::text), u.id, now() + interval '30 days', now() - interval '20 days'
         FROM users u WHERE u.name ~ '^k[0-9]+$' AND substr(u.name, 2)::int % 3 = 0`,
    );
    // The week's messages: 300 men wrote to k2001 one to seven times, so scores tie in groups.
    await h.sql.query(
      `INSERT INTO messages (sender, recipient, body, ref)
       SELECT s.id, (SELECT id FROM users WHERE name = 'k2001'), 'merhaba', 'seed:' || n
         FROM users s CROSS JOIN generate_series(1, 7) n
        WHERE s.name ~ '^k[0-9]+$' AND substr(s.name, 2)::int <= 300 AND s.gender = 'Erkek' AND n <= 1 + substr(s.name, 2)::int % 7`,
    );
    // Blocks both ways and a deleted account among the first ones.
    const id = async (n) => (await h.sql.query('SELECT id FROM users WHERE name = $1', [n])).rows[0].id;
    await ok(h.call('POST', '/api/block', { to: await id('k1') }, woman.session));
    await h.sql.query('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [await id('k2'), woman.user.id]);
    await h.sql.query('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [await id('k2050'), man.user.id]);
    await h.sql.query('UPDATE users SET deleted_at = now() WHERE name IN ($1, $2)', ['k3', 'k2100']);
    await h.sql.query('ANALYZE users, sessions, messages');
  });

  for (const list of ['home', 'new', 'featured']) {
    test(`${list}: bütün sorgunun ilk sayfası`, async () => {
      for (const [who, s] of [
        ['adam', man],
        ['kadın', woman],
      ]) {
        const got = names(await ok(h.call('GET', `/api/discover?list=${list}`, null, s.session)));
        // The man's featured list is the agency streamers: none here.
        const want = list === 'featured' && who === 'adam' ? [] : await whole(s.user.id, list);
        assert.deepEqual(got, want, `${list} / ${who}`);
        if (want.length) assert.equal(got.length, 60, `${list} / ${who}: dolu sayfa`);
      }
    });
  }
});

/** GET /api/conversations' talks as the whole query found them before: [peer, last line id, unread]. */
async function wholeTalks(me) {
  const r = await h.sql.query(
    `SELECT l.peer, l.id, (SELECT count(*) FROM messages x WHERE x.recipient = $1 AND x.sender = l.peer AND x.read_at IS NULL) AS unread
       FROM (SELECT peer, max(id) AS id FROM (
               SELECT recipient AS peer, id FROM messages WHERE sender = $1 AND source <> 'follow'
               UNION ALL
               SELECT sender AS peer, id FROM messages WHERE recipient = $1) t
             GROUP BY peer ORDER BY max(id) DESC LIMIT 200) l
      ORDER BY l.id DESC`,
    [me],
  );
  return r.rows.map((x) => [x.peer, Number(x.id), Number(x.unread)]);
}

describe('Mesajlar listesi', () => {
  // 3600 lines each (the k people come from Keşfet's seed): one with 260 people, whose newest lines hold 200 of them;
  // one with 20, for whom the whole history is read.
  for (const [label, people] of [
    ['çok kişiyle', 260],
    ['az kişiyle', 20],
  ]) {
    test(`uzun geçmiş, ${label}: bütün sorgunun son 200 konuşması`, async () => {
      const me = await h.signUp(`Yazan ${people}`);
      await h.sql.query(
        `INSERT INTO messages (sender, recipient, body, ref, read_at, source)
         SELECT CASE WHEN g % 2 = 0 THEN $1::uuid ELSE p.id END, CASE WHEN g % 2 = 0 THEN p.id ELSE $1::uuid END, 'selam', 'hot:' || $2::int || ':' || g,
                CASE WHEN g % 2 = 1 AND g % 7 < 3 THEN NULL ELSE now() END,
                CASE WHEN g % 97 = 0 THEN 'follow' ELSE 'manual' END
           FROM generate_series(1, 3600) g
           JOIN (SELECT id, row_number() OVER (ORDER BY name) AS n FROM users WHERE name ~ '^k[0-9]+$') p ON p.n = 1 + (g * 7) % $2::int`,
        [me.user.id, people],
      );
      // My follow lines are not talks of mine (they are the other person's only); theirs to me are. The newest line
      // of all is my follow line to someone I never wrote to: they stay off my list.
      const stranger = (await h.sql.query("SELECT id FROM users WHERE name = 'k2599'")).rows[0].id;
      await h.sql.query("INSERT INTO messages (sender, recipient, body, ref, source) VALUES ($1, $2, 'Seni takip etti', 'hot:f', 'follow')", [me.user.id, stranger]);
      const [st, j] = await h.call('GET', '/api/conversations', null, me.session);
      assert.equal(st, 200, j.error);
      const got = j.conversations.map((c) => [c.user.id, c.last.id, c.unread]);
      assert.deepEqual(got, await wholeTalks(me.user.id));
      assert.equal(got.length, Math.min(200, people));
      assert.ok(got.some((x) => x[2] > 0));
      assert.ok(!got.some((x) => x[0] === stranger));
    });
  }
});
