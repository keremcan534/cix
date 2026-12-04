// Para çek form helpers (app/yayinci/cek): the quick amounts, the suggested amount and the server's limits. Only
// amounts a request can actually use are offered, so nothing on the form promises a payout the server then refuses.
// Pure, for node --test.
import { RULES, type Rules } from '@/data/rules';

/** Quick amounts from the minimum up to the withdrawable balance; none while the balance is below the minimum. */
export const withdrawPresets = (withdrawable: number, r: Rules = RULES) =>
  [r.minWithdrawDiamonds, r.minWithdrawDiamonds * 2, r.minWithdrawDiamonds * 5].filter((p) => p >= r.minWithdrawDiamonds && p <= withdrawable && p <= r.maxWithdrawDiamonds);

/**
 * The amount the field starts with: the withdrawable balance in whole thousands, at most one request's limit and
 * what is left of this week's limit (`weekLeft`), or 0 when that is below the minimum.
 */
export function suggestedWithdraw(withdrawable: number, r: Rules = RULES, weekLeft = Infinity) {
  const room = Math.min(withdrawable, weekLeft >= 0 ? weekLeft : 0);
  if (!(room >= r.minWithdrawDiamonds)) return 0;
  return Math.min(r.maxWithdrawDiamonds, Math.floor(room / 1000) * 1000);
}

/**
 * The amount the field starts with on the Coins Bank way (a sale: no payout limits, no weekly limit): the unlocked
 * balance in whole thousands (all of it below a thousand), or 0 below the exchange minimum.
 */
export function suggestedSell(withdrawable: number, min: number) {
  if (!(withdrawable >= min)) return 0;
  const thousands = Math.floor(withdrawable / 1000) * 1000;
  return thousands >= min ? thousands : Math.floor(withdrawable);
}

/**
 * The USD of the server's withdrawal rows as each was written (its own rate, `usd`), not the diamonds at today's
 * rate; null when a row has none (an older server), so the caller falls back to the diamonds' value.
 */
export function rowsUsd(rows: readonly { usd?: unknown }[]): number | null {
  let cents = 0;
  for (const w of rows) {
    if (typeof w.usd !== 'number' || !Number.isFinite(w.usd) || w.usd < 0) return null;
    cents += Math.round(w.usd * 100);
  }
  return cents / 100;
}

/** The limits the form works with: one request's least and most, and what is left of this week's limit. */
export type WithdrawLimits = { minDiamonds: number; maxDiamonds: number; weeklyDiamonds: number; weekLeft: number };

const count = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * The limits GET /api/withdrawals sends (`rules`: Canlı ayarlar can change them), each the compiled one when it is
 * missing or malformed; without the week's figures nothing is taken off this week (the server checks again).
 */
export function withdrawLimits(s: unknown, r: Rules = RULES): WithdrawLimits {
  const o = s && typeof s === 'object' ? (s as Record<string, unknown>) : {};
  const minDiamonds = count(o.minDiamonds) && o.minDiamonds > 0 ? o.minDiamonds : r.minWithdrawDiamonds;
  const maxDiamonds = count(o.maxDiamonds) && o.maxDiamonds >= minDiamonds ? o.maxDiamonds : Math.max(minDiamonds, r.maxWithdrawDiamonds);
  const weeklyDiamonds = count(o.weeklyDiamonds) ? o.weeklyDiamonds : r.weeklyWithdrawLimitDiamonds;
  const weekLeft = count(o.weeklyDiamonds) && count(o.weekUsed) ? Math.max(0, o.weeklyDiamonds - o.weekUsed) : Infinity;
  return { minDiamonds, maxDiamonds, weeklyDiamonds, weekLeft };
}
