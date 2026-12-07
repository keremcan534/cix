// Load test of Otomatik mesaj's matching (docs/OTOMATIK_MESAJ.md, server/api/auto-chat.mjs): a scratch database with a
// busy day's people (sessions, streamers, privacy choices, messages, a month of automatic messages), then the candidate
// men's read on its own (the minute's biggest) and whole matching rounds through the API (POST /api/admin/auto-chat/
// round). This machine only: it creates (and with --fresh, drops) its own database and never touches another one.
//
//   PGHOST=127.0.0.1 PGPORT=5432 POSTGRES_USER=postgres POSTGRES_PASSWORD= \
//   node auto-chat-load.mjs [--users 200000] [--day 55000] [--online 5000] [--messages 300000] [--runs 3] [--rounds 3]
//                           [--db similar_autochat_load] [--fresh]
//
// --day: people seen in the last 24 hours, --online: of them, seen in the last 15 minutes (a third are women). A
// database kept from an earlier run gets its sessions and automatic messages moved to now.
import { spawn } from 'node:child_process';
import path from 'node:path';
import pg from '../../api/node_modules/pg/lib/index.js';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split(/\s*--/)
    .filter(Boolean)
    .map((a) => {
      const [k, ...v] = a.split(/\s+/);
      return [k, v.join(' ') || true];
    }),
);
const USERS = Number(args.users ?? 200_000);
const DAY = Number(args.day ?? 55_000);
const ONLINE = Number(args.online ?? 5_000);
const MESSAGES = Number(args.messages ?? 300_000);
const RUNS = Number(args.runs ?? 3);
const ROUNDS = Number(args.rounds ?? 3);
const DB = String(args.db ?? 'similar_autochat_load');
const PORT = Number(args.port ?? 7952);
const HOST = process.env.PGHOST ?? '127.0.0.1';
if (!/^(127\.0\.0\.1|localhost)$/.test(HOST)) {
  console.error('Yük testi yalnız bu makinedeki veritabanında çalışır (PGHOST 127.0.0.1).');
  process.exit(2);
}
if (!/^similar_[a-z_]+_load$/.test(DB)) {
  console.error('Veritabanı adı similar_…_load biçiminde olmalı (yanlışlıkla başka bir veritabanına yazılmasın).');
  process.exit(2);
}
if (!(USERS >= 3000 && DAY <= USERS && ONLINE <= DAY)) {
  console.error('--users en az 3000 olmalı; --day kişi sayısını, --online --day sayısını geçmemeli.');
  process.exit(2);
}
const conn = (database) => new pg.Client({ host: HOST, port: Number(process.env.PGPORT ?? 5432), user: process.env.POSTGRES_USER ?? 'postgres', password: process.env.POSTGRES_PASSWORD ?? '', database });
const ms = (t) => `${Math.round(performance.now() - t)} ms`;

const admin = conn('postgres');
await admin.connect();
if (args.fresh) await admin.query(`DROP DATABASE IF EXISTS ${DB}`);
if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB])).rowCount) await admin.query(`CREATE DATABASE ${DB}`);
await admin.end();

// The API on the scratch database: it applies the migrations; its own minute's sweep is off (the rounds are timed).
const env = { ...process.env, POSTGRES_DB: DB, API_PORT: String(PORT), ALLOW_DEV_AUTH: '1', LIVEKIT_KEYS: 'loadkey: loadsecret', PUSH_ENABLED: '0', AUTO_CHAT_SWEEP_MS: '0' };
const api = spawn(process.execPath, [path.join(import.meta.dirname, '..', '..', 'api', 'index.mjs')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve, reject) => {
  let buf = '';
  api.stdout.on('data', (d) => {
    buf += String(d);
    if (buf.includes('api on')) resolve();
  });
  api.on('exit', (c) => reject(new Error(`api exited ${c}`)));
});
const BASE = `http://127.0.0.1:${PORT}`;
const call = async (method, p, body, session) => {
  const t = performance.now();
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (r.status !== 200) throw new Error(`${method} ${p}: ${r.status} ${j.error}`);
  return { j, took: performance.now() - t };
};

const db = conn(DB);
await db.connect();
// Each person's place in the day: online, seen today, or earlier (drawn again on every run).
const SEEN = `CASE WHEN x.r < ${ONLINE / USERS} THEN now() - random() * interval '14 minutes'
                   WHEN x.r < ${DAY / USERS} THEN now() - interval '16 minutes' - random() * interval '23 hours 40 minutes'
                   ELSE now() - interval '1 day 1 minute' - random() * interval '179 days' END`;
try {
  const staff = (await call('POST', '/api/auth/dev', { deviceKey: `loadtest-admin-${'x'.repeat(24)}`, name: 'Yük Yöneticisi' })).j;
  await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [staff.user.id]);

  await db.query(`CREATE TABLE IF NOT EXISTS load_people (k int PRIMARY KEY, id uuid NOT NULL)`);
  const have = Number((await db.query('SELECT count(*) AS n FROM load_people')).rows[0].n);
  let t = performance.now();
  if (have) {
    // Kept from an earlier run: the day starts now.
    await db.query(`UPDATE sessions s SET last_seen_at = ${SEEN} FROM (SELECT k, id, random() AS r FROM load_people) x WHERE s.user_id = x.id AND s.token_hash = md5('yuk-' || x.k)`);
    await db.query("UPDATE auto_sends SET created_at = created_at + d, replied_at = replied_at + d FROM (SELECT now() - max(created_at) - interval '1 minute' AS d FROM auto_sends) m");
    console.log(`${have} kişi bir önceki çalıştırmadan, şimdiye taşındı (${ms(t)})`);
    t = performance.now();
  }
  if (have < USERS) {
    // Their own free numbers, from the top of the allowed range (family-load.mjs: the sign-up trigger's search is slow
    // here). Every third a woman; accounts up to 180 days old.
    await db.query(
      `WITH s AS (
         SELECT $1 + row_number() OVER (ORDER BY c.n DESC) - 1 AS k, c.n
           FROM (SELECT 100000000000 + j::bigint * 7919 AS n FROM generate_series(1010228 - $2 * 2 - 100, 1010228) j) c
          WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.public_no = c.n)
          ORDER BY c.n DESC LIMIT $2 - $1),
       u AS (
         INSERT INTO users (name, created_at, public_no, gender)
         SELECT 'Yük ' || s.k, now() - random() * interval '180 days', s.n, CASE WHEN s.k % 3 = 0 THEN 'Kadın' ELSE 'Erkek' END FROM s
         RETURNING id, name)
       INSERT INTO load_people (k, id) SELECT substr(name, 5)::int, id FROM u`,
      [have, USERS],
    );
    await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at, device, last_seen_at)
                    SELECT md5('yuk-' || x.k), x.id, now() + interval '30 days', 'yük', ${SEEN} FROM (SELECT k, id, random() AS r FROM load_people WHERE k >= $1) x`, [have]);
    // 300 agencies; 3,000 women stream for them (the other women are held by the centre: streamers too).
    await db.query(`INSERT INTO agencies (code, name, level, status, owner_id) SELECT 'YK' || lpad(k::text, 3, '0'), 'Yük Ajansı ' || k, 1, 'approved', id FROM load_people WHERE k BETWEEN 1 AND 300 ON CONFLICT DO NOTHING`);
    await db.query(
      `INSERT INTO agency_streamers (streamer_id, agency_id, method)
       SELECT p.id, a.id, 'admin' FROM load_people p JOIN (SELECT id, row_number() OVER (ORDER BY code) - 1 AS n FROM agencies WHERE code LIKE 'YK%') a ON a.n = p.k % 300
        WHERE p.k BETWEEN 303 AND 9300 AND p.k % 3 = 0 ON CONFLICT DO NOTHING`,
    );
    // 30% chose something on Gizlilik: a third of them take no automatic messages; a third have seen the free start's card.
    await db.query(`INSERT INTO privacy_settings (user_id, auto_receive, auto_opener_seen) SELECT id, k % 10 <> 7, k % 10 = 1 FROM load_people WHERE k % 10 IN (1, 4, 7) ON CONFLICT DO NOTHING`);
  }
  if (!have) {
    // Messages over 60 days (the chat days' trigger is left out: nothing here reads it).
    await db.query('ALTER TABLE messages DISABLE TRIGGER USER');
    await db.query(
      `INSERT INTO messages (sender, recipient, body, ref, created_at, read_at)
       SELECT a.id, b.id, 'merhaba', 'yuk-' || g, x.t, x.t + interval '1 minute'
         FROM (SELECT g, (random() * ($2 - 1))::int AS ai, (random() * ($2 - 1))::int AS bi, now() - random() * interval '60 days' AS t FROM generate_series(1, $1) g) x
         JOIN load_people a ON a.k = x.ai JOIN load_people b ON b.k = x.bi WHERE x.ai <> x.bi`,
      [MESSAGES, USERS],
    );
    await db.query('ALTER TABLE messages ENABLE TRIGGER USER');
    // A month of automatic messages: 600 streamers x 10 a day to men; 2,000 men's free starts a day to women.
    await db.query(
      `INSERT INTO auto_sends (kind, sender, recipient, message_id, template_no, created_at, replied_at)
       SELECT 'streamer', s.id, r.id, x.g, 1 + x.g % 10, x.t, CASE WHEN random() < 0.15 THEN x.t + interval '3 minutes' END
         FROM (SELECT g, 303 + 3 * (g % 600) AS sk, 1 + 3 * (random() * ($1 / 3 - 1))::int + g % 2 AS rk, now() - random() * interval '30 days' AS t FROM generate_series(1, 180000) g) x
         JOIN load_people s ON s.k = x.sk JOIN load_people r ON r.k = x.rk`,
      [USERS],
    );
    await db.query(
      `INSERT INTO auto_sends (kind, sender, recipient, message_id, template_no, created_at, replied_at)
       SELECT 'opener', s.id, r.id, x.g, 1 + x.g % 5, x.t, CASE WHEN random() < 0.2 THEN x.t + interval '5 minutes' END
         FROM (SELECT g, 1 + 3 * (random() * ($1 / 3 - 1))::int AS sk, 3 * (random() * ($1 / 3 - 1))::int AS rk, now() - random() * interval '30 days' AS t FROM generate_series(1, 60000) g) x
         JOIN load_people s ON s.k = x.sk JOIN load_people r ON r.k = x.rk`,
      [USERS],
    );
  }
  if (have < USERS) console.log(`veri: ${USERS - have} yeni kişi${have ? '' : `, ${MESSAGES} mesaj, 240.000 otomatik mesaj`} (${ms(t)})`);
  // People chatting now (the last 10 minutes' lines).
  await db.query(
    `INSERT INTO messages (sender, recipient, body, ref, created_at)
     SELECT a.id, b.id, 'şimdi', 'yuk-now-' || gen_random_uuid(), now() - random() * interval '10 minutes'
       FROM (SELECT (random() * ($1 - 1))::int AS ai, (random() * ($1 - 1))::int AS bi FROM generate_series(1, 300)) x
       JOIN load_people a ON a.k = x.ai JOIN load_people b ON b.k = x.bi WHERE x.ai <> x.bi`,
    [USERS],
  );
  await db.query('ANALYZE');
  const day = (await db.query("SELECT count(DISTINCT s.user_id) FILTER (WHERE u.gender = 'Erkek')::int AS men, count(DISTINCT s.user_id)::int AS all FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.last_seen_at > now() - interval '1 day'")).rows[0];
  console.log(`son 24 saatte görülen: ${day.all} kişi, ${day.men} erkek`);

  // The candidate men's read on its own, in this process on the same database (as the sweep runs it).
  Object.assign(process.env, { POSTGRES_DB: DB, LIVEKIT_KEYS: env.LIVEKIT_KEYS, PUSH_ENABLED: '0' });
  const core = await import('../../api/core.mjs');
  const auto = await import('../../api/auto-chat.mjs');
  const { live } = await import('../../api/live-settings.mjs');
  console.log('\nAday erkekler okuması:');
  for (let i = 1; i <= RUNS; i++) {
    t = performance.now();
    const { text, values } = auto.candidateRead(live());
    const r = await auto.matchRead(text, values);
    console.log(`  ${i}. okuma: ${ms(t)} (${r.rowCount} aday, ${r.rows.filter((x) => x.online).length} çevrimiçi)`);
  }
  await core.db.end();

  // Whole rounds through the API: the ready streamers, the candidates, the closed pairs, the sends, the free starts.
  console.log('\nEşleştirme turları (API):');
  for (let i = 1; i <= ROUNDS; i++) {
    // The streamers' last automatic message 25 minutes back, so their turn comes again.
    await db.query("UPDATE auto_sends SET created_at = created_at - interval '25 minutes' WHERE created_at > now() - interval '25 minutes'");
    const r = await call('POST', '/api/admin/auto-chat/round', {}, staff.session);
    console.log(`  ${i}. tur: ${Math.round(r.took)} ms (${r.j.streamer} yayıncı mesajı, ${r.j.opener} ücretsiz başlangıç)`);
  }
  const sizes = (await db.query("SELECT relname, pg_size_pretty(pg_total_relation_size(c.oid)) AS size FROM pg_class c WHERE relname IN ('sessions', 'messages', 'auto_sends', 'users') ORDER BY pg_total_relation_size(c.oid) DESC")).rows;
  console.log('\nTablolar:', sizes.map((x) => `${x.relname} ${x.size}`).join(', '));
} finally {
  await db.end();
  api.kill();
}
