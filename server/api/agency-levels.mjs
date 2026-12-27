// Ajans seviyeleri (owners, 24 Nov 2026; agency-level-rules.mjs). During the week every income's commission is
// written at level 0's rate (agency-lib.mjs calcEvent, level_week). When the week closes (Monday 00:00 Türkiye) each
// agency's week is settled once: its own streamers' diamonds and active streamers give the level, and the rest of
// that level's rate goes in as one 'level' ledger row per period, with the assistant's and the BD's part of it. A
// new agency's incomes already have its fixed level, a late income of a closed week its settled rate. A referral
// agency's week also pays its parent the referral share (payReferral).
import { addDays, weekBounds, weekStartOf } from './host-bonus-rules.mjs';
import { HttpError, PLAN_PER_CALL, auth, db, env, readJson, tx } from './core.mjs';
import { crewAgencySql } from './crew-rule.mjs';
import { audit, accessOf, diamondsPerUsd, e4, fmt4, isClosed, needPlatform, notice, periodOf, reversedCommissionsSql, settingsAt, settleAssistant, weekLevel, weekNumbers, weekNumbersMany } from './agency-lib.mjs';
import { isNewAgency, levelFor, nextLevelOf } from './agency-level-rules.mjs';
import { weekText } from './host-bonus.mjs';
import { lockSendAccounts } from './send-locks.mjs';

const pct = (r) => `%${(Math.round(Number(r) * 1e4) / 100).toLocaleString('tr-TR')}`;
const fmt = (n) => Number(n).toLocaleString('tr-TR');

/** Settles agency `a`'s week `week` in transaction `c`, once. Returns the week's row, or null if it was done. */
async function settleAgency(c, a, week, s) {
  const lv = s.weekly_levels;
  const { from, to } = weekBounds(week);
  const nums = await weekNumbers(c, a.id, from, to, lv.active_usd * diamondsPerUsd());
  const isNew = isNewAgency(a.approved_at ?? a.created_at, new Date(+to - 1), lv);
  const { level, reason } = levelFor({ ...nums, isNew }, lv);
  const claim = await c.query(
    `INSERT INTO agency_level_weeks (agency_id, week_start, level_key, level_name, shown, rate, base, active, reason) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT DO NOTHING RETURNING *`,
    [a.id, week, level.key, level.name, level.shown, fmt4(e4(level.rate)), nums.base, nums.active, reason],
  );
  if (!claim.rowCount) return null;
  const rate = e4(level.rate);
  // The incomes waiting on this week, by period and by the assistant who took a part of each: what they got now
  // (base × the rate they were written at, before any transition share) against the level's rate. A commission the
  // centre reversed gets no difference.
  const groups = (
    await c.query(
      `SELECT k.period, al.assistant_id, al.user_id, al.pct, sum(k.base_diamonds) AS base,
              sum(k.base_diamonds * round((k.agency_rate + k.transition_rate) * 10000)) AS paid
         FROM agency_commissions k
         LEFT JOIN agency_assistant_ledger al ON al.commission_id = k.id AND al.reverses IS NULL
        WHERE k.agency_id = $1 AND k.level_week = $2 AND k.id NOT IN (${reversedCommissionsSql('$1')})
        GROUP BY k.period, al.assistant_id, al.user_id, al.pct`,
      [a.id, week],
    )
  ).rows;
  // The assistants paid below, all at once in id order (send-locks.mjs): one after another in the groups' order could wait
  // on a message or a gift between two of them that waits for us.
  await lockSendAccounts(c, groups.flatMap((g) => g.user_id ?? []));
  let total = 0;
  const byPeriod = new Map();
  const note = `Haftalık seviye: ${level.shown ? `${level.name} ` : ''}(${pct(level.rate)}) · ${weekText(week)}`.slice(0, 200);
  for (const g of groups) {
    const amount = Number(g.base) * rate - Number(g.paid);
    if (amount === 0) continue;
    total += amount;
    byPeriod.set(g.period, (byPeriod.get(g.period) ?? 0) + amount);
    const ledger = await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, rate, period, note, ref) VALUES ($1, 'level', $2, $3, $4, $5, $6) RETURNING id", [
      a.id,
      fmt4(amount),
      fmt4(rate),
      g.period,
      note,
      `level:${week}:${g.period}:${g.assistant_id ?? 0}`,
    ]);
    // The assistant's part, as with each income (agency-lib.mjs bookAssistantShare): the share in force that week.
    const share = g.assistant_id ? Math.trunc((amount * Number(g.pct)) / 100) : 0;
    if (share !== 0) {
      const own = await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, rate, period, note, ref) VALUES ($1, 'assistant', $2, $3, $4, $5, $6) RETURNING id", [
        a.id,
        fmt4(-share),
        fmt4(Math.round((rate * Number(g.pct)) / 100)),
        g.period,
        `Asistan payı %${g.pct} · haftalık seviye`.slice(0, 200),
        `level:${week}:${g.period}:${g.assistant_id}`,
      ]);
      const wallet = await settleAssistant(c, g.user_id, share, `asistan:lv${week}:${a.id}:${g.period}:${g.assistant_id}`, { agency: a.id, week, levelRow: Number(ledger.rows[0].id) });
      await c.query(
        `INSERT INTO agency_assistant_ledger (assistant_id, user_id, agency_id, commission_id, agency_ledger_id, streamer_id, basis, pct, amount, wallet, period)
         VALUES ($1, $2, $3, NULL, $4, NULL, $5, $6, $7, $8, $9)`,
        [g.assistant_id, g.user_id, a.id, own.rows[0].id, fmt4(amount), g.pct, fmt4(share), wallet, g.period],
      );
    }
  }
  // The BD's part: the BD of each income gets its rate on the pool's change too ('pool' and 'base_plus_pool').
  if (s.bd_policy.rate > 0 && s.bd_policy.basis !== 'base') {
    const bds = (
      await c.query(
        `SELECT b.bd_id, b.agency_id, k.period, sum(k.base_diamonds) AS base, sum(k.base_diamonds * round((k.agency_rate + k.transition_rate) * 10000)) AS paid
           FROM agency_commissions k JOIN bd_ledger b ON b.commission_id = k.id
          WHERE k.agency_id = $1 AND k.level_week = $2 AND k.id NOT IN (${reversedCommissionsSql('$1')}) GROUP BY b.bd_id, b.agency_id, k.period`,
        [a.id, week],
      )
    ).rows;
    for (const b of bds) {
      const basis = Number(b.base) * rate - Number(b.paid);
      const amount = Math.round((basis * e4(s.bd_policy.rate)) / 1e4);
      if (amount === 0) continue;
      await c.query('INSERT INTO bd_ledger (bd_id, agency_id, commission_id, basis, rate, amount, period, ref) VALUES ($1, $2, NULL, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING', [
        b.bd_id,
        b.agency_id,
        fmt4(basis),
        fmt4(e4(s.bd_policy.rate)),
        fmt4(amount),
        b.period,
        `level:${week}:${a.id}:${b.bd_id}:${b.period}`,
      ]);
    }
  }
  await c.query('UPDATE agency_level_weeks SET adjustment = $3 WHERE agency_id = $1 AND week_start = $2', [a.id, week, fmt4(total)]);
  await payReferral(c, a, week, s, total);
  await c.query('UPDATE agencies SET level_key = $2, level_week = $3 WHERE id = $1 AND (level_week IS NULL OR level_week <= $3)', [a.id, level.key, week]);
  const title = level.shown ? `Bu haftanın seviyen: ${level.name} (${pct(level.rate)})` : `Haftanın komisyonu ${pct(level.rate)} ile hesaplandı`;
  const why =
    reason === 'new'
      ? 'Yeni ajans döneminde komisyonun sabit.'
      : reason === 'active'
        ? `Elmas eşiğine ulaştın ama ${lv.min_active} aktif yayıncı şartı tutmadı (${nums.active} aktif yayıncı).`
        : `Yayıncılarının bu haftaki elması: ${fmt(nums.base)}; aktif yayıncı: ${nums.active}.`;
  await notice(c, a.id, 'tier', title, `${weekText(week)}. ${why}`);
  await audit(c, null, 'agency.week_level', 'agency', a.id, { after: { week, level: level.key, rate: level.rate, base: nums.base, active: nums.active, reason, adjustment: total / 1e4 } });
  return { ...claim.rows[0], adjustment: total / 1e4 };
}

/**
 * Referans ajans (owners, 25 Nov 2026; settings referral_policy): when referral agency `a`'s week `week` closes, its
 * parent then gets `pct` of a's whole commission that week (every income at the rate it ended at, plus the level
 * row `adjustment`, in 1/10,000 diamond), if the week is one of the `weeks` after the first `free_weeks` counted from
 * the week a joined that parent (calendar weeks, Monday 00:00 Türkiye; the join week is week 0). On top: nothing is
 * taken from a. One 'difference' row (the kind a parent's share from its referral agencies has always had, so older
 * apps count it), once per agency and week (its ref). Nothing for a week without a commission.
 */
async function payReferral(c, a, week, s, adjustment) {
  const p = s.referral_policy;
  if (!p || !(p.pct > 0) || !(p.weeks > 0)) return;
  const { from, to } = weekBounds(week);
  const last = new Date(+to - 1);
  const link = (
    await c.query('SELECT parent_id, valid_from FROM agency_parents WHERE agency_id = $1 AND valid_from <= $2 AND (valid_to IS NULL OR valid_to > $2) ORDER BY valid_from DESC, id DESC LIMIT 1', [a.id, last])
  ).rows[0];
  // An agency without a parent then (its link row names none: an independent one) pays nobody.
  if (!link?.parent_id) return;
  // A referrer that has closed gets nothing more; the agency it brought is not affected (owners, 10 Dec 2026).
  if ((await c.query('SELECT status FROM agencies WHERE id = $1', [link.parent_id])).rows[0]?.status === 'closed') return;
  const n = Math.round((Date.parse(`${week}T00:00:00Z`) - Date.parse(`${weekStartOf(link.valid_from)}T00:00:00Z`)) / (7 * 86400e3));
  if (n < p.free_weeks || n >= p.free_weeks + p.weeks) return;
  const paid = (
    await c.query(
      `SELECT coalesce(sum(k.base_diamonds * round((k.agency_rate + k.transition_rate) * 10000)), 0) AS paid FROM agency_commissions k
        WHERE k.agency_id = $1 AND (k.level_week = $2 OR (k.level_week IS NULL AND k.occurred_at >= $3 AND k.occurred_at < $4))
          AND k.id NOT IN (${reversedCommissionsSql('$1')})`,
      [a.id, week, from, to],
    )
  ).rows[0].paid;
  const commission = Number(paid) + adjustment;
  const amount = Math.round((commission * e4(p.pct)) / 1e4);
  if (amount <= 0) return;
  let period = periodOf(last, s.commission_period);
  if (await isClosed(c, period)) period = periodOf(new Date(), s.commission_period);
  const nth = n - p.free_weeks + 1;
  const row = await c.query(
    "INSERT INTO agency_ledger (agency_id, kind, amount, rate, period, note, ref) VALUES ($1, 'difference', $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING id",
    [link.parent_id, fmt4(amount), fmt4(e4(p.pct)), period, `Referans ajans: ${a.name} · ${nth}/${p.weeks}. hafta ${pct(p.pct)} · ${weekText(week)}`.slice(0, 200), `referral:${week}:${a.id}`],
  );
  if (!row.rowCount) return;
  await notice(c, link.parent_id, 'ledger', `Referans ajans komisyonu: ${a.name}`, `${weekText(week)}: ${a.name} ajansının haftalık komisyonunun ${pct(p.pct)}'i (${nth}/${p.weeks}. hafta) bakiyene eklendi: ${fmt(amount / 1e4)} elmas.`);
  await audit(c, null, 'agency.referral', 'agency', link.parent_id, { after: { referral: a.id, week, nth, weeks: p.weeks, pct: p.pct, commission: commission / 1e4, amount: amount / 1e4 } });
}

/**
 * correctSettledWeek's part for one set of the week's incomes (`set`: SQL with `rv` flagging the reversed ones, and
 * its values), per period and assistant (`perCommission`: per income and assistant): what the agency got on them
 * above the new `rate` comes back in a 'reversal' row (ref `${prefix}:<week>:<period>:<assistant>:<fix>`, or
 * `${prefix}:<week>:<commission>:<assistant>:<fix>` per income; `exact` the ref of the week's own row, if any, counted
 * as booked), the assistant's part of it from their wallet. Per income, a reversed one is skipped: commissions/reverse
 * reverses its own correction rows with it (agency-admin.mjs, lateFixPrefix). Only takes back. Returns the signed
 * sums (1/10,000 diamond).
 */
async function takeBack(c, { a, k, week, rate, period, note, fix, actor, set, prefix, exact, perCommission = false }) {
  const out = { level: 0, assistant: 0, topups: 0, count: 0 };
  const groups = (
    await c.query(
      `SELECT k.period, ${perCommission ? 'k.id' : 'NULL::bigint'} AS cid, al.assistant_id, al.user_id, al.pct, count(*) FILTER (WHERE NOT k.rv) AS n,
              coalesce(sum(k.base_diamonds) FILTER (WHERE NOT k.rv), 0) AS base,
              coalesce(sum(k.base_diamonds * round((k.agency_rate + k.transition_rate) * 10000)) FILTER (WHERE NOT k.rv), 0) AS paid
         FROM (${set.sql}) k
         LEFT JOIN agency_assistant_ledger al ON al.commission_id = k.id AND al.reverses IS NULL
        GROUP BY 1, 2, 3, 4, 5`,
      set.vals,
    )
  ).rows;
  // As in the settlement: the assistants first, in id order.
  await lockSendAccounts(c, groups.flatMap((g) => g.user_id ?? []));
  for (const g of groups) {
    if (perCommission && Number(g.n) === 0) continue;
    const target = Number(g.base) * rate - Number(g.paid);
    out.topups += target;
    out.count += Number(g.n);
    const tag = perCommission ? `${week}:${g.cid}:${g.assistant_id ?? 0}` : `${week}:${g.period}:${g.assistant_id ?? 0}`;
    const booked = (
      await c.query(
        `${PLAN_PER_CALL} SELECT coalesce(sum(amount) FILTER (WHERE kind IN ('level', 'reversal')), 0) AS level, coalesce(sum(amount) FILTER (WHERE kind = 'assistant'), 0) AS assistant
           FROM agency_ledger WHERE agency_id = $1 AND (ref = $2 OR starts_with(ref, $3))`,
        [a.id, exact ? `${exact}:${tag}` : `${prefix}:${tag}:`, `${prefix}:${tag}:`],
      )
    ).rows[0];
    const diff = Math.min(0, target - e4(booked.level));
    if (diff < 0) {
      await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, rate, period, note, ref, created_by) VALUES ($1, 'reversal', $2, $3, $4, $5, $6, $7)", [
        a.id,
        fmt4(diff),
        fmt4(rate),
        period,
        note,
        `${prefix}:${tag}:${fix}`,
        actor,
      ]);
      out.level += diff;
    }
    // The assistant's part: their share of the new top-up against what the week's rows gave them (negative on the
    // owner's side).
    if (!g.assistant_id) continue;
    const share = Math.trunc((target * Number(g.pct)) / 100) + e4(booked.assistant);
    if (share >= 0) continue;
    const own = await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, rate, period, note, ref, created_by) VALUES ($1, 'assistant', $2, $3, $4, $5, $6, $7) RETURNING id", [
      a.id,
      fmt4(-share),
      fmt4(Math.round((rate * Number(g.pct)) / 100)),
      period,
      `Asistan payı geri alındı %${g.pct} · haftalık seviye düzeltmesi`.slice(0, 200),
      `${prefix}:${tag}:${fix}`,
      actor,
    ]);
    const wref = prefix === 'levelfix' ? 'lvfix' : 'lvlate';
    // Per income, the wallet ref names the income: two late incomes of one assistant in one period are two moves.
    const wallet = await settleAssistant(c, g.user_id, share, `asistan:${wref}${week}:${a.id}:${perCommission ? `c${g.cid}` : g.period}:${g.assistant_id}:${fix}`, { agency: a.id, week, commission: Number(k.id), levelFix: Number(own.rows[0].id) });
    await c.query(
      `INSERT INTO agency_assistant_ledger (assistant_id, user_id, agency_id, commission_id, agency_ledger_id, streamer_id, basis, pct, amount, wallet, period)
       VALUES ($1, $2, $3, NULL, $4, NULL, $5, $6, $7, $8, $9)`,
      [g.assistant_id, g.user_id, a.id, own.rows[0].id, fmt4(diff), g.pct, fmt4(share), wallet, period],
    );
    out.assistant += share;
  }
  return out;
}

/**
 * The ref prefix of the rows correctSettledWeek wrote for late income `commissionId` of week `week` (agency_ledger,
 * the assistant's row through its agency_ledger_id, and bd_ledger): commissions/reverse reverses them with it.
 */
export const lateFixPrefix = (week, commissionId) => `levellate:${week}:${commissionId}:`;

/**
 * The centre reversed commission `k` (agency-admin.mjs commissions/reverse) after its week was settled. What that
 * week paid because of it comes back, in rows of the current `period` (append-only: nothing settled is edited in
 * the ledgers; one ref per reversed commission). The week's level is worked out again without the reversed
 * commissions, as a reversal in the open week already counts for no level (weekNumbers), never higher than the
 * settled one. Each income that waited on the week (level_week) then gets the new level's top-up: the difference
 * goes in as a 'reversal' row, the agency assistant's part of it back from their wallet (an 'assistant' row and
 * settleAssistant), the BD's part as a negative bd_ledger row; the referral parent's share of the week (payReferral)
 * comes down to that of the week without the reversed commissions. An income of the week calculated after it closed
 * (written at the settled rate) gives back the difference to the new rate the same way (agency, assistant, BD), in
 * rows keyed per income (lateFixPrefix): reversing that income later reverses them with its own rows.
 * Only takes back. Returns what moved (diamonds, signed)
 * for the audit; null while the week is open (its close leaves the reversed commission out by itself).
 */
export async function correctSettledWeek(c, k, period, reason, actor) {
  const week = k.level_week ?? weekStartOf(k.occurred_at);
  // Locked: two reversals in one week run one after the other, the second reading what the first wrote.
  const w = (await c.query('SELECT * FROM agency_level_weeks WHERE agency_id = $1 AND week_start = $2 FOR UPDATE', [k.agency_id, week])).rows[0];
  if (!w) return null;
  const a = (await c.query('SELECT * FROM agencies WHERE id = $1', [k.agency_id])).rows[0];
  const { from, to } = weekBounds(week);
  const { values: s } = await settingsAt(c, to);
  const lv = s.weekly_levels;
  const nums = await weekNumbers(c, a.id, from, to, lv.active_usd * diamondsPerUsd());
  const isNew = isNewAgency(a.approved_at ?? a.created_at, new Date(+to - 1), lv);
  const found = levelFor({ ...nums, isNew }, lv);
  const was = e4(w.rate);
  const lower = e4(found.level.rate) < was ? found : null;
  const rate = lower ? e4(lower.level.rate) : was;
  const fix = String(k.id);
  const out = { week, rateBefore: was / 1e4, rateAfter: rate / 1e4, level: 0, assistant: 0, bd: 0, referral: 0 };
  const note = `Ters kayıt: haftalık seviye düzeltmesi · ${weekText(week)} · ${reason}`.slice(0, 200);
  const sums = `coalesce(sum(k.base_diamonds) FILTER (WHERE NOT k.rv), 0) AS base,
                coalesce(sum(k.base_diamonds * round((k.agency_rate + k.transition_rate) * 10000)) FILTER (WHERE NOT k.rv), 0) AS paid`;
  // The week's incomes with the reversed ones flagged: those that waited on the week (level_week), grouped as
  // settleAgency grouped them (period, assistant); and those calculated after it closed (level_week NULL, their ledger
  // rows written after settled_at): they were written at the settled rate, so a lower level takes the difference
  // back from them too.
  const waited = { sql: `SELECT k.*, k.id IN (${reversedCommissionsSql('$1')}) AS rv FROM agency_commissions k WHERE k.agency_id = $1 AND k.level_week = $2`, vals: [a.id, week] };
  const late = {
    sql: `SELECT k.*, k.id IN (${reversedCommissionsSql('$1')}) AS rv FROM agency_commissions k
           WHERE k.agency_id = $1 AND k.level_week IS NULL AND k.occurred_at >= $2 AND k.occurred_at < $3
             AND EXISTS (SELECT 1 FROM agency_ledger l WHERE l.commission_id = k.id AND l.created_at >= $4)`,
    vals: [a.id, from, to, w.settled_at],
  };
  const one = { a, k, week, rate, period, note, fix, actor };
  const w1 = await takeBack(c, { ...one, set: waited, prefix: 'levelfix', exact: 'level' });
  // The late ones per income, so that reversing one of them later also reverses its own correction rows.
  const w2 = await takeBack(c, { ...one, set: late, prefix: 'levellate', exact: null, perCommission: true });
  const topups = w1.topups;
  out.level = w1.level;
  out.late = w2.level;
  out.lateIncomes = w2.count;
  out.assistant = w1.assistant + w2.assistant;
  // The BD's part of the top-up ('pool' and 'base_plus_pool'), per BD as settleAgency (or calcEvent) wrote it.
  if (s.bd_policy.rate > 0 && s.bd_policy.basis !== 'base') {
    for (const [set, prefix, exact, per] of [
      [waited, 'level', true, false],
      [late, 'levellate', false, true],
    ]) {
      const bds = (
        await c.query(
          `SELECT b.bd_id, b.agency_id, k.period, ${per ? 'k.id' : 'NULL::bigint'} AS cid, count(*) FILTER (WHERE NOT k.rv) AS n, ${sums}
             FROM (${set.sql}) k JOIN bd_ledger b ON b.commission_id = k.id GROUP BY 1, 2, 3, 4`,
          set.vals,
        )
      ).rows;
      for (const b of bds) {
        if (per && Number(b.n) === 0) continue;
        const tag = per ? `${prefix}:${week}:${b.cid}:${b.bd_id}` : `${prefix}:${week}:${a.id}:${b.bd_id}:${b.period}`;
        const booked = (
          await c.query('SELECT coalesce(sum(basis), 0) AS basis, coalesce(sum(amount), 0) AS amount FROM bd_ledger WHERE ref = $1 OR starts_with(ref, $2)', [exact ? tag : `${tag}:`, `${tag}:`])
        ).rows[0];
        const basis = Number(b.base) * rate - Number(b.paid);
        const amount = Math.round((basis * e4(s.bd_policy.rate)) / 1e4) - e4(booked.amount);
        if (amount >= 0) continue;
        await c.query('INSERT INTO bd_ledger (bd_id, agency_id, commission_id, basis, rate, amount, period, ref) VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)', [
          b.bd_id,
          b.agency_id,
          fmt4(basis - e4(booked.basis)),
          fmt4(e4(s.bd_policy.rate)),
          fmt4(amount),
          period,
          `${tag}:fix:${fix}`,
        ]);
        out.bd += amount;
      }
    }
  }
  // The referral parent's share of the week, if it was paid: that of the week's commission without the reversed
  // ones (the incomes payReferral counted then: none calculated after the close).
  const tag = `referral:${week}:${a.id}`;
  const ref = (await c.query("SELECT agency_id, rate FROM agency_ledger WHERE kind = 'difference' AND ref = $1", [tag])).rows[0];
  if (ref) {
    const paid = (
      await c.query(
        `SELECT coalesce(sum(k.base_diamonds * round((k.agency_rate + k.transition_rate) * 10000)), 0) AS paid FROM agency_commissions k
          WHERE k.agency_id = $1 AND (k.level_week = $2 OR (k.level_week IS NULL AND k.occurred_at >= $3 AND k.occurred_at < $4
                AND NOT EXISTS (SELECT 1 FROM agency_ledger l WHERE l.commission_id = k.id AND l.created_at >= $5)))
            AND k.id NOT IN (${reversedCommissionsSql('$1')})`,
        [a.id, week, from, to, w.settled_at],
      )
    ).rows[0].paid;
    const booked = (
      await c.query("SELECT coalesce(sum(amount), 0) AS amount FROM agency_ledger WHERE agency_id = $1 AND kind IN ('difference', 'reversal') AND (ref = $2 OR starts_with(ref, $3))", [
        ref.agency_id,
        tag,
        `${tag}:`,
      ])
    ).rows[0];
    const amount = Math.round(((Number(paid) + topups) * e4(ref.rate)) / 1e4) - e4(booked.amount);
    if (amount < 0) {
      await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, rate, period, note, ref, created_by) VALUES ($1, 'reversal', $2, $3, $4, $5, $6, $7)", [
        ref.agency_id,
        fmt4(amount),
        ref.rate,
        period,
        `Ters kayıt: referans ajans komisyonu · ${a.name} · ${weekText(week)} · ${reason}`.slice(0, 200),
        `${tag}:fix:${fix}`,
        actor,
      ]);
      await notice(c, ref.agency_id, 'ledger', `Referans ajans komisyonu düzeltildi: ${a.name}`, `${weekText(week)}: ${a.name} ajansının ters kaydı yapılan bir geliri yüzünden bu haftanın payından ${fmt(-amount / 1e4)} elmas geri alındı.`);
      out.referral = amount;
    }
  }
  // The week's row says what it is now: its level without the reversed commissions and the top-up it gave in all.
  if (lower || out.level !== 0) {
    const l = lower ? { key: lower.level.key, name: lower.level.name, shown: lower.level.shown, rate: fmt4(rate), base: nums.base, active: nums.active, reason: lower.reason } : null;
    await c.query(
      `UPDATE agency_level_weeks SET adjustment = adjustment + $3::numeric, level_key = coalesce($4, level_key), level_name = coalesce($5, level_name), shown = coalesce($6, shown),
              rate = coalesce($7::numeric, rate), base = coalesce($8, base), active = coalesce($9, active), reason = coalesce($10, reason)
        WHERE agency_id = $1 AND week_start = $2`,
      [a.id, week, fmt4(out.level), l?.key ?? null, l?.name ?? null, l?.shown ?? null, l?.rate ?? null, l?.base ?? null, l?.active ?? null, l?.reason ?? null],
    );
  }
  // What came off the agency's balance: the top-up of the incomes that waited, and the difference on the late ones.
  const off = -(out.level + out.late) / 1e4;
  const lateText = out.late < 0 ? ` Bunun ${fmt(-out.late / 1e4)} elması, hafta kapandıktan sonra hesaplanan gelirlerin eski orandan aldığı fark.` : '';
  if (lower) {
    await c.query('UPDATE agencies SET level_key = $2 WHERE id = $1 AND level_week = $3', [a.id, lower.level.key, week]);
    await notice(c, a.id, 'tier', `Haftalık seviyen düzeltildi: ${weekText(week)}`, `Ters kaydı yapılan gelir sayılmadan haftanın komisyonu ${pct(lower.level.rate)} oldu. Aradaki fark bakiyenden düşüldü: ${fmt(off)} elmas.${lateText}`);
  } else if (off > 0) {
    await notice(c, a.id, 'ledger', `Haftalık seviye farkı düzeltildi: ${weekText(week)}`, `Ters kaydı yapılan gelirin seviye farkı bakiyenden düşüldü: ${fmt(off)} elmas.${lateText}`);
  }
  for (const key of ['level', 'late', 'assistant', 'bd', 'referral']) out[key] /= 1e4;
  if (lower) out.levelAfter = lower.level.key;
  return out;
}

let running = null;
/**
 * Closes the week before the one `now` falls in (once) and any week left unfinished. Each agency in its own
 * transaction; agency_level_weeks keeps any from being settled twice. Safe to call often.
 */
export function settleLevels(now = Date.now()) {
  running ??= (async () => {
    try {
      const week = addDays(weekStartOf(now), -7);
      await db.query('INSERT INTO agency_level_runs (week_start) VALUES ($1) ON CONFLICT DO NOTHING', [week]);
      const open = (await db.query('SELECT week_start::text AS week FROM agency_level_runs WHERE done_at IS NULL ORDER BY week_start')).rows;
      const out = { weeks: [], agencies: 0 };
      for (const { week: w } of open) {
        const { from, to } = weekBounds(w);
        const { values: s } = await settingsAt(db, to);
        const ids = (
          await db.query(
            `SELECT DISTINCT agency_id FROM agency_commissions WHERE occurred_at >= $1 AND occurred_at < $2
             UNION SELECT DISTINCT agency_id FROM agency_commissions WHERE level_week = $3`,
            [from, to, w],
          )
        ).rows.map((x) => x.agency_id);
        let n = 0;
        for (const id of ids) {
          const done = await tx(async (c) => {
            const a = (await c.query('SELECT * FROM agencies WHERE id = $1 FOR UPDATE', [id])).rows[0];
            return a ? settleAgency(c, a, w, s) : null;
          });
          if (done) n++;
        }
        await db.query('UPDATE agency_level_runs SET done_at = now(), agencies = agencies + $2 WHERE week_start = $1', [w, n]);
        out.weeks.push(w);
        out.agencies += n;
      }
      return out;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** How long one agency's rate is kept for its streamers (AGENCY_RATE_CACHE_MS, default 60 s; 0: every call reads it). */
const RATE_MS = Math.max(0, Number(env.AGENCY_RATE_CACHE_MS ?? 60_000) || 0);
const rateCache = new Map();

/**
 * A streamer's agency commission as it stands this week (GET /api/agency/me?commission=1 membership.commission): the
 * rate the agency's week so far gives (a new agency's fixed one, weekLevel, the same as the panels' rateView), and the
 * level's name when the app shows it. The agency is paid this on top of the streamer's diamonds; nothing is taken
 * from the streamer. Every streamer of an agency asks the same sum over the week's commissions, so one answer per
 * agency and week is kept RATE_MS.
 */
export async function memberCommission(c, a, s) {
  const key = `${a.id}:${weekStartOf()}`;
  const hit = rateCache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const level = await weekLevel(c, a, s);
  const value = { rate: level.rate, name: level.shown ? level.name : null };
  if (RATE_MS) {
    if (rateCache.size >= 5000) rateCache.clear();
    rateCache.set(key, { until: Date.now() + RATE_MS, value });
  }
  return value;
}

/**
 * Where agency `a` stands this week (the app's Ajans ofisi, the panel): its streamers' diamonds and active
 * streamers so far, the level that would be settled now, the next one, the new-agency days; and last week's
 * settled level. A level the owners keep out of the app (`shown` false) goes without its name.
 */
export async function levelView(c, a, s) {
  const lv = s.weekly_levels;
  const week = weekStartOf();
  const { from, to } = weekBounds(week);
  const nums = await weekNumbers(c, a.id, from, to, lv.active_usd * diamondsPerUsd());
  const last = (await c.query('SELECT *, week_start::text AS week FROM agency_level_weeks WHERE agency_id = $1 ORDER BY week_start DESC LIMIT 1', [a.id])).rows[0];
  return levelViewOf(a, nums, last, s, week);
}

/**
 * levelView of many agencies (rows of agencies) in one statement (weekNumbersMany), for Ajans seviyeleri's list: Map
 * agency id → the same view, without last week's level (`last` null; the list doesn't show it).
 */
export async function levelViews(c, agencies, s) {
  const lv = s.weekly_levels;
  const week = weekStartOf();
  const { from, to } = weekBounds(week);
  const nums = await weekNumbersMany(c, agencies.map((a) => a.id), from, to, lv.active_usd * diamondsPerUsd());
  return new Map(agencies.map((a) => [a.id, levelViewOf(a, nums.get(a.id), null, s, week)]));
}

/** levelView's answer from the week's numbers so far and last week's row (agency_level_weeks, or none). */
function levelViewOf(a, nums, last, s, week) {
  const lv = s.weekly_levels;
  const approved = a.approved_at ?? a.created_at;
  const isNew = isNewAgency(approved, new Date(), lv);
  const { level, reason, reached } = levelFor({ ...nums, isNew }, lv);
  const next = isNew ? null : nextLevelOf(nums.base, lv);
  const name = (l) => (l?.shown ? l.name : null);
  return {
    week,
    weekLabel: weekText(week),
    base: nums.base,
    active: nums.active,
    minActive: lv.min_active,
    activeUsd: lv.active_usd,
    activeDiamonds: lv.active_usd * diamondsPerUsd(),
    level: { key: level.key, name: name(level), rate: level.rate, shown: level.shown },
    reason,
    // Reached a higher level's diamonds but too few active streamers.
    reached: reached ? { name: name(reached), rate: reached.rate } : null,
    next: next ? { name: name(next), rate: next.rate, from: next.from, left: next.left } : null,
    isNew,
    newUntil: isNew ? new Date(new Date(approved).getTime() + lv.new_weeks * 7 * 86_400_000).toISOString() : null,
    last: last
      ? { week: last.week, name: last.shown ? last.level_name : null, rate: Number(last.rate), base: Number(last.base), active: last.active, reason: last.reason }
      : null,
  };
}

/** The level's name for a card (agencies.level_key), when the app shows it. */
export const levelName = (s, key) => {
  const l = s.weekly_levels.levels.find((x) => x.key === key);
  return l?.shown ? l.name : null;
};

export const agencyLevelRoutes = {
  /**
   * Staff: every agency's week. `week` a Monday; the week still running gives what would be settled now (nothing
   * written). Default: the week running.
   */
  async 'GET /api/admin/agency/levels'(req, url) {
    const u = await auth(req);
    const acc = await accessOf(db, u);
    await needPlatform(db, acc, 'agencies.view', req.url);
    const { values: s } = await settingsAt(db);
    const current = weekStartOf();
    const q = url.searchParams.get('week');
    if (q !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(q) || weekStartOf(Date.parse(`${q}T12:00:00+03:00`)) !== q)) throw new HttpError(400, 'Hafta bir Pazartesi tarihi olmalı (YYYY-AA-GG)');
    // Default: the week running (what staff ask most: where each agency stands now).
    const week = q ?? current;
    const weeks = (await db.query('SELECT week_start::text AS week, done_at, agencies FROM agency_level_runs ORDER BY week_start DESC LIMIT 26')).rows.map((r) => ({ week: r.week, label: weekText(r.week), doneAt: r.done_at, agencies: r.agencies }));
    const base = { levels: s.weekly_levels, current, currentLabel: weekText(current), week, label: weekText(week), weeks };
    // A week not closed yet (the one running): what would be settled now.
    const closed = (await db.query('SELECT 1 FROM agency_level_runs WHERE week_start = $1 AND done_at IS NOT NULL', [week])).rowCount > 0;
    if (!closed && week >= current) {
      const all = (await db.query(`SELECT * FROM agencies a WHERE status IN ('approved', 'suspended') AND NOT ${crewAgencySql('a')} ORDER BY name`)).rows;
      // Every agency's week in one statement (levelViews), not two per agency.
      const views = await levelViews(db, all, s);
      const rows = [];
      for (const a of all) {
        const v = views.get(a.id);
        // For staff every level has its name; the next level and what it still needs, the level the diamonds reached
        // but the active streamers held back.
        const lv = s.weekly_levels;
        const next = v.isNew ? null : nextLevelOf(v.base, lv);
        const reached = v.reason === 'active' ? levelFor({ base: v.base, active: lv.min_active, isNew: false }, lv).level : null;
        rows.push({
          agencyId: a.id,
          name: a.name,
          code: a.code,
          levelKey: v.level.key,
          levelName: lv.levels.find((l) => l.key === v.level.key)?.name,
          shown: v.level.shown,
          rate: v.level.rate,
          base: v.base,
          active: v.active,
          minActive: lv.min_active,
          reason: v.reason,
          isNew: v.isNew,
          newUntil: v.newUntil,
          next: next ? { name: next.name, rate: next.rate, from: next.from, left: next.left } : null,
          reached: reached ? { name: reached.name, rate: reached.rate } : null,
          adjustment: null,
        });
      }
      return { ...base, preview: true, rows: rows.sort((x, y) => y.base - x.base) };
    }
    const rows = (
      await db.query('SELECT w.*, a.name, a.code FROM agency_level_weeks w JOIN agencies a ON a.id = w.agency_id WHERE w.week_start = $1 ORDER BY w.base DESC, a.name', [week])
    ).rows.map((r) => ({ agencyId: r.agency_id, name: r.name, code: r.code, levelKey: r.level_key, levelName: r.level_name, shown: r.shown, rate: Number(r.rate), base: Number(r.base), active: r.active, reason: r.reason, isNew: r.reason === 'new', adjustment: Number(r.adjustment) }));
    return { ...base, preview: false, rows };
  },

  /** Staff: closes the last week now if it isn't (the agency job does it). `at` only with AGENCY_LEVELS_TEST_CLOCK=1. */
  async 'POST /api/admin/agency/levels/run'(req) {
    const u = await auth(req);
    const acc = await accessOf(db, u);
    await needPlatform(db, acc, 'agencies.ledger', req.url);
    const b = await readJson(req);
    const at = env.AGENCY_LEVELS_TEST_CLOCK === '1' && typeof b.at === 'string' && !Number.isNaN(Date.parse(b.at)) ? Date.parse(b.at) : Date.now();
    return { ok: true, ...(await settleLevels(at)) };
  },
};
