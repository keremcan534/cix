// Ajans performans analizi and Yayıncı performans analizi, for the finance panel (owners, 26 Dec 2026; docs/AJANS_PERFORMANS.md).
// Read only. Agencies go by their code and people by their public ID; no answer carries a server id, a phone, an e-mail
// or an IBAN.
//
//   GET /api/admin/agency/analysis?period=week|month|range&day=&from=&to=&agencies=KOD,KOD&streamers=1
//   GET /api/admin/agency/analysis/agencies            the agencies to choose from
//   GET /api/admin/agency/streamer-analysis?no=&period=…
//
// Where each figure comes from, so that it agrees with the other pages:
// - An agency's diamonds are its commissions' base (agency_commissions): what a streamer earned while in this agency, an
//   earning of the days in another agency is that one's. Commissions reversed by the centre or moved to another agency
//   (reclaimed_at) are left out, as in Ajans seviyeleri (agency-lib.mjs weekNumbersMany).
// - Commission is Ajans merkezi › Rapor's (agency-admin.mjs COMMISSION_OF): each income's share and its week's level
//   top-up on the day of the income. A week still open has no top-up yet (`pending`: those diamonds).
// - A streamer's diamonds are their income (income_events), with or without an agency, as the app's agency page counts.
// - The weekly streamer bonus is paid by the platform and is in neither total; it is given apart, in the period its
//   week ends in.
import { HttpError, PLAN_PER_CALL, db, publicNoOf } from './core.mjs';
import { center } from './agency-admin.mjs';
import { levelViews } from './agency-levels.mjs';
import { d4 } from './agency-lib.mjs';
import { KINDS, MAX_AGENCIES, analysisPeriod, kindOf, noKinds, periodView, weeksOf } from './agency-analysis-rules.mjs';
import { crewAgencySql, isCrew, notCrew } from './crew-rule.mjs';
import { weekStartOf } from './host-bonus-rules.mjs';
import { whoIs } from './public-no.mjs';

const n = (v) => Number(v ?? 0);
const DAY_OF = (x) => `to_char(${x} AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD')`;

/** Commissions `k` that count, with `w` the settled week of an income written before its level was known. */
const LIVE_COMMISSIONS = `agency_commissions k
    LEFT JOIN agency_level_weeks w ON w.agency_id = k.agency_id AND w.week_start = k.level_week
   WHERE k.reclaimed_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM rev WHERE rev.commission_id = k.id)`;
/** The reversed commissions, read once per statement (few rows) rather than once per commission. */
const REVERSED = 'rev AS MATERIALIZED (SELECT l.commission_id FROM agency_ledger r JOIN agency_ledger l ON l.id = r.reverses WHERE r.reverses IS NOT NULL AND l.commission_id IS NOT NULL)';
const OWN = '(k.agency_amount + k.parent_amount + k.transition_amount)';
const TOPUP = '(CASE WHEN w.rate IS NULL THEN 0 ELSE k.base_diamonds * (round(w.rate * 10000) - round((k.agency_rate + k.transition_rate) * 10000)) / 10000 END)';
const SUMS = `sum(k.base_diamonds) AS diamonds, sum(${OWN} + ${TOPUP}) AS commission,
       sum(CASE WHEN k.assistant_amount = 0 OR k.agency_amount = 0 THEN 0 ELSE k.assistant_amount * (1 + ${TOPUP} / k.agency_amount) END) AS assistant,
       coalesce(sum(k.base_diamonds) FILTER (WHERE k.level_week IS NOT NULL AND w.rate IS NULL), 0) AS pending`;

/**
 * Seconds in rooms, [from, to): every stay of `who` (a SELECT of key, user_id, a, b: whose, and between when it counts), those
 * still in a room until now. Two phones in rooms at once count once (the stays are merged) and a stay over midnight is
 * split between its days. → rows { key, user_id, day, seconds }. $1 from, $2 to are the statement's first values.
 */
const stays = (who) => `who AS MATERIALIZED (${who}),
  stay AS (
    SELECT o.key, o.user_id, greatest(p.joined_at, o.a, $1::timestamptz) AS s, least(p.left_at, o.b, $2::timestamptz) AS e
      FROM who o JOIN presence_log p ON p.user_id = o.user_id AND p.left_at > $1 AND p.joined_at < $2 WHERE p.room LIKE 'oda-%'
    UNION ALL
    SELECT o.key, o.user_id, greatest(p.joined_at, o.a, $1::timestamptz), least(now(), o.b, $2::timestamptz)
      FROM who o JOIN room_presence p ON p.identity = o.user_id::text WHERE p.room LIKE 'oda-%' AND p.joined_at < $2
  ), merged AS (SELECT key, user_id, unnest(range_agg(tstzrange(s, e))) AS r FROM stay WHERE e > s GROUP BY key, user_id)
  SELECT m.key, m.user_id, to_char(d, 'YYYY-MM-DD') AS day,
         sum(extract(epoch FROM least(upper(m.r), (d + interval '1 day') AT TIME ZONE 'Europe/Istanbul') - greatest(lower(m.r), d AT TIME ZONE 'Europe/Istanbul'))) AS seconds
    FROM merged m
    CROSS JOIN LATERAL generate_series(date_trunc('day', lower(m.r) AT TIME ZONE 'Europe/Istanbul'), upper(m.r) AT TIME ZONE 'Europe/Istanbul', interval '1 day') d
   WHERE d AT TIME ZONE 'Europe/Istanbul' < upper(m.r)
   GROUP BY m.key, m.user_id, d`;

/** A week bonus (host_bonuses b) counts in the period its last day (Sunday) is in, less what was taken back. */
const BONUS_IN = (a, b) => `b.week_start + 6 >= ${a}::date AND b.week_start + 6 <= ${b}::date`;
const BONUS_LEFT = 'b.bonus - coalesce(b.reversed_amount, CASE WHEN b.reversed_at IS NULL THEN 0 ELSE b.bonus END)';

/** How long one statement of a report may run before it is given up. */
const LIMIT_MS = 20_000;
let last = Promise.resolve();
/**
 * Runs a report's reads on one connection, one report at a time: a year of every agency reads hundreds of thousands of
 * rows, and staff pressing twice must not take the app's connections. Read only and as of one moment, so that the days,
 * the streamers and the totals of one answer agree while people keep earning.
 */
function report(fn) {
  const run = last.then(async () => {
    const c = await db.connect();
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await c.query(`SET LOCAL statement_timeout = ${LIMIT_MS}`);
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      if (e?.code === '57014') throw new HttpError(503, 'Bu dönem çok fazla kayıt içeriyor; daha kısa bir aralık ya da daha az ajans seç');
      throw e;
    } finally {
      c.release();
    }
  });
  last = run.catch(() => {});
  return run;
}

/** The first day anything was earned, so a comparison with days before it says why it is empty. */
const firstDay = async (c) => (await c.query(`SELECT ${DAY_OF('min(occurred_at)')} AS day FROM income_events`)).rows[0].day;

/** The figures of agencies `ids` in [from, until) of span `p`: Map agency id → { people: Map id → …, joined, left, … }. */
async function agencyFigures(c, ids, p) {
  const span = [p.from, p.until];
  const money = await c.query(
    `${PLAN_PER_CALL} WITH ${REVERSED} SELECT k.agency_id, k.streamer_id, ${DAY_OF('k.occurred_at')} AS day, k.income_type, ${SUMS}
       FROM ${LIVE_COMMISSIONS} AND k.occurred_at >= $1 AND k.occurred_at < $2 AND k.agency_id = ANY($3::uuid[])
      GROUP BY GROUPING SETS ((k.agency_id, k.streamer_id, k.income_type), (k.agency_id, ${DAY_OF('k.occurred_at')}))`,
    [...span, ids],
  );
  const members = await c.query(
    `${PLAN_PER_CALL} SELECT m.agency_id, m.streamer_id, max(m.joined_at) AS joined_at, bool_or(m.ended_at IS NULL OR m.ended_at >= $2) AS here, max(m.ended_at) FILTER (WHERE m.ended_at < $2) AS left_at,
            count(*) FILTER (WHERE m.joined_at >= $1)::int AS joined, count(*) FILTER (WHERE m.ended_at >= $1 AND m.ended_at < $2)::int AS gone
       FROM agency_streamers m
      WHERE m.agency_id = ANY($3::uuid[]) AND m.joined_at < $2 AND (m.ended_at IS NULL OR m.ended_at > $1) AND ${notCrew('m.streamer_id')}
      GROUP BY m.agency_id, m.streamer_id`,
    [...span, ids],
  );
  const rooms = await c.query(
    `${PLAN_PER_CALL} WITH ${stays(`SELECT m.agency_id AS key, m.streamer_id AS user_id, m.joined_at AS a, coalesce(m.ended_at, 'infinity') AS b FROM agency_streamers m
        WHERE m.agency_id = ANY($3::uuid[]) AND m.joined_at < $2 AND (m.ended_at IS NULL OR m.ended_at > $1) AND ${notCrew('m.streamer_id')}`)}`,
    [...span, ids],
  );
  const fines = await c.query('SELECT agency_id, count(*)::int AS n, sum(diamonds) AS diamonds FROM agency_penalties WHERE cancelled_at IS NULL AND created_at >= $1 AND created_at < $2 AND agency_id = ANY($3::uuid[]) GROUP BY 1', [...span, ids]);
  // A violation written by a fine that was cancelled goes with it; one a fine stands for is counted with that fine.
  const violations = await c.query(
    `SELECT v.agency_id, count(*)::int AS n FROM agency_violations v WHERE v.created_at >= $1 AND v.created_at < $2 AND v.agency_id = ANY($3::uuid[])
        AND NOT EXISTS (SELECT 1 FROM agency_penalties x WHERE x.violation_id = v.id) GROUP BY 1`,
    [...span, ids],
  );
  const hostFines = await c.query('SELECT agency_id, user_id, count(*)::int AS n FROM streamer_penalties WHERE cancelled_at IS NULL AND created_at >= $1 AND created_at < $2 AND agency_id = ANY($3::uuid[]) GROUP BY 1, 2', [...span, ids]);
  const bonus = await c.query(`SELECT b.agency_id, b.user_id, sum(${BONUS_LEFT}) AS bonus FROM host_bonuses b WHERE ${BONUS_IN('$1', '$2')} AND b.agency_id = ANY($3::uuid[]) GROUP BY 1, 2`, [p.start, p.end, ids]);
  const out = new Map(ids.map((id) => [id, { people: new Map(), days: new Map(), penalties: 0, penaltyDiamonds: 0, violations: 0 }]));
  const person = (agency, id) => {
    const a = out.get(agency);
    if (!a.people.has(id)) a.people.set(id, { diamonds: 0, kinds: noKinds(), commission: 0, assistant: 0, pending: 0, seconds: 0, days: 0, here: false, joined: 0, gone: 0, joinedAt: null, leftAt: null, penalties: 0, bonus: 0 });
    return a.people.get(id);
  };
  const dayRow = (agency, day) => {
    const a = out.get(agency);
    if (!a.days.has(day)) a.days.set(day, { day, diamonds: 0, commission: 0, seconds: 0 });
    return a.days.get(day);
  };
  for (const r of money.rows) {
    if (r.streamer_id === null) {
      Object.assign(dayRow(r.agency_id, r.day), { diamonds: n(r.diamonds), commission: n(r.commission) });
      continue;
    }
    const x = person(r.agency_id, r.streamer_id);
    x.diamonds += n(r.diamonds);
    x.kinds[kindOf(r.income_type)] += n(r.diamonds);
    x.commission += n(r.commission);
    x.assistant += n(r.assistant);
    x.pending += n(r.pending);
  }
  for (const r of members.rows) Object.assign(person(r.agency_id, r.streamer_id), { here: r.here, joined: r.joined, gone: r.gone, joinedAt: r.joined_at, leftAt: r.here ? null : r.left_at });
  for (const r of rooms.rows) {
    const x = person(r.key, r.user_id);
    x.seconds += n(r.seconds);
    x.days += 1;
    dayRow(r.key, r.day).seconds += n(r.seconds);
  }
  for (const r of fines.rows) Object.assign(out.get(r.agency_id), { penalties: r.n, penaltyDiamonds: n(r.diamonds) });
  for (const r of violations.rows) out.get(r.agency_id).violations = r.n;
  for (const r of hostFines.rows) person(r.agency_id, r.user_id).penalties = r.n;
  for (const r of bonus.rows) person(r.agency_id, r.user_id).bonus = n(r.bonus);
  return out;
}

/** An agency's totals from its people (agencyFigures). Active: earned something or was in a room; earning: earned something. */
function totalsOf(a) {
  const people = [...a.people.values()];
  const sum = (f) => people.reduce((t, x) => t + f(x), 0);
  const count = (f) => people.filter(f).length;
  const diamonds = sum((x) => x.diamonds);
  const earning = count((x) => x.diamonds > 0);
  const kinds = noKinds();
  for (const x of people) for (const k of KINDS) kinds[k.key] += x.kinds[k.key];
  return {
    diamonds,
    kinds,
    commission: d4(sum((x) => x.commission)),
    assistant: d4(sum((x) => x.assistant)),
    pending: sum((x) => x.pending),
    streamers: count((x) => x.here),
    active: count((x) => x.diamonds > 0 || x.seconds > 0),
    earning,
    joined: sum((x) => x.joined),
    left: sum((x) => x.gone),
    average: earning ? Math.round(diamonds / earning) : 0,
    seconds: Math.round(sum((x) => x.seconds)),
    penalties: a.penalties,
    penaltyDiamonds: a.penaltyDiamonds,
    violations: a.violations,
    streamerPenalties: sum((x) => x.penalties),
    bonus: sum((x) => x.bonus),
  };
}

/** The weekly levels of agencies `rows` in the weeks period `p` touches: Map agency id → [{ week, name, rate, base, active, settled }]. */
async function levelsOf(c, rows, p, settings) {
  const weeks = weeksOf(p.start, p.end);
  const r = await c.query(
    'SELECT agency_id, week_start::text AS week, level_name, rate, base, active FROM agency_level_weeks WHERE agency_id = ANY($1::uuid[]) AND week_start = ANY($2::date[]) ORDER BY week_start',
    [rows.map((a) => a.id), weeks],
  );
  const out = new Map(rows.map((a) => [a.id, []]));
  for (const x of r.rows) out.get(x.agency_id).push({ week: x.week, name: x.level_name, rate: n(x.rate), base: n(x.base), active: x.active, settled: true });
  const current = weekStartOf();
  const open = rows.filter((a) => ['approved', 'suspended'].includes(a.status));
  if (weeks.includes(current) && open.length) {
    const names = new Map(settings.weekly_levels.levels.map((l) => [l.key, l.name]));
    for (const [id, v] of await levelViews(c, open, settings)) {
      const list = out.get(id);
      if (!list.some((x) => x.week === current)) list.push({ week: current, name: names.get(v.level.key) ?? v.level.key, rate: v.level.rate, base: v.base, active: v.active, settled: false });
    }
  }
  return out;
}

const names = async (c, ids) => new Map((await c.query('SELECT id, name, public_no, deleted_at FROM users WHERE id = ANY($1::uuid[])', [ids])).rows.map((u) => [u.id, { no: publicNoOf(u), name: u.deleted_at ? 'Silinmiş hesap' : u.name }]));

const askedPeriod = (q) => analysisPeriod({ period: q.get('period') ?? 'week', day: q.get('day'), from: q.get('from'), to: q.get('to') });

/** The agencies a request names by code (all that were ever opened, without any). A code nobody has is a 404 that names it. */
async function askedAgencies(q) {
  const codes = [...new Set((q.get('agencies') ?? '').split(',').map((c) => c.trim().toUpperCase()).filter(Boolean))];
  if (codes.length > MAX_AGENCIES) throw new HttpError(400, `Bir seferde en çok ${MAX_AGENCIES} ajans seçilebilir; hepsi için "Tümü"nü kullan`);
  const r = await db.query(
    `SELECT a.* FROM agencies a WHERE NOT ${crewAgencySql('a')} AND ${codes.length ? 'a.code = ANY($1::text[])' : "a.status IN ('approved', 'suspended', 'closed') AND $1::text[] IS NOT NULL"} ORDER BY a.name`,
    [codes],
  );
  const missing = codes.filter((c) => !r.rows.some((a) => a.code === c));
  if (missing.length) throw new HttpError(404, `Bu ID ile ajans yok: ${missing.join(', ').slice(0, 100)}`);
  return { rows: r.rows, all: !codes.length };
}

export const agencyAnalysisRoutes = {
  /** The agencies that can be chosen, by name: their ID (the invite code), and the owner's ID, by which staff also know them. */
  async 'GET /api/admin/agency/analysis/agencies'(req) {
    await center(db, req, 'agencies.view');
    const r = await db.query(
      `SELECT a.code, a.name, a.status, u.public_no FROM agencies a LEFT JOIN users u ON u.id = a.owner_id
        WHERE a.status IN ('approved', 'suspended', 'closed') AND NOT ${crewAgencySql('a')} ORDER BY a.status = 'closed', a.name`,
    );
    return { agencies: r.rows.map((a) => ({ code: a.code, name: a.name, status: a.status, ownerNo: publicNoOf(a) })) };
  },

  /**
   * The chosen agencies side by side in a period and the one before it. `streamers=1`: each one's streamers too (the
   * detail, the Excel file). Without `agencies` a closed agency with nothing in either period is left out.
   */
  async 'GET /api/admin/agency/analysis'(req, url) {
    const x = await center(db, req, 'agencies.view');
    const q = url.searchParams;
    const p = askedPeriod(q);
    const { rows, all } = await askedAgencies(q);
    const ids = rows.map((a) => a.id);
    const { now, before, levels, first, people } = await report(async (c) => {
      const cur = await agencyFigures(c, ids, p);
      return {
        now: cur,
        before: await agencyFigures(c, ids, p.prev),
        levels: await levelsOf(c, rows, p, x.s),
        first: await firstDay(c),
        people: q.get('streamers') === '1' ? await names(c, [...new Set([...cur.values()].flatMap((a) => [...a.people.keys()]))]) : null,
      };
    });
    const agencies = [];
    for (const a of rows) {
      const cur = now.get(a.id);
      const old = before.get(a.id);
      const totals = totalsOf(cur);
      const prev = totalsOf(old);
      if (all && a.status === 'closed' && ![totals, prev].some((t) => t.diamonds || t.streamers || t.left || t.seconds)) continue;
      agencies.push({
        code: a.code,
        name: a.name,
        status: a.status,
        now: totals,
        prev,
        levels: levels.get(a.id),
        days: [...cur.days.values()].sort((m, o) => (m.day < o.day ? -1 : 1)).map((d) => ({ day: d.day, diamonds: d.diamonds, commission: d4(d.commission), seconds: Math.round(d.seconds) })),
        ...(people
          ? {
              people: [...cur.people]
                .map(([id, s]) => ({
                  ...people.get(id),
                  diamonds: s.diamonds,
                  kinds: s.kinds,
                  commission: d4(s.commission),
                  seconds: Math.round(s.seconds),
                  days: s.days,
                  joinedAt: s.joinedAt,
                  leftAt: s.leftAt,
                  isNew: s.joined > 0,
                  penalties: s.penalties,
                  bonus: s.bonus,
                  prevDiamonds: old.people.get(id)?.diamonds ?? 0,
                }))
                .sort((m, o) => o.diamonds - m.diamonds || o.seconds - m.seconds || String(m.name).localeCompare(String(o.name), 'tr')),
            }
          : {}),
      });
    }
    agencies.sort((m, o) => o.now.diamonds - m.now.diamonds || m.name.localeCompare(o.name, 'tr'));
    return { ...periodView(p), firstDay: first, kinds: KINDS.map(({ key, label }) => ({ key, label })), all, agencies };
  },

  /** One streamer's period: who, their agencies in it, totals now and before, and each day. */
  async 'GET /api/admin/agency/streamer-analysis'(req, url) {
    await center(db, req, 'agencies.view');
    const q = url.searchParams;
    const no = (q.get('no') ?? '').trim();
    if (!no) throw new HttpError(400, "Yayıncının ID'sini yaz");
    const p = askedPeriod(q);
    const u = await whoIs(no, db, { deleted: true });
    if (!u) throw new HttpError(404, "Bu ID'de kullanıcı yok");
    if (await isCrew(db, u.id)) throw new HttpError(409, 'Bu, ekibin test hesabı; raporlara girmez');
    const { now, before, ties, first } = await report(async (c) => ({
      now: await streamerFigures(c, u.id, p),
      before: await streamerFigures(c, u.id, p.prev),
      ties: await c.query('SELECT a.code, a.name, m.joined_at, m.ended_at FROM agency_streamers m JOIN agencies a ON a.id = m.agency_id WHERE m.streamer_id = $1 ORDER BY m.joined_at DESC LIMIT 100', [u.id]),
      first: await firstDay(c),
    }));
    const { days, byAgency, ...totals } = now;
    const { days: _d, byAgency: _a, ...prev } = before;
    const memberships = ties.rows.map((t) => ({ code: t.code, name: t.name, joinedAt: t.joined_at, leftAt: t.ended_at }));
    return {
      ...periodView(p),
      firstDay: first,
      kinds: KINDS.map(({ key, label }) => ({ key, label })),
      person: { no: publicNoOf(u), name: u.deleted_at ? 'Silinmiş hesap' : u.name, deleted: !!u.deleted_at, agency: memberships.find((m) => !m.leftAt) ?? null },
      memberships: memberships.filter((m) => new Date(m.joinedAt) < p.until && (!m.leftAt || new Date(m.leftAt) > p.from)),
      everMember: memberships.length > 0,
      now: totals,
      prev,
      agencies: byAgency,
      days,
    };
  },
};

/** The figures of streamer `id` in [from, until) of span `p`. */
async function streamerFigures(c, id, p) {
  const v = [p.from, p.until, id];
  const income = await c.query(
    `${PLAN_PER_CALL} SELECT ${DAY_OF('e.occurred_at')} AS day, e.source_type, sum(e.diamonds) AS diamonds FROM income_events e
      WHERE e.occurred_at >= $1 AND e.occurred_at < $2 AND e.streamer_id = $3 GROUP BY 1, 2`,
    v,
  );
  const senders = await c.query(
    `${PLAN_PER_CALL} SELECT ${DAY_OF('g.created_at')} AS day, count(DISTINCT g.sender)::int AS n FROM gift_events g
      WHERE g.created_at >= $1 AND g.created_at < $2 AND g.recipient = $3 GROUP BY ROLLUP (1)`,
    v,
  );
  // Only those who still follow: leaving deletes the row (social.mjs).
  const follows = await c.query(`${PLAN_PER_CALL} SELECT ${DAY_OF('f.created_at')} AS day, count(*)::int AS n FROM follows f WHERE f.created_at >= $1 AND f.created_at < $2 AND f.followee = $3 AND ${notCrew('f.follower')} GROUP BY 1`, v);
  const rooms = await c.query(`${PLAN_PER_CALL} WITH ${stays("SELECT 1 AS key, $3::uuid AS user_id, '-infinity'::timestamptz AS a, 'infinity'::timestamptz AS b")}`, v);
  const fines = await c.query('SELECT count(*)::int AS n, coalesce(sum(diamonds), 0) AS diamonds FROM streamer_penalties WHERE cancelled_at IS NULL AND created_at >= $1 AND created_at < $2 AND user_id = $3', v);
  const bonus = await c.query(`SELECT coalesce(sum(${BONUS_LEFT}), 0) AS bonus FROM host_bonuses b WHERE ${BONUS_IN('$1', '$2')} AND b.user_id = $3`, [p.start, p.end, id]);
  const unpaid = await c.query('SELECT coalesce(sum(amount), 0) AS n FROM unpaid_earnings WHERE created_at >= $1 AND created_at < $2 AND user_id = $3', v);
  const agencies = await c.query(
    `${PLAN_PER_CALL} WITH ${REVERSED} SELECT a.code, a.name, ${SUMS} FROM ${LIVE_COMMISSIONS.replace('WHERE', 'JOIN agencies a ON a.id = k.agency_id WHERE')}
        AND k.occurred_at >= $1 AND k.occurred_at < $2 AND k.streamer_id = $3 GROUP BY a.id, a.code, a.name ORDER BY 3 DESC`,
    v,
  );
  const days = new Map();
  const at = (day) => {
    if (!days.has(day)) days.set(day, { day, diamonds: 0, kinds: noKinds(), seconds: 0, senders: 0, followers: 0 });
    return days.get(day);
  };
  const kinds = noKinds();
  for (const r of income.rows) {
    const k = kindOf(r.source_type);
    const d = at(r.day);
    d.diamonds += n(r.diamonds);
    d.kinds[k] += n(r.diamonds);
    kinds[k] += n(r.diamonds);
  }
  for (const r of rooms.rows) at(r.day).seconds += n(r.seconds);
  for (const r of senders.rows) if (r.day !== null) at(r.day).senders = r.n;
  for (const r of follows.rows) at(r.day).followers = r.n;
  const list = [...days.values()].sort((m, o) => (m.day < o.day ? -1 : 1)).map((d) => ({ ...d, seconds: Math.round(d.seconds) }));
  return {
    diamonds: list.reduce((t, d) => t + d.diamonds, 0),
    kinds,
    seconds: list.reduce((t, d) => t + d.seconds, 0),
    activeDays: rooms.rows.length,
    earningDays: list.filter((d) => d.diamonds > 0).length,
    // The whole period's own count: someone who gave on three days is one person.
    senders: senders.rows.find((r) => r.day === null)?.n ?? 0,
    followers: follows.rows.reduce((t, r) => t + r.n, 0),
    penalties: fines.rows[0].n,
    penaltyDiamonds: n(fines.rows[0].diamonds),
    bonus: n(bonus.rows[0].bonus),
    unpaid: n(unpaid.rows[0].n),
    days: list,
    byAgency: agencies.rows.map((a) => ({ code: a.code, name: a.name, diamonds: n(a.diamonds), commission: d4(a.commission), pending: n(a.pending) })),
  };
}
