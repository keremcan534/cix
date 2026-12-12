// Finans kaydı (migration 247, docs/PARA_DENETIMI.md › Ödeme güvenliği): the tamper-evident record of every financial
// setting change, payout and safety decision. The table's trigger chains each row to the one before it (sha256), and
// rows are never changed or deleted; money-check.mjs `financelog` checks the chain. Kept apart from finance-guard.mjs
// so live-settings.mjs can write it without importing the guard (which reads the live settings).
//
//   financeLog(c, { actor, action, target, before, after, detail, ip })  inside the caller's transaction
//
// `before` / `after`: what changed, as stored (null: nothing / not applicable); `detail`: the rest (amounts, reasons,
// the panel user). actor null: the server itself (a money check, a sweep).

const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));

/** Appends one row in `c`'s transaction (it is written only if that commits); returns { id, hash }. */
export async function financeLog(c, { actor = null, action, target = null, before = null, after = null, detail = {}, ip = '' }) {
  const r = await c.query('INSERT INTO finance_log (actor, action, target, before, after, detail, ip) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, hash', [
    actor,
    String(action).slice(0, 60),
    target === null || target === undefined ? null : String(target).slice(0, 120),
    json(before),
    json(after),
    JSON.stringify(detail ?? {}),
    String(ip ?? '').slice(0, 64),
  ]);
  return { id: Number(r.rows[0].id), hash: r.rows[0].hash };
}
