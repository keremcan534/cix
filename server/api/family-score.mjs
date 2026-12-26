// Aile puan motoru (the owners' family spec §6–§9, §11, §23; Aile Faz 3): each score movement written once by its
// source, within each source's daily cap; the family's experience (AXP), the member's contribution (AKP, total and
// this week), the family's union points (ABP, shared tasks only); the ten family and ten personal levels; the task
// engine; the activity status. Nothing a phone says becomes points: chat lines are the server's own rows, room minutes
// the server's presence records, talking the room ranking's per-minute reports of someone really in the room, gifts
// the committed gift rows. Off (Canlı ayarlar › family_growth_on 0): no points are written and the levels stay the
// gift-power ones (families.mjs).
//
//   GET  /api/family/growth                → { on, family, me, sources, tasks, recent }
//   POST /api/family/tasks/claim { task }  → { claimed, akp, abp, growth }
//   GET  /api/admin/families/score?id=&before=           → { family, events, more }        (admin, panel)
//   POST /api/admin/families/score { id, user?, axp?, akp?, abp?, reason } → { event }    (admin: a correction)
//   POST /api/admin/families/score/reverse { event, reason } → { ok }                     (admin)
//   GET  /api/admin/families/tasks                       → { tasks }                      (admin)
//   POST /api/admin/families/tasks { id, name, … }       → { task }                       (admin: add or change)
import { HttpError, PLAN_PER_CALL, auth, clientIp, db, env, int, limit, readJson, tx } from './core.mjs';
import { panelDetail } from './panel.mjs';
import { isHeld } from './family-guard.mjs';
import { ACTIVITY, GIFT_UNIT_COINS, ROOM_UNIT_MIN, VOICE_UNIT_SEC, activityOf, levelOfXp, memberLevelOf } from './family-rules.mjs';
import { familyRulesOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';

const TZ = 'Europe/Istanbul';
const TODAY = `(now() AT TIME ZONE '${TZ}')::date`;
const WEEK_DAY = `(date_trunc('week', now() AT TIME ZONE '${TZ}'))::date`;
const DAY_START = `((now() AT TIME ZONE '${TZ}')::date::timestamp AT TIME ZONE '${TZ}')`;
const growth = () => familyRulesOf(live()).growth;
export const growthOn = () => growth().on;
/** A date column as YYYY-MM-DD. pg makes a date a Date at local midnight: its local parts are the day (toISOString
 * would move it a day back east of Greenwich). */
const dayKey = (d) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : d === null || d === undefined ? null : String(d));

/** The family's level from its experience, or (growth off) null: families.mjs then uses today's gift power. */
export function growthLevel(xp) {
  const g = growth();
  return g.on ? levelOfXp(g.levels, Number(xp) || 0) : null;
}
/** growthLevel with the rules read once, for a loop over every family (Faz 6: read per row it was 0,7 s at 10.000). */
export function growthLevels() {
  const g = growth();
  return (xp) => (g.on ? levelOfXp(g.levels, Number(xp) || 0) : null);
}

/** A member's personal level for their profile (Faz 3 on), else nothing. */
export function memberLevelView(akp) {
  const g = growth();
  if (!g.on) return {};
  const l = memberLevelOf(g.memberLevels, Number(akp) || 0);
  return { memberLevel: l.level, memberLevelName: l.name };
}

/**
 * A day count written: `set` raises it to the new value only when that is higher (a count read whole, such as the
 * day's room minutes, is the same most minutes: an unchanged row isn't written again), otherwise the value is added.
 */
const dayUpsert = (set) =>
  `ON CONFLICT (user_id, day, metric, family_id) DO UPDATE SET n = ${set ? 'EXCLUDED.n WHERE family_day_counts.n < EXCLUDED.n' : 'family_day_counts.n + EXCLUDED.n'}`;

/**
 * Adds `n` to what `uid` did today in family `fid` (`set`: at least `n`, for counts read whole). Returns the count;
 * with `set`, null when it already was at least `n`.
 */
export async function countDay(c, uid, fid, metric, n = 1, { set = false } = {}) {
  const r = await c.query(`INSERT INTO family_day_counts (user_id, family_id, day, metric, n) VALUES ($1, $2, ${TODAY}, $3, $4) ${dayUpsert(set)} RETURNING n`, [uid, fid, metric, n]);
  return r.rowCount ? Number(r.rows[0].n) : null;
}

/**
 * countDay for the minute's count: rows [{ user_id, family_id, amount }], one statement per DAY_BATCH (Dec 2026 audit:
 * a statement per person was a commit each, and 30.000 of them took minutes). Returns the rows written, each with the
 * day's count as `amount`.
 *
 * Lock order: a row new today has its foreign keys checked, which locks its person's users row and its family's row
 * (FOR KEY SHARE) until the commit. Left to the insert, those locks come in the rows' order, and a route that locks
 * two people FOR UPDATE in id order (a DM, a backpack gift, a bond) or two families (a challenge) could wait on this
 * batch while it waits on them: a deadlock that throws away one side. So the batch takes them first itself, the
 * people then the families, each in id order, as every route does (a person before their family: staff deleting an
 * account). A row already there today takes no such lock, so most minutes nothing is locked. FOR KEY SHARE although
 * Postgres can now and then lose it (send-locks.mjs): FOR NO KEY UPDATE on thousands of people would hold up their gifts
 * and could wait on a transaction that takes a second account later; at worst one count or one request is refused.
 */
const DAY_BATCH = 5_000;
async function countDays(rows, metric, { set = false } = {}) {
  const out = [];
  for (let i = 0; i < rows.length; i += DAY_BATCH) {
    const part = rows.slice(i, i + DAY_BATCH);
    const args = [part.map((x) => x.user_id), part.map((x) => Number(x.family_id)), part.map((x) => x.amount), metric];
    const r = await tx(async (c) => {
      const fresh = (
        await c.query(
          `SELECT array_agg(DISTINCT t.u) AS users, array_agg(DISTINCT t.f) AS families FROM unnest($1::uuid[], $2::bigint[]) AS t(u, f)
            WHERE NOT EXISTS (SELECT 1 FROM family_day_counts d WHERE d.user_id = t.u AND d.day = ${TODAY} AND d.metric = $3 AND d.family_id = t.f)`,
          [args[0], args[1], metric],
        )
      ).rows[0];
      if (fresh.users) {
        await c.query('SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR KEY SHARE', [fresh.users]);
        await c.query('SELECT 1 FROM families WHERE id = ANY($1::bigint[]) ORDER BY id FOR KEY SHARE', [fresh.families]);
      }
      return c.query(
        `INSERT INTO family_day_counts (user_id, family_id, day, metric, n)
         SELECT t.u, t.f, ${TODAY}, $4, t.n FROM unnest($1::uuid[], $2::bigint[], $3::bigint[]) AS t(u, f, n) ${dayUpsert(set)} RETURNING user_id, family_id, n`,
        args,
      );
    });
    for (const x of r.rows) out.push({ user_id: x.user_id, family_id: x.family_id, amount: Number(x.n) });
  }
  return out;
}

/**
 * Writes one score event and moves the totals with it. Returns whether it was new. `held` (Faz 6): the person's points
 * in this family wait for staff, so the event is written (it counts toward the day's caps) but the totals move only
 * when they let it go (releaseHeld).
 */
export async function write(c, { fid, uid = null, metric, source, akp = 0, axp = 0, abp = 0, actor = null, reason = null, held = false }) {
  const r = await c.query(
    `INSERT INTO family_score_events (family_id, user_id, metric, source, akp, axp, abp, actor, reason, held_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ${held ? 'now()' : 'NULL'})
     ON CONFLICT DO NOTHING RETURNING id`,
    [fid, uid, metric, source, akp, axp, abp, actor, reason],
  );
  if (!r.rowCount) return null;
  if (held) return Number(r.rows[0].id);
  if (axp || abp) await c.query('UPDATE families SET xp = GREATEST(0, xp + $2), abp = GREATEST(0, abp + $3) WHERE id = $1', [fid, axp, abp]);
  if (uid && akp)
    await c.query(
      `UPDATE family_members SET akp = GREATEST(0, akp + $3),
              akp_week = CASE WHEN akp_week_of = ${WEEK_DAY} THEN GREATEST(0, akp_week + $3) ELSE GREATEST(0, $3) END, akp_week_of = ${WEEK_DAY}
        WHERE user_id = $1 AND family_id = $2`,
      [uid, fid, akp],
    );
  return Number(r.rows[0].id);
}

/**
 * Gives `uid` (a member of family `fid`) the points of `metric` for `source`, at most what is left of the metric's
 * daily cap; a source counts once. `c` must be in a transaction: the family row then the member row are locked (the
 * order every family route takes), so two awards at once can't both pass the cap. Returns the points given.
 */
export async function award(c, { uid, fid, metric, source, points = null, abp = 0 }) {
  const g = growth();
  if (!g.on) return 0;
  const src = g.sources[metric];
  const want = points ?? src?.points ?? 0;
  if (want <= 0 && !abp) return 0;
  await c.query('SELECT 1 FROM families WHERE id = $1 FOR UPDATE', [fid]);
  const m = (await c.query('SELECT akp, joined_at FROM family_members WHERE user_id = $1 AND family_id = $2 FOR UPDATE', [uid, fid])).rows[0];
  if (!m) return 0;
  // Aile Faz 6: while staff look at a flag on them in this family, their points wait (written, not yet counted).
  const held = await isHeld(c, uid, fid);
  const earned = Number((await c.query(`SELECT COALESCE(sum(akp), 0) AS n FROM family_score_events WHERE user_id = $1 AND day = ${TODAY} AND metric = $2 AND reversed_at IS NULL`, [uid, metric])).rows[0].n);
  const akp = src ? Math.max(0, Math.min(want, src.cap - earned)) : want;
  if (akp <= 0 && !abp) return 0;
  const id = await write(c, { fid, uid, metric, source, akp, axp: Math.floor((akp * g.axpPct) / 100), abp, held });
  if (!id) return 0;
  if (held) return akp;
  // An invited newcomer who reached the line gives the one who brought them the "aktif yeni üye" points, once.
  const before = Number(m.akp);
  if (metric !== 'newbie' && before < g.newbieAkp && before + akp >= g.newbieAkp && Date.now() - new Date(m.joined_at).getTime() <= 14 * 86_400_000) {
    const j = (await c.query("SELECT actor, detail FROM family_log WHERE family_id = $1 AND target = $2 AND kind = 'joined' ORDER BY id DESC LIMIT 1", [fid, uid])).rows[0];
    const via = j?.detail?.via;
    if (j?.actor && j.actor !== uid && (via === 'invite' || via === 'link')) await award(c, { uid: j.actor, fid, metric: 'newbie', source: `newbie:${uid}:${fid}` });
  }
  return akp;
}

/** Today's visit to Aile Merkezi: the daily visit points once (Turkey's day). */
export async function visited(uid) {
  if (!growthOn()) return;
  const m = (await db.query('SELECT family_id FROM family_members WHERE user_id = $1', [uid])).rows[0];
  if (!m) return;
  const day = dayKey((await db.query(`SELECT ${TODAY} AS d`)).rows[0].d);
  await tx(async (c) => {
    await countDay(c, uid, Number(m.family_id), 'visit', 1, { set: true });
    await award(c, { uid, fid: Number(m.family_id), metric: 'visit', source: `visit:${day}` });
  });
}

/**
 * A line `uid` wrote in the family chat (family-chat.mjs, after it is written): a valid one (long enough, not the
 * same as their line before) gives chat points; an answer or a mention of other members counts each new person talked
 * to today.
 */
export async function chatScored(uid, fid, line) {
  if (!growthOn()) return;
  const g = growth();
  const words = String(line.text ?? '').trim();
  const prev = (await db.query("SELECT body FROM family_messages WHERE family_id = $1 AND author = $2 AND id < $3 AND kind IN ('text','announcement') ORDER BY id DESC LIMIT 1", [fid, uid, line.id])).rows[0]?.body;
  const valid = (line.kind === 'text' || line.kind === 'announcement') && [...words].length >= g.chatMinChars && words.toLocaleLowerCase('tr-TR') !== String(prev ?? '').trim().toLocaleLowerCase('tr-TR');
  const peers = [...new Set([line.replyAuthor, ...(line.mentions ?? [])].filter((x) => x && x !== uid))];
  await tx(async (c) => {
    if (valid) {
      await countDay(c, uid, fid, 'chat');
      await award(c, { uid, fid, metric: 'chat', source: `chat:${line.id}` });
    }
    for (const peer of peers) {
      const inFamily = (await c.query('SELECT 1 FROM family_members WHERE user_id = $1 AND family_id = $2', [peer, fid])).rowCount;
      if (!inFamily) continue;
      const fresh = await c.query(`INSERT INTO family_day_peers (user_id, peer, day) VALUES ($1, $2, ${TODAY}) ON CONFLICT DO NOTHING`, [uid, peer]);
      if (!fresh.rowCount) continue;
      await countDay(c, uid, fid, 'peers');
      const day = dayKey((await c.query(`SELECT ${TODAY} AS d`)).rows[0].d);
      await award(c, { uid, fid, metric: 'peers', source: `peers:${day}:${peer}` });
    }
  });
}

/** The units of a metric someone already got today, by person: { uid: n }. */
async function unitsToday(metric) {
  const r = await db.query(`SELECT user_id, count(*)::int AS n FROM family_score_events WHERE day = ${TODAY} AND metric = $1 AND user_id IS NOT NULL GROUP BY 1`, [metric]);
  return new Map(r.rows.map((x) => [x.user_id, x.n]));
}
/** Gives the units counted so far (room minutes, talk seconds, gift coins → points), each unit once. */
async function awardUnits(rows, metric, unit, day) {
  const g = growth();
  const src = g.sources[metric];
  if (!src?.points) return;
  const maxUnits = Math.ceil(src.cap / src.points);
  const had = await unitsToday(metric);
  for (const x of rows) {
    const units = Math.min(maxUnits, Math.floor(x.amount / unit));
    for (let k = (had.get(x.user_id) ?? 0) + 1; k <= units; k++) {
      const given = await tx((c) => award(c, { uid: x.user_id, fid: Number(x.family_id), metric, source: `${metric}:${day}:${k}` }));
      if (!given) break;
    }
  }
}

let talkFrom = Date.now();
/**
 * The minute's count (family-admin.mjs familySweep): room minutes, talking with family and gift coins of today into
 * the day counts and their points; the transition's starting experience; each family's activity status.
 */
export async function growthSweep() {
  const g = growth();
  if (!g.on) return;
  const day = dayKey((await db.query(`SELECT ${TODAY} AS d`)).rows[0].d);
  // The transition (owners' decision #4): every family not yet given it, in one statement (Faz 6: 10.000 families at
  // once, not 500 a minute): the floor of the lowest level whose capacity takes all its members (the top level's above
  // the top capacity), written as a score event of its own so staff can take it back.
  await db.query(
    `WITH s AS (SELECT f.id, (SELECT count(*) FROM family_members m WHERE m.family_id = f.id)::int AS members FROM families f
                 WHERE f.closed_at IS NULL AND f.xp_seeded_at IS NULL FOR UPDATE OF f SKIP LOCKED),
          x AS (SELECT s.id, s.members, COALESCE((SELECT l.xp FROM unnest($1::bigint[], $2::int[]) AS l(xp, cap) WHERE l.cap >= s.members ORDER BY l.xp LIMIT 1), $3::bigint) AS xp FROM s),
          e AS (INSERT INTO family_score_events (family_id, metric, source, axp, reason)
                SELECT id, 'seed', 'seed', xp, 'Geçiş: ' || members || ' üye için başlangıç deneyimi' FROM x WHERE xp > 0 ON CONFLICT DO NOTHING RETURNING family_id, axp)
     UPDATE families f SET xp = f.xp + COALESCE(e.axp, 0), xp_seeded_at = now() FROM x LEFT JOIN e ON e.family_id = x.id WHERE f.id = x.id`,
    [g.levels.map((l) => l.xp), g.levels.map((l) => l.capacity), g.levels[g.levels.length - 1].xp],
  );
  // The family rooms: linked ones and the leader's open room.
  const ROOMS = `SELECT fr.family_id, 'oda-' || fr.room_id::text AS room FROM family_rooms fr JOIN families f ON f.id = fr.family_id AND f.closed_at IS NULL
                 UNION SELECT f.id, 'oda-' || r.id::text FROM families f JOIN rooms r ON r.owner = f.leader AND r.closed_at IS NULL WHERE f.closed_at IS NULL`;
  const minutes = (
    await db.query(
      `WITH fr AS (${ROOMS}),
            past AS (SELECT fm.family_id, pl.user_id, sum(pl.seconds)::bigint AS s FROM presence_log pl JOIN fr ON fr.room = pl.room
                       JOIN family_members fm ON fm.user_id = pl.user_id AND fm.family_id = fr.family_id
                      WHERE pl.left_at >= ${DAY_START} AND pl.left_at >= fm.joined_at GROUP BY 1, 2),
            here AS (SELECT fm.family_id, fm.user_id, sum(extract(epoch FROM now() - greatest(p.joined_at, ${DAY_START}, fm.joined_at)))::bigint AS s
                       FROM room_presence p JOIN fr ON fr.room = p.room JOIN family_members fm ON fm.user_id::text = p.identity AND fm.family_id = fr.family_id GROUP BY 1, 2)
       SELECT family_id, user_id, (sum(s) / 60)::int AS amount FROM (SELECT * FROM past UNION ALL SELECT * FROM here) x GROUP BY 1, 2`,
    )
  ).rows.filter((x) => x.amount > 0);
  await countDays(minutes, 'room_min', { set: true });
  await awardUnits(minutes, 'room', ROOM_UNIT_MIN, day);
  // Talking with family: the reports since the last count, of a member in their family's room with another member.
  const { talkReports } = await import('./room-rank.mjs');
  const now = Date.now();
  const reports = talkReports(talkFrom);
  talkFrom = now;
  if (reports.length) {
    const rows = (
      await db.query(
        `WITH fr AS (${ROOMS}), t AS (SELECT * FROM unnest($1::text[], $2::text[], $3::int[]) AS t(room, user_id, sec))
         SELECT fm.family_id, fm.user_id, sum(t.sec)::int AS sec FROM t JOIN fr ON fr.room = 'oda-' || t.room
           JOIN family_members fm ON fm.user_id::text = t.user_id AND fm.family_id = fr.family_id
          WHERE EXISTS (SELECT 1 FROM room_presence p WHERE p.room = fr.room AND p.identity = t.user_id)
            AND EXISTS (SELECT 1 FROM room_presence p JOIN family_members o ON o.user_id::text = p.identity AND o.family_id = fm.family_id WHERE p.room = fr.room AND p.identity <> t.user_id)
          GROUP BY 1, 2`,
        [reports.map((x) => x.room), reports.map((x) => x.user), reports.map((x) => x.sec)],
      )
    ).rows;
    // Added to the day's seconds; the points go by the day's total.
    const totals = await countDays(rows.map((x) => ({ user_id: x.user_id, family_id: x.family_id, amount: x.sec })), 'voice_sec');
    await awardUnits(totals, 'voice', VOICE_UNIT_SEC, day);
  }
  // Gifts: today's committed gifts by members since they joined, never to themselves.
  const gifts = (
    await db.query(
      `SELECT fm.family_id, g.sender AS user_id, sum(g.total)::bigint AS amount FROM gift_events g JOIN family_members fm ON fm.user_id = g.sender
        WHERE g.created_at >= ${DAY_START} AND g.created_at >= fm.joined_at AND g.recipient <> g.sender GROUP BY 1, 2`,
    )
  ).rows.map((x) => ({ ...x, amount: Number(x.amount) }));
  await countDays(gifts, 'gift_coins', { set: true });
  await awardUnits(gifts, 'gift', GIFT_UNIT_COINS, day);
  // Activity status from the minute's count of active members (family_stats).
  await db.query(
    `UPDATE family_stats SET activity = x.a FROM (SELECT family_id, CASE WHEN members = 0 OR active7 = 0 THEN 'hareketsiz' WHEN active7 * 100 >= members * $1 THEN 'cok_aktif'
                                                     WHEN active7 * 100 >= members * $2 THEN 'aktif' ELSE 'sakin' END AS a FROM family_stats) x
      WHERE family_stats.family_id = x.family_id AND family_stats.activity IS DISTINCT FROM x.a`,
    [g.activity.high, g.activity.low],
  );
  // Seviye düşüşü: looked at about once an hour.
  if (Date.now() - decayAt >= DECAY_EVERY_MS) {
    decayAt = Date.now();
    await decaySweep();
  }
}

// --- Seviye düşüşü (owners, 8 Dec 2026) ------------------------------------------------------------------------------

/** How often the drop is looked at (the minute's count calls it; once an hour is enough for days). Tests: 0. */
const DECAY_EVERY_MS = Number(env.FAMILY_DECAY_EVERY_MS ?? 3_600_000);
let decayAt = 0;
const DAY_MS = 86_400_000;

/**
 * A family that earned no experience for Canlı ayarlar' days (family_decay_days) loses family_decay_levels levels: its
 * experience goes down to the new level's floor, never below Lv.1, written as a score event (metric 'decay') staff can
 * take back. The days count from its last experience gain, its last drop or the transition, whichever is latest. Aile
 * Asistanı warns family_decay_warn_days before (once per quiet stretch) and says when it happened. Off unless both the
 * new levels and the drop are on. Nobody is put out of the family: a family over its capacity only stops taking members.
 */
export async function decaySweep(now = Date.now()) {
  const g = growth();
  if (!g.on || !g.decay.on) return;
  const { days, levels: drop, warnDays } = g.decay;
  const warnAt = Math.max(0, days - warnDays);
  const rows = (
    await db.query(
      `SELECT f.id, f.xp, GREATEST(f.xp_seeded_at,
              (SELECT e.created_at FROM family_score_events e WHERE e.family_id = f.id AND e.axp > 0 AND e.reversed_at IS NULL AND e.held_at IS NULL ORDER BY e.id DESC LIMIT 1),
              (SELECT e.created_at FROM family_score_events e WHERE e.family_id = f.id AND e.metric = 'decay' AND e.reversed_at IS NULL ORDER BY e.id DESC LIMIT 1)) AS since
         FROM families f WHERE f.closed_at IS NULL AND f.xp_seeded_at IS NOT NULL AND f.xp > 0`,
    )
  ).rows;
  const { assistantSay } = await import('./family-assistant.mjs');
  for (const r of rows) {
    const quiet = now - new Date(r.since).getTime();
    const level = levelOfXp(g.levels, Number(r.xp)).level;
    if (level <= 1 || quiet < warnAt * DAY_MS) continue;
    const target = Math.max(1, level - drop);
    try {
      if (quiet >= days * DAY_MS) {
        await tx(async (c) => {
          const f = (await c.query('SELECT xp FROM families WHERE id = $1 AND closed_at IS NULL FOR UPDATE', [r.id])).rows[0];
          if (!f) return;
          const at = levelOfXp(g.levels, Number(f.xp)).level;
          if (at <= 1) return;
          const to = Math.max(1, at - drop);
          const delta = g.levels[to - 1].xp - Number(f.xp);
          if (delta >= 0) return;
          const day = dayKey((await c.query(`SELECT ${TODAY} AS d`)).rows[0].d);
          const id = await write(c, { fid: r.id, metric: 'decay', source: `decay:${day}`, axp: delta, reason: `Seviye düşüşü: ${days} gün aile deneyimi kazanılmadı (Lv.${at} → Lv.${to})` });
          if (id) await assistantSay(c, r.id, 'decay', { gün: days, seviye: to }, { push: true });
        });
      } else if (warnDays > 0) {
        await tx(async (c) => {
          const told = await c.query("SELECT 1 FROM family_messages WHERE family_id = $1 AND about = 'decay_warn' AND created_at > $2 LIMIT 1", [r.id, r.since]);
          if (told.rowCount) return;
          const left = Math.max(1, Math.ceil((days * DAY_MS - quiet) / DAY_MS));
          await assistantSay(c, r.id, 'decay_warn', { gün: Math.floor(quiet / DAY_MS), kalan: left, seviye: target }, { push: true });
        });
      }
    } catch (e) {
      console.error('family decay', r.id, String(e?.message ?? e).slice(0, 200));
    }
  }
}

// --- The task engine ---------------------------------------------------------------------------------------------

/** Family-task metrics that count members, and the day count each looks at. */
const MEMBER_METRICS = { members: 'room_min', members_chat: 'chat', members_visit: 'visit' };
export const TASK_METRICS = ['visit', 'chat', 'room_min', 'peers', 'voice_sec', 'gift_coins', ...Object.keys(MEMBER_METRICS)];
const taskView = (t) => ({ id: t.id, name: t.name, description: t.description, scope: t.scope, metric: t.metric, goal: t.goal, each: t.each, akp: t.akp, abp: t.abp, minMembers: t.min_members, startsAt: t.starts_at, endsAt: t.ends_at, active: t.active, sort: t.sort });

/** The tasks open now (active, within their dates). */
async function openTasks(q = db) {
  return (await q.query('SELECT * FROM family_task_defs WHERE active AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now()) ORDER BY sort, id')).rows;
}
/** A task's period: the day, the week's Monday, or a special task's own dates. */
const periodOf = (t, day, week) => (t.scope === 'weekly' ? `w:${week}` : t.scope === 'special' ? `s:${t.id}:${t.starts_at ? new Date(t.starts_at).toISOString().slice(0, 10) : ''}` : `d:${day}`);

/** Each task's progress for `uid` in family `fid` now. */
async function tasksOf(uid, fid, q = db) {
  const tasks = await openTasks(q);
  const d = (await q.query(`SELECT ${TODAY} AS day, ${WEEK_DAY} AS week`)).rows[0];
  const day = dayKey(d.day);
  const week = dayKey(d.week);
  // My counts of the last 60 days (a special task's dates reach back at most that far in practice).
  const mine = (await q.query(`SELECT metric, day, n FROM family_day_counts WHERE user_id = $1 AND family_id = $2 AND day >= ${TODAY} - 60`, [uid, fid])).rows;
  const fam = (await q.query(`SELECT user_id, metric, n FROM family_day_counts WHERE family_id = $1 AND day = ${TODAY}`, [fid])).rows;
  const members = Number((await q.query('SELECT count(*) AS n FROM family_members WHERE family_id = $1', [fid])).rows[0].n);
  const claims = (await q.query('SELECT task_id, period, user_id FROM family_task_claims WHERE family_id = $1 AND (user_id = $2 OR user_id IS NULL)', [fid, uid])).rows;
  return tasks.map((t) => {
    const period = periodOf(t, day, week);
    let progress = 0;
    if (t.scope === 'family') {
      const look = MEMBER_METRICS[t.metric];
      progress = look ? new Set(fam.filter((x) => x.metric === look && Number(x.n) >= t.each).map((x) => x.user_id)).size : fam.filter((x) => x.metric === t.metric).reduce((a, x) => a + Number(x.n), 0);
    } else {
      const since = t.scope === 'daily' ? day : t.scope === 'weekly' ? week : t.starts_at ? new Date(t.starts_at).toISOString().slice(0, 10) : week;
      progress = mine.filter((x) => x.metric === t.metric && dayKey(x.day) >= since).reduce((a, x) => a + Number(x.n), 0);
    }
    const claimed = claims.some((c) => c.task_id === t.id && c.period === period && (t.scope === 'family' ? c.user_id === null : c.user_id === uid));
    const blocked = t.min_members > members;
    return { ...taskView(t), period, progress: Math.min(progress, t.goal), done: progress >= t.goal, claimed, claimable: progress >= t.goal && !claimed && !blocked, blocked };
  });
}

/** My family's growth: the level, my contribution and personal level, today's points by source, the tasks. */
export async function growthOf(uid) {
  const g = growth();
  const m = (await db.query('SELECT fm.family_id, fm.akp, fm.akp_week, fm.akp_week_of, f.xp, f.abp, st.activity FROM family_members fm JOIN families f ON f.id = fm.family_id LEFT JOIN family_stats st ON st.family_id = f.id WHERE fm.user_id = $1', [uid])).rows[0];
  if (!m) throw new HttpError(403, 'Bir ailede değilsin');
  const fid = Number(m.family_id);
  const week = dayKey((await db.query(`SELECT ${WEEK_DAY} AS w`)).rows[0].w);
  const earned = (await db.query(`SELECT metric, sum(akp)::int AS n FROM family_score_events WHERE user_id = $1 AND day = ${TODAY} AND reversed_at IS NULL GROUP BY 1`, [uid])).rows;
  const recent = (await db.query("SELECT metric, akp, axp, abp, created_at, reversed_at, held_at FROM family_score_events WHERE user_id = $1 AND family_id = $2 AND metric <> 'seed' ORDER BY id DESC LIMIT 20", [uid, fid])).rows;
  const activity = m.activity ?? 'sakin';
  // Faz 6: my points here are held while staff look (the app offers an appeal); my own tasks' rewards wait too
  // (`waiting`: claimed now they'd give nothing and the day's task would be gone).
  const held = await isHeld(db, uid, fid);
  const tasks = g.on ? await tasksOf(uid, fid) : [];
  return {
    on: g.on,
    family: { ...levelOfXp(g.levels, Number(m.xp)), abp: Number(m.abp), activity, activityName: ACTIVITY[activity] ?? 'Sakin', levels: g.levels },
    me: { ...memberLevelOf(g.memberLevels, Number(m.akp)), week: m.akp_week_of && dayKey(m.akp_week_of) === week ? m.akp_week : 0 },
    sources: Object.entries(g.sources).map(([id, x]) => ({ id, label: x.label, points: x.points, cap: x.cap, earned: earned.find((e) => e.metric === id)?.n ?? 0 })),
    tasks: held ? tasks.map((t) => (t.scope === 'family' ? t : { ...t, claimable: false, waiting: t.claimable })) : tasks,
    held,
    recent: recent.map((x) => ({ metric: x.metric, label: g.sources[x.metric]?.label ?? (x.metric === 'staff' ? 'Yönetim düzeltmesi' : x.metric), akp: x.akp, at: x.created_at, reversed: !!x.reversed_at, held: !!x.held_at && !x.reversed_at })),
  };
}

export const familyScoreRoutes = {
  async 'GET /api/family/growth'(req) {
    const me = await auth(req);
    await visited(me.id).catch((e) => console.error('family visit', e.message));
    return growthOf(me.id);
  },

  /** A finished task's reward, once per period: my own (AKP), or the family's together (ABP to the family). */
  async 'POST /api/family/tasks/claim'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (!growthOn()) throw new HttpError(409, 'Görev merkezi şu an kapalı');
    limit(`family-task:${me.id}`, 30, 'Çok hızlı');
    const m = (await db.query('SELECT family_id FROM family_members WHERE user_id = $1', [me.id])).rows[0];
    if (!m) throw new HttpError(403, 'Bir ailede değilsin');
    const fid = Number(m.family_id);
    const t = (await tasksOf(me.id, fid)).find((x) => x.id === b.task);
    if (!t) throw new HttpError(404, 'Bu görev şu an yok');
    if (t.claimed) throw new HttpError(409, t.scope === 'family' ? 'Bu ortak görevin ödülü alındı' : 'Bu görevin ödülünü aldın');
    if (t.blocked) throw new HttpError(409, `Bu ortak görev için ailede en az ${t.minMembers} üye olmalı`);
    if (!t.done) throw new HttpError(409, 'Görev henüz tamamlanmadı');
    if (t.scope !== 'family' && (await isHeld(db, me.id, fid))) throw new HttpError(409, 'Katkı puanların inceleniyor: bu görevin ödülünü inceleme bitince alabilirsin');
    const out = await tx(async (c) => {
      await c.query('SELECT 1 FROM families WHERE id = $1 FOR UPDATE', [fid]);
      const family = t.scope === 'family';
      const ins = await c.query(
        `INSERT INTO family_task_claims (task_id, family_id, user_id, period, akp, abp) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING id`,
        [t.id, fid, family ? null : me.id, t.period, family ? 0 : t.akp, t.abp],
      );
      if (!ins.rowCount) throw new HttpError(409, 'Bu görevin ödülü alındı');
      let akp = 0;
      if (family) {
        if (t.abp) await write(c, { fid, metric: 'task', source: `task:${t.id}:${t.period}`, abp: t.abp, actor: me.id });
      } else {
        await countDay(c, me.id, fid, 'tasks');
        akp = await award(c, { uid: me.id, fid, metric: 'task', source: `task:${t.id}:${t.period}`, points: t.akp, abp: t.abp });
      }
      return { akp, abp: t.abp };
    });
    return { claimed: true, ...out, growth: await growthOf(me.id) };
  },

  async 'GET /api/admin/families/score'(req, url) {
    await admin(req);
    const id = famId(url.searchParams.get('id'));
    const before = Number(url.searchParams.get('before'));
    const f = (await db.query('SELECT id, name, xp, abp, xp_seeded_at FROM families WHERE id = $1', [id])).rows[0];
    if (!f) throw new HttpError(404, 'Aile bulunamadı');
    const r = await db.query(
      `${PLAN_PER_CALL} SELECT e.*, u.name, u.public_no, a.name AS actor_name, a.public_no AS actor_no FROM family_score_events e LEFT JOIN users u ON u.id = e.user_id LEFT JOIN users a ON a.id = e.actor
        WHERE e.family_id = $1 AND ($2::bigint IS NULL OR e.id < $2) ORDER BY e.id DESC LIMIT 101`,
      [id, Number.isSafeInteger(before) && before > 0 ? before : null],
    );
    const g = growth();
    const person = (name, no) => (name ? { name, no: no === null || no === undefined ? null : String(no) } : null);
    return {
      family: { id: String(f.id), name: f.name, xp: Number(f.xp), abp: Number(f.abp), seededAt: f.xp_seeded_at, ...levelOfXp(g.levels, Number(f.xp)), on: g.on },
      events: r.rows.slice(0, 100).map((x) => ({
        id: String(x.id),
        metric: x.metric,
        label: g.sources[x.metric]?.label ?? { seed: 'Geçiş: başlangıç deneyimi', staff: 'Yönetim düzeltmesi', task: 'Görev', decay: 'Seviye düşüşü (puansızlık)' }[x.metric] ?? x.metric,
        person: person(x.name, x.public_no),
        akp: x.akp,
        axp: x.axp,
        abp: x.abp,
        at: x.created_at,
        actor: person(x.actor_name, x.actor_no),
        reason: x.reason,
        reversed: x.reversed_at ? { at: x.reversed_at, reason: x.reverse_reason } : null,
        // Faz 6: earned while held, not yet in the totals.
        held: !!x.held_at && !x.reversed_at,
      })),
      more: r.rowCount > 100,
    };
  },

  /** A correction by staff: experience, union points or a member's contribution up or down, with its reason. */
  async 'POST /api/admin/families/score'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = famId(b.id);
    const reason = reasonOf(b.reason);
    const n = (v) => (v === undefined || v === null || v === '' ? 0 : int(Number(v), -10_000_000, 10_000_000));
    const [axp, akp, abp] = [n(b.axp), n(b.akp), n(b.abp)];
    if ([axp, akp, abp].some((x) => x === null || x === undefined)) throw new HttpError(400, 'Puan −10.000.000 ile 10.000.000 arasında tam sayı olmalı');
    if (!axp && !akp && !abp) throw new HttpError(400, 'Değiştirilecek bir puan yaz');
    const user = b.user ? await memberRef(b.user, id) : null;
    if (akp && !user) throw new HttpError(400, 'Katkı puanı için ailedeki kişiyi seç (8 haneli ID)');
    const ev = await tx(async (c) => {
      const before = (await c.query('SELECT xp, abp FROM families WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!before) throw new HttpError(404, 'Aile bulunamadı');
      const evId = await write(c, { fid: id, uid: user, metric: 'staff', source: `staff:${crypto.randomUUID()}`, akp, axp, abp, actor: a.id, reason });
      const after = (await c.query('SELECT xp, abp FROM families WHERE id = $1', [id])).rows[0];
      await audit(c, a, 'family.score_adjust', user, { family: String(id), axp, akp, abp, reason, before: { xp: Number(before.xp), abp: Number(before.abp) }, after: { xp: Number(after.xp), abp: Number(after.abp) } }, req);
      return evId;
    });
    return { event: String(ev) };
  },

  /** Takes back one score movement (a cheat, a mistake): the totals go down by what it gave. */
  async 'POST /api/admin/families/score/reverse'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const ev = int(Number(b.event), 1, Number.MAX_SAFE_INTEGER);
    if (!ev) throw new HttpError(400, 'Geçersiz puan hareketi');
    const reason = reasonOf(b.reason);
    await tx(async (c) => {
      const e = (await c.query('SELECT * FROM family_score_events WHERE id = $1 FOR UPDATE', [ev])).rows[0];
      if (!e) throw new HttpError(404, 'Bu puan hareketi yok');
      if (e.reversed_at) throw new HttpError(409, 'Bu puan hareketi zaten geri alınmış');
      await c.query('SELECT 1 FROM families WHERE id = $1 FOR UPDATE', [e.family_id]);
      await c.query('UPDATE family_score_events SET reversed_at = now(), reversed_by = $2, reverse_reason = $3 WHERE id = $1', [ev, a.id, reason]);
      // A held event never reached the totals (Faz 6): cancelled, nothing to take off.
      if (!e.held_at) await c.query('UPDATE families SET xp = GREATEST(0, xp - $2), abp = GREATEST(0, abp - $3) WHERE id = $1', [e.family_id, e.axp, e.abp]);
      // The member's week holds only this week's points (akp_week_of): an event of an earlier week comes off the total alone.
      if (!e.held_at && e.user_id && e.akp)
        await c.query(
          `UPDATE family_members fm SET akp = GREATEST(0, fm.akp - e.akp),
                  akp_week = CASE WHEN fm.akp_week_of = ${WEEK_DAY} AND e.day >= ${WEEK_DAY} THEN GREATEST(0, fm.akp_week - e.akp) ELSE fm.akp_week END
             FROM family_score_events e WHERE e.id = $3 AND fm.user_id = $1 AND fm.family_id = $2`,
          [e.user_id, e.family_id, ev],
        );
      await audit(c, a, 'family.score_reverse', e.user_id, { family: String(e.family_id), event: String(ev), metric: e.metric, akp: e.akp, axp: e.axp, abp: e.abp, reason }, req);
    });
    return { ok: true };
  },

  async 'GET /api/admin/families/tasks'(req) {
    await admin(req);
    return { tasks: (await db.query('SELECT * FROM family_task_defs ORDER BY sort, id')).rows.map(taskView), metrics: TASK_METRICS };
  },

  /** Adds a task or changes one (switching it off keeps its claims). */
  async 'POST /api/admin/families/tasks'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const t = taskOf(b);
    const before = (await db.query('SELECT * FROM family_task_defs WHERE id = $1', [t.id])).rows[0] ?? null;
    const row = await tx(async (c) => {
      const r = await c.query(
        `INSERT INTO family_task_defs (id, name, description, scope, metric, goal, each, akp, abp, min_members, starts_at, ends_at, active, sort, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, scope = EXCLUDED.scope, metric = EXCLUDED.metric, goal = EXCLUDED.goal,
           each = EXCLUDED.each, akp = EXCLUDED.akp, abp = EXCLUDED.abp, min_members = EXCLUDED.min_members, starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at,
           active = EXCLUDED.active, sort = EXCLUDED.sort, updated_by = EXCLUDED.updated_by, updated_at = now() RETURNING *`,
        [t.id, t.name, t.description, t.scope, t.metric, t.goal, t.each, t.akp, t.abp, t.minMembers, t.startsAt, t.endsAt, t.active, t.sort, a.id],
      );
      await audit(c, a, before ? 'family.task_edit' : 'family.task_add', null, { task: t.id, before: before && taskView(before), after: taskView(r.rows[0]) }, req);
      return r.rows[0];
    });
    return { task: taskView(row) };
  },
};

// --- Helpers for the admin routes (kept here so this module needs nothing of families.mjs) ------------------------

const audit = (c, a, action, target, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [a.id, action, target, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
function famId(v) {
  const id = typeof v === 'string' && /^\d{1,18}$/.test(v) ? Number(v) : int(v, 1, Number.MAX_SAFE_INTEGER);
  if (!id || !Number.isSafeInteger(id)) throw new HttpError(400, 'Geçersiz aile');
  return id;
}
function reasonOf(v) {
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length < 3 || t.length > 300) throw new HttpError(400, 'Gerekçe 3–300 harf olmalı');
  return t;
}
/** A member of family `id` by their 8-digit number (or id). */
async function memberRef(v, id) {
  const s = String(v).trim();
  const r = /^\d{8}$/.test(s)
    ? await db.query('SELECT u.id FROM users u JOIN family_members fm ON fm.user_id = u.id AND fm.family_id = $2 WHERE u.public_no = $1', [s, id])
    : /^[0-9a-f-]{36}$/.test(s)
      ? await db.query('SELECT user_id AS id FROM family_members WHERE user_id = $1 AND family_id = $2', [s, id])
      : { rows: [] };
  if (!r.rows[0]) throw new HttpError(404, 'Bu kişi bu ailede değil');
  return r.rows[0].id;
}
/** A task definition from the panel, checked. */
function taskOf(b) {
  const id = typeof b.id === 'string' ? b.id.trim().toLowerCase() : '';
  if (!/^[a-z0-9_-]{2,32}$/.test(id)) throw new HttpError(400, 'Görev kodu 2–32 küçük harf, rakam, - ya da _ olmalı');
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (name.length < 2 || name.length > 60) throw new HttpError(400, 'Görev adı 2–60 harf olmalı');
  const description = typeof b.description === 'string' ? b.description.trim().slice(0, 200) : '';
  if (!['daily', 'weekly', 'family', 'special'].includes(b.scope)) throw new HttpError(400, 'Tür: günlük, haftalık, ortak ya da özel dönem');
  if (!TASK_METRICS.includes(b.metric)) throw new HttpError(400, `Ölçü şunlardan biri olmalı: ${TASK_METRICS.join(', ')}`);
  if (b.scope !== 'family' && b.metric.startsWith('members')) throw new HttpError(400, 'Üye sayan ölçüler yalnız ortak görevde');
  const num = (v, min, max, label, d) => {
    if (v === undefined || v === null || v === '') return d;
    const x = int(Number(v), min, max);
    if (x === null || x === undefined) throw new HttpError(400, `${label} ${min}–${max} arasında olmalı`);
    return x;
  };
  const when = (v, label) => {
    if (v === undefined || v === null || v === '') return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw new HttpError(400, `${label} geçersiz`);
    return d.toISOString();
  };
  const t = {
    id,
    name,
    description,
    scope: b.scope,
    metric: b.metric,
    goal: num(b.goal, 1, 1_000_000, 'Hedef', null),
    each: num(b.each, 1, 100_000, 'Kişi başı hedef', 1),
    akp: num(b.akp, 0, 1_000, 'Katkı puanı ödülü', 0),
    abp: num(b.abp, 0, 100_000, 'Birlik puanı ödülü', 0),
    minMembers: num(b.minMembers, 0, 1_000, 'En az üye', 0),
    startsAt: when(b.startsAt, 'Başlangıç'),
    endsAt: when(b.endsAt, 'Bitiş'),
    active: b.active !== false,
    sort: num(b.sort, 0, 10_000, 'Sıra', 0),
  };
  if (t.goal === null) throw new HttpError(400, 'Hedef yaz');
  if (t.scope === 'special' && (!t.startsAt || !t.endsAt)) throw new HttpError(400, 'Özel dönem görevinin başlangıcı ve bitişi olmalı');
  if (t.startsAt && t.endsAt && t.endsAt <= t.startsAt) throw new HttpError(400, 'Bitiş başlangıçtan sonra olmalı');
  if (t.scope === 'family' && t.akp) throw new HttpError(400, 'Ortak görev kişiye katkı puanı vermez; birlik puanı yaz');
  if (!t.akp && !t.abp) throw new HttpError(400, 'Görevin bir ödülü olmalı (katkı ya da birlik puanı)');
  return t;
}
