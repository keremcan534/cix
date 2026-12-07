// Reads that run all the time on tables that only grow (perf audit, Dec 2026), against a real Postgres with enough
// rows that the planner shows its hand:
// - the room list (every phone on Odalar re-reads it every 6 s) asks, for each room, whether its owner owns the room's
//   background for good. Written as EXISTS, Postgres answered that for a long list by reading every permanent item
//   ever granted (a hashed subplan) instead of one index probe per listed room;
// - a room's mutes list (room staff re-read it every minute) and the minute sweeps (mutes that just ended, recent
//   account bans) read user_sanctions by index and only the rows they need: never the whole table, nor a busy room's
//   history of ended mutes.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const call = (...a) => h.call(...a);
async function ok(p, what) {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${st} ${JSON.stringify(j)}`);
  return j;
}

// The server's modules in this process, on the API's database: loaded once the test database exists (core.mjs makes
// its pool at load), so nothing imports them statically here.
let core;
let rooms;
let loading;
const load = () =>
  (loading ??= (async () => {
    for (const k of ['PGHOST', 'PGPORT', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'LIVEKIT_KEYS']) if (h.env[k] !== undefined) process.env[k] = h.env[k];
    core = await import('../core.mjs');
    rooms = await import('../rooms.mjs');
  })());
after(async () => {
  await core?.db.end().catch(() => {});
});

/** The SQL a module runs: the template literal around `anchor` in its source, with the shared fragments filled in. */
function sqlIn(file, anchor, fill = {}) {
  const src = fs.readFileSync(path.join(import.meta.dirname, '..', file), 'utf8');
  const at = src.indexOf(anchor);
  assert.ok(at >= 0 && src.indexOf(anchor, at + 1) < 0, `${file}: sorgu bulunamadı ya da birden çok (${anchor}); test yeni sorguya bakmalı`);
  const text = src.slice(src.lastIndexOf('`', at) + 1, src.indexOf('`', at + anchor.length));
  return text.replace(/\$\{(\w+)\}/g, (_, k) => {
    assert.ok(typeof fill[k] === 'string', `${file}: ${k} doldurulmalı`);
    return fill[k];
  });
}
/** Every node of a plan (JSON format), subplans included. */
function nodesOf(plan) {
  const out = [];
  const walk = (n) => {
    out.push(n);
    for (const c of n.Plans ?? []) walk(c);
  };
  walk(plan);
  return out;
}
async function planOf(sql, values = [], { analyze = false } = {}) {
  const r = await h.sql.query(`EXPLAIN (${analyze ? 'ANALYZE, ' : ''}FORMAT JSON) ${sql}`, values);
  return r.rows[0]['QUERY PLAN'][0].Plan;
}
const on = (plan, table) => nodesOf(plan).filter((n) => n['Relation Name'] === table);
const show = (nodes) => JSON.stringify(nodes.map((n) => [n['Node Type'], n['Index Name'] ?? null, n['Index Cond'] ?? n['Recheck Cond'] ?? n.Filter ?? null]));

// 400 owners with an awake room, a few people in each, and the items a year of level, event and task rewards leaves:
// 8 permanent items each (3200), some room backgrounds among them. Written straight into the database: only the
// shape of the tables matters here, and no wallet is touched.
let seeded;
const seed = () =>
  (seeded ??= (async () => {
    const owners = (await h.sql.query("INSERT INTO users (name) SELECT 'Liste ' || g FROM generate_series(1, 400) g RETURNING id")).rows.map((x) => x.id);
    await h.sql.query("INSERT INTO rooms (owner, title) SELECT o, 'Liste odası' FROM unnest($1::uuid[]) o", [owners]);
    await h.sql.query(
      `INSERT INTO room_presence (room, identity)
       SELECT 'oda-' || r.id, md5(r.id::text || g) FROM rooms r CROSS JOIN generate_series(1, 5) g
        WHERE r.owner = ANY($1::uuid[]) AND g <= 1 + abs(hashtext(r.id::text)) % 5`,
      [owners],
    );
    await h.sql.query(
      `INSERT INTO entitlements (user_id, sku, kind, price, source, ref)
       SELECT o, k.kind || '-' || g, k.kind, 0, 'level', 'level:' || k.kind || ':' || g
         FROM unnest($1::uuid[]) o CROSS JOIN (VALUES ('frame'), ('entry'), ('ride'), ('bubble')) k(kind) CROSS JOIN generate_series(1, 2) g`,
      [owners],
    );
    // Every third owner has rb-neon for good, every second one picked it: a sixth show it, the rest picked it in vain.
    await h.sql.query(
      "INSERT INTO entitlements (user_id, sku, kind, price, source, ref) SELECT o, 'rb-neon', 'roombg', 0, 'admin', 'admin:bg' FROM unnest($1::uuid[]) WITH ORDINALITY AS x(o, n) WHERE n % 3 = 0",
      [owners],
    );
    await h.sql.query("INSERT INTO room_decor (owner, pick) SELECT o, 'rb-neon' FROM unnest($1::uuid[]) WITH ORDINALITY AS x(o, n) WHERE n % 2 = 0", [owners]);
    return owners;
  })());

describe('Oda okumaları büyüyen tablolarda', () => {
  test('oda listesi: kalıcı arka planı oda başına bir dizin okumasıyla sorar, bütün kalıcı eşyaları okumaz', async () => {
    await load();
    await seed();
    const viewer = await h.signUp('Liste Bakan');
    // Three real rooms at the top of the list (the most people): a background owned for good, one owned for a term,
    // and one picked but no longer owned (the item was taken back).
    const make = async (name) => {
      const u = await h.signUp(name);
      const id = (await ok(call('POST', '/api/rooms', { title: `${name} odası` }, u.session), 'oda')).room.id;
      await h.sql.query("INSERT INTO room_presence (room, identity) SELECT 'oda-' || $1, md5($1 || g) FROM generate_series(1, 40) g", [id]);
      return { ...u, room: id };
    };
    const forGood = await make('Kalıcı Sahip');
    const forTerm = await make('Süreli Sahip');
    const takenBack = await make('Geri Alınan');
    const grant = (u, sku, ends) =>
      h.sql.query(
        "INSERT INTO entitlements (user_id, sku, kind, price, source, ref, starts_at, ends_at) VALUES ($1, $2, 'roombg', 0, 'admin', $3, now() - interval '1 day', $4)",
        [u.user.id, sku, `admin:${rnd(6)}`, ends],
      );
    await grant(forGood, 'rb-neon', null);
    await grant(forTerm, 'rb-konser', new Date(Date.now() + 10 * 86_400_000));
    for (const [u, sku] of [[forGood, 'rb-neon'], [forTerm, 'rb-konser']]) {
      const j = await ok(call('POST', '/api/rooms/decor/pick', { room: u.room, pick: sku }, u.session), 'seç');
      assert.deepEqual([j.room.background.kind, j.room.background.id], ['paid', sku]);
    }
    await h.sql.query(
      "INSERT INTO entitlements (user_id, sku, kind, price, source, ref, revoked_at, revoked_why) VALUES ($1, 'rb-galaksi', 'roombg', 0, 'admin', $2, now(), 'destek')",
      [takenBack.user.id, `admin:${rnd(6)}`],
    );
    await h.sql.query("INSERT INTO room_decor (owner, pick) VALUES ($1, 'rb-galaksi')", [takenBack.user.id]);
    await h.sql.query('ANALYZE');

    // What every phone draws, as the list gives it.
    const list = (await ok(call('GET', '/api/rooms', null, viewer.session), 'liste')).rooms;
    const bg = (u) => list.find((x) => x.id === u.room)?.background;
    assert.deepEqual(bg(forGood), { kind: 'paid', id: 'rb-neon', url: null });
    assert.deepEqual(bg(forTerm), { kind: 'paid', id: 'rb-konser', url: null });
    assert.equal(bg(takenBack)?.kind, 'free', 'geri alınan arka plan gösterilmez');
    // Every listed room: a picked background is drawn exactly when its owner has it now (for good or for a term).
    const owned = new Map(
      (
        await h.sql.query(
          `SELECT r.id, EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id = r.owner AND e.kind = 'roombg' AND e.sku = d.pick AND e.revoked_at IS NULL
                                 AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now())) AS paid
             FROM rooms r LEFT JOIN room_decor d ON d.owner = r.owner WHERE r.id = ANY($1::uuid[])`,
          [list.map((x) => x.id)],
        )
      ).rows.map((x) => [x.id, x.paid]),
    );
    assert.equal(list.length, 100);
    assert.deepEqual(list.filter((x) => (x.background.kind === 'paid') !== owned.get(x.id)).map((x) => x.id), []);
    assert.ok(list.filter((x) => x.background.kind === 'paid').length > 2, 'listede kalıcı arka planı olan başka odalar da var');

    // A long list read with the shared SELECT, ordered and cut as the lists are: each room's own row is probed by
    // index (the condition names the room's owner); no scan of the items without it, which is what a hashed subplan
    // does with every permanent item of every kind on each read.
    const plan = await planOf(`${rooms.ROOM_SELECT} WHERE r.closed_at IS NULL AND u.deleted_at IS NULL ORDER BY listeners DESC, r.created_at DESC LIMIT 100`);
    const reads = on(plan, 'entitlements');
    assert.ok(reads.length >= 2, show(reads));
    for (const n of reads) {
      assert.ok(['Index Scan', 'Index Only Scan', 'Bitmap Heap Scan'].includes(n['Node Type']), `eşyalar oda başına okunmalı: ${show(reads)}`);
      assert.match(n['Index Cond'] ?? n['Recheck Cond'] ?? '', /user_id = r\.owner/, `eşyalar oda sahibine göre okunmalı: ${show(reads)}`);
    }
  });

  test('odanın susturma listesi ve dakikalık taramalar: dizinden, yalnız gereken satırlar', async () => {
    await load();
    const owners = await seed();
    const owner = await h.signUp('Susturan Sahip');
    const target = await h.signUp('Susturulan');
    const room = (await ok(call('POST', '/api/rooms', { title: 'Kalabalık oda' }, owner.session), 'oda')).room.id;
    await ok(call('POST', '/api/rooms/mute', { room, user: target.user.id, kind: 'text', minutes: 30 }, owner.session), 'sustur');
    // A year of a busy room: 3000 mutes that ended (still 'active': an ended mute simply ran out), 30 lifted early,
    // and two seeded ones running now (one for good); other rooms' mutes, global mutes and account bans that ended.
    // `row`: one sanction per person and g (1..count): type, scope, room, reason, start_at, expires_at, status, role, revoked_at.
    const add = (row, values) =>
      h.sql.query(
        `INSERT INTO user_sanctions (user_id, sanction_type, scope, room_id, reason_code, reason_description, start_at, expires_at, is_permanent, status, created_role, revoked_at)
         SELECT o, t.type, t.scope, t.room, t.reason, 'Test', t.start_at, t.expires_at, t.expires_at IS NULL, t.status, t.role, t.revoked_at
           FROM unnest($1::uuid[]) WITH ORDINALITY AS x(o, n) CROSS JOIN generate_series(1, $2::int) g
           CROSS JOIN LATERAL (${row}) t(type, scope, room, reason, start_at, expires_at, status, role, revoked_at)`,
        values,
      );
    await add(
      `SELECT 'mute_room_text', 'room', $3::uuid, 'disruption', now() - make_interval(days => 1 + g, mins => n::int),
              now() - make_interval(days => 1 + g, mins => n::int) + interval '1 hour', 'active', 'room_admin', NULL::timestamptz`,
      [owners.slice(0, 100), 30, room],
    );
    await add(
      `SELECT 'mute_room_voice', 'room', $3::uuid, 'disruption', now() - interval '1 hour', now() + interval '1 day', 'lifted', 'room_admin', now() - interval '30 minutes'`,
      [owners.slice(100, 130), 1, room],
    );
    await add(
      `SELECT 'mute_room_voice', 'room', $3::uuid, 'disruption', now() - interval '5 minutes', CASE WHEN n = 1 THEN NULL ELSE now() + interval '2 hours' END, 'active', 'room_owner', NULL::timestamptz`,
      [owners.slice(130, 132), 1, room],
    );
    await add(
      `SELECT 'mute_room_text', 'room', (SELECT r.id FROM rooms r WHERE r.owner = o), 'disruption', now() - make_interval(days => g, mins => n::int),
              now() - make_interval(days => g, mins => n::int) + interval '10 minutes', 'active', 'room_admin', NULL::timestamptz`,
      [owners, 25],
    );
    // A mute running now in every other room: the running mutes of the whole app are no shortcut to one room's.
    await add(
      `SELECT 'mute_room_voice', 'room', (SELECT r.id FROM rooms r WHERE r.owner = o), 'disruption', now() - interval '10 minutes',
              CASE WHEN n % 4 = 0 THEN NULL ELSE now() + make_interval(hours => 1 + n::int % 48) END, 'active', 'room_owner', NULL::timestamptz`,
      [owners, 1],
    );
    await add(
      `SELECT 'mute_global_text', 'global', NULL::uuid, 'contact_sharing', now() - make_interval(days => g, mins => n::int),
              now() - make_interval(days => g, mins => n::int) + interval '1 hour', 'active', 'system', NULL::timestamptz`,
      [owners, 5],
    );
    await add(
      `SELECT 'account_ban', 'account', NULL::uuid, 'spam', now() - make_interval(days => 2 + g, mins => n::int),
              now() - make_interval(days => 1 + g, mins => n::int), 'active', 'moderator', NULL::timestamptz`,
      [owners, 3],
    );
    // One mute that ran out half a minute ago: the sweep's next window finds it.
    await add(
      `SELECT 'mute_global_voice', 'global', NULL::uuid, 'insult', now() - interval '1 hour', now() - interval '30 seconds', 'active', 'moderator', NULL::timestamptz`,
      [owners.slice(300, 301), 1],
    );
    await h.sql.query('ANALYZE user_sanctions');

    // The list the owner's phone shows: the three running mutes (one for good), newest first; nothing that ended or
    // was lifted.
    const mutes = (await ok(call('GET', `/api/rooms/mutes?room=${room}`, null, owner.session), 'susturmalar')).mutes;
    assert.equal(mutes.length, 3, JSON.stringify(mutes.map((m) => [m.userId, m.status, m.endAt])));
    assert.deepEqual(new Set(mutes.map((m) => m.userId)), new Set([target.user.id, ...owners.slice(130, 132)]));
    assert.deepEqual(mutes.map((m) => m.id), mutes.map((m) => m.id).sort((a, b) => b - a), 'en yeni önce');
    assert.equal(mutes.filter((m) => m.permanent).length, 1);

    const fill = { SANCTION_SELECT: core.SANCTION_SELECT, LIVE_SANCTION: core.LIVE_SANCTION };
    // The room's list reads its running mutes by index: not the table, not the room's 3000 ended ones. (Rows removed
    // are given per loop.)
    const list = await planOf(sqlIn('rooms.mjs', 'WHERE s.room_id = $1 AND ${LIVE_SANCTION}', fill), [room], { analyze: true });
    const reads = on(list, 'user_sanctions');
    assert.ok(reads.length >= 1 && reads.every((n) => n['Node Type'] !== 'Seq Scan'), `susturma listesi tabloyu baştan sona okumamalı: ${show(reads)}`);
    const touched = reads.reduce((s, n) => s + (n['Actual Rows'] + (n['Rows Removed by Filter'] ?? 0) + (n['Rows Removed by Index Recheck'] ?? 0)) * n['Actual Loops'], 0);
    assert.ok(touched <= 5, `yalnız süren susturmalar okunmalı, okunan: ${touched} ${show(reads)}`);

    // The minute sweeps: mutes that ended in the last window (voice comes back), account bans of the last minutes.
    const ended = sqlIn('sanctions.mjs', 'AND expires_at > $2 AND expires_at <= $3', fill);
    const MUTES = ['mute_room_text', 'mute_room_voice', 'mute_global_text', 'mute_global_voice', 'mute_all'];
    const window = [MUTES, new Date(Date.now() - 5 * 60_000), new Date()];
    assert.deepEqual((await h.sql.query(ended, window)).rows.map((x) => x.user_id), [owners[300]]);
    const sweep = on(await planOf(ended, window), 'user_sanctions');
    assert.ok(sweep.length && sweep.every((n) => n['Node Type'] !== 'Seq Scan' && /expires_at/.test(n['Index Cond'] ?? n['Recheck Cond'] ?? '')), `biten susturma taraması: ${show(sweep)}`);
    const bans = sqlIn('live.mjs', 'AND s.start_at > now() - make_interval(secs => $1)', fill);
    const voice = on(await planOf(bans, [1500]), 'user_sanctions');
    assert.ok(voice.length && voice.every((n) => n['Node Type'] !== 'Seq Scan' && /start_at/.test(n['Index Cond'] ?? n['Recheck Cond'] ?? '')), `yeni ban taraması: ${show(voice)}`);
  });
});
