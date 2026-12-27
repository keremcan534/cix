// The report queue (admin.mjs GET /api/admin/reports): what staff see for each kind of target, odd target ids that
// match nothing and break nothing, and that the queue finds each target by its table's key. Comparing the ids as
// text made Postgres read every user, room, Anlar post and comment for each of the 200 rows (perf audit, Dec 2026).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};

describe('Şikâyet kuyruğu', () => {
  test('her hedef türünün adı ve içeriği görünür; tuhaf hedef kimliği hiçbir şeye eşleşmez, kuyruğu bozmaz', async () => {
    const mod = await h.account('Kuyruk Moderatörü', 'moderator');
    const bad = await signUp('Şikâyet Edilen');
    const [r1, r2] = [await signUp('Şikâyetçi Bir'), await signUp('Şikâyetçi İki')];
    const room = (await ok(call('POST', '/api/rooms', { title: 'Kuyruk Odası' }, bad.session), 'oda')).room;
    const dm = (await ok(call('POST', '/api/messages', { to: r1.user.id, text: 'Kaba bir söz', ref: rnd(10) }, bad.session), 'mesaj')).message;
    const moment = (await h.sql.query("INSERT INTO moments (author, body, ref) VALUES ($1, 'Uygunsuz paylaşım', $2) RETURNING id", [bad.user.id, rnd(6)])).rows[0].id;
    const comment = (await h.sql.query("INSERT INTO moment_comments (moment, author, body, ref) VALUES ($1, $2, 'Kötü yorum', $3) RETURNING id", [moment, bad.user.id, rnd(6)])).rows[0].id;
    const family = (await h.sql.query("INSERT INTO families (name, leader) VALUES ('Kuyruk Ailesi', $1) RETURNING id", [bad.user.id])).rows[0].id;
    const report = (who, type, id) => ok(call('POST', '/api/report', { type, id: String(id), reason: 'Uygunsuz içerik', note: 'Odada herkese küfretti.' }, who.session), `${type} ${id}`);
    for (const who of [r1, r2]) await report(who, 'user', bad.user.id);
    await report(r1, 'room', room.id);
    await report(r1, 'message', dm.id);
    await report(r1, 'moment', moment);
    await report(r1, 'comment', comment);
    await report(r1, 'family', family);
    // Ids that only look like a target: an upper-case UUID, leading zeros, a sign, numbers past bigint, words. The
    // text comparison never matched them; the key comparison mustn't either, nor fail on them. POST /api/report refuses
    // them now (404, no such target), so they are written as reports made before that were.
    const odd = [
      ['user', bad.user.id.toUpperCase()],
      ['room', room.id.toUpperCase()],
      ['room', 'oda-yok'],
      ['moment', `0${moment}`],
      ['moment', '99999999999999999999'],
      ['comment', '-1'],
      ['comment', '9223372036854775808'],
      ['family', `00${family}`],
      ['family', 'aile'],
    ];
    for (const [type, id] of odd) {
      const [st] = await call('POST', '/api/report', { type, id, reason: 'Uygunsuz içerik' }, r2.session);
      assert.equal(st, 404, `${type} ${id} şikâyet edilemez`);
      await h.sql.query("INSERT INTO reports (reporter, target_type, target_id, reason) VALUES ($1, $2, $3, 'Uygunsuz içerik')", [r2.user.id, type, id]);
    }

    const queue = (await ok(call('GET', '/api/admin/reports', null, mod.session), 'kuyruk')).reports;
    const one = (type, id) => {
      const r = queue.filter((x) => x.target.type === type && x.target.id === String(id));
      assert.ok(r.length, `${type} ${id} kuyrukta`);
      return r[0];
    };
    const user = one('user', bad.user.id);
    assert.deepEqual([user.target.name, user.target.staff, user.target.content, user.target.message, user.reportsOnTarget], [bad.user.name, false, null, null, 2]);
    assert.equal(one('room', room.id).target.name, 'Kuyruk Odası');
    const msg = one('message', dm.id).target;
    assert.deepEqual([msg.name, msg.message.text, msg.message.author.id, msg.message.gone], [bad.user.name, 'Kaba bir söz', bad.user.id, false]);
    const mo = one('moment', moment).target;
    assert.deepEqual([mo.name, mo.content.text, mo.content.author.id, mo.content.removed], [null, 'Uygunsuz paylaşım', bad.user.id, false]);
    const co = one('comment', comment).target;
    assert.deepEqual([co.content.text, co.content.author.name], ['Kötü yorum', bad.user.name]);
    assert.equal(one('family', family).target.name, 'Kuyruk Ailesi');
    for (const [type, id] of odd) {
      const r = one(type, id);
      assert.deepEqual([r.target.name, r.target.content, r.target.message, r.reportsOnTarget], [null, null, null, 1], `${type} ${id} hiçbir şeye eşleşmez`);
    }
    // Handled reports (newest first) go through the same joins.
    const first = one('moment', moment);
    await ok(call('POST', '/api/admin/reports/handle', { id: first.id, status: 'actioned', remove: true }, mod.session), 'anı kaldır');
    const done = (await ok(call('GET', '/api/admin/reports?status=actioned', null, mod.session), 'işlenenler')).reports.find((x) => x.id === first.id);
    assert.deepEqual([done.target.content.text, done.target.content.removed], ['Uygunsuz paylaşım', true]);
  });

  // The route's own joins (from the source) planned with sequential scans off: a join that can't use an index still
  // gets a Seq Scan, which is how the text comparison looked. (Which index plan wins depends on the tables' sizes: on
  // these near-empty ones a full scan of a key may beat a lookup. At 100k users, 200k posts and 400k comments the
  // route's plan looks each target up by its key and runs in 13-66 ms, against 108 s with the text comparison.)
  test('kuyruk her hedefi kendi tablosunun anahtarıyla bulur, aynı hedefin şikâyetlerini dizinden sayar', async () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'admin.mjs'), 'utf8');
    const route = src.slice(src.indexOf("'GET /api/admin/reports'"), src.indexOf("'POST /api/admin/reports/handle'"));
    const joins = route.match(/(?:CROSS JOIN LATERAL|LEFT JOIN report_messages rm)[\s\S]*?LEFT JOIN families fa ON [^\n]*/)?.[0];
    assert.ok(joins, 'kuyruğun birleşimleri bulundu');
    const count = route.match(/\(SELECT count\(\*\) FROM reports x WHERE [^)]*\)/)?.[0];
    assert.ok(count, 'aynı hedefin sayımı bulundu');
    const c = await h.sql.connect();
    try {
      await c.query('SET enable_seqscan = off');
      const sql = `SELECT r.id, t.name, ro.title, mo.body, mc.body, fa.name, ${count} AS n FROM reports r ${joins} WHERE r.status = 'open' ORDER BY r.created_at LIMIT 200`;
      const nodes = [];
      const walk = (n) => (nodes.push(n), (n.Plans ?? []).forEach(walk));
      walk((await c.query(`EXPLAIN (FORMAT JSON) ${sql}`)).rows[0]['QUERY PLAN'][0].Plan);
      const shown = (list) => JSON.stringify(list.map((n) => [n['Node Type'], n['Relation Name'], n.Alias, n['Index Name'], n['Index Cond'] ?? n['Recheck Cond']]));
      for (const alias of ['rm', 't', 'ro', 'mo', 'mc', 'fa', 'x']) assert.ok(nodes.some((n) => n.Alias === alias), `${alias} planda: ${shown(nodes)}`);
      assert.deepEqual(nodes.filter((n) => n['Node Type'] === 'Seq Scan').map((n) => n.Alias), [], `hiçbir tablo baştan sona okunmaz: ${shown(nodes)}`);
      assert.ok(
        nodes.some((n) => n['Index Name'] === 'reports_target'),
        `aynı hedefin şikâyetleri dizinden sayılır: ${shown(nodes)}`,
      );
    } finally {
      c.release();
    }
  });
});
