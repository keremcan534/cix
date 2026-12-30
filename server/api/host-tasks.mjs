// Yayıncı görevleri (owners, 30 Dec 2026; docs/YAYINCI_GOREVLERI.md): what a streamer does in a day, a week and a month,
// counted by the server from what really happened, and paid in diamonds.
//
//   GET  /api/me/host-tasks          → { on, eligible, day, week, month }   each: { start, end, min, earned, met, tasks }
//   POST /api/me/host-tasks/claim    { task, start } → { user, replay, task }   "Al"
//   GET  /api/admin/host-tasks?period=today|week|month|all   the panel: what was paid, for which tasks, to whom
//   POST /api/admin/host-tasks/run   closes the periods that ended (the timer does it; `at` only with the test clock)
//
// - Who: whoever can get the weekly bonus (host-bonus.mjs eligibleAt). The rest get { eligible: false }.
// - The diamonds go in with no counterparty, so they are no earning: not in the weekly bonus or its tier, not in the earning
//   the weekly and monthly rewards ask for, no agency commission (host-bonus.mjs earnedOf).
// - A minute on the mic (or camera): looked at once a minute (sampleRooms), the microphone open (not muted), someone real
//   beside her in the room who isn't on her own phone.
// - A call: one the other side paid coins for. A match: whoever she was paired with as its earner, MATCH_SECONDS or more.
//   Messages: people (not streamers) she wrote back to by hand, after they had written to her. Gifts: people who paid for
//   theirs (nothing from Çantam, nothing free). Everyone counts once a period, and nobody on her own phone counts.
// - Once per person, task and period: host_task_claims' primary key and the ledger's ref. A reward done but not taken is put in
//   when its period ends (closePeriods), so nothing is lost.
// - "1 görüntülü arama yap" (call-log.mjs) and the daily video call here are never both paid for the same day.
import { HttpError, PLAN_PER_CALL, auth, db, env, limit, move, readJson, selfUser, tx } from './core.mjs';
import { crewOf, notCrew } from './crew-rule.mjs';
import { taskCost } from './free-coins.mjs';
import { earnedOf, eligibleAt } from './host-bonus.mjs';
import { HOST_TASKS_DEFAULT, MATCH_SECONDS, PERIOD_LABEL, TASK_BY_ID, TASK_PERIODS, doneOf, minOf, openTasks, periodAt, periodBefore } from './host-tasks-rules.mjs';
import { live } from './live-settings.mjs';
import { listVoiceRooms, voiceParticipantsDetail } from './live.mjs';
import { bonusNotice } from './system-notices.mjs';

export const TASK_CHANNEL = 'yayinci_gorev';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fmt = (n) => Number(n).toLocaleString('tr-TR');
const setting = () => live().hostTasks ?? HOST_TASKS_DEFAULT;
const tasksNow = () => openTasks(setting(), { video: !!live().roomVideoOn });
const refOf = (task, start) => `htask:${task}:${start}`;
/** The call task's ledger ref for a day (call-log.mjs). */
const callTaskRef = (day) => `task-call-${day}`;

// --- Whose phone --------------------------------------------------------------------------------------------------
/** The accounts seen on `uid`'s phone(s), a reinstalled or reset one too. */
async function samePhone(q, uid) {
  const r = await q.query(
    `WITH mine AS (SELECT device_id FROM device_accounts WHERE user_id = $1),
          same AS (SELECT o.id FROM device_registry d JOIN device_registry o
                     ON o.id = d.id OR (d.hardware_hash IS NOT NULL AND o.hardware_hash = d.hardware_hash)
                     OR (d.keychain_hash IS NOT NULL AND o.keychain_hash = d.keychain_hash)
                    WHERE d.id IN (SELECT device_id FROM mine))
     SELECT DISTINCT a.user_id FROM device_accounts a WHERE a.device_id IN (SELECT id FROM same) AND a.user_id <> $1`,
    [uid],
  );
  return r.rows.map((x) => x.user_id);
}

/** What names each account's phones: id → Set. Two accounts with one in common share a phone. */
async function phonesOf(ids) {
  const r = await db.query('SELECT a.user_id, d.id, d.hardware_hash, d.keychain_hash FROM device_accounts a JOIN device_registry d ON d.id = a.device_id WHERE a.user_id = ANY($1::uuid[])', [ids]);
  const out = new Map(ids.map((id) => [id, new Set()]));
  for (const x of r.rows) {
    const s = out.get(x.user_id);
    s.add(`d${x.id}`);
    if (x.hardware_hash) s.add(`h${x.hardware_hash}`);
    if (x.keychain_hash) s.add(`k${x.keychain_hash}`);
  }
  return out;
}

// --- Minutes in a room ---------------------------------------------------------------------------------------------
/**
 * One look at every room with company: whoever has the microphone or the camera open there gets this minute, once however
 * often and by however many servers it is looked at. Returns how many people were counted.
 */
export async function sampleRooms(now = Date.now()) {
  if (!env.LIVEKIT_API_URL || !tasksNow().some((t) => t.area === 'mic' || t.area === 'cam')) return 0;
  const rooms = (await listVoiceRooms()).filter((r) => r.name.startsWith('oda-') && r.people > 1);
  const seen = [];
  for (let i = 0; i < rooms.length; i += 5) {
    const part = await Promise.all(rooms.slice(i, i + 5).map((r) => voiceParticipantsDetail(r.name).catch((e) => (console.error('host tasks room', String(e?.message ?? e).slice(0, 200)), []))));
    for (const list of part) seen.push((list ?? []).filter((p) => UUID_RE.test(p.identity)));
  }
  const open = [...new Set(seen.flatMap((list) => list.filter((p) => p.micOn || p.camOn).map((p) => p.identity)))];
  if (!open.length) return 0;
  const who = await eligibleAt(db, open, new Date(now));
  if (!who.size) return 0;
  const here = [...new Set(seen.flat().map((p) => p.identity))];
  const crew = await crewOf(db, here);
  const phones = await phonesOf(here);
  const company = (me, list) => list.some((p) => p.identity !== me && !crew.has(p.identity) && ![...phones.get(p.identity)].some((k) => phones.get(me).has(k)));
  const mic = new Set();
  const cam = new Set();
  for (const list of seen)
    for (const p of list) {
      if (!(p.micOn || p.camOn) || !who.has(p.identity) || !company(p.identity, list)) continue;
      if (p.micOn) mic.add(p.identity);
      if (p.camOn) cam.add(p.identity);
    }
  const ids = [...new Set([...mic, ...cam])].sort();
  if (!ids.length) return 0;
  const r = await db.query(
    `INSERT INTO host_task_minutes AS m (user_id, day, mic, cam, last_minute)
       SELECT x.id, $4::date, (x.id = ANY($2::uuid[]))::int, (x.id = ANY($3::uuid[]))::int, $5 FROM unnest($1::uuid[]) AS x(id)
     ON CONFLICT (user_id, day) DO UPDATE SET mic = least(1440, m.mic + excluded.mic), cam = least(1440, m.cam + excluded.cam), last_minute = excluded.last_minute
       WHERE m.last_minute < excluded.last_minute`,
    [ids, [...mic], [...cam], periodAt('day', now).start, Math.floor(now / 60_000)],
  );
  return r.rowCount;
}

// --- What was done -------------------------------------------------------------------------------------------------
/** What `uid` did in period `p` (host-tasks-rules.mjs doneOf reads it). `own`: the accounts on her own phone. */
async function countedOf(q, uid, p, own) {
  const [days, calls, people] = await Promise.all([
    q.query('SELECT mic, cam FROM host_task_minutes WHERE user_id = $1 AND day BETWEEN $2::date AND $3::date', [uid, p.start, p.end]),
    // The caller or the callee is me; the other side paid. `created_at` a day earlier: a call rings before it starts.
    q.query(
      `${PLAN_PER_CALL} SELECT k.kind, k.mode, k.coins, CASE WHEN k.caller = $1 THEN k.callee ELSE k.caller END AS other,
              extract(epoch FROM coalesce(k.ended_at, now()) - k.started_at)::int AS seconds
         FROM calls k
        WHERE (k.caller = $1 OR k.callee = $1) AND k.created_at >= $2::timestamptz - interval '1 day' AND k.created_at < $3
          AND k.started_at >= $2 AND k.started_at < $3 AND k.earner = $1 AND k.payer IS NOT NULL AND k.payer <> $1
          AND k.payer <> ALL($4::uuid[]) AND ${notCrew('k.payer')}`,
      [uid, p.from, p.to, own],
    ),
    q.query(
      `${PLAN_PER_CALL} SELECT
         (SELECT count(*)::int FROM (SELECT m.recipient, max(m.id) AS last FROM messages m
             WHERE m.sender = $1 AND m.created_at >= $2 AND m.created_at < $3 AND m.source = 'manual' AND m.card IS NULL AND m.ref NOT LIKE 'gift:%'
               AND m.retracted_at IS NULL AND m.recipient <> ALL($4::uuid[]) GROUP BY m.recipient) r
           WHERE ${notCrew('r.recipient')}
             AND NOT EXISTS (SELECT 1 FROM agency_streamers s WHERE s.streamer_id = r.recipient AND s.contract = 'approved' AND s.ended_at IS NULL)
             AND EXISTS (SELECT 1 FROM messages x WHERE LEAST(x.sender, x.recipient) = LEAST($1::uuid, r.recipient) AND GREATEST(x.sender, x.recipient) = GREATEST($1::uuid, r.recipient)
                           AND x.sender = r.recipient AND x.id < r.last AND x.source IN ('manual', 'quick_reply') AND x.ref NOT LIKE 'gift:%'
                           AND x.created_at >= $2::timestamptz - interval '3 days')) AS msg,
         (SELECT count(DISTINCT g.sender)::int FROM gift_events g
           WHERE g.recipient = $1 AND g.created_at >= $2 AND g.created_at < $3 AND g.total > 0 AND g.sender <> $1 AND g.sender <> ALL($4::uuid[]) AND ${notCrew('g.sender')}
             AND NOT EXISTS (SELECT 1 FROM backpack_moves b WHERE b.user_id = g.sender AND b.source = 'send' AND b.ref = g.ref)) AS gift,
         (SELECT count(DISTINCT (o.created_at AT TIME ZONE 'Europe/Istanbul')::date)::int FROM moments o
           WHERE o.author = $1 AND o.deleted_at IS NULL AND o.created_at >= $2 AND o.created_at < $3) AS moment`,
      [uid, p.from, p.to, own],
    ),
  ]);
  const paid = calls.rows.filter((k) => k.kind === 'call' && Number(k.coins) > 0);
  const x = people.rows[0];
  return {
    days: days.rows,
    calls: { voice: paid.filter((k) => k.mode === 'voice').map((k) => k.seconds), video: paid.filter((k) => k.mode === 'video').map((k) => k.seconds) },
    match: new Set(calls.rows.filter((k) => k.kind === 'match' && k.seconds >= MATCH_SECONDS).map((k) => k.other)).size,
    msg: x.msg,
    gift: x.gift,
    moment: x.moment,
  };
}

/** The tasks of `p` `uid` was paid for already. The day's video call: by "1 görüntülü arama yap" too. */
async function takenOf(q, uid, p) {
  const taken = new Set((await q.query('SELECT task FROM host_task_claims WHERE user_id = $1 AND period = $2 AND start = $3', [uid, p.period, p.start])).rows.map((x) => x.task));
  if (p.period === 'day' && (await q.query("SELECT 1 FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [uid, callTaskRef(p.start)])).rowCount) taken.add('d_video');
  return taken;
}
/** Whether today's video call was paid here (call-log.mjs asks before it pays its own). */
export const videoTaskTaken = async (q, uid, day) => (await q.query("SELECT 1 FROM host_task_claims WHERE user_id = $1 AND task = 'd_video' AND start = $2", [uid, day])).rowCount > 0;

/** One period as the app shows it. */
async function periodView(uid, p, own, list, s) {
  const tasks = list.filter((t) => t.period === p.period);
  const min = minOf(s, p.period);
  const [m, taken, earned] = await Promise.all([
    tasks.length ? countedOf(db, uid, p, own) : null,
    takenOf(db, uid, p),
    min > 0 ? earnedOf(db, [uid], p.from, p.to).then((x) => x.get(uid) ?? 0) : 0,
  ]);
  const met = earned >= min;
  return {
    start: p.start,
    end: p.end,
    min,
    earned,
    met,
    tasks: tasks.map((t) => {
      const done = Math.min(t.goal, doneOf(t, m));
      return { id: t.id, area: t.area, unit: t.unit, goal: t.goal, least: t.least, reward: t.reward, easy: t.easy, done, state: taken.has(t.id) ? 'taken' : done >= t.goal && met ? 'ready' : 'open' };
    }),
  };
}

// --- Paying --------------------------------------------------------------------------------------------------------
/** Writes the reward of `t` for `uid` inside `c`, her row locked. False when it was paid before. */
async function pay(c, uid, t, p, done, agencyId, auto) {
  if (t.id === 'd_video' && (await c.query("SELECT 1 FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [uid, callTaskRef(p.start)])).rowCount) return false;
  const ref = refOf(t.id, p.start);
  const r = await c.query(
    `INSERT INTO host_task_claims (user_id, task, start, period, goal, done, reward, agency_id, auto, ref) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (user_id, task, start) DO NOTHING`,
    [uid, t.id, p.start, p.period, t.goal, done, t.reward, agencyId, auto, ref],
  );
  if (!r.rowCount) return false;
  const [period, what, goal] = wordsOfTask(t);
  await move(c, uid, 'diamond', t.reward, `Yayıncı görevi: ${period} · ${what} · ${goal}`, ref, null, { channel: TASK_CHANNEL, detail: { hostTask: t.id, start: p.start, ...(agencyId && { agency: agencyId }) } });
  return true;
}

const AREA = {
  mic: { label: 'Mikrofon açık' },
  cam: { label: 'Kamera açık' },
  voice: { label: 'Sesli arama' },
  video: { label: 'Görüntülü arama' },
  match: { label: 'Hemen Tanış' },
  msg: { label: 'Mesajlara cevap' },
  gift: { label: 'Hediye' },
  moment: { label: 'An paylaşma' },
};
/** ['Günlük', 'Mikrofon açık', 'en az 120 dakika']: a task in the ledger, the notice and the panel (each in i18n/en.json). */
function wordsOfTask(t) {
  const n = fmt(t.goal);
  const goal = { min: { label: `en az ${n} dakika` }, day: { label: `${n} gün, günde ${t.least} dakika` }, call: { label: `${n} arama, en az ${t.least} dakika` }, person: { label: `${n} kişi` }, post: { label: `${n} gün` } }[t.unit].label;
  return [PERIOD_LABEL[t.period], AREA[t.area].label, goal];
}
export const taskText = (t) => wordsOfTask(t).join(' · ');
/** Its line in the notice of a period's end. */
function noticeLine(t) {
  const [period, what, goal] = wordsOfTask(t);
  return `${period} · ${what} · ${goal}: ${fmt(t.reward)} elmas yüklendi`;
}

// --- The end of a period --------------------------------------------------------------------------------------------
/** Everyone who did something the tasks count in period `p`. */
async function activeIn(p) {
  const r = await db.query(
    `SELECT user_id AS id FROM host_task_minutes WHERE day BETWEEN $3::date AND $4::date
     UNION SELECT earner FROM calls WHERE started_at >= $1 AND started_at < $2 AND earner IS NOT NULL
     UNION SELECT recipient FROM gift_events WHERE created_at >= $1 AND created_at < $2 AND total > 0
     UNION SELECT author FROM moments WHERE created_at >= $1 AND created_at < $2 AND deleted_at IS NULL
     UNION SELECT sender FROM messages WHERE created_at >= $1 AND created_at < $2 AND source = 'manual'`,
    [p.from, p.to, p.start, p.end],
  );
  return r.rows.map((x) => x.id);
}

/** Pays what was done in `p` and not taken, to whoever counted when it ended. */
async function closePeriod(p) {
  const s = setting();
  const list = tasksNow().filter((t) => t.period === p.period);
  if (list.length) {
    const who = await eligibleAt(db, await activeIn(p), p.to);
    const min = minOf(s, p.period);
    const earned = min > 0 ? await earnedOf(db, [...who.keys()], p.from, p.to, min) : null;
    for (const [uid, e] of who) {
      if (earned && !earned.has(uid)) continue;
      const taken = await takenOf(db, uid, p);
      const left = list.filter((t) => !taken.has(t.id));
      if (!left.length) continue;
      const m = await countedOf(db, uid, p, await samePhone(db, uid));
      const due = left.map((t) => ({ t, done: doneOf(t, m) })).filter((x) => x.done >= x.t.goal);
      if (!due.length) continue;
      const paid = await tx(async (c) => {
        await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [uid]);
        const out = [];
        for (const { t, done } of due) if (await pay(c, uid, t, p, done, e.agencyId, true)) out.push(t);
        return out;
      });
      if (!paid.length) continue;
      const sum = paid.reduce((n, t) => n + t.reward, 0);
      await bonusNotice({
        target: uid,
        ref: `htask:${p.period}:${p.start}`,
        title: '🎁 Görev Ödülün Yüklendi',
        origin: 'Yayıncı görevleri',
        what: `${fmt(sum)} elmas`,
        detail: ['Bitirip almadığın görevler:', ...paid.map(noticeLine)],
        data: { period: p.period, start: p.start, diamonds: sum },
        link: '/gorevler',
      });
    }
  }
  await db.query(
    `UPDATE host_task_runs r SET done_at = now(), people = x.n, diamonds = x.d
       FROM (SELECT count(DISTINCT user_id)::int AS n, coalesce(sum(reward), 0) AS d FROM host_task_claims WHERE period = $1 AND start = $2) x
      WHERE r.period = $1 AND r.start = $2`,
    [p.period, p.start],
  );
}

/** How many ended periods a server that was down catches up on. */
const BACK = { day: 7, week: 2, month: 1 };
let closing = null;
/** Closes every period that ended before `now`, each once; one that didn't finish (a crash, a deploy) is finished. */
export function closePeriods(now = Date.now()) {
  closing ??= (async () => {
    try {
      const on = !!setting().on;
      for (const kind of TASK_PERIODS) {
        const known = new Map((await db.query('SELECT start::text AS start, is_on, done_at FROM host_task_runs WHERE period = $1 ORDER BY start DESC LIMIT 40', [kind])).rows.map((x) => [x.start, x]));
        const due = [];
        let p = periodBefore(periodAt(kind, now));
        for (let i = 0; i < BACK[kind]; i++, p = periodBefore(p)) {
          const run = known.get(p.start);
          if (!run || (run.is_on && !run.done_at)) due.push(p);
          // Nothing was ever closed: the tasks begin now, only the period that just ended is written.
          if (!known.size) break;
        }
        for (const x of due.reverse()) {
          await db.query('INSERT INTO host_task_runs (period, start, is_on, done_at) VALUES ($1, $2, $3, CASE WHEN $3 THEN NULL ELSE now() END) ON CONFLICT DO NOTHING', [kind, x.start, on]);
          const run = (await db.query('SELECT is_on, done_at FROM host_task_runs WHERE period = $1 AND start = $2', [kind, x.start])).rows[0];
          if (run.is_on && !run.done_at) await closePeriod(x);
        }
      }
    } finally {
      closing = null;
    }
  })();
  return closing;
}

let timer = null;
let lastMinute = 0;
let closedDay = '';
let sampling = false;
const LOOK_MS = Number(env.HOST_TASKS_MS ?? 15_000);
export function startHostTasks() {
  if (timer || !(LOOK_MS > 0)) return;
  timer = setInterval(async () => {
    const now = Date.now();
    const minute = Math.floor(now / 60_000);
    if (minute === lastMinute || sampling) return;
    lastMinute = minute;
    sampling = true;
    try {
      await sampleRooms(now).catch((e) => console.error('host tasks sample failed', String(e?.message ?? e).slice(0, 200)));
      const day = periodAt('day', now).start;
      if (day !== closedDay) {
        await closePeriods(now);
        closedDay = day;
      }
    } catch (e) {
      console.error('host tasks close failed', String(e?.message ?? e).slice(0, 200));
    } finally {
      sampling = false;
    }
  }, LOOK_MS);
  timer.unref();
}
export function stopHostTasks() {
  clearInterval(timer);
  timer = null;
}

// --- Cost ----------------------------------------------------------------------------------------------------------
const SINCE = {
  today: "date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'",
  week: "date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'",
  month: "date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'",
  all: "'2026-01-01'::timestamptz",
};

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}

export const hostTaskRoutes = {
  async 'GET /api/me/host-tasks'(req) {
    const me = await auth(req);
    const s = setting();
    const list = tasksNow();
    const eligible = list.length > 0 && (await eligibleAt(db, [me.id], new Date())).has(me.id);
    if (!eligible) return { on: list.length > 0, eligible: false };
    const own = await samePhone(db, me.id);
    const now = Date.now();
    const [day, week, month] = await Promise.all(TASK_PERIODS.map((k) => periodView(me.id, periodAt(k, now), own, list, s)));
    return { on: true, eligible: true, day, week, month };
  },

  /** Takes one task's reward. `start`: the period the screen showed, so a tap just after midnight can't take a new day's. */
  async 'POST /api/me/host-tasks/claim'(req) {
    const me = await auth(req);
    limit(`host-tasks:${me.id}`, 60);
    const b = await readJson(req);
    const known = typeof b.task === 'string' ? TASK_BY_ID.get(b.task) : null;
    if (!known || typeof b.start !== 'string') throw new HttpError(400, 'Geçersiz görev');
    const p = periodAt(known.period);
    const answer = async (replay) => ({ user: selfUser((await db.query('SELECT * FROM users WHERE id = $1', [me.id])).rows[0]), replay, task: known.id });
    const paidFor = async () => (await db.query('SELECT 1 FROM host_task_claims WHERE user_id = $1 AND task = $2 AND start::text = $3', [me.id, known.id, b.start])).rowCount > 0;
    if (await paidFor()) return answer(true);
    if (b.start !== p.start) throw new HttpError(409, 'Bu görevin süresi doldu. Tamamladıysan ödülün kendiliğinden hesabına yüklenir.');
    const t = tasksNow().find((x) => x.id === known.id);
    if (!t) throw new HttpError(409, 'Bu görev şu an kapalı');
    const e = (await eligibleAt(db, [me.id], new Date())).get(me.id);
    if (!e) throw new HttpError(403, 'Bu görevler yayıncılar için');
    const min = minOf(setting(), t.period);
    if (min > 0 && ((await earnedOf(db, [me.id], p.from, p.to)).get(me.id) ?? 0) < min) throw new HttpError(409, t.period === 'week' ? `Bu ödül için bu hafta en az ${fmt(min)} elmas kazanmalısın` : `Bu ödül için bu ay en az ${fmt(min)} elmas kazanmalısın`);
    const done = doneOf(t, await countedOf(db, me.id, p, await samePhone(db, me.id)));
    if (done < t.goal) throw new HttpError(409, 'Görev henüz tamamlanmadı');
    const paid = await tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [me.id]);
      return pay(c, me.id, t, p, done, e.agencyId, false);
    });
    if (!paid && !(await paidFor())) throw new HttpError(409, 'Bugünkü görüntülü arama ödülünü zaten aldın');
    return answer(!paid);
  },

  async 'GET /api/admin/host-tasks'(req, url) {
    await admin(req);
    const period = url.searchParams.get('period') ?? 'month';
    if (!Object.hasOwn(SINCE, period)) throw new HttpError(400, 'Dönem today, week, month ya da all olmalı');
    const s = setting();
    const from = (await db.query(`SELECT ${SINCE[period]} AS t`)).rows[0].t;
    const [total, byTask, people] = await Promise.all([
      taskCost(from),
      db.query('SELECT task, count(*)::int AS count, count(DISTINCT user_id)::int AS people, sum(reward) AS diamonds, count(*) FILTER (WHERE auto)::int AS auto FROM host_task_claims WHERE created_at >= $1 GROUP BY task', [from]),
      db.query(
        `SELECT k.user_id, u.name, u.public_no, count(*)::int AS count, sum(k.reward) AS diamonds, max(k.created_at) AS last,
                (SELECT a.name FROM agency_streamers m JOIN agencies a ON a.id = m.agency_id WHERE m.streamer_id = k.user_id AND m.ended_at IS NULL AND m.contract = 'approved' LIMIT 1) AS agency
           FROM host_task_claims k JOIN users u ON u.id = k.user_id WHERE k.created_at >= $1 GROUP BY k.user_id, u.name, u.public_no ORDER BY sum(k.reward) DESC, max(k.created_at) DESC LIMIT 200`,
        [from],
      ),
    ]);
    const paid = new Map(byTask.rows.map((x) => [x.task, x]));
    const video = !!live().roomVideoOn;
    // TL per diamond: Canlı ayarlar › ödeme kuru over the diamonds in a dollar, as the free-coin box counts it.
    const tl = (n) => Math.round((Number(n) * Number(live().usdTry) * 100) / (Number(live().diamondsPerUsd) || 1000)) / 100;
    return {
      on: !!s.on,
      video,
      minWeek: s.minWeek,
      minMonth: s.minMonth,
      period,
      from,
      total: { ...total, tl: tl(total.diamonds) },
      tasks: [...TASK_BY_ID.values()].map((d) => {
        const x = s.tasks[d.id];
        const t = { ...d, goal: x.goal, reward: x.reward, least: x.least ?? d.least };
        const r = paid.get(d.id);
        return { id: d.id, period: d.period, easy: d.easy, text: taskText(t), reward: t.reward, on: s.on && x.on && (d.area !== 'cam' || video), count: r?.count ?? 0, people: r?.people ?? 0, auto: r?.auto ?? 0, diamonds: Number(r?.diamonds ?? 0) };
      }),
      people: people.rows.map((x) => ({ userId: x.user_id, publicNo: x.public_no === null ? null : String(x.public_no), name: x.name, agency: x.agency ?? '', count: x.count, diamonds: Number(x.diamonds), last: x.last })),
    };
  },

  async 'POST /api/admin/host-tasks/run'(req) {
    const a = await admin(req);
    limit(`host-tasks-admin:${a.id}`, 20, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const at = env.HOST_BONUS_TEST_CLOCK === '1' && typeof b.at === 'string' && !Number.isNaN(Date.parse(b.at)) ? Date.parse(b.at) : Date.now();
    if (env.HOST_BONUS_TEST_CLOCK === '1' && b.sample === true) return { ok: true, people: await sampleRooms(at) };
    await closePeriods(at);
    return { ok: true };
  },
};
