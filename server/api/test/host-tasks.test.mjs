// Yayıncı görevleri (host-tasks.mjs) against a real Postgres and a fake LiveKit: what counts and what doesn't, the earning
// the weekly and monthly rewards ask for, a reward paid once however it is asked, an untaken one put in when its period
// ends, and the diamonds never counted in the weekly bonus.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';
import { HOST_TASKS, HOST_TASKS_DEFAULT, MATCH_SECONDS, doneOf, openTasks, periodAt, periodBefore } from '../host-tasks-rules.mjs';
import { REGISTRY, validate } from '../live-registry.mjs';
import { PANEL_ROUTES } from '../panel.mjs';

// LiveKit's rooms: name → its people as LiveKit's JSON has them.
const voice = new Map();
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const b = JSON.parse(body || '{}');
    const send = (j) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(j));
    const method = req.url.split('/').pop();
    if (method === 'ListRooms') return send({ rooms: [...voice].map(([name, x]) => ({ name, num_participants: x.length })) });
    if (method === 'ListParticipants') return send({ participants: voice.get(b.room) ?? [] });
    return send({});
  });
});
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

// Calls and messages are written straight in (their own flows have their own tests): their money has no rows to match.
const h = startApi(
  { LIVEKIT_API_URL: `http://127.0.0.1:${lk.address().port}`, AGENCY_JOBS: '0', HOST_BONUS_JOBS: '0', HOST_BONUS_TEST_CLOCK: '1', HOST_TASKS_MS: '0', LIVE_POLL_MS: '100', AUTO_CHAT_SWEEP_MS: '0' },
  {},
);
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, re) => {
  assert.equal(st, code, JSON.stringify(j).slice(0, 200));
  if (re) assert.match(j.error, re);
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const diamonds = async (who) => Number((await q('SELECT diamonds FROM users WHERE id = $1', [who.id]))[0].diamonds);

let admin;
async function setLive(changes) {
  const view = ok(await admin.get('/api/admin/live-settings'));
  ok(await admin.post('/api/admin/live-settings', { changes, reason: 'Görev testi', baseV: view.v, confirm: true }), 'ayar');
}
const only = (ids, x = {}) => ({ ...HOST_TASKS_DEFAULT, on: true, ...x, tasks: Object.fromEntries(HOST_TASKS.map((t) => [t.id, { ...HOST_TASKS_DEFAULT.tasks[t.id], on: ids === null || ids.includes(t.id), ...x[t.id] }])) });
const day = periodAt('day');
const mine = async (who) => ok(await who.get('/api/me/host-tasks'));
const task = (view, id) => [view.day, view.week, view.month].flatMap((p) => p.tasks).find((t) => t.id === id);
const claim = (who, id, start) => who.post('/api/me/host-tasks/claim', { task: id, start: start ?? periodAt(HOST_TASKS.find((t) => t.id === id).period).start });
const track = (type, muted = false) => ({ type, source: type === 'AUDIO' ? 'MICROPHONE' : 'CAMERA', muted });
const person = (who, ...tracks) => ({ identity: who.id, tracks });
let clock = Date.now();
/** One look at the rooms, a minute after the last. */
const look = async (at = (clock += 60_000)) => ok(await admin.post('/api/admin/host-tasks/run', { sample: true, at: new Date(at).toISOString() })).people;
const paidCall = (host, man, { mode = 'video', seconds = 200, coins = 0, kind = 'call', free = false, at = 'now()' } = {}) =>
  q(
    `INSERT INTO calls (kind, mode, caller, callee, payer, earner, price, free, status, started_at, ended_at, created_at, notice_at, coins, ref)
     VALUES ($1, $2, $3, $4, $3, $4, 0, $5, 'ended', ${at}, ${at} + make_interval(secs => $6), ${at}, now(), $7, $8)`,
    [kind, mode, man.id, host.id, free, seconds, coins, `c${rnd(10)}`],
  );
const message = (from, to, source = 'manual', at = 'clock_timestamp()') => q(`INSERT INTO messages (sender, recipient, body, ref, source, created_at) VALUES ($1, $2, 'selam', $3, $4, ${at})`, [from.id, to.id, `m${rnd(10)}`, source]);

describe('Yayıncı görevleri: kurallar', () => {
  test('görevler: adlar tek, varsayılan ayar geçerli ve kapalı, kamera yalnız görüntülü mikrofonla', () => {
    assert.equal(new Set(HOST_TASKS.map((t) => t.id)).size, HOST_TASKS.length);
    assert.equal(HOST_TASKS_DEFAULT.on, false);
    assert.deepEqual(validate('host_tasks', HOST_TASKS_DEFAULT), HOST_TASKS_DEFAULT);
    // The panel writes "1 arama, en az 3 dakika" from this.
    const shown = new Map(REGISTRY.host_tasks.bounds.tasks.map((t) => [t.id, t.least]));
    assert.deepEqual([shown.get('d_voice'), shown.get('w_mic'), shown.get('d_mic')], [3, 120, null]);
    assert.deepEqual(openTasks(HOST_TASKS_DEFAULT, { video: true }), [], 'kapalı');
    const on = { ...HOST_TASKS_DEFAULT, on: true };
    assert.equal(openTasks(on).some((t) => t.area === 'cam'), false);
    assert.equal(openTasks(on, { video: true }).length, HOST_TASKS.length);
    const sum = (p, easy) => HOST_TASKS.filter((t) => t.period === p && t.easy === easy).reduce((n, t) => n + t.reward, 0);
    assert.deepEqual(['day', 'week', 'month'].map((p) => sum(p, false)), [300, 2000, 6700], 'sahiplerin tablosu');
    assert.ok(MATCH_SECONDS < 58, 'ücretsiz eşleşme 58 saniyede kesilir: sayılabilmeli');
    assert.ok(PANEL_ROUTES.has('GET /api/admin/host-tasks'));
  });
  test('ayar: bozuk hedef, elmas, eksik ya da bilinmeyen görev reddedilir; kayıtlı eski liste tamamlanır', () => {
    const bad = (x, re) => assert.throws(() => validate('host_tasks', x), re);
    bad({ ...HOST_TASKS_DEFAULT, on: 1 }, /açık/);
    bad({ ...HOST_TASKS_DEFAULT, minWeek: -1 }, /Haftalık kazanç/);
    bad(only(null, { d_mic: { goal: 0 } }), /hedef/);
    bad(only(null, { d_mic: { reward: 5000 } }), /elmas/);
    bad(only(null, { w_mic: { goal: 8 } }), /hedef/);
    bad({ ...HOST_TASKS_DEFAULT, tasks: {} }, /eksik/);
    bad({ ...HOST_TASKS_DEFAULT, tasks: { ...HOST_TASKS_DEFAULT.tasks, yok: { on: true, goal: 1, reward: 1 } } }, /bilinmeyen/);
    const old = validate('host_tasks', { on: true, minWeek: 5, minMonth: 6, tasks: { d_mic: { on: false, goal: 9, reward: 7 }, eski: {} } }, { stored: true });
    assert.deepEqual([old.tasks.d_mic, old.tasks.d_msg], [{ on: false, goal: 9, reward: 7 }, HOST_TASKS_DEFAULT.tasks.d_msg]);
  });
  test('gün sayan, dakika toplayan ve arama sayan görevler', () => {
    const m = { days: [{ mic: 130, cam: 0 }, { mic: 119, cam: 40 }], calls: { voice: [100, 200], video: [170, 175] }, match: 2, msg: 3, gift: 4, moment: 5 };
    const d = (id) => doneOf(HOST_TASKS.find((t) => t.id === id), m);
    assert.deepEqual(['d_mic', 'w_mic', 'w_mic_easy', 'd_cam', 'd_voice', 'd_video', 'w_voice', 'w_video', 'd_match', 'd_msg', 'd_gift', 'd_moment'].map(d), [249, 1, 2, 40, 1, 0, 5, 5, 2, 3, 4, 5]);
  });
});

describe('Yayıncı görevleri: canlı', () => {
  let owner, host, other, alone, twin;
  const men = [];
  test('hazırlık', async () => {
    admin = await account('Merkez');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    owner = await account('Ajans Sahibi');
    const agency = ok(await admin.post('/api/admin/agency/create', { name: `Görev ${rnd(3)}`, owner: owner.id })).agency.id;
    await q("UPDATE agencies SET status = 'approved' WHERE id = $1", [agency]);
    const { code } = (await q('SELECT code FROM agencies WHERE id = $1', [agency]))[0];
    host = await account('Yayıncı');
    other = await account('İkinci Yayıncı');
    alone = await account('Ajanssız');
    for (const s of [host, other]) ok(await s.post('/api/agency/join', { code, method: 'link' }));
    for (let i = 0; i < 6; i++) men.push(await account(`Erkek ${i}`, 'Erkek'));
    twin = men[5];
    for (const m of men) await h.credit(m.id, 5000, { channel: 'google' });
    // The sixth man's account is on the streamer's own phone.
    const [d] = await q("SELECT device_id FROM device_accounts WHERE user_id = $1", [host.id]);
    if (d) await q('INSERT INTO device_accounts (device_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [d.device_id, twin.id]);
    else {
      const cols = await q("SELECT column_name FROM information_schema.columns WHERE table_name = 'device_registry' AND is_nullable = 'NO' AND column_default IS NULL");
      assert.fail(`cihaz kaydı yok: ${cols.map((x) => x.column_name)}`);
    }
  });

  test('kapalı başlar: kimseye görünmez, sayılmaz, alınmaz', async () => {
    assert.deepEqual(await mine(host), { on: false, eligible: false });
    voice.set('oda-1', [person(host, track('AUDIO')), person(men[0])]);
    assert.equal(await look(), 0);
    refused(await claim(host, 'd_mic'), 409, /kapalı/);
  });

  test('yalnız haftalık bonus alabilen görür', async () => {
    await setLive({ host_tasks: only(null, { minWeek: 1000, minMonth: 5000 }) });
    const v = await mine(host);
    assert.equal(v.eligible, true);
    assert.equal(v.day.start, day.start);
    assert.equal(task(v, 'd_cam'), undefined, 'görüntülü mikrofonlar kapalı');
    for (const x of [alone, owner, men[0]]) assert.equal((await mine(x)).eligible, false);
    refused(await claim(alone, 'd_mic'), 403);
  });

  test('mikrofon: açık ve yanında gerçek biri varken dakikası sayılır, aynı dakika iki kez sayılmaz', async () => {
    const mic = async () => task(await mine(host), 'd_mic').done;
    const at = clock;
    voice.set('oda-1', [person(host, track('AUDIO')), person(men[0])]);
    assert.equal(await look(at + 60_000), 1);
    assert.equal(await look(at + 60_000), 0, 'aynı dakika');
    clock = at + 60_000;
    assert.equal(await mic(), 1);
    voice.set('oda-1', [person(host, track('AUDIO', true)), person(men[0])]);
    assert.equal(await look(), 0, 'susturulmuş');
    voice.set('oda-1', [person(host, track('AUDIO'))]);
    assert.equal(await look(), 0, 'tek başına');
    voice.set('oda-1', [person(host, track('AUDIO')), person(twin)]);
    assert.equal(await look(), 0, 'kendi telefonundaki hesap');
    voice.set('oda-1', [person(host, track('AUDIO')), { identity: 'agent-1', tracks: [] }]);
    assert.equal(await look(), 0, 'kişi olmayan');
    voice.set('oda-1', [person(men[1], track('AUDIO')), person(men[0])]);
    assert.equal(await look(), 0, 'yayıncı olmayan');
    assert.equal(await mic(), 1);
    voice.clear();
    await setLive({ room_video_on: 1 });
    voice.set('oda-1', [person(host, track('AUDIO', true), track('VIDEO')), person(men[0])]);
    assert.equal(await look(), 1);
    assert.deepEqual([await mic(), task(await mine(host), 'd_cam').done], [1, 1], 'kamera ayrı sayılır');
    voice.clear();
  });

  test('günlük ödül: bitmeden alınmaz, iki kez basınca bir kez yatar, kazanç sayılmaz', async () => {
    refused(await claim(host, 'd_mic_easy'), 409, /tamamlanmadı/);
    await q('UPDATE host_task_minutes SET mic = 200 WHERE user_id = $1', [host.id]);
    assert.equal(task(await mine(host), 'd_mic_easy').state, 'ready');
    const before = await diamonds(host);
    const out = await Promise.all(Array.from({ length: 6 }, () => claim(host, 'd_mic_easy')));
    assert.deepEqual(out.map((x) => ok(x).replay).filter((x) => !x).length, 1, 'yalnız biri öder');
    assert.equal(await diamonds(host), before + 10);
    assert.equal(ok(await claim(host, 'd_mic_easy')).user.diamonds, before + 10);
    assert.equal(task(await mine(host), 'd_mic_easy').state, 'taken');
    refused(await claim(host, 'd_mic', periodBefore(day).start), 409, /süresi doldu/);
    refused(await claim(host, 'd_mic', 'x'), 409);
    refused(await claim(host, 'yok', day.start), 400);
    const bonus = ok(await host.get('/api/wallet/host-bonus'));
    assert.equal(bonus.earned, 0, 'haftalık bonusa sayılmaz');
    assert.equal((await mine(host)).week.earned, 0, 'kazanç şartına sayılmaz');
    assert.equal((await q("SELECT count(*)::int AS n FROM income_events WHERE streamer_id = $1", [host.id]))[0].n, 0, 'komisyon yok');
    const row = ok(await host.get('/api/ledger/diamonds?period=day')).rows.find((x) => x.kind === 'bonus');
    assert.equal(row.amount, 10, 'Kazanç Detayları: Bonuslar');
  });

  test('hediye: jetonla gönderen ayrı kişiler; aynı kişi bir kez, kendi telefonu ve çanta sayılmaz', async () => {
    const send = async (m) => ok(await m.post('/api/gifts/send', { to: host.id, giftId: 'g5', count: 1, ref: `t${rnd(8)}` }));
    await send(men[0]);
    await send(men[0]);
    await send(twin);
    // A free gift, and one from Çantam (its rows only for this look: its diamonds aren't written here).
    const event = async (total) => (await q("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, ref) VALUES ($1, $2, 'g5', 1, $3, $3, $4) RETURNING id, ref", [men[1].id, host.id, total, `b${rnd(8)}`]))[0];
    await event(0);
    const g = await event(500);
    const [bag] = await q("INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref, gift_event) VALUES ($1, 'g5', -1, 'send', $2, $3) RETURNING id", [men[1].id, g.ref, g.id]);
    assert.equal(task(await mine(host), 'd_gift').done, 1);
    await q('DELETE FROM backpack_moves WHERE id = $1', [bag.id]);
    await q('DELETE FROM gift_events WHERE id = $1', [g.id]);
    await send(men[1]);
    await send(men[2]);
    assert.equal(task(await mine(host), 'd_gift').state, 'ready');
  });

  test('mesaj: önce o yazmış olmalı; hazır, otomatik ve yayıncıya yazılan sayılmaz', async () => {
    const n = async () => task(await mine(host), 'd_msg').done;
    await message(host, men[0]);
    assert.equal(await n(), 0, 'kimse yazmadan');
    await message(men[0], host);
    assert.equal(await n(), 0, 'cevap yok');
    await message(host, men[0], 'auto_streamer');
    await message(host, men[0], 'quick_reply');
    assert.equal(await n(), 0);
    await message(host, men[0]);
    await message(host, men[0]);
    assert.equal(await n(), 1);
    await message(men[1], host, 'auto_opener');
    await message(host, men[1]);
    assert.equal(await n(), 1, 'otomatik açılışa cevap');
    await message(other, host);
    await message(host, other);
    await message(twin, host);
    await message(host, twin);
    assert.equal(await n(), 1, 'yayıncı ve kendi telefonu');
    await message(men[2], host);
    await message(host, men[2]);
    assert.equal(await n(), 2);
  });

  test('arama yalnız ücretliyse, Hemen Tanış ücretsiz de sayılır', async () => {
    const at = async (id) => task(await mine(host), id).done;
    await paidCall(host, men[0], { free: true });
    assert.equal(await at('d_video'), 0, 'ücretsiz arama');
    await paidCall(host, men[0], { kind: 'match', free: true, seconds: 58 });
    await paidCall(host, men[0], { kind: 'match', free: true, seconds: 58 });
    await paidCall(host, men[1], { kind: 'match', free: true, seconds: 30 });
    await paidCall(host, twin, { kind: 'match', free: true, seconds: 58 });
    assert.equal(await at('d_match'), 1);
    assert.equal(await at('d_match_easy'), 1);
  });

  test('görüntülü arama ödülü: kullanıcı görevi ile yayıncı görevi aynı gün birlikte ödenmez', async () => {
    // The paid call's coins have no paid_events row here: put in for the count, taken out again below.
    for (const x of [host, other]) await paidCall(x, men[3], { seconds: 200, coins: 100 });
    ok(await claim(host, 'd_video'));
    assert.equal(ok(await host.get('/api/me/call-task')).task.claimed, true);
    refused(await host.post('/api/me/call-task/claim', {}), 409, /Yayıncı görev/);
    ok(await other.post('/api/me/call-task/claim', {}));
    assert.equal(task(await mine(other), 'd_video').state, 'taken');
    refused(await claim(other, 'd_video'), 409, /zaten aldın/);
    await q('UPDATE calls SET coins = 0 WHERE payer = $1', [men[3].id]);
  });

  test('haftalık ve aylık ödül: kazanç şartı dolmadan alınmaz', async () => {
    await setLive({ host_tasks: only(null, { minWeek: 1_000_000, minMonth: 0, w_gift: { goal: 3 }, m_gift: { goal: 3 } }) });
    let v = await mine(host);
    assert.deepEqual([v.week.met, v.week.min, task(v, 'w_gift').state, task(v, 'w_gift').done], [false, 1_000_000, 'open', 3]);
    assert.ok(v.week.earned > 0, 'hediyeler kazanç');
    refused(await claim(host, 'w_gift'), 409, /en az 1\.000\.000 elmas/);
    ok(await claim(host, 'm_gift'));
    await setLive({ host_tasks: only(null, { minWeek: 1, w_gift: { goal: 3 }, m_gift: { goal: 3 } }) });
    v = await mine(host);
    assert.equal(task(v, 'w_gift').state, 'ready');
    ok(await claim(host, 'w_gift'));
  });

  test('gün bitince alınmayan ödül kendiliğinden yatar, bir kez; bildirimi gider', async () => {
    const before = await diamonds(host);
    const waiting = (await mine(host)).day.tasks.filter((t) => t.state === 'ready');
    assert.ok(waiting.length >= 3, waiting.map((t) => t.id).join());
    const sum = waiting.reduce((n, t) => n + t.reward, 0);
    const next = new Date(+day.to + 60_000).toISOString();
    await Promise.all([1, 2, 3].map(async () => ok(await admin.post('/api/admin/host-tasks/run', { at: next }))));
    ok(await admin.post('/api/admin/host-tasks/run', { at: next }));
    assert.equal(await diamonds(host), before + sum);
    const [run] = await q("SELECT is_on, done_at, people FROM host_task_runs WHERE period = 'day' AND start = $1", [day.start]);
    assert.deepEqual([run.is_on, !!run.done_at], [true, true]);
    assert.equal((await q("SELECT count(*)::int AS n FROM host_task_claims WHERE user_id = $1 AND auto", [host.id]))[0].n, waiting.length);
    assert.equal((await q('SELECT count(*)::int AS n FROM team_notices WHERE target = $1 AND ref = $2', [host.id, `htask:day:${day.start}`]))[0].n, 1);
  });

  test('kapalıyken biten gün ödenmez', async () => {
    await setLive({ host_tasks: HOST_TASKS_DEFAULT });
    const p = periodBefore(periodBefore(day));
    await q("DELETE FROM host_task_runs");
    ok(await admin.post('/api/admin/host-tasks/run', { at: new Date(+p.to + 60_000).toISOString() }));
    const [run] = await q("SELECT is_on, done_at FROM host_task_runs WHERE period = 'day' AND start = $1", [p.start]);
    assert.deepEqual([run.is_on, !!run.done_at], [false, true]);
    assert.equal((await mine(host)).on, false);
  });

  test('panel: ödenen görevler, kişiler ve ücretsiz coin kutusundaki maliyet; verilerim ve muhasebe', async () => {
    const [paid] = await q('SELECT count(*)::int AS n, sum(reward) AS d FROM host_task_claims');
    const [led] = await q("SELECT count(*)::int AS n, sum(amount) AS d, bool_and(counterparty IS NULL) AS alone FROM ledger WHERE channel = 'yayinci_gorev'");
    assert.deepEqual([led.n, led.d, led.alone], [paid.n, paid.d, true], 'her ödülün bir defter satırı');
    const v = ok(await admin.get('/api/admin/host-tasks?period=all'));
    assert.equal(v.total.diamonds, Number(paid.d));
    assert.ok(v.total.tl > 0 && v.tasks.length === HOST_TASKS.length && v.people[0].publicNo);
    assert.equal(v.tasks.reduce((n, t) => n + t.diamonds, 0), Number(paid.d));
    refused(await host.get('/api/admin/host-tasks'), 403);
    const free = ok(await admin.get('/api/admin/economy/free-coins?period=all'));
    assert.deepEqual([free.hostTasks.diamonds, free.hostTasks.count], [Number(paid.d), paid.n]);
    const { eventsOf } = await import('../finance-sync.mjs');
    const ev = eventsOf({ id: 1, created_at: new Date(), currency: 'diamond', amount: 50, channel: 'yayinci_gorev', reason: 'Yayıncı görevi: x', ref: 'htask:d_mic:2026-12-30', user_id: 'u', bonus_agency: 'a', detail: {} });
    assert.deepEqual([ev.length, ev[0].type, ev[0].kind, ev[0].diamonds, ev[0].agency_ref], [1, 'publisher_bonus', 'host_task', 50, 'a']);
  });
});
