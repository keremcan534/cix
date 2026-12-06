// İlişki puanı kaybı (the owners' table of 6 Dec 2026; docs/ILISKI_PUAN_KURALLARI.md, migration 229).
//
// After each Türkiye midnight, every relationship's day before is worked out once (bonds.rel_decayed):
//   - each goal not reached loses its points (relationship-rules.mjs lossesOf; Canlı ayarlar › İlişki "Kayıp: …"), as
//     one 'loss' event each (key loss:<day>:<goal>, so a pass run twice loses nothing twice). The applier
//     (relationship-xp.mjs) takes them off, never below 0; the level follows, and a loss that leaves 0 ends the
//     relationship (end_reason 'zero').
//   - rel_idle_end_days days in a row with nothing done by either (no visit, message, room, gift, nor any point) end it
//     (end_reason 'idle'); both are warned the night before.
// A relationship's first day (its accept day) and the day this rule came (rel_from) are never worked out: the first
// worked-out day is a whole one. A night the server missed is worked out late (yesterday only; older ones aren't).
// The pass writes each bond row once (rel_decayed, with the end when it ends) and queues the events before it, so a
// crash between them only queues them again (once per key).
import { db, env } from './core.mjs';
import { live } from './live-settings.mjs';
import { systemNotice } from './system-notices.mjs';
import { queueXp } from './relationship-xp.mjs';
import { lossesOf, relRulesOf } from './relationship-rules.mjs';

const YESTERDAY = "((now() AT TIME ZONE 'Europe/Istanbul')::date - 1)";
const LINK = '/kullanici/me?tab=iliski';

/** Works out yesterday for every relationship not worked out yet. → { couples, lost, ended, warned }. */
export async function decayPass() {
  const rules = relRulesOf(live());
  const idleDays = rules.relIdleEndDays;
  const out = { couples: 0, lost: 0, ended: 0, warned: 0 };
  let last = 0;
  for (;;) {
    const r = await db.query(
      `SELECT x.id, x.a, x.b, ${YESTERDAY}::text AS day, x.rel_idle_warned::text AS warned, ua.name AS a_name, ub.name AS b_name,
              greatest((x.accepted_at AT TIME ZONE 'Europe/Istanbul')::date, coalesce(x.rel_from, '-infinity'::date))::text AS since,
              to_jsonb(d) AS d,
              -- Days with something done in the last rel_idle_end_days (and one fewer: the warning's window).
              (SELECT count(*)::int FROM relationship_days q WHERE q.bond_id = x.id AND q.day > ${YESTERDAY} - $2::int AND q.day <= ${YESTERDAY}
                  AND (q.act_a OR q.act_b OR q.xp > 0)) AS busy,
              (SELECT count(*)::int FROM relationship_days q WHERE q.bond_id = x.id AND q.day > ${YESTERDAY} - ($2::int - 1) AND q.day <= ${YESTERDAY}
                  AND (q.act_a OR q.act_b OR q.xp > 0)) AS busy_warn
         FROM bonds x JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
         LEFT JOIN relationship_days d ON d.bond_id = x.id AND d.day = ${YESTERDAY}
        WHERE x.kind = 'cift' AND x.status = 'active' AND x.accepted_at IS NOT NULL
          AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id)
          AND (x.rel_decayed IS NULL OR x.rel_decayed < ${YESTERDAY}) AND x.id > $1
        ORDER BY x.id LIMIT 200`,
      [last, Math.max(1, idleDays)],
    );
    if (!r.rowCount) break;
    for (const x of r.rows) {
      last = Number(x.id);
      await workOut(x, rules, idleDays, out).catch((e) => console.error('relationship decay', x.id, e.message));
    }
  }
  return out;
}

/** Days from `a` to `b` (both 'YYYY-MM-DD'). */
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

async function workOut(x, rules, idleDays, out) {
  const id = Number(x.id);
  // Whole days since the relationship began (or since this rule came): yesterday is one only after that day.
  const whole = daysBetween(x.since, x.day);
  if (whole < 1) {
    await db.query('UPDATE bonds SET rel_decayed = $2::date WHERE id = $1', [id, x.day]);
    return;
  }
  out.couples++;
  const idle = idleDays > 0 && whole >= idleDays && x.busy === 0;
  if (!idle) {
    for (const l of lossesOf(x.d, rules)) {
      if (await queueXp(db, { bondId: id, source: 'loss', key: `loss:${x.day}:${l.key}`, amount: -l.amount, note: l.label })) out.lost++;
    }
  }
  const warn = !idle && idleDays > 1 && whole >= idleDays - 1 && x.busy_warn === 0 && x.warned !== x.day;
  const r = await db.query(
    `UPDATE bonds SET rel_decayed = $2::date${warn ? ', rel_idle_warned = $2::date' : ''}${idle ? ", status = 'ended', ended_at = now(), end_reason = 'idle'" : ''}
      WHERE id = $1 AND status = 'active' RETURNING id`,
    [id, x.day],
  );
  if (!r.rowCount) return;
  if (idle) out.ended++;
  if (warn) {
    out.warned++;
    for (const [target, partner] of [[x.a, { id: x.b, name: x.b_name }], [x.b, { id: x.a, name: x.a_name }]]) {
      await systemNotice({
        target,
        category: 'bond',
        ref: `bond:${id}:rel-idle-warn:${x.day}`,
        title: '⚠️ İlişkiniz bitmek üzere',
        body: `${partner.name} ile ilişkinizde ${idleDays - 1} gündür hiçbir şey yapılmadı. Bugün ikinizden biri bir şey yapmazsa (mesaj, görüşme, hediye, ortak oda, İlişki Merkezi) ilişkiniz bu gece sona erecek.`,
        data: { bond: id, kind: 'cift', relationship: true, event: 'idle_warn', daysLeft: 1, partner, status: 'done' },
        link: LINK,
      });
    }
  }
}

let timer = null;
/** Every REL_DECAY_MS (5 minutes; 0: off, the tests turn it on where they need it). */
export function startRelationshipDecay() {
  if (timer) return;
  const every = env.REL_DECAY_MS === undefined || env.REL_DECAY_MS === '' ? 5 * 60_000 : Number(env.REL_DECAY_MS);
  if (!(every >= 100)) return;
  const run = () => void decayPass().catch((e) => console.error('relationship decay', e.message));
  timer = setInterval(run, every);
  timer.unref();
  run();
}
