// Çift Sıralaması (the owners' relationship spec §12–§15, §32; docs/ILISKI_SISTEMI_PLAN.md, Faz 3; migration 153).
//
// Five boards, all from the server's own records:
//   week   this week's İlişki Sıralama Puanı (İSP, 100 at most): mutual active days, time together in a voice room,
//          mutual chat days, shared tasks, relationship events and gifts (log scale: 30.000 coins a week is the top 15,
//          more brings nothing). Monday 00:00 (Europe/Istanbul) to Monday.
//   month  the same with the month's targets (active and chat days: the month's days; the rest scaled by days / 7).
//   all    lasting İDP (bonds.xp).
//   rising İDP earned in the last 7 days (relationship_days.xp: what the sources gave, never a staff correction).
//   long   the oldest relationships (since).
// Only active relationships whose two partners both allow "Sıralamada görün" (the stricter one, spec §27), and neither
// banned nor deleted. Ties: the higher non-economic score, more mutual active days, more tasks, then the older id.
//
// The boards are worked out together every REL_RANK_MS (60 s) and kept in memory; a request reads the last one. The
// first one of a day keeps each couple's place (relationship_rank_marks): a row's change is since today began. The
// same tick closes a finished week or month once (relationship_rank_closings, in one transaction with its results and
// awards), however often it runs: Haftanın Zirve Çifti and the others (relationship_awards), a notice to both. Awards
// are cosmetic only: no coins, diamonds or anything that can be cashed out (spec §15).
import { LIVE_SANCTION, db, env, tx } from './core.mjs';
import { notCrew } from './crew-rule.mjs';
import { live } from './live-settings.mjs';
import { relRulesOf, sharedPrefs } from './relationship-rules.mjs';
import { systemNotice } from './system-notices.mjs';
import { anniversaryTick, systemCard } from './relationship-life.mjs';

export const RANK_BOARDS = ['week', 'month', 'all', 'rising', 'long'];
const PAGE = 50;
const KEEP = 500;

/** Awards by board and place (spec §15; owners' decision 11: the month's first three too). */
export const RANK_AWARDS = {
  week: [
    { rank: 1, kind: 'gold', title: 'Haftanın Zirve Çifti' },
    { rank: 2, kind: 'silver', title: 'Gümüş İlişki' },
    { rank: 3, kind: 'bronze', title: 'Bronz İlişki' },
    ...[4, 5, 6, 7, 8, 9, 10].map((rank) => ({ rank, kind: 'tag', title: 'Haftanın Seçkin Çiftleri' })),
  ],
  month: [
    { rank: 1, kind: 'gold', title: 'Ayın Zirve Çifti' },
    { rank: 2, kind: 'silver', title: 'Ayın Gümüş Çifti' },
    { rank: 3, kind: 'bronze', title: 'Ayın Bronz Çifti' },
  ],
};

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * The İSP of one couple's period (spec §12): each part's share of its target times its weight; the gift part on a log
 * scale. `days`: the period's length (7 for a week); the month scales the week's targets by days / 7.
 */
export function rankScore(t, rules, days = 7) {
  const k = days / 7;
  const part = (v, target, w) => (target > 0 ? Math.min(v / target, 1) * w : 0);
  const giftTop = rules.relRankGiftCoins * k;
  const parts = {
    days: part(t.activeDays, days, rules.relRankWDays),
    room: part(t.roomMin, rules.relRankRoomMin * k, rules.relRankWRoom),
    chat: part(t.chatDays, days, rules.relRankWChat),
    task: part(t.tasks, rules.relRankTasks * k, rules.relRankWTask),
    event: part(t.events, rules.relRankEvents * k, rules.relRankWEvent),
    gift: giftTop > 0 ? Math.min(Math.log(1 + Math.max(0, t.giftCoins) / 1000) / Math.log(1 + giftTop / 1000), 1) * rules.relRankWGift : 0,
  };
  const score = Object.values(parts).reduce((a, b) => a + b, 0);
  return { score, free: score - parts.gift, parts };
}

/** Today, this week's Monday and this month's first day in Istanbul, as dates (YYYY-MM-DD). */
async function periodsNow(q = db) {
  const r = await q.query(`SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date::text AS today,
                                  date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul')::date::text AS week,
                                  date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul')::date::text AS month`);
  return r.rows[0];
}
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const nextMonth = (d) => {
  const t = new Date(`${d}T00:00:00Z`);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
};
const prevMonth = (d) => {
  const t = new Date(`${d}T00:00:00Z`);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Every active relationship with its two people and what may be shown (not yet ranked). */
async function couples(q = db) {
  const r = await q.query(
    `SELECT x.id, x.a, x.b, x.xp, x.heart_level, x.accepted_at,
            ua.name AS a_name, ua.avatar_url AS a_avatar, ua.public_no AS a_no,
            ub.name AS b_name, ub.avatar_url AS b_avatar, ub.public_no AS b_no,
            row_to_json(pa) AS a_prefs, row_to_json(pb) AS b_prefs,
            EXISTS (SELECT 1 FROM user_sanctions s WHERE s.user_id IN (x.a, x.b) AND s.sanction_type = 'account_ban' AND ${LIVE_SANCTION}) AS banned
       FROM relationship_members m
       JOIN bonds x ON x.id = m.bond_id AND x.a = m.user_id AND x.status = 'active' AND x.kind = 'cift' AND ${notCrew('x.a')}
       JOIN users ua ON ua.id = x.a AND ua.deleted_at IS NULL
       JOIN users ub ON ub.id = x.b AND ub.deleted_at IS NULL
       LEFT JOIN relationship_prefs pa ON pa.user_id = x.a LEFT JOIN relationship_prefs pb ON pb.user_id = x.b`,
  );
  return r.rows.map((x) => {
    const shared = sharedPrefs(x.a_prefs, x.b_prefs);
    return {
      id: Number(x.id),
      a: { id: x.a, name: x.a_name, avatarUrl: x.a_avatar ?? null, no: x.a_no },
      b: { id: x.b, name: x.b_name, avatarUrl: x.b_avatar ?? null, no: x.b_no },
      xp: Number(x.xp),
      level: x.heart_level,
      since: x.accepted_at,
      showLevel: shared.showLevel,
      visible: shared.showRanking && !x.banned,
    };
  });
}

/** The period's sums per couple from its days. */
async function periodSums(from, to, rules, q = db) {
  const r = await q.query(
    `SELECT bond_id,
            count(*) FILTER (WHERE act_a AND act_b)::int AS active_days,
            coalesce(sum(room_sec), 0)::bigint AS room_sec,
            count(*) FILTER (WHERE msg_a >= $3 AND msg_b >= $3)::int AS chat_days,
            coalesce(sum(tasks), 0)::int AS tasks,
            coalesce(sum(events), 0)::int AS events,
            coalesce(sum(gift_coins), 0)::bigint AS gift_coins,
            coalesce(sum(xp), 0)::bigint AS xp
       FROM relationship_days WHERE day >= $1::date AND day < $2::date GROUP BY bond_id`,
    [from, to, rules.relChatMin],
  );
  return new Map(
    r.rows.map((d) => [
      Number(d.bond_id),
      { activeDays: d.active_days, roomMin: Math.floor(Number(d.room_sec) / 60), chatDays: d.chat_days, tasks: d.tasks, events: d.events, giftCoins: Number(d.gift_coins), xp: Number(d.xp) },
    ]),
  );
}

/**
 * One board, every couple scored (visible or not: one's own place shows even when hidden) and the visible ones ranked.
 * `from`/`to`: the period (week, month); the others ignore it. `all` and `at`: the couples the tick read for all five
 * boards, and when. A board's `at` is when its inputs were read: a change made before it is on the board.
 */
export async function computeBoard(board, { from = null, to = null, now = null, all: read = null, at = null, q = db } = {}) {
  const rules = relRulesOf(live());
  const since = at ?? new Date().toISOString();
  const p = now ?? (await periodsNow(q));
  const all = read ?? (await couples(q));
  let span = null;
  let scored;
  let everyone;
  if (board === 'week' || board === 'month') {
    const start = from ?? (board === 'week' ? p.week : p.month);
    const end = to ?? (board === 'week' ? addDays(start, 7) : nextMonth(start));
    span = { start, end };
    const sums = await periodSums(start, end, rules, q);
    const days = daysBetween(start, end);
    everyone = all.map((c) => {
      const t = sums.get(c.id) ?? { activeDays: 0, roomMin: 0, chatDays: 0, tasks: 0, events: 0, giftCoins: 0 };
      const s = rankScore(t, rules, days);
      return { ...c, score: round1(s.score), raw: s.score, free: s.free, parts: Object.fromEntries(Object.entries(s.parts).map(([k, v]) => [k, round1(v)])), totals: t, key: [s.free, t.activeDays, t.tasks] };
    });
    scored = everyone.filter((c) => c.raw > 0);
    scored.sort((x, y) => y.raw - x.raw || y.key[0] - x.key[0] || y.key[1] - x.key[1] || y.key[2] - x.key[2] || x.id - y.id);
  } else if (board === 'rising') {
    const start = addDays(p.today, -6);
    span = { start, end: addDays(p.today, 1) };
    const sums = await periodSums(start, span.end, rules, q);
    everyone = all.map((c) => ({ ...c, score: sums.get(c.id)?.xp ?? 0 }));
    scored = everyone.filter((c) => c.score > 0);
    scored.sort((x, y) => y.score - x.score || y.xp - x.xp || x.id - y.id);
  } else if (board === 'all') {
    everyone = all.map((c) => ({ ...c, score: c.xp }));
    scored = everyone.filter((c) => c.score > 0);
    scored.sort((x, y) => y.score - x.score || x.id - y.id);
  } else {
    everyone = all.map((c) => ({ ...c, score: c.since ? Math.max(1, Math.ceil((Date.now() - Date.parse(c.since)) / 86_400_000)) : 0 }));
    scored = everyone.filter((c) => c.since);
    scored.sort((x, y) => Date.parse(x.since) - Date.parse(y.since) || x.id - y.id);
  }
  let rank = 0;
  for (const c of everyone) c.rank = null;
  for (const c of scored) if (c.visible) c.rank = ++rank;
  // Every couple keeps its own entry (its place shows to the two of them even when hidden or not ranked yet).
  return { board, span, today: p.today, rows: scored.filter((c) => c.visible).slice(0, KEEP), mine: new Map(everyone.map((c) => [c.id, c])), at: since };
}

// --- The boards in memory, the day's marks ---------------------------------------------------------------------
const boards = new Map();
const marks = new Map(); // board → { day, ranks: Map(bondId → rank) }
const every = () => {
  const n = Number(env.REL_RANK_MS);
  return Number.isFinite(n) && n >= 100 ? n : 60_000;
};

/** The day's first board keeps each couple's place: a row's change is since then. */
async function markOf(b) {
  const m = marks.get(b.board);
  if (m?.day === b.today) return m.ranks;
  if (b.rows.length) {
    const top = b.rows.slice(0, KEEP);
    await db.query(
      `INSERT INTO relationship_rank_marks (board, day, bond_id, rank)
       SELECT $1, $2::date, x.id, x.rank FROM unnest($3::bigint[], $4::int[]) AS x(id, rank)
       ON CONFLICT DO NOTHING`,
      [b.board, b.today, top.map((c) => c.id), top.map((c) => c.rank)],
    );
  }
  const r = await db.query('SELECT bond_id, rank FROM relationship_rank_marks WHERE board = $1 AND day = $2::date', [b.board, b.today]);
  const ranks = new Map(r.rows.map((x) => [Number(x.bond_id), x.rank]));
  marks.set(b.board, { day: b.today, ranks });
  await db.query("DELETE FROM relationship_rank_marks WHERE day < $1::date - 14", [b.today]);
  return ranks;
}

const working = new Map(); // board → its refresh under way
/** Works a board out again, one at a time: whoever asks while it runs (the tick, a request) joins it. */
function refresh(name, shared = {}) {
  let run = working.get(name);
  if (!run) {
    run = (async () => {
      const b = await computeBoard(name, shared);
      b.marks = await markOf(b);
      boards.set(name, b);
      return b;
    })().finally(() => working.delete(name));
    working.set(name, run);
  }
  return run;
}

/**
 * The board as it was last worked out. The tick works each one out again every REL_RANK_MS (its `at` is when the tick
 * began reading), so a request works it out itself only when the tick has fallen a whole tick behind; while that runs,
 * other requests get the last one at once instead of each working it out again.
 */
export async function board(name) {
  const b = boards.get(name);
  if (b && Date.now() - Date.parse(b.at) < 2 * every()) return b;
  if (b && working.has(name)) return b;
  return refresh(name);
}
export const forgetBoards = () => {
  boards.clear();
  marks.clear();
};

// --- Closing a week or a month -----------------------------------------------------------------------------------
/**
 * Closes a finished period once: its final board (the couples active and visible now), the first 100 kept, the awards
 * given and told. Runs again harmlessly: the closing row is written first, in the same transaction.
 */
export async function closePeriod(kind, start, { by = null } = {}) {
  const end = kind === 'week' ? addDays(start, 7) : nextMonth(start);
  const rules = relRulesOf(live());
  const told = [];
  const done = await tx(async (c) => {
    const claim = await c.query(
      `INSERT INTO relationship_rank_closings (board, period_start, closed_by) VALUES ($1, $2::date, $3) ON CONFLICT DO NOTHING RETURNING period_start`,
      [kind, start, by],
    );
    if (!claim.rowCount) return null;
    const p = await periodsNow(c);
    const b = await computeBoard(kind, { from: start, to: end, now: p, q: c });
    const top = b.rows.slice(0, 100);
    for (const r of top) {
      await c.query(
        `INSERT INTO relationship_rank_results (board, period_start, rank, bond_id, score, parts) VALUES ($1, $2::date, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
        [kind, start, r.rank, r.id, r.score, JSON.stringify(r.parts ?? {})],
      );
    }
    let awards = 0;
    if (rules.relRankRewards) {
      const daysOn = kind === 'week' ? rules.relRankAwardDaysWeek : rules.relRankAwardDaysMonth;
      for (const a of RANK_AWARDS[kind]) {
        const r = top.find((x) => x.rank === a.rank);
        if (!r || daysOn <= 0) continue;
        const ins = await c.query(
          `INSERT INTO relationship_awards (bond_id, board, period_start, rank, kind, title, ends_at)
           VALUES ($1, $2, $3::date, $4, $5, $6, now() + make_interval(days => $7)) ON CONFLICT DO NOTHING RETURNING id`,
          [r.id, kind, start, a.rank, a.kind, a.title, daysOn],
        );
        if (ins.rowCount) {
          awards++;
          await systemCard(r.id, 'award', { board: kind, rank: a.rank, title: a.title, period: start }, `award:${kind}:${start}`, c);
          told.push({ r, a, days: daysOn });
        }
      }
    }
    await c.query('UPDATE relationship_rank_closings SET couples = $3, awards = $4 WHERE board = $1 AND period_start = $2::date', [kind, start, b.rows.length, awards]);
    return { board: kind, start, end, couples: b.rows.length, awards };
  });
  for (const { r, a, days } of told) {
    const when = kind === 'week' ? 'Bu hafta' : 'Bu ay';
    for (const [target, partner] of [[r.a.id, r.b], [r.b.id, r.a]]) {
      await systemNotice({
        target,
        category: 'bond',
        ref: `rel-rank:${kind}:${start}:${r.id}`,
        push: true,
        title: `🏆 ${a.title}`,
        body: `${when} Çift Sıralaması'nda ${partner.name} ile ${a.rank}. oldunuz. "${a.title}" ${days} gün profilinizde görünecek.`,
        data: { relationship: true, event: 'rank_award', board: kind, rank: a.rank, partner: { id: partner.id, name: partner.name } },
        link: '/iliski/siralama',
      });
    }
  }
  return done;
}

/** The tick: closes the last week and month if they aren't, then works the boards out again. */
const closedHere = new Set();
export async function rankTick() {
  const p = await periodsNow();
  // Each finished period is tried until it is closed (here or by staff), then never again in this process.
  for (const [kind, start] of [['week', addDays(p.week, -7)], ['month', prevMonth(p.month)]]) {
    if (closedHere.has(`${kind}:${start}`)) continue;
    await closePeriod(kind, start);
    closedHere.add(`${kind}:${start}`);
  }
  // One read of the couples for the five boards: it joins every active relationship with both people and their choices.
  const at = new Date().toISOString();
  const all = await couples();
  for (const name of RANK_BOARDS) await refresh(name, { now: p, all, at });
  // Yıldönümleri (relationship-life.mjs) in the same minute.
  await anniversaryTick();
}

/** The couple's award on show now (the month's before the week's, the higher place first), or null. */
export async function awardOf(bondId, q = db) {
  const r = await q.query(
    `SELECT board, rank, kind, title, period_start::text AS period, ends_at FROM relationship_awards
      WHERE bond_id = $1 AND ends_at > now() ORDER BY (board = 'month') DESC, rank, ends_at DESC LIMIT 1`,
    [bondId],
  );
  const a = r.rows[0];
  return a ? { board: a.board, rank: a.rank, kind: a.kind, title: a.title, period: a.period, endsAt: a.ends_at } : null;
}

let timer = null;
export function startRelationshipRanks() {
  if (timer) return;
  timer = setInterval(() => void rankTick().catch((e) => console.error('relationship ranks', e.message)), every());
  setTimeout(() => void rankTick().catch((e) => console.error('relationship ranks', e.message)), 3000);
}
export function stopRelationshipRanks() {
  if (timer) clearInterval(timer);
  timer = null;
}

export { PAGE as RANK_PAGE };
