// Realistic user mix for the API (docs/LOAD_TEST_RESULTS.md). Test servers only: device sign-in (ALLOW_DEV_AUTH=1) and
// test coins (ALLOW_TEST_TOPUP=1); every virtual user is a real account with real ledger rows. Never point it at the
// live server: a URL other than this machine needs --yes.
//
//   node scenario-load.mjs --base http://127.0.0.1:7890 --stages 50,100,250 --seconds 60 [--think 15000]
//        [--stop-errors 50] [--mode load|spike|soak] [--spike-from 100] [--minutes 30] [--rooms 30] [--api-pid N]
//        [--psql path/to/psql] [--pgport 5432] [--pgdb similar] [--out result.json]
//
// A user signs in, gets test coins, keeps the live line open (GET /api/live) and every `think` ms on average does one
// of: the room list, entering a room (the room and its voice token), re-reading the room it is in, who is in rooms,
// the live ping, its own profile and balance, someone else's profile, a direct message, the inbox, a gift at the
// server's price, a test coin purchase, the rankings, the catalog, creating a room, or dropping and reopening its live
// line (a phone that lost the network). Modes: load = stages one after another; spike = --spike-from users, then all
// users of the first stage join within 5 s; soak = the first stage for --minutes, a report per minute (memory trend).
// Per stage: requests per second, p50/p95/p99 latency per request kind, errors by status, CPU and memory of the API and
// of Postgres (same machine), and Postgres connections.
import http from 'node:http';
import fs from 'node:fs';
import { execFile } from 'node:child_process';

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
const BASE = new URL(String(args.base ?? 'http://127.0.0.1:7890'));
const STAGES = String(args.stages ?? '50,100').split(',').map(Number);
const SECONDS = Number(args.seconds ?? 60);
const THINK = Number(args.think ?? 15000);
const MODE = String(args.mode ?? 'load');
// Accounts with a past (weeks of use): that many ledger rows and messages each, written straight into the test
// database before the first stage (needs --psql). Pairs of +5 and -5 diamonds, so the money checks still hold.
const HISTORY = Math.floor(Number(args.history ?? 0) / 2) * 2;
const MESSAGES = Number(args.messages ?? 0);
// A stage with more errors than this (percent) ends the run: higher ones would only show the same collapse.
const STOP_ERRORS = Number(args['stop-errors'] ?? 50);
const ROOMS = Number(args.rooms ?? 30);
const API_PID = args['api-pid'] ? Number(args['api-pid']) : null;
const PG_PID = args['pg-pid'] ? Number(args['pg-pid']) : null;
const PSQL = args.psql ? String(args.psql) : null;
const OUT = args.out ? String(args.out) : null;
if (!/^(127\.0\.0\.1|localhost)$/.test(BASE.hostname) && args.yes !== true) {
  console.error('Bu adres bu makine değil: canlı ya da paylaşılan bir sunucuya yük vermek için --yes ekle.');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n = 24) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const t0 = performance.now();
const now = () => performance.now() - t0;

// Requests share a keep-alive pool (a phone keeps a few connections); every live line has its own socket.
const agent = new http.Agent({ keepAlive: true, maxSockets: 3000, maxFreeSockets: 512 });
const lineAgent = new http.Agent({ keepAlive: false, maxSockets: Infinity });

/** Every request: [ms since start, label, status, latency ms, bytes]. Status -1: network error, -2: timeout. */
const log = [];
let bytesIn = 0;
function call(label, method, path, session, body) {
  const s = performance.now();
  return new Promise((resolve) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request(
      { host: BASE.hostname, port: BASE.port, path, method, agent, timeout: 30_000, headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}), ...(data ? { 'content-length': data.length } : {}) } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          bytesIn += buf.length;
          log.push([s - t0, label, res.statusCode, performance.now() - s, buf.length]);
          let j = {};
          try {
            j = JSON.parse(buf.toString('utf8') || '{}');
          } catch {}
          resolve(j);
        });
        res.on('error', () => (log.push([s - t0, label, -1, performance.now() - s, 0]), resolve({})));
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => (log.push([s - t0, label, e.message === 'timeout' ? -2 : -1, performance.now() - s, 0]), resolve({})));
    if (data) req.write(data);
    req.end();
  });
}

// --- Machine figures: CPU and memory of the API and Postgres, Postgres connections ------------------------------------
let lastProc = null;
function procSample() {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      // One cluster only: its postmaster (--pg-pid) and the backends it started. CPU in ms, memory = private bytes
      // (working sets double-count Postgres' shared memory).
      const cmd = `Get-CimInstance Win32_Process -Filter "Name='postgres.exe'${API_PID ? ` OR ProcessId=${API_PID}` : ''}" | Select-Object ProcessId,ParentProcessId,Name,@{n='cpu';e={($_.KernelModeTime+$_.UserModeTime)/10000}},@{n='mem';e={$_.PrivatePageCount}} | ConvertTo-Json -Compress`;
      execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { timeout: 10_000, windowsHide: true }, (err, out) => {
        if (err) return resolve(null);
        let rows = [];
        try {
          rows = [].concat(JSON.parse(out || '[]'));
        } catch {}
        const api = rows.find((r) => r.ProcessId === API_PID);
        const pg = rows.filter((r) => /postgres/i.test(r.Name) && (!PG_PID || r.ProcessId === PG_PID || r.ParentProcessId === PG_PID));
        resolve({ at: performance.now(), apiCpu: api?.cpu ?? 0, apiMem: api?.mem ?? 0, pgCpu: pg.reduce((a, r) => a + (r.cpu ?? 0), 0), pgMem: pg.reduce((a, r) => a + (r.mem ?? 0), 0), pgProcs: pg.length });
      });
    } else {
      const ticks = (pid) => {
        try {
          const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
          return ((Number(f[11]) + Number(f[12])) * 1000) / 100;
        } catch {
          return 0;
        }
      };
      const rss = (pid) => {
        try {
          return Number(fs.readFileSync(`/proc/${pid}/statm`, 'utf8').split(' ')[1]) * 4096;
        } catch {
          return 0;
        }
      };
      let pgCpu = 0;
      let pgMem = 0;
      let pgProcs = 0;
      for (const d of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(d)) continue;
        try {
          if (fs.readFileSync(`/proc/${d}/comm`, 'utf8').trim() === 'postgres') (pgCpu += ticks(d)), (pgMem += rss(d)), pgProcs++;
        } catch {}
      }
      resolve({ at: performance.now(), apiCpu: API_PID ? ticks(API_PID) : 0, apiMem: API_PID ? rss(API_PID) : 0, pgCpu, pgMem, pgProcs });
    }
  });
}
function pgConnections() {
  return new Promise((resolve) => {
    if (!PSQL) return resolve(null);
    execFile(PSQL, ['-h', '127.0.0.1', '-p', String(args.pgport ?? 5432), '-U', 'postgres', '-d', String(args.pgdb ?? 'postgres'), '-At', '-c', "SELECT count(*) || ' ' || count(*) FILTER (WHERE state = 'active') FROM pg_stat_activity WHERE backend_type = 'client backend'"], { timeout: 10_000, windowsHide: true }, (err, out) => {
      if (err) return resolve(null);
      const [all, active] = String(out).trim().split(' ').map(Number);
      resolve({ all, active });
    });
  });
}
/** Samples every 2 s while a window runs: CPU % (of one core), peak memory, peak connections. */
function sampler() {
  const samples = [];
  let on = true;
  (async () => {
    while (on) {
      const [p, c] = await Promise.all([procSample(), pgConnections()]);
      if (p) samples.push({ ...p, conn: c });
      await sleep(2000);
    }
  })();
  return {
    stop() {
      on = false;
      if (samples.length < 2) return {};
      const a = samples[0];
      const b = samples[samples.length - 1];
      const secs = (b.at - a.at) / 1000;
      const peak = (k) => Math.max(...samples.map((s) => s[k] ?? 0));
      const conns = samples.map((s) => s.conn?.all ?? 0);
      const active = samples.map((s) => s.conn?.active ?? 0);
      return {
        apiCpuPct: Math.round(((b.apiCpu - a.apiCpu) / 1000 / secs) * 100),
        pgCpuPct: Math.round(((b.pgCpu - a.pgCpu) / 1000 / secs) * 100),
        apiMemMb: Math.round(peak('apiMem') / 1e6),
        pgMemMb: Math.round(peak('pgMem') / 1e6),
        pgProcs: peak('pgProcs'),
        pgConnPeak: Math.max(...conns),
        pgActivePeak: Math.max(...active),
      };
    },
  };
}

// --- Users ------------------------------------------------------------------------------------------------------------
const users = [];
const rooms = [];
async function newUser(i) {
  const s = await call('giriş', 'POST', '/api/auth/dev', null, { deviceKey: rnd(40), name: `Yük ${i}` });
  if (!s.session) return null;
  const u = { id: s.user.id, session: s.session, stop: false, line: null, room: null, sent: 0 };
  await call('jeton yükle', 'POST', '/api/wallet/test-topup', u.session, { amount: 100000, ref: `lt-${rnd(16)}` });
  return u;
}
async function addUsers(n) {
  const made = [];
  const s = performance.now();
  for (let i = 0; i < n; i += 50) {
    const batch = await Promise.all(Array.from({ length: Math.min(50, n - i) }, (_, k) => newUser(users.length + made.length + k)));
    made.push(...batch.filter(Boolean));
  }
  users.push(...made);
  const secs = (performance.now() - s) / 1000;
  console.log(`${made.length}/${n} hesap açıldı ve jeton yüklendi: ${secs.toFixed(1)} sn (saniyede ${(made.length / Math.max(secs, 0.001)).toFixed(0)})`);
  return made;
}
let linesOpen = 0;
function openLine(u) {
  if (u.stop) return;
  const req = http.get({ host: BASE.hostname, port: BASE.port, path: '/api/live', agent: lineAgent, headers: { authorization: `Bearer ${u.session}` } }, (res) => {
    linesOpen++;
    res.on('data', (c) => (bytesIn += c.length));
    res.on('close', () => linesOpen--);
    res.on('error', () => {});
  });
  req.on('error', () => {});
  u.line = req;
}
function dropLine(u) {
  try {
    u.line?.destroy();
  } catch {}
  u.line = null;
}
const other = (u) => {
  for (let k = 0; k < 10; k++) {
    const x = pick(users);
    if (x !== u) return x;
  }
  return users[0];
};
const MIX = [
  [12, (u) => call('oda listesi', 'GET', '/api/rooms', u.session)],
  [10, async (u) => {
    if (!rooms.length) return;
    const r = pick(rooms);
    u.room = r;
    await Promise.all([call('odaya gir', 'GET', `/api/room?id=${r.id}`, u.session), call('ses token', 'GET', `/token?room=${r.voice}`, u.session)]);
  }],
  [14, (u) => (u.room ? call('oda yenile', 'GET', `/api/room?id=${u.room.id}`, u.session) : call('oda listesi', 'GET', '/api/rooms', u.session))],
  [6, (u) => call('odadakiler', 'GET', '/api/rooms/live', u.session)],
  [6, (u) => call('canlı ping', 'POST', '/api/live/ping', u.session, {})],
  [10, (u) => call('bakiye/profilim', 'GET', '/api/me', u.session)],
  [8, (u) => call('profil bak', 'GET', `/api/user?id=${other(u).id}`, u.session)],
  [8, (u) => call('mesaj gönder', 'POST', '/api/messages', u.session, { to: other(u).id, text: `Merhaba ${rnd(6)}`, ref: `lt-${rnd(16)}` })],
  [6, (u) => call('mesaj kutusu', 'GET', '/api/conversations', u.session)],
  [8, (u) => call('hediye gönder', 'POST', '/api/gifts/send', u.session, { to: other(u).id, giftId: 'g6', count: 1, price: 1999, place: 'profile', ref: `lt-${rnd(16)}` })],
  [2, (u) => call('test ödeme', 'POST', '/api/wallet/purchase', u.session, { platform: 'test', productId: 'coins_1000', transactionId: `lt${rnd(20)}` })],
  [4, (u) => call('sıralama', 'GET', '/api/rankings?board=wealth&period=day', u.session)],
  [2, (u) => call('katalog', 'GET', '/api/catalog?gifts=2&emoji=1', null)],
  [3, async (u) => {
    dropLine(u);
    await sleep(500 + Math.random() * 2500);
    openLine(u);
    log.push([now(), 'yeniden bağlan', 200, 0, 0]);
  }],
];
const WEIGHT = MIX.reduce((s, [w]) => s + w, 0);
const act = (u) => {
  let r = Math.random() * WEIGHT;
  for (const [w, fn] of MIX) if ((r -= w) <= 0) return fn(u);
  return MIX[0][1](u);
};
async function loop(u) {
  await sleep(Math.random() * Math.min(THINK, 5000));
  while (!u.stop) {
    await act(u);
    await sleep(THINK * (0.5 + Math.random()));
  }
}
const running = [];
function start(list) {
  for (const u of list) {
    openLine(u);
    running.push(loop(u));
  }
}

// --- Reports ----------------------------------------------------------------------------------------------------------
// A room whose owner isn't in it answers 410 'yetkilisi gelince açılır': a rule, not an error (no phone here keeps a
// seat, so the test's rooms pause). Counted on its own.
const paused = (r) => r[1] === 'ses token' && r[2] === 410;
const failed = (r) => (r[2] < 200 || r[2] >= 300) && !paused(r);
const pct = (list, p) => (list.length ? list[Math.min(list.length - 1, Math.floor((list.length * p) / 100))] : 0);
const results = [];
function report(name, active, from, to, machine) {
  const rows = log.filter(([t, label]) => t >= from && t < to && label !== 'yeniden bağlan');
  const secs = (to - from) / 1000;
  const lat = rows.map((r) => r[3]).sort((a, b) => a - b);
  const bad = rows.filter(failed);
  const codes = {};
  for (const r of bad) codes[r[2]] = (codes[r[2]] ?? 0) + 1;
  const kinds = {};
  const by = new Map();
  for (const r of rows) by.set(r[1], [...(by.get(r[1]) ?? []), r]);
  for (const [label, list] of by) {
    const l = list.map((r) => r[3]).sort((a, b) => a - b);
    const e = list.filter(failed);
    const c = {};
    for (const r of e) c[r[2]] = (c[r[2]] ?? 0) + 1;
    kinds[label] = { n: list.length, p50: Math.round(pct(l, 50)), p95: Math.round(pct(l, 95)), p99: Math.round(pct(l, 99)), errors: e.length, codes: c };
  }
  const out = {
    name,
    users: active,
    seconds: Math.round(secs),
    requests: rows.length,
    rps: Math.round(rows.length / secs),
    p50: Math.round(pct(lat, 50)),
    p95: Math.round(pct(lat, 95)),
    p99: Math.round(pct(lat, 99)),
    errorRatePct: rows.length ? Number(((bad.length / rows.length) * 100).toFixed(2)) : 0,
    codes,
    pausedRooms: rows.filter(paused).length,
    linesOpen,
    kbInPerSec: Math.round(rows.reduce((a, r) => a + r[4], 0) / 1024 / secs),
    ...machine,
    kinds,
  };
  results.push(out);
  console.log(
    `\n== ${name}: ${active} kullanıcı, ${out.requests} istek (saniyede ${out.rps}); p50 ${out.p50} ms, p95 ${out.p95} ms, p99 ${out.p99} ms; hata %${out.errorRatePct} ${JSON.stringify(codes)}; açık hat ${linesOpen}` +
      (machine.apiCpuPct !== undefined ? `\n   API işlemci %${machine.apiCpuPct} bellek ${machine.apiMemMb} MB; Postgres işlemci %${machine.pgCpuPct} bellek ${machine.pgMemMb} MB, bağlantı en çok ${machine.pgConnPeak} (aktif ${machine.pgActivePeak})` : ''),
  );
  for (const [label, k] of Object.entries(kinds).sort((a, b) => b[1].n - a[1].n)) {
    console.log(`   ${label.padEnd(16)} ${String(k.n).padStart(7)}  p50 ${String(k.p50).padStart(5)}  p95 ${String(k.p95).padStart(5)}  p99 ${String(k.p99).padStart(5)} ms${k.errors ? `  hata ${k.errors} ${JSON.stringify(k.codes)}` : ''}`);
  }
}
async function measure(name, active, seconds, warm = 5) {
  await sleep(warm * 1000);
  const from = now();
  const s = sampler();
  await sleep(seconds * 1000);
  const machine = s.stop();
  report(name, active, from, now(), machine);
}

// --- Run --------------------------------------------------------------------------------------------------------------
console.log(`Senaryo yük testi (${MODE}): ${BASE.origin}, ${MODE === 'load' ? `basamaklar ${STAGES.join(' → ')}` : `${STAGES[0]} kullanıcı`}, ortalama ${THINK} ms arayla istek`);
function sql(...statements) {
  return new Promise((resolve, reject) => {
    execFile(PSQL, ['-h', '127.0.0.1', '-p', String(args.pgport ?? 5432), '-U', 'postgres', '-d', String(args.pgdb ?? 'postgres'), '-v', 'ON_ERROR_STOP=1', '-q', ...statements.flatMap((s) => ['-c', s])], { timeout: 900_000, windowsHide: true }, (err, out, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(out)));
  });
}
async function addHistory() {
  if (!PSQL) throw new Error('--history ve --messages için --psql gerekir');
  await addUsers(Math.max(...STAGES));
  const s = performance.now();
  await sql(
    `SET session_replication_role = replica;
     INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, created_at)
     SELECT u.id, 'diamond', CASE WHEN n % 2 = 1 THEN 5 ELSE -5 END, CASE WHEN n % 2 = 1 THEN 5 ELSE 0 END, 'Yük geçmişi', 'yg-' || n, now() - interval '1 hour' * (${HISTORY} + 1 - n)
       FROM users u CROSS JOIN generate_series(1, ${HISTORY}) n WHERE u.name LIKE 'Yük %' ORDER BY u.id, n;
     WITH u AS (SELECT id, (row_number() OVER (ORDER BY id) - 1)::int AS rn, count(*) OVER ()::int AS total FROM users WHERE name LIKE 'Yük %')
     INSERT INTO messages (sender, recipient, body, ref, created_at, read_at)
     SELECT a.id, b.id, 'Geçmiş ' || n, 'yg-' || n, now() - interval '1 hour' * (${MESSAGES} + 1 - n), CASE WHEN n % 10 = 0 THEN NULL ELSE now() END
       FROM u a CROSS JOIN generate_series(1, ${MESSAGES}) n JOIN u b ON b.rn = (a.rn + 1 + n % 40) % a.total WHERE a.id <> b.id ORDER BY n, a.rn`,
    'VACUUM (ANALYZE) ledger',
    'VACUUM (ANALYZE) messages',
    'CHECKPOINT',
  );
  console.log(`geçmiş yazıldı: kişi başına ${HISTORY} defter satırı, ${MESSAGES} mesaj (${((performance.now() - s) / 1000).toFixed(0)} sn)`);
}
if (HISTORY || MESSAGES) await addHistory();
const seed = users.length ? users : await addUsers(Math.min(ROOMS, STAGES[0]));
for (const u of seed.slice(0, ROOMS)) {
  const r = await call('oda aç', 'POST', '/api/rooms', u.session, { title: `Yük odası ${rnd(4)}` });
  if (r.room?.id) rooms.push({ id: r.room.id, voice: `oda-${r.room.id}` });
}
console.log(`${rooms.length} oda açıldı`);
// A new account may not open a room (rooms.mjs mayOpenRoom, Cömertlik Lv.10): without rooms the run would measure no
// room at all and still look healthy.
if (!rooms.length) {
  console.error('Hiç oda açılamadı: API\'yi ROOM_OPEN_GATE=0 ile başlatın (yeni hesabın oda açma şartı).');
  process.exit(2);
}

if (MODE === 'load') {
  for (const target of STAGES) {
    if (users.length < target) await addUsers(target - users.length);
    start(users.slice(running.length, target));
    await measure(`${target} kullanıcı`, target, SECONDS);
    const last = results[results.length - 1];
    if (last.errorRatePct > STOP_ERRORS) {
      console.log(`   hata %${last.errorRatePct}: sonraki basamaklar denenmedi`);
      break;
    }
  }
} else if (MODE === 'spike') {
  const from = Number(args['spike-from'] ?? 100);
  const to = STAGES[0];
  await addUsers(Math.max(0, to - users.length));
  start(users.slice(0, from));
  await measure(`ani artış öncesi (${from})`, from, SECONDS);
  const jumpAt = now();
  const rest = users.slice(from, to);
  for (let i = 0; i < rest.length; i += Math.ceil(rest.length / 10)) {
    start(rest.slice(i, i + Math.ceil(rest.length / 10)));
    await sleep(500);
  }
  await measure(`ani artış (${from} → ${to}, 5 sn)`, to, 30, 0);
  await measure(`ani artış sonrası (${to})`, to, SECONDS, 0);
  console.log(`   ani artış ${((now() - jumpAt) / 1000).toFixed(0)} sn önce başladı`);
} else if (MODE === 'soak') {
  const target = STAGES[0];
  await addUsers(Math.max(0, target - users.length));
  start(users.slice(0, target));
  const minutes = Number(args.minutes ?? 30);
  for (let m = 1; m <= minutes; m++) await measure(`uzun süre ${m}. dakika`, target, 55, m === 1 ? 5 : 0);
}

for (const u of users) {
  u.stop = true;
  dropLine(u);
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ base: BASE.origin, mode: MODE, think: THINK, stages: STAGES, results }, null, 1));
await Promise.race([Promise.all(running), sleep(Math.min(THINK * 2, 20_000))]);
process.exit(0);
