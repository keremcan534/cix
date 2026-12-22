// Aile rekabeti (the owners' family spec §10, §16, §23; Aile Faz 4): the weekly prestige (APP, 100 points in seven
// parts) counted each minute for every family in one pass, the week closed on Monday 00:00 (Turkey) with its ranks
// kept and the first three rewarded once (experience, prestige, a badge), the ranking lists, and Aile Mücadelesi
// between two families (an invite answered by the other family, whole days, a live table from what members did, gifts
// at most 10% of a score, a winner rewarded once, a dispute staff decide). No coins move anywhere here.
//
//   GET  /api/family/rankings?board=&country=     → { on, board, boards, rows, mine }      (cached for 30 s)
//   GET  /api/family/prestige                      → { on, app, parts, rank, week, history, badges, prestige }
//   GET  /api/family/challenges                    → { on, current, incoming, outgoing, history }
//   POST /api/family/challenges { to, days }       → { challenge }     (Aile yetkileri: challenge)
//   POST /api/family/challenges/answer { id, accept } → { challenge }
//   POST /api/family/challenges/cancel { id }       → { ok }           (before it starts)
//   POST /api/family/challenges/dispute { id, text } → { challenge }   (within the dispute hours after it ends)
//   GET  /api/admin/families/challenges?status=     → { challenges }  (admin, panel)
//   POST /api/admin/families/challenges/resolve { id, outcome: keep|void, reason } → { ok }
//   POST /api/admin/families/challenges/cancel { id, reason } → { ok }
import { HttpError, auth, clientIp, db, int, limit, publicText, readJson, tx } from './core.mjs';
import { notCrew } from './crew-rule.mjs';
import { systemSay } from './family-assistant.mjs';
import { APP_PARTS, APP_PART_NAME, challengeScoreOf, prestigeOf } from './family-rules.mjs';
import { grantBySource } from './family-eco.mjs';
import { growthLevel, write } from './family-score.mjs';
import { lockFamily, memberIn } from './families.mjs';
import { familyRulesOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { panelDetail } from './panel.mjs';
import { COUNTRIES } from './profile-rules.mjs';

const TZ = 'Europe/Istanbul';
const TODAY = `(now() AT TIME ZONE '${TZ}')::date`;
const WEEK_DAY = `(date_trunc('week', now() AT TIME ZONE '${TZ}'))::date`;
/** A date column as YYYY-MM-DD. pg makes a date a Date at local midnight: its local parts are the day (toISOString
 * would move it a day back east of Greenwich). */
const dayKey = (d) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : d === null || d === undefined ? null : String(d));
const rulesNow = () => familyRulesOf(live());
/** Rivalry is on only with the new levels (the prestige reads their day counts). */
export const competeOn = () => {
  const r = rulesNow();
  return r.compete.on && r.growth.on;
};
/** Families in the rankings: none of the test accounts' (crew-rule.mjs). */
const LISTED = `f.closed_at IS NULL AND f.status = 'active' AND ${notCrew('f.leader')}`;

// --- The minute's count --------------------------------------------------------------------------------------------

/** Closes every week that ended (ranks kept, the first three rewarded once), then counts this week's prestige. */
// The live week's prestige is counted every 5 minutes, not every minute (Faz 6: it reads two weeks of every family's
// days, ~0,3 s at 10.000 families on the week's second day and more by Sunday; the lists are cached 30 s anyway); at
// once when staff recount (`force`) or a week starts; and a last time for a week this process was counting, before it
// closes, so its last minutes count.
const COUNT_EVERY_MS = 5 * 60_000;
let lastCount = { week: '', at: 0 };
export async function competeSweep({ force = false } = {}) {
  if (!competeOn()) return;
  const r = rulesNow().compete;
  const week = dayKey((await db.query(`SELECT ${WEEK_DAY} AS w`)).rows[0].w);
  const ended = (await db.query('SELECT DISTINCT app_week FROM family_stats WHERE app_week IS NOT NULL AND app_week < $1', [week])).rows.map((x) => dayKey(x.app_week));
  for (const w of ended) {
    if (lastCount.week === w) await countWeek(w, r);
    await closeWeek(w, r);
  }
  if (force || lastCount.week !== week || Date.now() - lastCount.at >= COUNT_EVERY_MS) {
    await countWeek(week, r);
    lastCount = { week, at: Date.now() };
  }
  await challengesSweep(r);
}

async function closeWeek(w, r) {
  await tx(async (c) => {
    await c.query(
      `INSERT INTO family_weeks (family_id, week, app, parts, rank, members, active)
       SELECT st.family_id, $1, st.app, st.app_parts, r.pos, st.members, st.active_week
         FROM family_stats st JOIN families f ON f.id = st.family_id
         LEFT JOIN (SELECT s2.family_id, rank() OVER (ORDER BY s2.app DESC)::int AS pos FROM family_stats s2 JOIN families f ON f.id = s2.family_id
                     WHERE s2.app_week = $1 AND s2.app > 0 AND ${LISTED}) r ON r.family_id = st.family_id
        WHERE st.app_week = $1 AND f.closed_at IS NULL
       ON CONFLICT DO NOTHING`,
      [w],
    );
    const top = (await c.query('SELECT family_id, rank FROM family_weeks WHERE week = $1 AND rank BETWEEN 1 AND 3 ORDER BY rank', [w])).rows;
    for (const t of top) {
      const prize = r.week[t.rank - 1];
      const badge = await c.query("INSERT INTO family_badges (family_id, kind, key, title) VALUES ($1, 'week_top', $2, $3) ON CONFLICT DO NOTHING RETURNING id", [t.family_id, w, `Haftanın Ailesi · ${t.rank}.`]);
      if (!badge.rowCount) continue;
      await c.query('UPDATE families SET prestige = prestige + $2 WHERE id = $1', [t.family_id, prize.prestige]);
      // Aile Faz 5: the collection's week pieces (e.g. Haftanın Ailesi for 7 days) for a place they cover.
      await grantBySource(c, Number(t.family_id), 'week', (req) => t.rank <= req, `week:${w}`);
      if (prize.axp) await write(c, { fid: Number(t.family_id), metric: 'week', source: `week:${w}`, axp: prize.axp, reason: `Haftanın ${t.rank}. ailesi (${w})` });
      await systemSay(c, Number(t.family_id), `🏆 Ailemiz geçen hafta ${t.rank}. oldu! ${prize.axp ? `${prize.axp.toLocaleString('tr-TR')} deneyim ve ` : ''}“Haftanın Ailesi” rozeti kazandık.`, 'week');
    }
    await c.query("UPDATE family_stats SET app_prev = app, app = 0, app_parts = '{}', tasks_week = 0, active_week = 0, app_week = NULL WHERE app_week = $1", [w]);
  });
}

async function countWeek(week, r) {
  const rows = (
    await db.query(
      // One pass over the last two weeks' day counts, per person and then per family (Faz 6: written as joins of
      // grouped CTEs the planner guessed 200 rows each and compared every family with every other, 10 s at 10.000).
      // A member whose points are held there (Faz 6) counts again once staff let them go.
      `WITH u AS (SELECT family_id, user_id, bool_or(n > 0 AND day >= $1::date) AS cur, bool_or(n > 0 AND day < $1::date) AS prev,
                         COALESCE(sum(n) FILTER (WHERE day >= $1::date AND metric IN ('chat', 'peers')), 0)::bigint AS social,
                         COALESCE(sum(n) FILTER (WHERE day >= $1::date AND metric = 'room_min'), 0)::bigint AS room,
                         COALESCE(sum(n) FILTER (WHERE day >= $1::date AND metric = 'gift_coins'), 0)::bigint AS gifts
                    FROM family_day_counts d WHERE day >= $1::date - 7 AND day < $1::date + 7
                     AND NOT EXISTS (SELECT 1 FROM family_suspicions s WHERE s.status = 'held' AND s.user_id = d.user_id AND s.family_id = d.family_id) GROUP BY 1, 2),
            fam AS (SELECT family_id, count(*) FILTER (WHERE cur)::int AS active, sum(social)::bigint AS social, sum(room)::bigint AS room, sum(gifts)::bigint AS gifts,
                           count(*) FILTER (WHERE prev)::int AS prev, count(*) FILTER (WHERE prev AND cur)::int AS back FROM u GROUP BY 1),
            tk AS (SELECT family_id, count(*)::int AS n FROM family_task_claims WHERE user_id IS NOT NULL AND claimed_at >= ($1::date::timestamp AT TIME ZONE '${TZ}')
                      AND claimed_at < (($1::date + 7)::timestamp AT TIME ZONE '${TZ}') GROUP BY 1)
       SELECT st.family_id, st.members, COALESCE(fam.active, 0) AS active, COALESCE(fam.social, 0) AS social, COALESCE(fam.room, 0) AS room, COALESCE(fam.gifts, 0) AS gifts,
              COALESCE(fam.prev, 0) AS prev, COALESCE(fam.back, 0) AS back, COALESCE(tk.n, 0) AS tasks
         FROM family_stats st JOIN families f ON f.id = st.family_id AND f.closed_at IS NULL
         LEFT JOIN fam ON fam.family_id = st.family_id LEFT JOIN tk ON tk.family_id = st.family_id`,
      [week],
    )
  ).rows;
  if (!rows.length) return;
  const ids = [];
  const apps = [];
  const parts = [];
  const tasks = [];
  const active = [];
  for (const x of rows) {
    const p = prestigeOf({ members: x.members, active: x.active, tasks: x.tasks, social: Number(x.social), roomMinutes: Number(x.room), giftCoins: Number(x.gifts), prevActive: x.prev, returned: x.back }, r.targets);
    ids.push(x.family_id);
    apps.push(p.app);
    parts.push(JSON.stringify(p.parts));
    tasks.push(x.tasks);
    active.push(x.active);
  }
  await db.query(
    `UPDATE family_stats st SET app = x.app, app_parts = x.parts::jsonb, tasks_week = x.tasks, active_week = x.active, app_week = $6
       FROM unnest($1::bigint[], $2::numeric[], $3::text[], $4::int[], $5::int[]) AS x(id, app, parts, tasks, active)
      WHERE st.family_id = x.id AND (st.app, st.app_parts, st.tasks_week, st.active_week, st.app_week) IS DISTINCT FROM (x.app::numeric(6, 2), x.parts::jsonb, x.tasks, x.active, $6::date)`,
    [ids, apps, parts, tasks, active, week],
  );
}

// --- Ranking lists -------------------------------------------------------------------------------------------------

export const BOARDS = Object.freeze({
  week: 'Haftanın',
  month: 'Ayın',
  rising: 'Yükselen',
  new: 'Yeni',
  active: 'En Aktif',
  tasks: 'En Başarılı Görev',
  country: 'Ülkende',
  general: 'Genel',
});
const VALUE = {
  week: 'st.app',
  month: `COALESCE((SELECT sum(w.app) FROM family_weeks w WHERE w.family_id = f.id AND w.week >= date_trunc('month', ${TODAY})::date), 0) + st.app`,
  rising: 'st.app - st.app_prev',
  new: 'st.app',
  active: 'st.active_week',
  tasks: 'st.tasks_week',
  country: 'st.app',
  general: 'f.xp',
};
// One entry per board (and per country for Ülkende): the route only passes a country from the list or a family's own,
// and entries past their 30 s go when a list is counted again, so the map stays a few dozen entries.
const cache = new Map();
async function board(name, country) {
  const key = `${name}:${country ?? ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.rows;
  for (const [k, v] of cache) if (Date.now() - v.at >= 30_000) cache.delete(k);
  const where = [LISTED];
  const args = [];
  if (name === 'new') where.push("f.created_at > now() - interval '30 days'");
  if (name === 'rising') where.push("f.created_at <= now() - interval '14 days'");
  if (name === 'country') where.push(`f.country = $${args.push(country ?? 'TR')}`);
  const rows = (
    await db.query(
      `SELECT * FROM (SELECT f.id, f.name, f.tag, f.emblem, f.color, f.xp, f.prestige, st.members, (${VALUE[name]})::float8 AS value,
                             rank() OVER (ORDER BY (${VALUE[name]}) DESC, f.id) AS pos
                        FROM families f JOIN family_stats st ON st.family_id = f.id WHERE ${where.join(' AND ')} AND st.members > 0) x
        ORDER BY pos LIMIT 500`,
      args,
    )
  ).rows.map((x) => {
    const g = growthLevel(x.xp);
    return { rank: Number(x.pos), id: String(x.id), name: x.name, tag: x.tag ?? '', emblem: x.emblem, color: x.color, level: g?.level ?? 1, levelName: g?.name ?? null, members: x.members, prestige: Number(x.prestige), value: Math.round(Number(x.value) * 100) / 100 };
  });
  cache.set(key, { at: Date.now(), rows });
  return rows;
}

/** My family's id (or null). */
async function myFamily(uid, q = db) {
  return Number((await q.query('SELECT family_id FROM family_members WHERE user_id = $1', [uid])).rows[0]?.family_id ?? 0) || null;
}

// --- Aile Mücadelesi ---------------------------------------------------------------------------------------------

const DAYS = [1, 3, 7];
const SIDE = `SELECT id, name, tag, emblem, color FROM families WHERE id = $1`;
async function sideOf(id, q = db) {
  const f = (await q.query(SIDE, [id])).rows[0];
  return f ? { id: String(f.id), name: f.name, tag: f.tag ?? '', emblem: f.emblem, color: f.color } : { id: String(id), name: '', tag: '', emblem: 'cadir', color: 'turkuaz' };
}
/** One family's score in challenge `ch` so far (or final): its members' days in the window and the tasks they took. */
async function scoreOf(ch, fid, giftPct, q = db) {
  const days = (
    await q.query(
      `SELECT user_id AS user, metric, n FROM family_day_counts WHERE family_id = $1 AND day >= $2 AND day < $3 AND day <= ${TODAY}`,
      [fid, ch.starts_on, ch.ends_on],
    )
  ).rows;
  const tasks = Number(
    (
      await q.query(
        `SELECT count(*) AS n FROM family_task_claims WHERE family_id = $1 AND user_id IS NOT NULL AND claimed_at >= ($2::date::timestamp AT TIME ZONE '${TZ}') AND claimed_at < ($3::date::timestamp AT TIME ZONE '${TZ}')`,
        [fid, ch.starts_on, ch.ends_on],
      )
    ).rows[0].n,
  );
  return challengeScoreOf(days, tasks, giftPct);
}
async function challengeView(ch, mine, q = db) {
  const r = rulesNow().compete.challenge;
  const today = dayKey((await q.query(`SELECT ${TODAY} AS d`)).rows[0].d);
  const started = ch.starts_on && dayKey(ch.starts_on) <= today;
  const live = ch.status === 'accepted' && started;
  const [a, b] = live ? [await scoreOf(ch, Number(ch.from_family), r.giftPct, q), await scoreOf(ch, Number(ch.to_family), r.giftPct, q)] : [null, null];
  const res = ch.result ?? null;
  const disputeUntil = ch.finished_at ? new Date(new Date(ch.finished_at).getTime() + r.disputeHours * 3_600_000).toISOString() : null;
  return {
    id: String(ch.id),
    status: live ? 'live' : ch.status === 'accepted' ? 'scheduled' : ch.status,
    days: ch.days,
    startsOn: dayKey(ch.starts_on),
    endsOn: dayKey(ch.ends_on),
    from: { ...(await sideOf(ch.from_family, q)), score: live ? a.total : (ch.from_score ?? null), parts: live ? a.parts : (res?.from ?? null) },
    to: { ...(await sideOf(ch.to_family, q)), score: live ? b.total : (ch.to_score ?? null), parts: live ? b.parts : (res?.to ?? null) },
    mine: mine ? (String(ch.from_family) === String(mine) ? 'from' : String(ch.to_family) === String(mine) ? 'to' : null) : null,
    winner: ch.winner ? String(ch.winner) : null,
    createdAt: ch.created_at,
    disputeUntil: ch.status === 'done' ? disputeUntil : null,
    dispute: ch.dispute_at ? { at: ch.dispute_at, text: ch.dispute_text } : null,
  };
}

/** Ends the challenges whose last day passed (scores, a winner, rewards once), and old invites nobody answered. */
async function challengesSweep(r) {
  await db.query("UPDATE family_challenges SET status = 'cancelled' WHERE status = 'pending' AND created_at < now() - interval '48 hours'");
  const due = (await db.query(`SELECT * FROM family_challenges WHERE status = 'accepted' AND ends_on <= ${TODAY}`)).rows;
  for (const ch of due)
    await tx(async (c) => {
      const row = (await c.query("SELECT * FROM family_challenges WHERE id = $1 AND status = 'accepted' FOR UPDATE", [ch.id])).rows[0];
      if (!row) return;
      const a = await scoreOf(row, Number(row.from_family), r.challenge.giftPct, c);
      const b = await scoreOf(row, Number(row.to_family), r.challenge.giftPct, c);
      const winner = a.total === b.total ? null : a.total > b.total ? row.from_family : row.to_family;
      await c.query("UPDATE family_challenges SET status = 'done', from_score = $2, to_score = $3, result = $4, winner = $5, finished_at = now() WHERE id = $1", [row.id, a.total, b.total, JSON.stringify({ from: a.parts, to: b.parts }), winner]);
      for (const fid of [row.from_family, row.to_family]) {
        const won = winner && String(winner) === String(fid);
        const axp = won ? r.challenge.winAxp : r.challenge.playAxp;
        if (axp) await write(c, { fid: Number(fid), metric: 'challenge', source: `challenge:${row.id}`, axp, reason: won ? 'Aile Mücadelesi galibi' : 'Aile Mücadelesine katılım' });
        if (won) {
          await c.query('UPDATE families SET prestige = prestige + $2 WHERE id = $1', [fid, r.challenge.winPrestige]);
          await c.query("INSERT INTO family_badges (family_id, kind, key, title) VALUES ($1, 'challenge_win', $2, 'Mücadele galibi') ON CONFLICT DO NOTHING", [fid, String(row.id)]);
          await grantBySource(c, Number(fid), 'challenge', () => true, `challenge:${row.id}`);
        }
        const other = await sideOf(String(fid) === String(row.from_family) ? row.to_family : row.from_family, c);
        const mineScore = String(fid) === String(row.from_family) ? a.total : b.total;
        const theirs = String(fid) === String(row.from_family) ? b.total : a.total;
        await systemSay(c, Number(fid), winner ? (won ? `⚔️ ${other.name} ailesine karşı Aile Mücadelesini ${mineScore}–${theirs} kazandık!` : `⚔️ ${other.name} ailesine karşı Aile Mücadelesi ${mineScore}–${theirs} bitti. Bir dahakine!`) : `⚔️ ${other.name} ailesiyle Aile Mücadelesi ${mineScore}–${theirs} berabere bitti.`, 'challenge');
      }
    });
}

export const familyCompeteRoutes = {
  async 'GET /api/family/rankings'(req, url) {
    const me = await auth(req);
    const on = competeOn();
    const name = Object.hasOwn(BOARDS, url.searchParams.get('board') ?? '') ? url.searchParams.get('board') : 'week';
    const fid = await myFamily(me.id);
    // A country from the profile list (any case); anything else is my family's own (or TR), as with none: a made-up
    // value would be a cached list of its own and a ranking query each.
    const asked = (url.searchParams.get('country') ?? '').toUpperCase();
    const country = name === 'country' ? (COUNTRIES.includes(asked) ? asked : ((fid ? (await db.query('SELECT country FROM families WHERE id = $1', [fid])).rows[0]?.country : null) ?? 'TR')) : null;
    if (!on) return { on, board: name, boards: BOARDS, rows: [], mine: null };
    limit(`family-rankings:${me.id}`, 60, 'Çok hızlı');
    const rows = await board(name, country);
    const mine = fid ? (rows.find((x) => x.id === String(fid)) ?? null) : null;
    return { on, board: name, boards: BOARDS, country, rows: rows.slice(0, 50), mine };
  },

  async 'GET /api/family/prestige'(req) {
    const me = await auth(req);
    const fid = await myFamily(me.id);
    if (!fid) throw new HttpError(403, 'Bir ailede değilsin');
    const on = competeOn();
    const st = (await db.query('SELECT st.app, st.app_parts, st.app_prev, f.prestige FROM family_stats st JOIN families f ON f.id = st.family_id WHERE st.family_id = $1', [fid])).rows[0];
    const app = Number(st?.app ?? 0);
    const rank = on ? 1 + Number((await db.query(`SELECT count(*) AS n FROM family_stats st JOIN families f ON f.id = st.family_id WHERE ${LISTED} AND st.app > $1`, [app])).rows[0].n) : null;
    const history = (await db.query('SELECT week, app, rank FROM family_weeks WHERE family_id = $1 ORDER BY week DESC LIMIT 8', [fid])).rows.map((x) => ({ week: dayKey(x.week), app: Number(x.app), rank: x.rank }));
    const badges = (await db.query('SELECT kind, key, title, created_at FROM family_badges WHERE family_id = $1 AND (until IS NULL OR until > now()) ORDER BY id DESC LIMIT 20', [fid])).rows.map((x) => ({ kind: x.kind, title: x.title, at: x.created_at }));
    const parts = st?.app_parts ?? {};
    return {
      on,
      app,
      last: Number(st?.app_prev ?? 0),
      parts: Object.entries(APP_PARTS).map(([id, max]) => ({ id, name: APP_PART_NAME[id], max, value: Number(parts[id] ?? 0) })),
      rank,
      week: dayKey((await db.query(`SELECT ${WEEK_DAY} AS w`)).rows[0].w),
      history,
      badges,
      prestige: Number(st?.prestige ?? 0),
    };
  },

  async 'GET /api/family/challenges'(req) {
    const me = await auth(req);
    const fid = await myFamily(me.id);
    if (!fid) throw new HttpError(403, 'Bir ailede değilsin');
    const rows = (await db.query('SELECT * FROM family_challenges WHERE from_family = $1 OR to_family = $1 ORDER BY id DESC LIMIT 30', [fid])).rows;
    const views = [];
    for (const x of rows) views.push(await challengeView(x, fid));
    return {
      on: competeOn(),
      current: views.find((x) => x.status === 'live' || x.status === 'scheduled') ?? null,
      incoming: views.filter((x) => x.status === 'pending' && x.mine === 'to'),
      outgoing: views.filter((x) => x.status === 'pending' && x.mine === 'from'),
      history: views.filter((x) => ['done', 'disputed', 'void', 'declined', 'cancelled'].includes(x.status)).slice(0, 20),
    };
  },

  /** Invites another family (by its Aile ID) to a challenge of 1, 3 or 7 days. */
  async 'POST /api/family/challenges'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (!competeOn()) throw new HttpError(409, 'Aile Mücadelesi şu an kapalı');
    limit(`family-challenge:${me.id}`, 10, 'Çok hızlı');
    const fid = await myFamily(me.id);
    if (!fid) throw new HttpError(403, 'Bir ailede değilsin');
    const to = int(Number(b.to), 1, Number.MAX_SAFE_INTEGER);
    if (!to) throw new HttpError(400, 'Davet edilecek ailenin ID’sini yaz');
    if (to === fid) throw new HttpError(400, 'Kendi ailene mücadele açamazsın');
    const days = int(Number(b.days), 1, 14);
    if (!DAYS.includes(days)) throw new HttpError(400, 'Mücadele 1, 3 ya da 7 gün sürer');
    const id = await tx(async (c) => {
      // Both families locked in id order (every route that locks two families does so), then the checks.
      const [lo, hi] = fid < to ? [fid, to] : [to, fid];
      const a = await lockFamily(c, lo);
      const z = await lockFamily(c, hi);
      const mine = lo === fid ? a : z;
      const theirs = lo === fid ? z : a;
      await memberIn(c, me.id, fid, 'challenge');
      if (mine.status !== 'active') throw new HttpError(409, 'Ailen şu an mücadele açamaz');
      if (theirs.status !== 'active' || theirs.disband_at) throw new HttpError(409, 'Bu aile şu an mücadeleye katılamaz');
      const open = (await c.query("SELECT 1 FROM family_challenges WHERE status IN ('pending', 'accepted') AND (from_family = ANY($1::bigint[]) OR to_family = ANY($1::bigint[]))", [[fid, to]])).rowCount;
      if (open) throw new HttpError(409, 'Ailelerden birinin bekleyen ya da süren bir mücadelesi var');
      const r = await c.query('INSERT INTO family_challenges (from_family, to_family, days, created_by) VALUES ($1, $2, $3, $4) RETURNING id', [fid, to, days, me.id]);
      await systemSay(c, to, `⚔️ ${mine.name} ailesi bizi ${days} günlük Aile Mücadelesine davet etti. Reis ya da yardımcı Sıralama › Mücadele’den cevap verebilir.`, 'challenge');
      await systemSay(c, fid, `⚔️ ${theirs.name} ailesini ${days} günlük Aile Mücadelesine davet ettik.`, 'challenge');
      return r.rows[0].id;
    });
    return { challenge: await challengeView((await db.query('SELECT * FROM family_challenges WHERE id = $1', [id])).rows[0], fid) };
  },

  async 'POST /api/family/challenges/answer'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const fid = await myFamily(me.id);
    if (!fid) throw new HttpError(403, 'Bir ailede değilsin');
    const id = int(Number(b.id), 1, Number.MAX_SAFE_INTEGER);
    await tx(async (c) => {
      const ch = (await c.query('SELECT * FROM family_challenges WHERE id = $1', [id])).rows[0];
      if (!ch || String(ch.to_family) !== String(fid)) throw new HttpError(404, 'Bu mücadele daveti yok');
      const [lo, hi] = [Number(ch.from_family), Number(ch.to_family)].sort((x, y) => x - y);
      await lockFamily(c, lo);
      await lockFamily(c, hi);
      const row = (await c.query('SELECT * FROM family_challenges WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (row.status !== 'pending') throw new HttpError(409, 'Bu davet artık beklemiyor');
      await memberIn(c, me.id, fid, 'challenge');
      const other = await sideOf(row.from_family, c);
      if (b.accept === true) {
        if (!competeOn()) throw new HttpError(409, 'Aile Mücadelesi şu an kapalı');
        await c.query(`UPDATE family_challenges SET status = 'accepted', answered_by = $2, answered_at = now(), starts_on = ${TODAY} + 1, ends_on = ${TODAY} + 1 + days WHERE id = $1`, [id, me.id]);
        await systemSay(c, Number(row.from_family), `⚔️ ${(await sideOf(fid, c)).name} ailesi mücadeleyi kabul etti. Yarın 00:00’da başlıyor, ${row.days} gün sürecek.`, 'challenge');
        await systemSay(c, fid, `⚔️ ${other.name} ailesiyle mücadeleyi kabul ettik. Yarın 00:00’da başlıyor, ${row.days} gün sürecek.`, 'challenge');
      } else {
        await c.query("UPDATE family_challenges SET status = 'declined', answered_by = $2, answered_at = now() WHERE id = $1", [id, me.id]);
        await systemSay(c, Number(row.from_family), `${(await sideOf(fid, c)).name} ailesi mücadele davetini kabul etmedi.`, 'challenge');
      }
    });
    return { challenge: await challengeView((await db.query('SELECT * FROM family_challenges WHERE id = $1', [id])).rows[0], fid) };
  },

  /** Takes back an invite, or a challenge accepted that hasn't started (either family's challenge right). */
  async 'POST /api/family/challenges/cancel'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const fid = await myFamily(me.id);
    if (!fid) throw new HttpError(403, 'Bir ailede değilsin');
    const id = int(Number(b.id), 1, Number.MAX_SAFE_INTEGER);
    await tx(async (c) => {
      const ch = (await c.query('SELECT * FROM family_challenges WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!ch || (String(ch.from_family) !== String(fid) && String(ch.to_family) !== String(fid))) throw new HttpError(404, 'Bu mücadele yok');
      await memberIn(c, me.id, fid, 'challenge');
      const today = dayKey((await c.query(`SELECT ${TODAY} AS d`)).rows[0].d);
      if (!(ch.status === 'pending' || (ch.status === 'accepted' && dayKey(ch.starts_on) > today))) throw new HttpError(409, 'Başlamış mücadele ailelerce iptal edilemez; yönetime yaz');
      await c.query("UPDATE family_challenges SET status = 'cancelled', cancelled_by = $2 WHERE id = $1", [id, me.id]);
      for (const f of [ch.from_family, ch.to_family]) await systemSay(c, Number(f), '⚔️ Aile Mücadelesi iptal edildi.', 'challenge');
    });
    return { ok: true };
  },

  /** A finished challenge's result disputed by either family, within the dispute hours; staff decide. */
  async 'POST /api/family/challenges/dispute'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const fid = await myFamily(me.id);
    if (!fid) throw new HttpError(403, 'Bir ailede değilsin');
    const id = int(Number(b.id), 1, Number.MAX_SAFE_INTEGER);
    const text = await publicText(b.text, 10, 500, 'İtiraz', me, 'family.challenge', 'text');
    const hours = rulesNow().compete.challenge.disputeHours;
    await tx(async (c) => {
      const ch = (await c.query('SELECT * FROM family_challenges WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!ch || (String(ch.from_family) !== String(fid) && String(ch.to_family) !== String(fid))) throw new HttpError(404, 'Bu mücadele yok');
      await memberIn(c, me.id, fid, 'challenge');
      if (ch.status !== 'done') throw new HttpError(409, ch.status === 'disputed' ? 'Bu mücadeleye itiraz edildi; yönetim inceliyor' : 'Yalnız biten mücadeleye itiraz edilir');
      if (Date.now() - new Date(ch.finished_at).getTime() > hours * 3_600_000) throw new HttpError(409, `İtiraz süresi (${hours} saat) doldu`);
      await c.query("UPDATE family_challenges SET status = 'disputed', dispute_by = $2, dispute_text = $3, dispute_at = now() WHERE id = $1", [id, me.id, text]);
    });
    return { challenge: await challengeView((await db.query('SELECT * FROM family_challenges WHERE id = $1', [id])).rows[0], fid) };
  },

  async 'GET /api/admin/families/challenges'(req, url) {
    await admin(req);
    const status = url.searchParams.get('status');
    const rows = (
      await db.query(
        `SELECT ch.*, d.name AS dispute_name, d.public_no AS dispute_no FROM family_challenges ch LEFT JOIN users d ON d.id = ch.dispute_by
          WHERE ($1::text IS NULL OR ch.status = $1) ORDER BY (ch.status = 'disputed') DESC, ch.id DESC LIMIT 100`,
        [status && /^[a-z]{4,10}$/.test(status) ? status : null],
      )
    ).rows;
    const out = [];
    for (const x of rows) {
      const v = await challengeView(x, null);
      out.push({ ...v, rawStatus: x.status, disputeBy: x.dispute_name ? { name: x.dispute_name, no: x.dispute_no === null ? null : String(x.dispute_no) } : null, resolveReason: x.resolve_reason ?? null });
    }
    return { challenges: out };
  },

  /** A dispute decided: keep the result, or void it (its rewards taken back). */
  async 'POST /api/admin/families/challenges/resolve'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(Number(b.id), 1, Number.MAX_SAFE_INTEGER);
    if (!['keep', 'void'].includes(b.outcome)) throw new HttpError(400, 'Karar: sonucu koru ya da geçersiz say');
    const reason = reasonOf(b.reason);
    await tx(async (c) => {
      const ch = (await c.query('SELECT * FROM family_challenges WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!ch) throw new HttpError(404, 'Bu mücadele yok');
      if (!['disputed', 'done'].includes(ch.status)) throw new HttpError(409, 'Yalnız biten ya da itiraz edilen mücadeleye karar verilir');
      const pieces = b.outcome === 'void' ? await voidRewards(c, ch, a.id, reason) : [];
      await c.query(`UPDATE family_challenges SET status = $2, resolved_by = $3, resolved_at = now(), resolve_reason = $4 WHERE id = $1`, [id, b.outcome === 'void' ? 'void' : 'done', a.id, reason]);
      for (const f of [ch.from_family, ch.to_family]) await systemSay(c, Number(f), b.outcome === 'void' ? `⚔️ Yönetim Aile Mücadelesini geçersiz saydı: ${reason}` : ch.status === 'disputed' ? '⚔️ Yönetim itirazı inceledi; mücadelenin sonucu geçerli.' : '⚔️ Yönetim Aile Mücadelesinin sonucunu onayladı.', 'challenge');
      await audit(c, a, 'family.challenge_resolve', null, { challenge: String(id), outcome: b.outcome, reason, before: { status: ch.status }, ...(pieces.length ? { pieces } : {}) }, req);
    });
    return { ok: true };
  },

  /** Staff stop a challenge (before it ends, without rewards). */
  async 'POST /api/admin/families/challenges/cancel'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(Number(b.id), 1, Number.MAX_SAFE_INTEGER);
    const reason = reasonOf(b.reason);
    await tx(async (c) => {
      const ch = (await c.query('SELECT * FROM family_challenges WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!ch) throw new HttpError(404, 'Bu mücadele yok');
      if (!['pending', 'accepted'].includes(ch.status)) throw new HttpError(409, ['cancelled', 'declined'].includes(ch.status) ? 'Bu mücadele zaten iptal edildi' : 'Bu mücadele zaten bitti; sonucuna karar verilebilir');
      await c.query("UPDATE family_challenges SET status = 'cancelled', cancelled_by = $2, resolve_reason = $3 WHERE id = $1", [id, a.id, reason]);
      for (const f of [ch.from_family, ch.to_family]) await systemSay(c, Number(f), `⚔️ Yönetim Aile Mücadelesini durdurdu: ${reason}`, 'challenge');
      await audit(c, a, 'family.challenge_cancel', null, { challenge: String(id), reason, before: { status: ch.status } }, req);
    });
    return { ok: true };
  },
};

/**
 * Takes back what a challenge gave (experience, prestige, the winner's badge and collection pieces). Returns the
 * pieces taken back, for the audit.
 */
async function voidRewards(c, ch, actor, reason) {
  const r = rulesNow().compete.challenge;
  const ev = (await c.query("SELECT * FROM family_score_events WHERE user_id IS NULL AND source = $1 AND reversed_at IS NULL AND family_id = ANY($2::bigint[]) FOR UPDATE", [`challenge:${ch.id}`, [ch.from_family, ch.to_family]])).rows;
  for (const e of ev) {
    await c.query('UPDATE family_score_events SET reversed_at = now(), reversed_by = $2, reverse_reason = $3 WHERE id = $1', [e.id, actor, reason]);
    await c.query('UPDATE families SET xp = GREATEST(0, xp - $2) WHERE id = $1', [e.family_id, e.axp]);
  }
  if (!ch.winner) return [];
  await c.query('UPDATE families SET prestige = GREATEST(0, prestige - $2) WHERE id = $1', [ch.winner, r.winPrestige]);
  await c.query("UPDATE family_badges SET until = now() WHERE family_id = $1 AND kind = 'challenge_win' AND key = $2", [ch.winner, String(ch.id)]);
  // The pieces this win gave (Mücadele Galibi is for good) go back and come off if worn. A piece is given once, so its
  // row names the first win: with another win of the family's still standing, it stays as that one's.
  const key = `challenge:${ch.id}`;
  const other = (await c.query("SELECT key FROM family_badges WHERE family_id = $1 AND kind = 'challenge_win' AND key <> $2 AND until IS NULL ORDER BY id LIMIT 1", [ch.winner, String(ch.id)])).rows[0];
  if (other) {
    await c.query('UPDATE family_owned SET source_key = $3 WHERE family_id = $1 AND source_key = $2 AND revoked_at IS NULL', [ch.winner, key, `challenge:${other.key}`]);
    return [];
  }
  const gone = (await c.query('UPDATE family_owned SET revoked_at = now(), revoked_by = $3 WHERE family_id = $1 AND source_key = $2 AND revoked_at IS NULL RETURNING item', [ch.winner, key, actor])).rows.map((x) => x.item);
  if (gone.length) await c.query("UPDATE families SET equipped = (SELECT COALESCE(jsonb_object_agg(k, v), '{}') FROM jsonb_each_text(equipped) e(k, v) WHERE v <> ALL($2::text[])) WHERE id = $1", [ch.winner, gone]);
  return gone;
}

const audit = (c, a, action, target, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [a.id, action, target, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
function reasonOf(v) {
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length < 3 || t.length > 300) throw new HttpError(400, 'Gerekçe 3–300 harf olmalı');
  return t;
}
