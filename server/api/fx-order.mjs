// In which order phones download the gift and entry videos (GET /api/catalog `fx`, app/src/lib/fx-videos.ts). A phone
// fetches the list from its head, one clip after another: 175 clips are 492 MB (26 Dec 2026), minutes on a good line and
// a quarter of an hour on a slow one. In the shelves' order a new phone got a gift nobody sends before the ones every
// room sees; and an app up to 1.2.11 reads only the first 200 clips, so past that the shop's entry effects, last in the
// list, would never play there. Here the clips people really see come first:
//
//   1. the FIRST most played of the last DAYS days (gifts by how often they were sent, entry effects by who wears them),
//   2. what any room may need at once whatever its count: the rocket's launches, the dances, and clips under NEW_DAYS old,
//   3. the others, most played first; equal ones as the shelves have them.
//
// Counted at the start and every EVERY_MS in the background, never while a phone waits; until the first count (or when
// it fails) the list stays as it was given. The order is no change of the catalog's `v`: nobody reads it again for this.
import { db } from './core.mjs';
import { notCrew } from './crew-rule.mjs';
import { ENTRY_CLIPS } from './fx.mjs';

const DAYS = 14;
const NEW_DAYS = 14;
const FIRST = 20;
const EVERY_MS = 6 * 3600_000;
const RETRY_MS = 5 * 60_000;
/** Someone wearing an entry effect plays it to a room about once a day. */
const PLAYS_PER_WEARER = DAYS;

let seen = { plays: new Map(), fresh: new Set() };
const keyOf = (x) => `${x.kind}:${x.id}`;

/** The list with the clips people see most first (above). `s`: the counts, for the tests. */
export function orderFx(list, s = seen) {
  if (!s.plays.size && !s.fresh.size) return list;
  const plays = (x) => s.plays.get(keyOf(x)) ?? 0;
  const ranked = [...list].sort((a, b) => plays(b) - plays(a));
  const top = ranked.filter((x) => plays(x) > 0).slice(0, FIRST);
  const isTop = new Set(top);
  const ready = (x) => x.kind === 'dance' || /^rocket-\d+$/.test(x.id) || s.fresh.has(keyOf(x));
  const rest = ranked.filter((x) => !isTop.has(x));
  return [...top, ...rest.filter(ready), ...rest.filter((x) => !ready(x))];
}

/** Counts the plays again. */
export async function refreshFxOrder(q = db) {
  const [gifts, entries, fresh] = [
    await q.query(`SELECT g.gift_id AS id, count(*)::int AS n FROM gift_events g WHERE g.created_at > now() - make_interval(days => $1) AND ${notCrew('g.sender')} GROUP BY g.gift_id`, [DAYS]),
    await q.query(
      `SELECT u.equipped->>'entry' AS id, count(*)::int AS n FROM users u
        WHERE u.equipped->>'entry' IS NOT NULL AND EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id AND s.last_seen_at > now() - make_interval(days => $1)) AND ${notCrew('u.id')}
        GROUP BY 1`,
      [DAYS],
    ),
    await q.query(
      `SELECT 'gift' AS kind, id FROM custom_gifts WHERE video_url IS NOT NULL AND deleted_at IS NULL AND created_at > now() - make_interval(days => $1)
       UNION ALL SELECT 'entry', id FROM shop_items WHERE video_url IS NOT NULL AND deleted_at IS NULL AND created_at > now() - make_interval(days => $1)`,
      [NEW_DAYS],
    ),
  ];
  const plays = new Map(gifts.rows.map((r) => [`gift:${r.id}`, r.n]));
  for (const r of entries.rows) plays.set(`entry:${ENTRY_CLIPS[r.id] ?? r.id}`, r.n * PLAYS_PER_WEARER);
  seen = { plays, fresh: new Set(fresh.rows.map(keyOf)) };
}

let timer = null;
let stopped = true;
export function startFxOrder() {
  if (!stopped) return;
  stopped = false;
  const go = async () => {
    let next = EVERY_MS;
    try {
      await refreshFxOrder();
    } catch (e) {
      next = RETRY_MS;
      console.error('fx order', String(e?.message ?? e).slice(0, 200));
    }
    if (stopped) return;
    timer = setTimeout(go, next);
    timer.unref();
  };
  void go();
}
export function stopFxOrder() {
  stopped = true;
  clearTimeout(timer);
  timer = null;
}
