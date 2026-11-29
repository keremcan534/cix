// İlişki's manipulation watch (the owners' relationship spec §28 Şüpheli puan hareketleri, §33; docs/ILISKI_SISTEMI_PLAN.md,
// Faz 6). Read only: it marks couples for staff to look at, it never takes points by itself (a correction is staff's,
// with its reason, POST /api/admin/relationships/xp). No private message or voice is read: only counts the server
// already keeps (relationship_days, the devices accounts signed in on, the bonds).
//
//   same_device  the two partners signed in on the same phone (device_accounts): maybe one person, two accounts.
//   churn        someone began rel_guard_churn (3) or more relationships in 30 days (collecting rewards by changing).
//   gift_heavy   in the last 7 days most of a couple's İDP came from gifts (≥ rel_guard_gift_share %), and a lot of it.
//   capped       the couple reached the day's total cap on rel_guard_capped_days (5) or more of the last 7 days.
import { db, publicNoOf } from './core.mjs';
import { live } from './live-settings.mjs';
import { relRulesOf } from './relationship-rules.mjs';

const who = (no, name) => ({ publicNo: publicNoOf({ public_no: no }), name });
/** The active relationships with their two people (the columns every check reads). */
const COUPLES = `SELECT x.id, x.heart_level, x.xp, x.a, x.b, ua.public_no AS a_no, ua.name AS a_name, ub.public_no AS b_no, ub.name AS b_name
                   FROM bonds x JOIN relationship_members m ON m.bond_id = x.id AND m.user_id = x.a
                   JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
                  WHERE x.status = 'active'`;
const WEEK = "(now() AT TIME ZONE 'Europe/Istanbul')::date - 6";

/** Every active couple with a reason to look, the most reasons first. At most 200. */
export async function suspiciousCouples() {
  const r = relRulesOf(live());
  const out = new Map();
  const add = (row, reason, detail = {}) => {
    const k = Number(row.id);
    const e = out.get(k) ?? { id: k, a: who(row.a_no, row.a_name), b: who(row.b_no, row.b_name), level: row.heart_level, xp: Number(row.xp), reasons: [] };
    e.reasons.push({ reason, ...detail });
    out.set(k, e);
  };
  const sameDevice = await db.query(
    `WITH c AS (${COUPLES})
     SELECT c.* FROM c WHERE EXISTS (SELECT 1 FROM device_accounts da JOIN device_accounts dbb ON dbb.device_id = da.device_id WHERE da.user_id = c.a AND dbb.user_id = c.b)`,
  );
  for (const row of sameDevice.rows) add(row, 'same_device');
  const gifts = await db.query(
    `WITH c AS (${COUPLES})
     SELECT c.*, sum(d.xp)::int AS week_xp, sum(d.xp_gift)::int AS gift_xp, sum(d.gift_coins)::bigint AS gift_coins
       FROM c JOIN relationship_days d ON d.bond_id = c.id AND d.day >= ${WEEK}
      GROUP BY c.id, c.heart_level, c.xp, c.a, c.b, c.a_no, c.a_name, c.b_no, c.b_name
     HAVING sum(d.xp) >= $1 AND sum(d.xp_gift) * 100 >= sum(d.xp) * $2`,
    [r.relGuardGiftMinXp, r.relGuardGiftShare],
  );
  for (const row of gifts.rows) add(row, 'gift_heavy', { weekXp: row.week_xp, giftXp: row.gift_xp, giftCoins: Number(row.gift_coins) });
  const capped = await db.query(
    `WITH c AS (${COUPLES})
     SELECT c.*, count(*)::int AS days FROM c JOIN relationship_days d ON d.bond_id = c.id AND d.day >= ${WEEK} AND d.xp >= $1
      GROUP BY c.id, c.heart_level, c.xp, c.a, c.b, c.a_no, c.a_name, c.b_no, c.b_name HAVING count(*) >= $2`,
    [Math.max(1, r.relXpDailyMax), r.relGuardCappedDays],
  );
  for (const row of capped.rows) add(row, 'capped', { days: row.days });
  const churn = await db.query(
    `WITH many AS (
       SELECT u AS id, count(*)::int AS n FROM (SELECT a AS u FROM bonds WHERE kind = 'cift' AND accepted_at > now() - interval '30 days'
                                             UNION ALL SELECT b FROM bonds WHERE kind = 'cift' AND accepted_at > now() - interval '30 days') t
        GROUP BY u HAVING count(*) >= $1),
     c AS (${COUPLES})
     SELECT c.*, max(many.n)::int AS n FROM c JOIN many ON many.id IN (c.a, c.b)
      GROUP BY c.id, c.heart_level, c.xp, c.a, c.b, c.a_no, c.a_name, c.b_no, c.b_name`,
    [r.relGuardChurn],
  );
  for (const row of churn.rows) add(row, 'churn', { relationships: row.n });
  return [...out.values()].sort((p, q) => q.reasons.length - p.reasons.length || q.xp - p.xp).slice(0, 200);
}
