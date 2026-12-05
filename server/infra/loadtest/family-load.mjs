// Load test of the family programme (Aile Faz 6, docs/AILE_FAZ6.md): a scratch database filled with many families,
// their members' days and gifts, then the minute's count (family_stats with power, points, prestige, Birlik Anıtı, the
// hourly scan) and the ranking lists timed through the API. This machine only: it creates (and with --fresh, drops)
// its own database and never touches another one.
//
//   PGHOST=127.0.0.1 PGPORT=5433 POSTGRES_USER=postgres POSTGRES_PASSWORD= \
//   node family-load.mjs [--families 10000] [--members 10] [--days 3] [--gifts 40] [--gift-days 90] [--runs 3]
//                        [--db similar_family_load] [--fresh]
//
// --gifts: gifts each member sent over the --gift-days days before today (0: none), before and after joining (members
// joined 30 days ago); the family's power sums them (the first count stores each member's past weeks once). None today:
// a whole day's gifts at once would all become Aile Faz 3 points in the first count (in life they come a few at a time).
//
// Prints each count's time, the lists' cold and cached times, a member's Görev Merkezi and the tables' sizes.
import { spawn } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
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
const FAMILIES = Number(args.families ?? 10_000);
const MEMBERS = Number(args.members ?? 10);
const DAYS = Number(args.days ?? 3);
const GIFTS = Number(args.gifts ?? 40);
const GIFT_DAYS = Number(args['gift-days'] ?? 90);
const RUNS = Number(args.runs ?? 3);
const DB = String(args.db ?? 'similar_family_load');
const PORT = Number(args.port ?? 7951);
const HOST = process.env.PGHOST ?? '127.0.0.1';
if (!/^(127\.0\.0\.1|localhost)$/.test(HOST)) {
  console.error('Yük testi yalnız bu makinedeki veritabanında çalışır (PGHOST 127.0.0.1).');
  process.exit(2);
}
if (!/^similar_[a-z_]+_load$/.test(DB)) {
  console.error('Veritabanı adı similar_…_load biçiminde olmalı (yanlışlıkla başka bir veritabanına yazılmasın).');
  process.exit(2);
}
const conn = (database) => new pg.Client({ host: HOST, port: Number(process.env.PGPORT ?? 5432), user: process.env.POSTGRES_USER ?? 'postgres', password: process.env.POSTGRES_PASSWORD ?? '', database });
const ms = (t) => `${Math.round(performance.now() - t)} ms`;

const admin = conn('postgres');
await admin.connect();
if (args.fresh) await admin.query(`DROP DATABASE IF EXISTS ${DB}`);
if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB])).rowCount) await admin.query(`CREATE DATABASE ${DB}`);
await admin.end();

// The API on the scratch database: it applies the migrations; its own minute's count is held back (we time it) and
// each count's steps are printed (stderr: "family sweep slow {power, stats, growth, compete, eco, guard, levels, rest}").
const api = spawn(process.execPath, [path.join(import.meta.dirname, '..', '..', 'api', 'index.mjs')], {
  env: { ...process.env, POSTGRES_DB: DB, API_PORT: String(PORT), ALLOW_DEV_AUTH: '1', LIVEKIT_KEYS: 'loadkey: loadsecret', PUSH_ENABLED: '0', FAMILY_SWEEP_MS: '2000000000', FAMILY_SWEEP_WARN_MS: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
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
try {
  const staff = (await call('POST', '/api/auth/dev', { deviceKey: `loadtest-admin-${'x'.repeat(24)}`, name: 'Yük Yöneticisi' })).j;
  await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [staff.user.id]);
  const view = (await call('GET', '/api/admin/live-settings', null, staff.session)).j;
  await call('POST', '/api/admin/live-settings', { changes: { family_growth_on: 1, family_compete_on: 1, family_eco_on: 1 }, reason: 'Yük testi', baseV: view.v, confirm: true }, staff.session).catch(() => null);

  const have = Number((await db.query("SELECT count(*) AS n FROM families WHERE name LIKE 'Yük Ailesi %'")).rows[0].n);
  if (have < FAMILIES) {
    let t = performance.now();
    const people = FAMILIES * MEMBERS;
    // Their own numbers given here, from the top of the allowed range: the sign-up trigger's check for a free number
    // is planned on the still-empty table and scans it for every row (100.000 people took longer than half an hour).
    await db.query(
      `INSERT INTO users (name, created_at, public_no)
       SELECT 'Yük ' || row_number() OVER (ORDER BY s.n), now() - interval '60 days', s.n
         FROM (SELECT 100000000000 + k::bigint * 7919 AS n FROM generate_series(1010228 - $1 * 2, 1010228) k) s
        WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.public_no = s.n) LIMIT $1`,
      [people],
    );
    await db.query(`CREATE TEMP TABLE lu AS SELECT id, (row_number() OVER (ORDER BY created_at, name) - 1) AS k FROM users WHERE name ~ '^Yük [0-9]+$'`);
    await db.query('CREATE INDEX ON lu (k)');
    await db.query(
      `INSERT INTO families (name, leader, created_at) SELECT 'Yük Ailesi ' || f, lu.id, now() - make_interval(days => 20 + f % 300) FROM generate_series(0, $1 - 1) f JOIN lu ON lu.k = f * $2`,
      [FAMILIES, MEMBERS],
    );
    await db.query(`CREATE TEMP TABLE lf AS SELECT id, (row_number() OVER (ORDER BY id) - 1) AS f FROM families WHERE name LIKE 'Yük Ailesi %'`);
    await db.query(
      `INSERT INTO family_members (user_id, family_id, role, rank, joined_at)
       SELECT lu.id, lf.id, CASE WHEN lu.k % $1 = 0 THEN 'owner' ELSE 'member' END, CASE WHEN lu.k % $1 = 0 THEN 'reis' ELSE 'uye' END, now() - interval '30 days'
         FROM lu JOIN lf ON lf.f = lu.k / $1`,
      [MEMBERS],
    );
    console.log(`kişiler ve aileler: ${people} kişi, ${FAMILIES} aile (${ms(t)})`);
    t = performance.now();
    // Each member's last days: chat lines, room minutes, the visit, people talked to (random but fixed by the seed).
    await db.query(
      `INSERT INTO family_day_counts (user_id, family_id, day, metric, n)
       SELECT fm.user_id, fm.family_id, (now() AT TIME ZONE 'Europe/Istanbul')::date - d, m.metric,
              CASE m.metric WHEN 'chat' THEN (abs(hashtext(fm.user_id::text || d)) % 13) WHEN 'room_min' THEN (abs(hashtext(fm.user_id::text || d || 'r')) % 61)
                            WHEN 'visit' THEN 1 ELSE (abs(hashtext(fm.user_id::text || d || 'p')) % 4) END
         FROM family_members fm JOIN lf ON lf.id = fm.family_id CROSS JOIN generate_series(0, $1 - 1) d CROSS JOIN (VALUES ('chat'), ('room_min'), ('visit'), ('peers')) m(metric)
         WHERE abs(hashtext(fm.user_id::text || d || 'on')) % 10 < 7
       ON CONFLICT DO NOTHING`,
      [DAYS],
    );
    await db.query(
      `INSERT INTO family_task_claims (task_id, family_id, user_id, period, akp, claimed_at)
       SELECT 'gunluk-sohbet', fm.family_id, fm.user_id, 'd:load', 20, now() - interval '1 hour' FROM family_members fm JOIN lf ON lf.id = fm.family_id
        WHERE abs(hashtext(fm.user_id::text || 't')) % 10 < 3 ON CONFLICT DO NOTHING`,
    );
    console.log(`günlük sayımlar ve görevler: ${Number((await db.query('SELECT count(*) AS n FROM family_day_counts')).rows[0].n)} satır (${ms(t)})`);
    await db.query('ANALYZE');
  }
  // The members' gifts (the family's power), to anyone of them, until yesterday; a database seeded before this option
  // gets them now.
  if (GIFTS > 0 && !(await db.query("SELECT EXISTS (SELECT 1 FROM gift_events WHERE ref LIKE 'load:%') AS x")).rows[0].x) {
    const t = performance.now();
    await db.query(`CREATE TEMP TABLE lg AS SELECT id, (row_number() OVER (ORDER BY created_at, name) - 1) AS k FROM users WHERE name ~ '^Yük [0-9]+$'`);
    await db.query('CREATE INDEX ON lg (k)');
    const people = Number((await db.query('SELECT count(*) AS n FROM lg')).rows[0].n);
    // Without the guard trigger and key checks (superuser; otherwise just slower): made-up rows, all consistent.
    await db.query('SET session_replication_role = replica').catch(() => null);
    await db.query(
      `INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, room, ref, created_at)
       SELECT s.id, r.id, 'g1', 1, 10 + (i % 500) * 10, 10 + (i % 500) * 10, NULL, 'load:' || i,
              (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul') - interval '1 second' - make_interval(secs => (i::bigint * 7919 % ($2::bigint * 86400))::int)
         FROM generate_series(1, $1::bigint) i JOIN lg s ON s.k = (i * 104729) % $3 JOIN lg r ON r.k = (i * 15485863) % $3`,
      [people * GIFTS, GIFT_DAYS, people],
    );
    await db.query('SET session_replication_role = DEFAULT').catch(() => null);
    // Written into the past, behind where the API's first count may have stored the members' power already: they start
    // over, as after the deploy (the first count below stores everyone's history once).
    await db.query('UPDATE family_members SET power_settled = 0, power_settled_to = NULL WHERE power_settled_to IS NOT NULL');
    await db.query('ANALYZE gift_events');
    console.log(`hediyeler: ${people * GIFTS} satır, son ${GIFT_DAYS} gün (${ms(t)})`);
  }

  console.log('\nDakikalık sayım (aile özeti, puanlar, prestij, anıt, tarama):');
  for (let i = 1; i <= RUNS; i++) {
    const r = await call('POST', '/api/admin/families/recount', {}, staff.session);
    console.log(`  ${i}. sayım: ${Math.round(r.took)} ms (${r.j.counted} aile)`);
  }
  // The counted power against the whole history (the sum before migration 218 stored the past): no family may differ.
  const off = Number(
    (
      await db.query(
        `SELECT count(*) AS n FROM family_stats st JOIN families f ON f.id = st.family_id AND f.closed_at IS NULL
           LEFT JOIN (SELECT fm.family_id, sum(g.total) AS p FROM family_members fm JOIN gift_events g ON g.sender = fm.user_id AND g.created_at >= fm.joined_at GROUP BY fm.family_id) w
             ON w.family_id = st.family_id
          WHERE st.power <> COALESCE(w.p, 0)`,
      )
    ).rows[0].n,
  );
  console.log(`  aile gücü tüm geçmişin toplamıyla ${off ? `${off} ailede FARKLI` : 'her ailede aynı'}`);
  console.log('\nSıralama listeleri (ilk okuma / önbellekten):');
  for (const board of ['week', 'month', 'rising', 'active', 'general']) {
    const a = await call('GET', `/api/family/rankings?board=${board}`, null, staff.session);
    const b = await call('GET', `/api/family/rankings?board=${board}`, null, staff.session);
    console.log(`  ${board}: ${Math.round(a.took)} ms / ${Math.round(b.took)} ms`);
  }
  // A member's own screens.
  const member = (await db.query("SELECT fm.user_id FROM family_members fm JOIN families f ON f.id = fm.family_id WHERE f.name LIKE 'Yük Ailesi %' AND fm.rank = 'uye' LIMIT 1")).rows[0].user_id;
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')", [crypto.createHash('sha256').update(token).digest('hex'), member]);
  for (const p of ['/api/family', '/api/family/growth', '/api/family/prestige', '/api/family/monument', '/api/family/treasury']) {
    const r = await call('GET', p, null, token);
    console.log(`  üye ${p}: ${Math.round(r.took)} ms`);
  }
  const sizes = (
    await db.query(
      "SELECT relname, pg_size_pretty(pg_total_relation_size(c.oid)) AS size FROM pg_class c WHERE relname IN ('family_day_counts', 'family_score_events', 'family_stats', 'family_monuments', 'family_members', 'gift_events') ORDER BY pg_total_relation_size(c.oid) DESC",
    )
  ).rows;
  console.log('\nTablolar:', sizes.map((x) => `${x.relname} ${x.size}`).join(', '));
} finally {
  await db.end();
  api.kill();
}
