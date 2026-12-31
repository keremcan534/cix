// Otomatik mesaj's candidate read (auto-chat.mjs candidateRead) with thousands of people: the day's men are ordered
// first (online, then newest account), and the per-man checks run down that order only until 500 pass. Before Dec 2026
// every man seen in a day was checked one by one each minute: ~1.5 s of database CPU at ~55k people a day, ~3 s with
// Postgres compiling those checks with LLVM first. The server's modules run in this process on the test database, so
// the read's own plan shows how many men it looked at.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_CHAT_SWEEP_MS: '0' });
const q = (s, p) => h.sql.query(s, p);

// The server's modules in this process, on the API's database: loaded once the test database exists (core.mjs makes
// its pool at load), so nothing imports them statically here.
let core;
let auto;
let live;
async function load() {
  for (const k of ['PGHOST', 'PGPORT', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'LIVEKIT_KEYS']) if (h.env[k] !== undefined) process.env[k] = h.env[k];
  core = await import('../core.mjs');
  auto = await import('../auto-chat.mjs');
  ({ live } = await import('../live-settings.mjs'));
}

/**
 * `n` accounts at once, without signing up (thousands in a second): `gender`, made `days` days ago one second apart,
 * each with a session last seen `seenMin` minutes ago. Their ids, newest first.
 */
async function people(n, { gender = 'Erkek', days = 1, seenMin = 5 } = {}) {
  const r = await q(
    `WITH u AS (
       INSERT INTO users (name, gender, created_at)
       SELECT 'Tarama ' || g, $1,
              now() - make_interval(days => $2) - make_interval(secs => g)
         FROM generate_series(1, $3) g
       RETURNING id, created_at),
     s AS (INSERT INTO sessions (token_hash, user_id, expires_at, last_seen_at)
           SELECT md5(u.id::text || $5), u.id, now() + interval '30 days', now() - make_interval(mins => $4) FROM u)
     SELECT id FROM u ORDER BY created_at DESC`,
    [gender, days, n, seenMin, rnd(6)],
  );
  return r.rows.map((x) => x.id);
}
const one = async (opts) => (await people(1, { days: 0, seenMin: 1, ...opts }))[0];

/** Every node of an EXPLAIN (FORMAT JSON) plan, subplans included. */
const nodes = (p) => [p, ...(p.Plans ?? []).flatMap(nodes)];

describe('Otomatik mesaj adayları', () => {
  let online;
  let offline;
  let older;
  const skipped = {};

  before(async () => {
    await load();
    // The ones who must be left out are the newest and online: if the order came first and a check were skipped, they
    // would head the list.
    const woman = await one({ gender: 'Kadın' });
    skipped.receivesNone = await one();
    await q('INSERT INTO privacy_settings (user_id, auto_receive) VALUES ($1, false)', [skipped.receivesNone]);
    // Only a subscriber's choice counts (levels.mjs auto_messages).
    await q("UPDATE users SET vip_sub_until = now() + interval '5 days' WHERE id = $1", [skipped.receivesNone]);
    skipped.gotOne = await one();
    await q("INSERT INTO auto_sends (kind, sender, recipient, message_id, template_no, created_at) VALUES ('streamer', $1, $2, 1, 1, now() - interval '30 minutes')", [woman, skipped.gotOne]);
    skipped.chatting = await one();
    await q("INSERT INTO messages (sender, recipient, body, ref, created_at) VALUES ($1, $2, 'Selam', $3, now() - interval '3 minutes')", [skipped.chatting, woman, rnd(8)]);
    skipped.agencyOwner = await one();
    const [ag] = (await q("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, $2, 1, 'approved', $3) RETURNING id", [`T${rnd(4).toUpperCase()}`, `Tarama ${rnd(4)}`, skipped.agencyOwner])).rows;
    skipped.agencyStreamer = await one();
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [skipped.agencyStreamer, ag.id]);
    skipped.familyOwner = await one();
    const [fam] = (await q('INSERT INTO families (name, leader) VALUES ($1, $2) RETURNING id', [`Tarama ${rnd(4)}`, skipped.familyOwner])).rows;
    const members = await people(live().familyCashoutMembers - 1, { gender: null, seenMin: 3 * 1440 });
    await q("INSERT INTO family_members (user_id, family_id, role) SELECT x, $2, CASE WHEN x = $3 THEN 'owner' ELSE 'member' END FROM unnest($1::uuid[]) x", [[skipped.familyOwner, ...members], fam.id, skipped.familyOwner]);
    skipped.deleted = await one();
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [skipped.deleted]);
    skipped.noGender = await one({ gender: null });
    skipped.notToday = await one({ seenMin: 2 * 1440 });
    // Online men made 10 days ago; men seen 2 hours ago, newer (a day old), then older ones seen 6 hours ago.
    online = await people(300, { days: 10, seenMin: 5 });
    offline = await people(400, { days: 1, seenMin: 120 });
    older = await people(1200, { days: 20, seenMin: 360 });
  });
  // Before the harness drops the database under it.
  after(async () => {
    await core?.db.end().catch(() => {});
  });

  test('önce çevrimiçi olanlar, sonra en yeni hesaplar; kurala uymayan atlanır, liste 500 ile dolar', async () => {
    const { text, values } = auto.candidateRead(live());
    const rows = (await auto.matchRead(text, values)).rows;
    assert.deepEqual(
      rows.map((x) => x.id),
      [...online, ...offline.slice(0, 200)],
    );
    assert.deepEqual(
      rows.map((x) => x.online),
      [...online.map(() => true), ...offline.slice(0, 200).map(() => false)],
    );
    const ids = new Set(rows.map((x) => x.id));
    for (const [why, id] of Object.entries(skipped)) assert.ok(!ids.has(id), why);
    assert.ok(!ids.has(older[0]));
    // The scored list the round uses (manScore): men from that read only.
    const men = await auto.candidateMen(live());
    assert.equal(men.length, 300);
    assert.ok(men.every((m) => ids.has(m.id)));
  });

  test('kişi başına denetim yalnız liste dolana kadar yapılır, LLVM derlemesi olmadan', async () => {
    const { text, values } = auto.candidateRead(live());
    const [{ 'QUERY PLAN': [plan] }] = (await auto.matchRead(`EXPLAIN (ANALYZE, FORMAT JSON) ${text}`, values)).rows;
    assert.equal(plan.JIT, undefined, 'JIT');
    // A man's autoReceive choice is read once per man looked at (a scalar read, never hashed).
    const loops = Math.max(...nodes(plan.Plan).filter((n) => n['Relation Name'] === 'privacy_settings').map((n) => n['Actual Loops']));
    const seen = (await q("SELECT count(*)::int AS n FROM users u WHERE u.gender = 'Erkek' AND EXISTS (SELECT 1 FROM sessions o WHERE o.user_id = u.id AND o.last_seen_at > now() - interval '1 day')")).rows[0].n;
    assert.ok(seen > 1900, `günün erkekleri ${seen}`);
    assert.ok(loops >= 500 && loops <= 520, `bakılan ${loops} / ${seen}`);
  });

  test('eşleştirme okuması JIT kapalı çalışır; ayar havuzdaki bağlantıda kalmaz', async () => {
    const outside = (await core.db.query("SELECT current_setting('jit') AS jit")).rows[0].jit;
    assert.equal((await auto.matchRead("SELECT current_setting('jit') AS jit, $1::int AS n", [1])).rows[0].jit, 'off');
    for (let i = 0; i < 3; i++) assert.equal((await core.db.query("SELECT current_setting('jit') AS jit")).rows[0].jit, outside);
  });
});
