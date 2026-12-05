// Load test, Cilveli Mod in a busy room (docs/YUK_TESTI.md): a room with the mode on gets a paid gift every --every
// ms, and --readers people read GET /api/rooms/cilve --delay ms after each gift, all in the same moment, as an older
// APK does (800 ms after every gift packet, no spread, in the background too; the newer app spreads its reads,
// app/src/lib/live/cilve.ts). Prints, for each gift, the reads' latency and errors, and the answers that missed a gift
// already paid before the read began ("eski": a value kept from before it). With --pgdb it also counts how often the
// database read the room's values (room_cilve's scans), which shows whether the server reads once for the room or
// once per phone (server/api/cilve.mjs read). Test servers only: it needs device sign-in (ALLOW_DEV_AUTH=1), test
// coins (ALLOW_TEST_TOPUP=1, TEST_TOPUP_DAILY high enough), rooms for new accounts (ROOM_OPEN_GATE=0), and high rate
// limits (RATE_ALL, RATE_AUTH: every request comes from this one address). Every account is real, with real ledger
// rows. A URL other than this machine also needs --yes; --pgdb reads only a database on this machine.
//
//   node cilve-load.mjs --base http://127.0.0.1:7890 [--readers 200] [--gifts 10] [--every 2000] [--delay 800]
//     [--warm 100] [--pgdb <database>] [--pgport 5432] [--flush 11000] [--yes]
//
// --warm: gifts sent before the measured ones, so the day's sum has rows to add up. --flush: how long to wait for
// Postgres to publish its counters (an idle connection publishes them within 10 s) before and after the reads.
// PGHOST, POSTGRES_USER and POSTGRES_PASSWORD from the environment, as the API takes them.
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
const BASE = String(args.base ?? 'http://127.0.0.1:7890').replace(/\/+$/, '');
const READERS = Number(args.readers ?? 200);
const GIFTS = Number(args.gifts ?? 10);
const EVERY = Number(args.every ?? 2_000);
const DELAY = Number(args.delay ?? 800);
const WARM = Number(args.warm ?? 100);
const FLUSH = Number(args.flush ?? 11_000);
const PGDB = typeof args.pgdb === 'string' ? args.pgdb : null;
const PGHOST = process.env.PGHOST ?? '127.0.0.1';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE) && args.yes !== true) {
  console.error('Bu adres bu makine değil: canlı ya da paylaşılan bir sunucuya yük vermek için --yes ekle.');
  process.exit(2);
}
if (PGDB && !/^(127\.0\.0\.1|localhost)$/.test(PGHOST)) {
  console.error('--pgdb yalnız bu makinedeki veritabanını okur (PGHOST 127.0.0.1).');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n = 16) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
async function call(method, path, session, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  return [r.status, await r.json().catch(() => ({}))];
}
async function person(name) {
  const [st, j] = await call('POST', '/api/auth/dev', null, { deviceKey: rnd(40), name });
  if (st !== 200) throw new Error(`giriş ${st}: ${j.error}`);
  return { id: j.user.id, session: j.session };
}
const pct = (list, p) => (list.length ? list[Math.min(list.length - 1, Math.floor((list.length * p) / 100))] : 0);

// The database's reads of the room's values: every read of cilve.mjs looks up room_cilve once.
let pgClient = null;
if (PGDB) {
  const { default: pg } = await import(new URL('../../api/node_modules/pg/lib/index.js', import.meta.url).href);
  pgClient = new pg.Client({ host: PGHOST, port: Number(args.pgport ?? process.env.PGPORT ?? 5432), user: process.env.POSTGRES_USER ?? 'postgres', password: process.env.POSTGRES_PASSWORD ?? '', database: PGDB });
  await pgClient.connect();
}
async function cilveScans() {
  if (!pgClient) return null;
  await sleep(FLUSH);
  const r = await pgClient.query("SELECT coalesce(seq_scan, 0) + coalesce(idx_scan, 0) AS n FROM pg_stat_user_tables WHERE relname = 'room_cilve'");
  return Number(r.rows[0]?.n ?? 0);
}

const owner = await person('Oda Sahibi');
const [rs, rj] = await call('POST', '/api/rooms', owner.session, { title: `Cilve yükü ${rnd(4)}` });
if (rs !== 200) throw new Error(`oda ${rs}: ${rj.error}`);
const room = rj.room.id;
const [cs, cj] = await call('POST', '/api/rooms/cilve', owner.session, { room, on: true });
if (cs !== 200 || cj.on !== true) throw new Error(`Cilveli Mod açılamadı ${cs}: ${cj.error}`);
const [, cat] = await call('GET', '/api/catalog?gifts=2', null);
const gift = (cat.gifts ?? []).find((g) => !g.minSvip && g.price > 0 && g.price <= 3000 && !g.global && !g.id.startsWith('bag-') && !g.mark);
if (!gift) throw new Error('gönderilecek hediye yok');
const fan = await person('Hayran');
for (let t = 0; t < Math.ceil(((WARM + GIFTS) * gift.price) / 100_000); t++) {
  const [ts, tj] = await call('POST', '/api/wallet/test-topup', fan.session, { amount: 100_000, ref: `lt-${rnd()}` });
  if (ts !== 200) throw new Error(`jeton ${ts}: ${tj.error}`);
}
const stars = [];
for (let i = 0; i < 20; i++) stars.push(await person(`Yıldız ${i}`));
/** What every star should show by now: the coins of each gift whose answer came back. */
const expected = new Map(stars.map((s) => [s.id, 0]));
let sent = 0;
async function send() {
  const to = stars[sent++ % stars.length].id;
  const [st, j] = await call('POST', '/api/gifts/send', fan.session, { to, giftId: gift.id, count: 1, price: gift.price, room, ref: `lt-${rnd()}` });
  if (st !== 200) throw new Error(`hediye ${st}: ${j.error}`);
  expected.set(to, expected.get(to) + Number(j.total ?? gift.price));
}
for (let i = 0; i < WARM; i++) await send();
const readers = [];
for (let i = 0; i < READERS; i++) readers.push(await person(`Dinleyici ${i}`));

/** Every reader once, all at the same moment; each answer is checked against the gifts paid before it began. */
async function readAll(stats) {
  await Promise.all(
    readers.map(async (r) => {
      const want = new Map(expected);
      const a = performance.now();
      const [st, j] = await call('GET', `/api/rooms/cilve?room=${room}`, r.session).catch(() => [-1, {}]);
      stats.lat.push(performance.now() - a);
      if (st !== 200) return void stats.bad.set(st, (stats.bad.get(st) ?? 0) + 1);
      if ([...want].some(([id, coins]) => Number(j.values?.[id] ?? 0) < coins)) stats.stale++;
    }),
  );
}

const scansBefore = await cilveScans();
console.log(
  `Cilveli Mod açık bir oda, ${READERS} kişi; ${EVERY} ms'de bir hediye (${gift.name}, ${gift.price} jeton), her hediyeden ${DELAY} ms sonra herkes aynı anda okur; ${GIFTS} hediye`,
);
const all = { lat: [], bad: new Map(), stale: 0 };
const t0 = performance.now();
const rounds = [];
for (let g = 1; g <= GIFTS; g++) {
  const at = t0 + (g - 1) * EVERY;
  await sleep(Math.max(0, at - performance.now()));
  await send();
  rounds.push(
    (async () => {
      await sleep(DELAY);
      const stats = { lat: [], bad: new Map(), stale: 0 };
      const a = performance.now();
      await readAll(stats);
      const ms = performance.now() - a;
      stats.lat.sort((x, y) => x - y);
      all.lat.push(...stats.lat);
      for (const [st, n] of stats.bad) all.bad.set(st, (all.bad.get(st) ?? 0) + n);
      all.stale += stats.stale;
      const errors = [...stats.bad].map(([st, n]) => `${st}: ${n}`).join(', ');
      console.log(
        `hediye ${g}: ${stats.lat.length} okuma ${ms.toFixed(0)} ms'de; gecikme p50 ${pct(stats.lat, 50).toFixed(0)} ms, p95 ${pct(stats.lat, 95).toFixed(0)} ms, en çok ${(stats.lat.at(-1) ?? 0).toFixed(0)} ms; hata ${errors || 0}; eski ${stats.stale}`,
      );
    })(),
  );
}
await Promise.all(rounds);
const wall = performance.now() - t0;
all.lat.sort((x, y) => x - y);
const errors = [...all.bad].map(([st, n]) => `${st}: ${n}`).join(', ');
console.log(
  `toplam: ${all.lat.length} okuma ${(wall / 1000).toFixed(1)} sn'de; gecikme p50 ${pct(all.lat, 50).toFixed(0)} ms, p95 ${pct(all.lat, 95).toFixed(0)} ms, en çok ${(all.lat.at(-1) ?? 0).toFixed(0)} ms; hata ${errors || 0}; eski ${all.stale}`,
);
const scansAfter = await cilveScans();
if (scansBefore !== null) console.log(`veritabanı: odanın değerleri ${scansAfter - scansBefore} kez okundu (${GIFTS} hediye, ${all.lat.length} istek)`);
await pgClient?.end();
