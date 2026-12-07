// Races made by hand for the Etkinlik Merkezi tests (event-guards, event-sweep-guard): the test holds an event's row in
// a transaction of its own, as a slow writer would, sends the requests that meet there, waits until each of them waits
// for the lock (so they queue in the order sent), then lets go.

/**
 * Runs `fn` while the test holds event `id`'s row; returns what `fn` returns. The hold always ends, `fn` thrown or not:
 * a hold left open would keep its pool client checked out, and the harness's after() would wait for it for ever.
 */
export async function holding(h, id, fn) {
  const c = await h.sql.connect();
  let broken;
  try {
    await c.query('BEGIN');
    // A backstop should the test stall with the row held: Postgres ends the hold (and the run reports it) instead.
    await c.query("SET LOCAL idle_in_transaction_session_timeout = '120s'");
    await c.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [id]);
    return await fn();
  } finally {
    await c.query('ROLLBACK').catch((e) => (broken = e));
    c.release(broken);
  }
}

/** Waits until `n` of the API's statements on events wait for a lock (a loaded runner may take a while to send them). */
export async function lockWaits(h, n) {
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    const r = await h.sql.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%events%'");
    if (r.rows[0].n >= n) return;
    await new Promise((res) => setTimeout(res, 20));
  }
  throw new Error(`${n} istek kilit beklemiyor`);
}
