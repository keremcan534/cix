// Doğrulamasız yayıncının kazancı işlemez (owners, 24 Dec 2026; docs/YAYINCI_KURALLARI.md): from Canlı ayarlar › Kimlik
// doğrulama › woman_earn_from (a day, 00:00 Istanbul; empty = off) an unverified "Kadın" account's gifts, paid messages,
// call minutes and albums are not written: no diamonds, no agency commission, no weekly bonus, and nothing is given back
// once she verifies. The payer pays as always and is told nothing. What was written before stays as it is.
//
// This file is the only place that decides it. Every earning goes through wallet.mjs giftDiamonds, which asks here with
// the account row locked; one not written gets a row in unpaid_earnings (migration 322), and everything else reads that
// row instead of asking again: agency-lib.mjs recordIncome and the missing income job, the income screens, the money
// checks, the finance feed.
//
// Not touched: a check waiting for staff (she did her part), an approved agency's owner, a Coins Bank, a test account.
// An assistant's share (agency-assistants.mjs) is no earning of a streamer and is written as always.
import { notCrew } from './crew-rule.mjs';
import { queueEvent } from './finance-sync.mjs';
import { agencyOwnerSql } from './streamer-rule.mjs';
import { earnDay, earnRuleOn } from './woman-rule.mjs';

/** Whether account row `a` (an alias of users) is one the rule is about: unverified, whatever its check's state. */
const unverifiedSql = (a) =>
  `(${a}.gender IS NOT DISTINCT FROM 'Kadın' AND ${a}.woman_verified_at IS NULL AND ${a}.role <> 'coins_bank' AND NOT ${agencyOwnerSql(`${a}.id`)} AND ${notCrew(`${a}.id`)})`;

/** Whether account row `a`'s earnings are not written at `now` (SQL). */
export const blockedSql = (a, now = Date.now()) => (earnRuleOn(now) ? `(${unverifiedSql(a)} AND NOT ${a}.woman_check_open)` : 'false');

/** Whether `uid`'s earnings are not written now. Its row must be locked when an earning is about to be written. */
export async function earnBlocked(c, uid) {
  if (!earnRuleOn()) return false;
  return (await c.query(`SELECT ${blockedSql('u')} AS yes FROM users u WHERE u.id = $1`, [uid])).rows[0]?.yes === true;
}

/**
 * Where account row `a` stands with its check (SQL), for its own screens, the agency's list and the panel: 'review'
 * (waits for staff: she earns), 'waiting' (waits for staff too, but the AI saw a man or staff refused her before: she
 * doesn't earn meanwhile, as woman_check_open says), 'refused' (staff said no last), 'expired' (she started and never
 * finished), 'needed' (never tried, or anything else); NULL when the rule isn't about the account. Whatever the day.
 */
export const checkStateSql = (a) => `(CASE WHEN NOT ${unverifiedSql(a)} THEN NULL
       WHEN ${a}.woman_check_open THEN 'review'
       ELSE coalesce((SELECT CASE WHEN i.status = 'review' AND NOT 'withdrawn' = ANY(i.reasons) THEN 'waiting'
                                  WHEN i.status = 'declined' AND i.decided_by IS NOT NULL AND NOT 'staff_reset' = ANY(i.reasons) THEN 'refused'
                                  WHEN i.status = 'expired' THEN 'expired' END
                        FROM identity_checks i WHERE i.user_id = ${a}.id AND i.kind = 'face' ORDER BY i.id DESC LIMIT 1), 'needed') END)`;

/** A state as the app gets it: { state, blocked, day }, or null when nothing needs saying (verified, or no day set). */
export function earnView(state) {
  if (!state || !earnDay()) return null;
  return { state, blocked: earnRuleOn() && state !== 'review', day: earnDay() };
}

/** earnView of `uid` now (null: nothing to say). */
export async function verifyOf(q, uid) {
  if (!earnDay()) return null;
  return earnView((await q.query(`SELECT ${checkStateSql('u')} AS state FROM users u WHERE u.id = $1`, [uid])).rows[0]?.state);
}

/**
 * The record of an earning that was not written, in its own transaction (`c`): once per (person, ref), as its diamond
 * row would have been. The finance panel hears the payer's coins were spent (it reads a gift from the diamond row that
 * isn't there); a bag's gift cost no coins, so nothing goes for it.
 */
export async function noteUnpaid(c, { userId, payer, amount, ref, income, parts }) {
  const id = (await c.query('INSERT INTO unpaid_earnings (user_id, payer, amount, ref, income_ref) VALUES ($1, $2, $3, $4, $5) RETURNING id', [userId, payer, amount, ref, income])).rows[0].id;
  const coins = parts.reduce((n, p) => n + (p.channel === 'cantam' ? 0 : Number(p.amount)), 0);
  if (coins > 0) await queueEvent(c, { type: 'coin_spend', idempotency_key: `unpaid-${id}`, occurred_at: new Date().toISOString(), user_ref: payer, coins, item_ref: UNPAID_ITEM });
}
/** The finance panel's item of coins spent on an earning that was not written. */
export const UNPAID_ITEM = 'dogrulamasiz_kazanc';

/** Whether an earning (its receiver and ref as SQL) was not written. */
export const unpaidSql = (user, ref) => `EXISTS (SELECT 1 FROM unpaid_earnings n WHERE n.user_id = ${user} AND n.ref = ${ref})`;

/** What was not written for `uid`: { today, total } in diamonds (today: Turkey's day). */
export async function unpaidOf(q, uid) {
  const r = await q.query(
    `SELECT coalesce(sum(amount), 0) AS total,
            coalesce(sum(amount) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'), 0) AS today
       FROM unpaid_earnings WHERE user_id = $1`,
    [uid],
  );
  return { today: Number(r.rows[0].today), total: Number(r.rows[0].total) };
}
