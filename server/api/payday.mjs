// Haftalık ödeme kontrolü, for the finance panel (owners, 28 Dec 2026; docs/HAFTALIK_ODEME_KONTROLU.md): once a week
// closes, did what everyone earned reach their account? Read only: it writes nothing and moves no balance.
//
//   GET /api/admin/agency/payday?week=YYYY-MM-DD (a Monday; default the week that closed last)&fresh=1
//
// Nothing written is compared with itself:
// - A streamer's bonus is worked out again from the diamond ledger (host-bonus.mjs earnedOf, eligibleAt, the run's own
//   tiers) and looked for in the bonus records and in the account's ledger, each apart.
// - An agency's commission is worked out again from the incomes (income_events) and the memberships of their moment, its
//   level from those diamonds, the assistant's part from the assignment and share then, the referral share from the
//   parent then; each is compared with the row in agency_ledger. Fines, fees and manual corrections have nothing to be
//   worked out from: they count as written.
// - What reached an account is the ledger's own rows, with the balance each left.
// An agency's money of the week is its rows of the week's period (agency_ledger.period): they can be asked for from the
// moment the period closes (agency_periods). People go by their public ID and agencies by their code; no server id leaves.
import { HttpError, PLAN_PER_CALL, canSignIn, db, publicNoOf } from './core.mjs';
import { center } from './agency-admin.mjs';
import { DEFAULTS, d4, diamondsPerUsd, e4, periodOf, settingsAt } from './agency-lib.mjs';
import { isNewAgency, levelFor } from './agency-level-rules.mjs';
import { crewAgencySql, crewSql, notCrew } from './crew-rule.mjs';
import { blockedSql } from './earning-rule.mjs';
import { bonusSetting, earnedOf, eligibleAt, weekText } from './host-bonus.mjs';
import { HOST_BONUS_MIN, addDays, payingTiers, tierOf, weekBounds, weekStartOf } from './host-bonus-rules.mjs';
import { CHECKS, askedWeek, statusOf } from './payday-rules.mjs';
import { agencyOwnerSql } from './streamer-rule.mjs';

const n = (v) => Number(v ?? 0);
const fmt = (v) => Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 4 });
/** 1/10,000 diamonds as diamonds. */
const u4 = (v) => d4(v / 1e4);
const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
/** How many of a check's findings go in the answer (its count is of all). */
const SHOWN = 200;

/** The reversed commissions with when, and the week's incomes with their commissions: the start of every commission query. $1 from, $2 to. */
const WEEK = `rev AS MATERIALIZED (SELECT l.commission_id, min(r.created_at) AS at FROM agency_ledger r JOIN agency_ledger l ON l.id = r.reverses
         WHERE r.reverses IS NOT NULL AND l.commission_id IS NOT NULL GROUP BY 1),
  ev AS MATERIALIZED (SELECT id, streamer_id, source_type, diamonds, occurred_at, calc_status FROM income_events WHERE occurred_at >= $1 AND occurred_at < $2),
  com AS MATERIALIZED (
    SELECT k.id, ev.id AS event, k.agency_id, ev.streamer_id, ev.diamonds AS base, ev.occurred_at, round((k.agency_rate + k.transition_rate) * 10000) AS rate,
           k.level_week, k.period, k.reclaimed_at, k.calculated_at, rev.at AS reversed_at
      FROM ev JOIN agency_commissions k ON k.income_event_id = ev.id LEFT JOIN rev ON rev.commission_id = k.id)`;

/** Each agency's commissions of the week as they should be and as they were written, in 1/10,000 diamonds, by the assistant who has a part. */
async function commissions(c, from, to) {
  return (
    await c.query(
      `${PLAN_PER_CALL} WITH ${WEEK},
       got AS (SELECT l.commission_id, sum(l.amount) FILTER (WHERE l.kind IN ('direct', 'transition')) * 10000 AS direct, coalesce(sum(l.amount) FILTER (WHERE l.kind = 'assistant'), 0) * 10000 AS owner
                 FROM agency_ledger l WHERE l.commission_id IN (SELECT id FROM com) GROUP BY 1),
       x AS (
         SELECT com.*, com.base * com.rate AS due, got.direct, got.commission_id IS NULL AS unbooked, coalesce(got.owner, 0) AS owner,
                al.user_id AS got_user, coalesce(al.amount, 0) * 10000 AS got_share,
                CASE WHEN com.reclaimed_at IS NULL THEN a.user_id ELSE al.user_id END AS due_user,
                CASE WHEN com.reclaimed_at IS NULL THEN coalesce(trunc(com.base * com.rate * a.pct / 100), 0) ELSE coalesce(al.amount, 0) * 10000 END AS due_share
           FROM com LEFT JOIN got ON got.commission_id = com.id
           LEFT JOIN agency_assistant_ledger al ON al.commission_id = com.id AND al.reverses IS NULL
           -- Who brought her then, while an assistant of that agency then, at the share then (agency-lib.mjs assistantAt).
           LEFT JOIN LATERAL (
             SELECT t.user_id, coalesce((SELECT s.streamer_pct FROM agency_assistant_shares s WHERE s.assistant_id = t.id AND s.effective_from <= com.occurred_at ORDER BY s.effective_from DESC, s.id DESC LIMIT 1), 0) AS pct
               FROM (SELECT m.invited_by FROM agency_streamers m WHERE m.streamer_id = com.streamer_id AND m.joined_at <= com.occurred_at AND (m.ended_at IS NULL OR m.ended_at > com.occurred_at) ORDER BY m.joined_at DESC LIMIT 1) link
               JOIN agency_assistants t ON t.agency_id = com.agency_id AND t.user_id = link.invited_by
              WHERE t.accepted_at IS NOT NULL AND t.assigned_at <= com.occurred_at AND (t.ended_at IS NULL OR t.ended_at > com.occurred_at)
                AND (t.outside
                  OR EXISTS (SELECT 1 FROM agency_streamers m WHERE m.streamer_id = t.user_id AND m.agency_id = t.agency_id AND m.joined_at <= com.occurred_at AND (m.ended_at IS NULL OR m.ended_at > com.occurred_at))
                  OR EXISTS (SELECT 1 FROM staff_assignments s WHERE s.user_id = t.user_id AND s.agency_id = t.agency_id AND s.granted_at <= com.occurred_at AND (s.revoked_at IS NULL OR s.revoked_at > com.occurred_at)))
              ORDER BY t.assigned_at DESC LIMIT 1) a ON true)
       SELECT agency_id, due_user, got_user, period, count(*)::int AS n, sum(base) AS base, sum(due) AS due, coalesce(sum(direct), 0) AS direct,
              count(*) FILTER (WHERE unbooked AND due <> 0)::int AS unbooked, coalesce(sum(due) FILTER (WHERE unbooked), 0) AS unbooked_due,
              count(*) FILTER (WHERE NOT unbooked AND coalesce(direct, 0) <> due)::int AS wrong, coalesce(sum(direct - due) FILTER (WHERE NOT unbooked), 0) AS wrong_by,
              sum(due_share) AS due_share, sum(got_share) AS got_share, sum(owner) AS owner,
              count(*) FILTER (WHERE due_share <> got_share OR (due_share <> 0 AND due_user IS DISTINCT FROM got_user))::int AS share_wrong,
              count(*) FILTER (WHERE owner <> -got_share)::int AS side_wrong
         FROM x GROUP BY 1, 2, 3, 4`,
      [from, to],
    )
  ).rows;
}

/** The week's incomes whose streamer was in an agency then, but that have no live commission; and those with two. */
async function strayIncomes(c, from, to, s) {
  const types = Object.keys(DEFAULTS.income_types).filter((t) => s.income_types[t] ?? DEFAULTS.income_types[t]);
  const none = await c.query(
    `${PLAN_PER_CALL} WITH ${WEEK}
     SELECT m.agency_id, u.name, u.public_no, u.deleted_at, count(*)::int AS n, sum(ev.diamonds) AS diamonds, bool_or(ev.calc_status = 'pending') AS pending
       FROM ev JOIN users u ON u.id = ev.streamer_id
       JOIN LATERAL (SELECT l.agency_id FROM agency_streamers l WHERE l.streamer_id = ev.streamer_id AND l.joined_at <= ev.occurred_at AND (l.ended_at IS NULL OR l.ended_at > ev.occurred_at) ORDER BY l.joined_at DESC LIMIT 1) m ON true
      WHERE NOT EXISTS (SELECT 1 FROM com WHERE com.event = ev.id AND com.reclaimed_at IS NULL)
        AND ev.source_type = ANY($3::text[]) AND ${notCrew('u.id')} AND NOT ($4 AND u.gender IS NOT DISTINCT FROM 'Erkek')
      GROUP BY m.agency_id, u.id ORDER BY sum(ev.diamonds) DESC`,
    [from, to, types, !!s.streamer_policy.women_only],
  );
  const twice = await c.query(
    `${PLAN_PER_CALL} WITH ${WEEK}
     SELECT (array_agg(com.agency_id ORDER BY com.id DESC))[1] AS agency_id, u.name, u.public_no, u.deleted_at, count(*)::int AS n, min(com.base * com.rate) AS amount
       FROM com JOIN users u ON u.id = com.streamer_id WHERE com.reclaimed_at IS NULL GROUP BY com.event, u.id HAVING count(*) > 1`,
    [from, to],
  );
  const all = (await c.query(`${PLAN_PER_CALL} SELECT count(*)::int AS n, count(*) FILTER (WHERE calc_status = 'no_agency')::int AS outside FROM income_events WHERE occurred_at >= $1 AND occurred_at < $2`, [from, to])).rows[0];
  return { none: none.rows, twice: twice.rows, all };
}

/**
 * Every agency with commissions in the week: the level its diamonds give, worked out again, and what that level adds to
 * the incomes written at the base rate, against the rows that were written. Map agency id → { … } in 1/10,000 diamonds.
 */
async function levels(c, week, from, to, s, agencies) {
  const lv = s.weekly_levels;
  // As the settlement saw them (`then`: calculated before it, not yet reversed) and as they stand (`now`).
  const nums = await c.query(
    `${PLAN_PER_CALL} WITH ${WEEK},
     p AS (SELECT com.agency_id, com.streamer_id, sum(com.base) FILTER (WHERE com.reclaimed_at IS NULL AND com.reversed_at IS NULL) AS now,
                  sum(com.base) FILTER (WHERE com.calculated_at <= coalesce(w.settled_at, now()) AND (com.reclaimed_at IS NULL OR com.reclaimed_at > w.settled_at) AND (com.reversed_at IS NULL OR com.reversed_at > w.settled_at)) AS was
             FROM com LEFT JOIN agency_level_weeks w ON w.agency_id = com.agency_id AND w.week_start = $3 GROUP BY 1, 2)
     SELECT agency_id, coalesce(sum(now), 0) AS now, count(*) FILTER (WHERE now >= $4)::int AS now_active, coalesce(sum(was), 0) AS was, count(*) FILTER (WHERE was >= $4)::int AS was_active FROM p GROUP BY 1`,
    [from, to, week, lv.active_usd * diamondsPerUsd()],
  );
  const groups = await c.query(
    `${PLAN_PER_CALL} WITH ${WEEK}
     SELECT com.agency_id, com.period, al.user_id, al.pct, sum(com.base) AS base, sum(com.base * com.rate) AS paid
       FROM com LEFT JOIN agency_assistant_ledger al ON al.commission_id = com.id AND al.reverses IS NULL
      WHERE com.level_week = $3 AND com.reversed_at IS NULL GROUP BY 1, 2, al.assistant_id, 3, 4`,
    [from, to, week],
  );
  // What the week's commission came to when it was settled, for the referral share (agency-levels.mjs payReferral).
  const whole = await c.query(
    `${PLAN_PER_CALL} WITH ${WEEK} SELECT com.agency_id, sum(com.base * com.rate) AS paid FROM com JOIN agency_level_weeks w ON w.agency_id = com.agency_id AND w.week_start = $3
      WHERE com.reversed_at IS NULL AND (com.level_week IS NOT NULL OR com.calculated_at < w.settled_at) GROUP BY 1`,
    [from, to, week],
  );
  const settled = new Map((await c.query('SELECT agency_id, level_name, rate, base, active, reason, settled_at FROM agency_level_weeks WHERE week_start = $1', [week])).rows.map((x) => [x.agency_id, x]));
  const written = await c.query(
    `${PLAN_PER_CALL} SELECT l.agency_id, al.user_id, coalesce(sum(l.amount) FILTER (WHERE l.kind IN ('level', 'reversal')), 0) AS level, coalesce(sum(l.amount) FILTER (WHERE l.kind = 'assistant'), 0) AS owner,
            coalesce(sum(al.amount), 0) AS share, bool_or(starts_with(l.ref, 'levelfix:')) AS fixed
       FROM agency_ledger l LEFT JOIN agency_assistant_ledger al ON al.agency_ledger_id = l.id
      WHERE l.agency_id = ANY($1::uuid[]) AND l.commission_id IS NULL AND (starts_with(l.ref, $2) OR starts_with(l.ref, $3)) GROUP BY 1, 2`,
    [[...agencies.keys()], `level:${week}:`, `levelfix:${week}:`],
  );
  const out = new Map();
  for (const x of nums.rows) {
    const a = agencies.get(x.agency_id);
    if (!a) continue;
    const w = settled.get(x.agency_id) ?? null;
    const isNew = isNewAgency(a.approved_at ?? a.created_at, new Date(+to - 1), lv);
    const was = levelFor({ base: n(x.was), active: x.was_active, isNew }, lv);
    const now = levelFor({ base: n(x.now), active: x.now_active, isNew }, lv);
    // A commission reversed since may have lowered the level (correctSettledWeek): the row then has the lower one.
    const found = w && e4(w.rate) !== e4(was.level.rate) && e4(w.rate) === e4(now.level.rate) ? now : w ? was : now;
    out.set(x.agency_id, { base: n(x.now), active: x.now_active, name: found.level.name, rate: e4(found.level.rate), reason: found.reason, settled: w, due: 0, got: 0, shares: new Map(), fixed: false, whole: 0 });
  }
  const share = (l, user) => {
    if (!l.shares.has(user)) l.shares.set(user, { due: 0, got: 0 });
    return l.shares.get(user);
  };
  for (const g of groups.rows) {
    const l = out.get(g.agency_id);
    if (!l) continue;
    const amount = n(g.base) * l.rate - n(g.paid);
    l.due += amount;
    if (g.user_id) share(l, g.user_id).due += Math.trunc((amount * n(g.pct)) / 100);
  }
  for (const r of written.rows) {
    const l = out.get(r.agency_id);
    if (!l) continue;
    l.got += e4(r.level);
    l.fixed ||= r.fixed;
    if (r.user_id) share(l, r.user_id).got += e4(r.share);
  }
  for (const r of whole.rows) if (out.has(r.agency_id)) out.get(r.agency_id).whole = n(r.paid);
  return out;
}

/** The referral shares the week owes (agency-levels.mjs payReferral, worked out again) and those written: [{ child, parent, due, got, rows }]. */
async function referrals(c, week, to, s, lvs) {
  const p = s.referral_policy;
  const links = await c.query(
    `SELECT DISTINCT ON (l.agency_id) l.agency_id, l.parent_id, l.valid_from, a.status FROM agency_parents l LEFT JOIN agencies a ON a.id = l.parent_id
      WHERE l.valid_from <= $1 AND (l.valid_to IS NULL OR l.valid_to > $1) ORDER BY l.agency_id, l.valid_from DESC, l.id DESC`,
    [new Date(+to - 1)],
  );
  const rows = await c.query("SELECT agency_id, split_part(ref, ':', 3) AS child, kind, amount FROM agency_ledger WHERE kind IN ('difference', 'reversal') AND starts_with(ref, $1)", [`referral:${week}:`]);
  const out = new Map();
  const at = (child, parent) => {
    const key = `${child}:${parent}`;
    if (!out.has(key)) out.set(key, { child, parent, due: 0, got: 0, rows: 0, fixed: false });
    return out.get(key);
  };
  for (const l of links.rows) {
    const lv = lvs.get(l.agency_id);
    if (!l.parent_id || l.status === 'closed' || !lv?.settled || !(p?.pct > 0)) continue;
    const nth = Math.round((Date.parse(`${week}T00:00:00Z`) - Date.parse(`${weekStartOf(l.valid_from)}T00:00:00Z`)) / (7 * 86400e3));
    if (nth < p.free_weeks || nth >= p.free_weeks + p.weeks) continue;
    const due = Math.round(((lv.whole + lv.due) * e4(p.pct)) / 1e4);
    if (due > 0) at(l.agency_id, l.parent_id).due = due;
  }
  for (const r of rows.rows) {
    const x = at(r.child, r.agency_id);
    x.got += e4(r.amount);
    if (r.kind === 'difference') x.rows += 1;
    else x.fixed = true;
  }
  return [...out.values()];
}

/**
 * Each agency's money around instant `at` (the period's closing, or now): rows of agency_ledger summed, in diamonds.
 * `later`: asked for between `at` and `until`, the next period's closing, so that one week's balance less it is the next's start.
 */
async function agencyMoney(c, period, at, until) {
  const IN = 'l.period = $1';
  return new Map(
    (
      await c.query(
        `${PLAN_PER_CALL} SELECT l.agency_id, count(*) FILTER (WHERE ${IN})::int AS n, coalesce(sum(l.amount) FILTER (WHERE ${IN}), 0) AS paid,
                coalesce(sum(l.amount) FILTER (WHERE ${IN} AND l.kind IN ('direct', 'transition')), 0) AS commission,
                coalesce(sum(l.amount) FILTER (WHERE ${IN} AND l.kind = 'level'), 0) AS level_up,
                coalesce(sum(l.amount) FILTER (WHERE ${IN} AND l.kind = 'assistant'), 0) AS assistant,
                coalesce(sum(l.amount) FILTER (WHERE ${IN} AND l.kind = 'difference'), 0) AS referral,
                coalesce(sum(l.amount) FILTER (WHERE ${IN} AND l.kind NOT IN ('direct', 'transition', 'level', 'assistant', 'difference')), 0) AS other,
                coalesce(sum(l.amount) FILTER (WHERE NOT ${IN} AND l.created_at < $2 AND (l.penalty_id IS NOT NULL OR ap.closed_at < $2) AND (l.payout_id IS NULL OR p.requested_at >= $2)), 0) AS before,
                coalesce(sum(l.amount) FILTER (WHERE ${IN} AND p.requested_at < $2), 0) AS early,
                coalesce(sum(l.amount) FILTER (WHERE p.requested_at >= $2 AND p.requested_at < $3), 0) AS later,
                coalesce(sum(l.amount) FILTER (WHERE l.payout_id IS NULL AND (ap.period IS NOT NULL OR l.penalty_id IS NOT NULL)), 0) AS now
           FROM agency_ledger l LEFT JOIN agency_payouts p ON p.id = l.payout_id LEFT JOIN agency_periods ap ON ap.period = l.period
          GROUP BY l.agency_id`,
        [period, at, until],
      )
    ).rows.map((x) => [x.agency_id, x]),
  );
}

/** Why someone who reached a tier has no bonus coming, in the owners' words. */
const noBonusReason = (u, on) =>
  !on
    ? 'Bonus o hafta kapalıydı'
    : u.owner
      ? 'Ajans sahibi'
      : !u.can
        ? 'Hesap kapalı'
        : u.blocked
          ? 'Yüz doğrulaması yok'
          : u.waiting
            ? 'Ajans sözleşmesi onaylı değildi'
            : u.gender === 'Erkek'
              ? 'Erkek hesap'
              : u.gender !== 'Kadın'
                ? 'Cinsiyeti kadın değil'
                : 'Ajansı yoktu, seçme süresindeydi';

/** The report of week `week`, read as of one moment. */
async function build(c, week) {
  const { from, to } = weekBounds(week);
  const nowMs = Date.now();
  const end = new Date(Math.min(+to, nowMs));
  const { values: s } = await settingsAt(c, end);
  const period = periodOf(new Date(+from), 'week');
  const closing = (await c.query('SELECT closed_at FROM agency_periods WHERE period = $1', [period])).rows[0]?.closed_at ?? null;
  const until = (closing && (await c.query('SELECT min(n.closed_at) AS at FROM agency_periods n JOIN agency_periods p ON n.closed_at > p.closed_at WHERE p.period = $1', [period])).rows[0].at) ?? new Date(nowMs + 86400e3);
  const run = (await c.query('SELECT is_on, done_at, tiers FROM host_bonus_runs WHERE week_start = $1', [week])).rows[0] ?? null;
  const levelsDone = (await c.query('SELECT done_at FROM agency_level_runs WHERE week_start = $1', [week])).rows[0]?.done_at ?? null;
  const agencies = new Map((await c.query(`SELECT a.id, a.code, a.name, a.status, a.approved_at, a.created_at, u.name AS owner, u.public_no, u.deleted_at FROM agencies a LEFT JOIN users u ON u.id = a.owner_id WHERE NOT ${crewAgencySql('a')}`)).rows.map((a) => [a.id, a]));
  const found = Object.fromEntries(CHECKS.map((k) => [k.key, []]));
  const tag = (id) => (agencies.has(id) ? { code: agencies.get(id).code, name: agencies.get(id).name } : null);
  const nameOf = (u) => (u.deleted_at ? 'Silinmiş hesap' : u.name);
  const who = (u) => ({ no: publicNoOf(u), name: nameOf(u) });

  // --- Yayıncılar: the week's bonus ---
  const setting = bonusSetting();
  const runTiers = Array.isArray(run?.tiers) ? payingTiers(run.tiers) : [];
  const tiers = runTiers.length ? runTiers : setting.tiers;
  const on = run ? run.is_on : setting.on;
  const bonusReady = !!run?.done_at;
  // As the run saw it: a store refund that came later lowers the week, not what was right to pay.
  const reached = await earnedOf(c, null, from, to, Math.max(HOST_BONUS_MIN, tiers[0].from), run?.done_at ?? null);
  const records = (await c.query('SELECT user_id, kind, agency_id, earned, bonus, ref, reversed_at, reversed_amount, refund_taken, reverse_reason FROM host_bonuses WHERE week_start = $1', [week])).rows;
  // The account's own rows: by the people known, and by anyone paid within two weeks of the week's end.
  const known = [...new Set([...reached.keys(), ...records.map((b) => b.user_id)])];
  const moves = (
    await c.query(
      `${PLAN_PER_CALL} SELECT l.id, l.user_id, l.amount, l.balance, l.ref, l.detail->>'week' AS week, l.created_at FROM ledger l
        WHERE l.channel = 'yayinci_bonus' AND l.currency = 'diamond' AND l.created_at >= $1 AND (l.user_id = ANY($2::uuid[]) OR l.created_at < $3) AND left(l.detail->>'week', 10) = $4 ORDER BY l.id`,
      [from, known, new Date(+to + 14 * 86400e3), week],
    )
  ).rows;
  const ids = [...new Set([...known, ...moves.map((m) => m.user_id)])];
  const lost = ids.filter((id) => !reached.has(id));
  for (const [id, v] of await earnedOf(c, lost, from, to, 1, run?.done_at ?? null)) reached.set(id, v);
  const fits = await eligibleAt(c, ids, end);
  const people = new Map(
    (
      await c.query(
        `SELECT u.id, u.name, u.public_no, u.deleted_at, u.gender, u.diamonds, ${canSignIn('u')} AS can, ${agencyOwnerSql('u.id')} AS owner, ${crewSql('u.id')} AS crew, ${blockedSql('u', +end - 1)} AS blocked,
                EXISTS (SELECT 1 FROM agency_streamers m WHERE m.streamer_id = u.id AND m.contract <> 'approved' AND m.joined_at < $2 AND (m.ended_at IS NULL OR m.ended_at >= $2)) AS waiting
           FROM users u WHERE u.id = ANY($1::uuid[])`,
        [ids, end],
      )
    ).rows.map((u) => [u.id, u]),
  );
  const streamers = [];
  for (const id of ids) {
    const u = people.get(id);
    if (!u || u.crew) continue;
    const rec = records.find((b) => b.user_id === id) ?? null;
    const mine = moves.filter((m) => m.user_id === id);
    const inn = mine.filter((m) => n(m.amount) > 0);
    const back = -sum(mine.filter((m) => n(m.amount) < 0), (m) => n(m.amount));
    const paid = sum(inn, (m) => n(m.amount));
    const earned = reached.get(id) ?? 0;
    const tier = tierOf(earned, tiers);
    const fit = fits.get(id) ?? null;
    const notes = [];
    let due = fit && on ? (tier?.bonus ?? 0) : 0;
    // Paid when the week closed, and no longer one the rule pays (she left, became an owner, …): it was right then.
    if (!fit && rec && on && tier) {
      due = tier.bonus;
      notes.push(`Hafta kapandığında hakkı vardı; bugünkü durumu: ${noBonusReason(u, on)}.`);
    }
    if (rec?.reversed_at) notes.push(`Yönetim bonusu geri aldı: ${fmt(rec.reversed_amount)} elmas. Gerekçe: ${rec.reverse_reason}`);
    if (n(rec?.refund_taken) > 0) notes.push(`Hediye iadesi yüzünden ${fmt(rec.refund_taken)} elmas geri alındı.`);
    const kind = fit?.kind ?? rec?.kind ?? null;
    const status = statusOf({ due, paid, rows: inn.length, ready: bonusReady });
    const first = inn[0] ?? null;
    const lastIn = inn.at(-1) ?? null;
    const row = {
      ...who(u),
      agency: tag(fit?.agencyId ?? rec?.agency_id),
      kind,
      earned,
      tier: tier?.from ?? null,
      due,
      paid,
      takenBack: back,
      before: first ? n(first.balance) - n(first.amount) : n(u.diamonds),
      after: lastIn ? n(lastIn.balance) : n(u.diamonds),
      balance: n(u.diamonds),
      paidAt: first?.created_at ?? null,
      status,
      reason: due === 0 && paid === 0 ? noBonusReason(u, on) : null,
      notes,
    };
    streamers.push(row);
    if (status === 'missing') found.bonus.push({ who: who(u), expected: due, actual: paid, text: `${row.name}: ${fmt(earned)} elmas kazandı, ${fmt(due)} bonus ${paid ? `yerine ${fmt(paid)} geçmiş` : 'hesabına geçmemiş'}.` });
    if (status === 'double') found.double.push({ who: who(u), expected: due, actual: paid, text: `${row.name}: aynı haftanın bonusu ${inn.length === 2 ? 'iki' : inn.length} kez geçmiş (${inn.map((m) => fmt(m.amount)).join(' + ')}).` });
    if (status === 'differs') found.amount.push({ who: who(u), expected: due, actual: paid, text: `${row.name}: bonusu ${fmt(due)} olmalıydı, ${fmt(paid)} geçmiş.` });
    if (rec && inn.length !== 1 && !inn.some((m) => m.ref === rec.ref)) found.books.push({ who: who(u), expected: n(rec.bonus), actual: paid, text: `${row.name}: ${fmt(rec.bonus)} elmaslık bonus kaydı var, hesabında hareketi yok.` });
    else if (rec && !inn.some((m) => m.ref === rec.ref && n(m.amount) === n(rec.bonus))) found.books.push({ who: who(u), expected: n(rec.bonus), actual: paid, text: `${row.name}: bonus kaydı ${fmt(rec.bonus)}, hesaba geçen ${fmt(paid)} elmas.` });
    if (!rec && inn.length) found.books.push({ who: who(u), expected: 0, actual: paid, text: `${row.name}: hesabına ${fmt(paid)} bonus geçmiş, bonus kaydı yok.` });
    if (first && !String(first.ref).startsWith(`hbonus:${week}:`)) found.week.push({ who: who(u), expected: null, actual: paid, text: `${row.name}: ${fmt(paid)} elmaslık bonus başka bir haftanın adıyla yazılmış.` });
  }
  streamers.sort((a, b) => (b.due > 0) - (a.due > 0) || b.earned - a.earned);

  // --- Ajanslar and Asistanlar: the week worked out again ---
  const ready = !!closing && !!levelsDone;
  const coms = await commissions(c, from, to);
  const stray = await strayIncomes(c, from, to, s);
  const lvs = await levels(c, week, from, to, s, agencies);
  const refs = await referrals(c, week, to, s, lvs);
  const money = await agencyMoney(c, period, closing ?? new Date(nowMs + 1000), until);
  // What is owed over what was written, by agency and by assistant (+ missing, − too much), in 1/10,000 diamonds.
  const gap = new Map();
  const shareGap = new Map();
  const add = (m, id, v) => m.set(id, (m.get(id) ?? 0) + v);
  const agencyItem = (key, id, expected, actual, text) => agencies.has(id) && found[key].push({ who: tag(id), expected: expected === null ? null : u4(expected), actual: actual === null ? null : u4(actual), text: `${agencies.get(id).name}: ${text}` });
  const doubled = new Map();
  const perAgency = new Map();
  for (const x of coms) {
    const a = perAgency.get(x.agency_id) ?? { n: 0, base: 0, late: 0, unbooked: 0, unbookedDue: 0, wrong: 0, wrongBy: 0, share: 0, shareGot: 0, side: 0 };
    a.n += x.n;
    a.base += n(x.base);
    if (x.period !== period) a.late += x.n;
    a.unbooked += x.unbooked;
    a.unbookedDue += n(x.unbooked_due);
    a.wrong += x.wrong;
    a.wrongBy += n(x.wrong_by);
    a.share += x.share_wrong;
    a.shareGot += n(x.due_share) - n(x.got_share);
    a.side += x.side_wrong;
    perAgency.set(x.agency_id, a);
    if (n(x.due_share)) add(shareGap, x.due_user, n(x.due_share));
    if (n(x.got_share)) add(shareGap, x.got_user, -n(x.got_share));
  }
  for (const [id, a] of perAgency) {
    // The owner pays the assistant's part: one missing means the agency kept it.
    add(gap, id, a.unbookedDue - a.wrongBy - a.shareGot);
    if (a.unbooked) agencyItem('books', id, a.unbookedDue, 0, `${a.unbooked} komisyon kaydı ajans bakiyesine düşmemiş (${fmt(u4(a.unbookedDue))} elmas).`);
    if (a.wrong) agencyItem('amount', id, 0, a.wrongBy, `${a.wrong} gelirin komisyonu yeniden hesaplanan tutarla aynı değil (fark ${fmt(u4(a.wrongBy))} elmas).`);
    if (a.share) agencyItem('amount', id, 0, a.shareGot, `${a.share} gelirde asistan payı yeniden hesaplananla aynı değil (fark ${fmt(u4(a.shareGot))} elmas).`);
    if (a.side) agencyItem('books', id, null, null, `${a.side} gelirde ajanstan düşen pay ile asistana yazılan pay aynı değil.`);
  }
  for (const [id, l] of lvs) {
    const diff = l.due - l.got;
    // Until the week is settled its top-up is still to come; one corrected after a reversal is only ever lowered.
    if (levelsDone && diff !== 0 && !(l.fixed && diff > 0)) {
      add(gap, id, diff);
      agencyItem('amount', id, l.due, l.got, `seviye farkı ${fmt(u4(l.due))} olmalı, ${fmt(u4(l.got))} yazılmış.`);
    }
    if (l.settled && e4(l.settled.rate) !== l.rate) agencyItem('amount', id, null, null, `haftanın komisyonu %${fmt(l.rate / 100)} olmalı, %${fmt(n(l.settled.rate) * 100)} yazılmış.`);
    if (levelsDone)
      for (const [user, x] of l.shares) {
        const d = x.due - x.got;
        if (d === 0 || (l.fixed && d > 0)) continue;
        add(gap, id, -d);
        add(shareGap, user, d);
        agencyItem('amount', id, x.due, x.got, `seviye farkındaki asistan payı ${fmt(u4(x.due))} olmalı, ${fmt(u4(x.got))} yazılmış.`);
      }
  }
  const rateOf = (id) => lvs.get(id)?.rate ?? e4(s.weekly_levels.levels[0].rate);
  for (const x of stray.none) {
    if (!agencies.has(x.agency_id)) continue;
    const amount = n(x.diamonds) * rateOf(x.agency_id);
    add(gap, x.agency_id, amount);
    found.income.push({ who: tag(x.agency_id), n: x.n, expected: u4(amount), actual: 0, text: `${agencies.get(x.agency_id).name}: ${nameOf(x)} (ID ${publicNoOf(x)}) adlı yayıncının ${x.n} geliri (${fmt(x.diamonds)} elmas) için ${x.pending ? 'komisyon hesaplanmayı bekliyor' : 'komisyon yazılmamış'}; ${fmt(u4(amount))} elmas.` });
  }
  for (const x of stray.twice) {
    const extra = n(x.amount) * (x.n - 1);
    add(gap, x.agency_id, -extra);
    add(doubled, x.agency_id, extra);
    agencyItem('double', x.agency_id, n(x.amount), n(x.amount) * x.n, `${nameOf(x)} adlı yayıncının bir gelirine ${x.n} komisyon yazılmış (${fmt(u4(extra))} elmas fazla).`);
  }
  for (const r of refs) {
    const child = agencies.get(r.child)?.name ?? 'Kapanmış ajans';
    const twins = refs.filter((x) => x.child === r.child && x.rows > 0);
    const diff = r.due - r.got;
    if (diff === 0 || (r.fixed && diff > 0) || !levelsDone) continue;
    add(gap, r.parent, diff);
    if (twins.length > 1 && r.got > 0) {
      add(doubled, r.parent, -diff);
      agencyItem('double', r.parent, r.due, r.got, `${child} ajansının referans ödülü birden çok ajansa yazılmış.`);
    } else agencyItem('amount', r.parent, r.due, r.got, `${child} ajansından referans ödülü ${fmt(u4(r.due))} olmalı, ${fmt(u4(r.got))} yazılmış.`);
  }
  // A reward names its week in its ref: the period it is in must be that week's.
  const strayed = await c.query(
    `${PLAN_PER_CALL} SELECT l.agency_id, l.kind, l.amount, l.period, split_part(l.ref, ':', 2) AS week FROM agency_ledger l
      WHERE l.commission_id IS NULL AND ((l.kind = 'difference' AND starts_with(l.ref, 'referral:')) OR (l.kind = 'level' AND starts_with(l.ref, 'level:')))
        AND ((l.period = $1) <> (split_part(l.ref, ':', 2) = $2))
        AND NOT (l.kind = 'level' AND EXISTS (SELECT 1 FROM agency_commissions k WHERE k.agency_id = l.agency_id AND k.period = l.period AND k.level_week::text = split_part(l.ref, ':', 2)))
      ORDER BY l.id`,
    [period, week],
  );
  const homeOf = (p) => (p === period ? weekText(week) : /^\d{4}-W\d{2}$/.test(p) ? `${p.slice(6)}. hafta` : p);
  for (const r of strayed.rows) {
    const mine = r.week === week;
    agencyItem('week', r.agency_id, null, e4(r.amount), `${weekText(r.week)} haftasının ${r.kind === 'level' ? 'seviye farkı' : 'referans ödülü'} (${fmt(r.amount)} elmas) ${mine ? `başka haftaya (${homeOf(r.period)})` : 'bu haftaya'} yazılmış.`);
  }

  const payouts = await c.query(
    `SELECT p.agency_id, p.amount, p.status, p.requested_at, p.paid_at, p.bank_id IS NOT NULL AS bank, p.self_transfer, (SELECT coalesce(sum(l.amount), 0) FROM agency_ledger l WHERE l.payout_id = p.id) AS claimed
       FROM agency_payouts p WHERE p.status IN ('pending', 'ready', 'paid') ORDER BY p.id`,
  );
  const agencyRows = [];
  for (const [id, m] of money) {
    const a = agencies.get(id);
    if (!a || !m.n) continue;
    const l = lvs.get(id);
    const paid = e4(m.paid);
    // Before the closing the level's part is not due yet: it is told apart (level.expected).
    const due = paid + (gap.get(id) ?? 0);
    const extra = doubled.get(id) ?? 0;
    const status = statusOf({ due, paid, rows: extra > 0 ? 2 : 1, ready });
    const before = e4(m.before);
    const after = before + paid - e4(m.early);
    agencyRows.push({
      code: a.code,
      name: a.name,
      agencyStatus: a.status,
      owner: a.owner ? { no: publicNoOf(a), name: nameOf({ ...a, name: a.owner }) } : null,
      commission: d4(m.commission),
      levelUp: d4(m.level_up),
      assistant: d4(m.assistant),
      referral: d4(m.referral),
      other: d4(m.other),
      due: u4(due),
      paid: u4(paid),
      before: u4(before),
      after: u4(after),
      laterPaid: d4(m.later),
      now: d4(m.now),
      withdrawable: !!closing,
      status: status === 'none' ? (ready ? 'paid' : 'waiting') : status,
      level: l ? { name: l.name, rate: l.rate / 1e4, base: l.base, active: l.active, reason: l.reason, expected: u4(l.due), settled: !!l.settled } : null,
      incomes: perAgency.get(id)?.n ?? 0,
      lateIncomes: perAgency.get(id)?.late ?? 0,
      payouts: payouts.rows.filter((p) => p.agency_id === id && closing && p.requested_at >= closing && p.requested_at < until).map((p) => ({ amount: d4(p.amount), status: p.status, requestedAt: p.requested_at, paidAt: p.paid_at, to: p.bank ? 'bank' : p.self_transfer ? 'self' : 'cash' })),
    });
  }
  // An agency whose every row is missing has none to show, and is what this page is for.
  for (const [id, g] of gap) {
    const a = agencies.get(id);
    if (!a || g === 0 || money.get(id)?.n) continue;
    const m = money.get(id);
    const before = d4(m?.before);
    agencyRows.push({ code: a.code, name: a.name, agencyStatus: a.status, owner: a.owner ? { no: publicNoOf(a), name: nameOf({ ...a, name: a.owner }) } : null, commission: 0, levelUp: 0, assistant: 0, referral: 0, other: 0, due: u4(g), paid: 0, before, after: before, laterPaid: d4(m?.later), now: d4(m?.now), withdrawable: !!closing, status: statusOf({ due: g, paid: 0, ready }), level: null, incomes: perAgency.get(id)?.n ?? 0, lateIncomes: 0, payouts: [] });
  }
  agencyRows.sort((a, b) => b.paid - a.paid || a.name.localeCompare(b.name, 'tr'));
  for (const p of payouts.rows) if (e4(p.amount) !== e4(p.claimed)) agencyItem('balance', p.agency_id, e4(p.claimed), e4(p.amount), `${fmt(p.amount)} elmaslık ödeme, bağlı kayıtların toplamıyla (${fmt(p.claimed)}) aynı değil.`);

  // --- Asistanlar ---
  // A share is in the week its row on the agency's side is in: only that one moves when the kind of period changes
  // (agency-lib.mjs alignOpenPeriods).
  const SHARES = '(SELECT al.* FROM agency_assistant_ledger al LEFT JOIN agency_ledger o ON o.id = al.agency_ledger_id WHERE coalesce(o.period, al.period) = $1)';
  const shares = (
    await c.query(
      `${PLAN_PER_CALL} WITH mine AS MATERIALIZED ${SHARES},
       who AS (SELECT user_id, sum(amount) AS amount, sum(wallet) AS wallet, max(id) AS last, array_agg(DISTINCT pct) AS pcts, array_agg(DISTINCT agency_id) AS agencies, count(*)::int AS n FROM mine GROUP BY 1)
       SELECT w.*, u.name, u.public_no, u.deleted_at, u.diamonds, ${crewSql('u.id')} AS crew,
              (SELECT sum(x.amount) FROM agency_assistant_ledger x WHERE x.user_id = w.user_id AND x.id <= w.last) AS all_amount,
              (SELECT sum(x.wallet) FROM agency_assistant_ledger x WHERE x.user_id = w.user_id AND x.id <= w.last) AS all_wallet
         FROM who w JOIN users u ON u.id = w.user_id`,
      [period],
    )
  ).rows;
  // The account's rows of those shares: written in the same transaction, so at the same instant.
  const wallet = new Map(
    (
      await c.query(
        `${PLAN_PER_CALL} WITH at AS MATERIALIZED (SELECT DISTINCT user_id, created_at FROM ${SHARES} s),
         l AS (SELECT l.* FROM ledger l JOIN at ON at.user_id = l.user_id AND at.created_at = l.created_at
                WHERE l.currency = 'diamond' AND l.channel = 'asistan' AND l.created_at >= (SELECT min(created_at) FROM at))
         SELECT user_id, sum(amount) AS amount, max(created_at) FILTER (WHERE amount > 0) AS last_at, (array_agg(balance - amount ORDER BY id))[1] AS before, (array_agg(balance ORDER BY id DESC))[1] AS after FROM l GROUP BY 1`,
        [period],
      )
    ).rows.map((x) => [x.user_id, x]),
  );
  const orphans = await c.query(
    `${PLAN_PER_CALL} SELECT l.user_id, u.name, u.public_no, u.deleted_at, count(*)::int AS n, sum(l.amount) AS amount FROM ledger l JOIN users u ON u.id = l.user_id
      WHERE l.channel = 'asistan' AND l.currency = 'diamond' AND l.created_at >= $1 AND l.created_at < $2
        AND NOT EXISTS (SELECT 1 FROM agency_assistant_ledger a WHERE a.user_id = l.user_id AND a.created_at = l.created_at) GROUP BY 1, 2, 3, 4`,
    [from, to],
  );
  const extraOf = new Map(orphans.rows.map((o) => [o.user_id, n(o.amount)]));
  for (const o of orphans.rows) found.double.push({ who: who(o), expected: 0, actual: n(o.amount), text: `${nameOf(o)}: hesabına pay kaydı olmayan ${o.n} asistan ödemesi geçmiş (${fmt(o.amount)} elmas).` });
  const assistants = [];
  for (const x of shares) {
    if (x.crew) continue;
    const w = wallet.get(x.user_id);
    const extra = extraOf.get(x.user_id) ?? 0;
    const moved = n(w?.amount);
    const exact = e4(x.amount);
    const g = Math.round(shareGap.get(x.user_id) ?? 0);
    // Whole diamonds only: what should have moved by the last share is the exact total's floor.
    const whole = Math.floor((e4(x.all_amount) + g) / 1e4) - (n(x.all_wallet) - n(x.wallet));
    const paid = moved + extra;
    const status = statusOf({ due: whole, paid, rows: extra > 0 ? 2 : 1, ready: true });
    assistants.push({
      ...who(x),
      agency: tag(x.agencies[0]),
      agencies: x.agencies.map(tag).filter(Boolean),
      pct: x.pcts.sort((p, q) => p - q).map((p) => `%${p}`).join(', '),
      due: u4(exact + g),
      paid,
      fraction: d4(n(x.all_amount) - n(x.all_wallet)),
      before: w ? n(w.before) : n(x.diamonds),
      others: w ? n(w.after) - n(w.before) - moved : 0,
      after: w ? n(w.after) : n(x.diamonds),
      balance: n(x.diamonds),
      paidAt: w?.last_at ?? null,
      shares: x.n,
      status: status === 'none' ? 'paid' : status,
    });
    if (moved !== n(x.wallet)) found.books.push({ who: who(x), expected: n(x.wallet), actual: moved, text: `${nameOf(x)}: asistan kaydında ${fmt(x.wallet)}, hesabında ${fmt(moved)} elmas var.` });
    else if (status === 'missing' && g === 0) found.amount.push({ who: who(x), expected: whole, actual: paid, text: `${nameOf(x)}: birikmiş payından ${fmt(whole - paid)} elmas hesabına geçmemiş.` });
  }
  for (const [id, g] of shareGap) {
    if (g < 1 || shares.some((x) => x.user_id === id)) continue;
    const u = (await c.query('SELECT name, public_no, deleted_at, diamonds FROM users WHERE id = $1', [id])).rows[0];
    assistants.push({ ...who(u), agency: null, agencies: [], pct: '', due: u4(g), paid: 0, fraction: 0, before: n(u.diamonds), others: 0, after: n(u.diamonds), balance: n(u.diamonds), paidAt: null, shares: 0, status: statusOf({ due: g, paid: 0, ready: true }) });
  }
  assistants.sort((a, b) => b.due - a.due);

  // --- Each account's balance against its ledger's last row ---
  const accounts = [...new Set([...ids, ...shares.map((x) => x.user_id)])];
  const off = await c.query(
    `SELECT u.name, u.public_no, u.deleted_at, u.diamonds, l.balance FROM users u JOIN LATERAL (SELECT balance FROM ledger WHERE user_id = u.id AND currency = 'diamond' ORDER BY id DESC LIMIT 1) l ON true
      WHERE u.id = ANY($1::uuid[]) AND u.diamonds <> l.balance`,
    [accounts],
  );
  for (const u of off.rows) found.balance.push({ who: who(u), expected: n(u.balance), actual: n(u.diamonds), text: `${nameOf(u)}: bakiyesi ${fmt(u.diamonds)}, hesap defterine göre ${fmt(u.balance)} olmalı (fark ${fmt(n(u.diamonds) - n(u.balance))}).` });

  // --- What it comes to ---
  const none = streamers.filter((x) => x.status === 'none');
  const reasons = [...Map.groupBy(none, (x) => x.reason)].map(([r, l]) => `${l.length} ${r.toLocaleLowerCase('tr-TR')}`).join(', ');
  const incomes = sum([...perAgency.values()], (a) => a.n);
  const clean = {
    bonus: !run ? 'Haftalık bonus daha dağıtılmadı.' : !run.is_on ? 'Haftalık bonus o hafta kapalıydı.' : `Hak eden ${streamers.filter((x) => x.due > 0).length} kişinin bonusu yattı.`,
    double: 'İki kez yazılan bonus, komisyon, ödül ya da asistan payı yok.',
    books: `${records.length} bonus, ${fmt(incomes)} komisyon, ${fmt(sum(shares, (x) => x.n))} asistan payı karşılaştırıldı.`,
    amount: ready ? 'Komisyon, seviye farkı, asistan payı ve referans ödülü yeniden hesaplandı; aynı.' : 'Bugüne kadarki komisyonlar aynı; seviye farkı ve referans ödülü hafta kapanınca hesaplanır.',
    income: `Ajanslı yayıncıların ${fmt(incomes)} gelirinin hepsinin komisyonu var. Ajansı olmayanların ${fmt(stray.all.outside)} gelirinden komisyon doğmaz.`,
    week: ready ? 'Seviye farkı ve referans ödülleri kendi haftasında.' : 'Ödüller hafta kapanınca yazılır.',
    balance: `${accounts.length} kişinin bakiyesi ve ${payouts.rowCount} ajans ödemesi defterle aynı.`,
  };
  const checks = CHECKS.map((k) => {
    const items = found[k.key];
    const count = k.key === 'income' ? sum(items, (x) => x.n) : items.length;
    const rule = k.key === 'bonus' && none.length ? ` Kural gereği almayan ${none.length} kişi: ${reasons}.` : '';
    return { ...k, count, tone: count ? 'bad' : 'ok', text: (count ? '' : clean[k.key]) + rule, items: items.slice(0, SHOWN).map(({ n: _n, ...x }) => x) };
  });
  const rows = [...streamers, ...agencyRows, ...assistants];
  const missing = rows.filter((x) => x.status === 'missing');
  const doubles = rows.filter((x) => x.status === 'double');
  // A closing that should have run by now: the jobs go every few minutes.
  const empty = nowMs > +to && !rows.length && !incomes && !stray.none.length;
  const late = nowMs > +to + 3600e3 && !empty && !(ready && bonusReady);
  const problems = checks.filter((k) => k.count).length;
  const current = weekStartOf(nowMs);
  return {
    week,
    weekLabel: weekText(week),
    period,
    prevWeek: addDays(week, -7),
    nextWeek: week < current ? addDays(week, 7) : null,
    running: nowMs < +to,
    closed: !!closing,
    closedAt: closing,
    bonus: { on, doneAt: run?.done_at ?? null },
    levelsDoneAt: levelsDone,
    generatedAt: new Date(nowMs).toISOString(),
    summary: {
      state: problems || late ? 'problem' : empty ? 'empty' : ready && bonusReady ? 'ok' : 'waiting',
      late,
      problems,
      missing: { count: missing.length, diamonds: d4(sum(missing, (x) => x.due - x.paid)) },
      double: { count: doubles.length, diamonds: d4(sum(doubles, (x) => x.paid - x.due)) },
    },
    streamers: { rows: streamers, totals: { entitled: streamers.filter((x) => x.due > 0).length, paidPeople: streamers.filter((x) => x.paid > 0).length, earned: sum(streamers, (x) => x.earned), due: sum(streamers, (x) => x.due), paid: sum(streamers, (x) => x.paid) } },
    agencies: { rows: agencyRows, totals: Object.fromEntries(['commission', 'levelUp', 'assistant', 'referral', 'other', 'due', 'paid', 'before', 'after', 'laterPaid', 'now'].map((k) => [k, d4(sum(agencyRows, (x) => x[k]))])) },
    assistants: { rows: assistants, totals: { due: d4(sum(assistants, (x) => x.due)), paid: sum(assistants, (x) => x.paid) } },
    checks,
  };
}

/** How long one statement may run before the report is given up, and how long a report is kept. */
const LIMIT_MS = 20_000;
const KEEP_MS = 5 * 60_000;
const KEPT = 12;
const kept = new Map();
let last = Promise.resolve();

/** The report of `week`: one kept a few minutes unless `fresh`; one is read at a time, read only and as of one moment. */
async function reportOf(week, fresh) {
  const hit = kept.get(week);
  if (hit && (hit.busy || (!fresh && Date.now() - hit.at < KEEP_MS))) return hit.value;
  const entry = { at: Date.now(), busy: true };
  entry.value = last.then(async () => {
    const c = await db.connect();
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await c.query(`SET LOCAL statement_timeout = ${LIMIT_MS}`);
      const out = await build(c, week);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      kept.delete(week);
      if (e?.code === '57014') throw new HttpError(503, 'Haftanın hesabı şu an çok uzun sürdü; birkaç dakika sonra yeniden dene');
      throw e;
    } finally {
      entry.busy = false;
      c.release();
    }
  });
  last = entry.value.catch(() => {});
  kept.delete(week);
  kept.set(week, entry);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value);
  return entry.value;
}

export const paydayRoutes = {
  async 'GET /api/admin/agency/payday'(req, url) {
    await center(db, req, 'agencies.ledger');
    let week;
    try {
      week = askedWeek(url.searchParams.get('week'));
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    return reportOf(week, url.searchParams.get('fresh') === '1');
  },
};
