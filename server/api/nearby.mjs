// Yakındakiler by the phone's approximate location (owners, 28 Dec 2026; docs/YAKINDAKILER.md, nearby-rules.mjs).
//
//   GET    /api/me/nearby             → { hidden, located }
//   POST   /api/me/nearby/location { lat, lon } → { hidden, located: true }   the phone sends its cell's middle; made a
//                                       cell's middle again here, whatever was sent
//   DELETE /api/me/nearby/location    → { hidden, located: false }            the setting or the permission was turned off
//   PATCH  /api/me/nearby { hidden }  → { hidden, located }                   "Uzaklığımı gizle", free for everyone
//   GET    /api/discover?list=near    (social.mjs) → nearPage
//
// What leaves the server is only a rounded distance ("10 km içi", 20, 30…), never where anyone is, not to staff either.
// Two people have one when both sent a location in the last 7 days and the other one doesn't hide theirs, shows me
// their profile, and neither blocked the other. Everyone else keeps the distance between the two profile cities
// (city-coords.mjs). An older app reads only that one (`distance`); the new one is a field of its own (`near`).
// The feature switch 'nearby' (Kapalı özellikler) puts everything back to the cities; a location can still be deleted.
import { HttpError, auth, db, limit, readJson, unfinishedSql } from './core.mjs';
import { cityDistance, findCity, kmBetween } from './city-coords.mjs';
import { crewSeen } from './crew-rule.mjs';
import { isOn } from './features.mjs';
import { live } from './live-settings.mjs';
import { KEEP_DAYS, MOVES_A_DAY, MOVE_MINUTES, CITY_AFTER_KM, NEAR_PAGE, cellOf, nearKm } from './nearby-rules.mjs';
import { ONLINE_MS } from './privacy.mjs';

const FRESH = `interval '${KEEP_DAYS} days'`;
export const nearbyOn = () => isOn('nearby');
/** $n and `u` haven't blocked each other. */
const unblocked = (u, n) => `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $${n} AND b.blocked = ${u}) OR (b.blocker = ${u} AND b.blocked = $${n}))`;
/** `u` (their privacy row `p`) shows $n their profile (privacy.mjs hiddenFrom). */
const shows = (u, n) => `(coalesce(p.profile_public, true) OR EXISTS (SELECT 1 FROM follows f WHERE f.follower = ${u} AND f.followee = $${n}))`;

/** Where `uid` is, when they sent it lately, else null. */
async function placeOf(uid) {
  const r = await db.query(`SELECT lat, lon FROM user_nearby WHERE user_id = $1 AND located_at > now() - ${FRESH}`, [uid]);
  return r.rows[0] ?? null;
}

/** Of `ids`, those `viewer` has a distance to by the two phones: id → { km }. */
export async function nearFrom(viewer, ids) {
  const out = new Map();
  const list = [...new Set(ids)].filter((id) => id !== viewer);
  if (!list.length || !nearbyOn()) return out;
  const me = await placeOf(viewer);
  if (!me) return out;
  const r = await db.query(
    `SELECT n.user_id, n.lat, n.lon FROM user_nearby n LEFT JOIN privacy_settings p ON p.user_id = n.user_id
      WHERE n.user_id = ANY($2::uuid[]) AND n.located_at > now() - ${FRESH} AND NOT n.hidden AND ${shows('n.user_id', 1)} AND ${unblocked('n.user_id', 1)}`,
    [viewer, list],
  );
  for (const x of r.rows) out.set(x.user_id, { km: nearKm(kmBetween(me, x)) });
  return out;
}

/** The profile cities in use, read again every few minutes (the usual name is always looked for): which spellings are one city is worked out here. */
let cities = { at: 0, names: [] };
async function sameCityNames(city) {
  if (Date.now() - cities.at > 5 * 60_000) {
    const r = await db.query("SELECT DISTINCT city FROM users WHERE city IS NOT NULL AND city <> '' AND deleted_at IS NULL");
    cities = { at: Date.now(), names: r.rows.map((x) => x.city) };
  }
  return [...new Set([city, findCity(city)?.name ?? city, ...cities.names.filter((n) => cityDistance(city, n)?.sameCity)])];
}

/**
 * The Yakındakiler list of `me` (a users row): the people whose phone sent a place, nearest first and, as far apart, who
 * is online first, within nearby_max_km when there is a limit; the people of my city I have no such distance to come
 * after those within CITY_AFTER_KM. Without my location, my city alone.
 * Who Keşfet leaves out is left out here too. Rows as GET /api/discover reads them.
 */
export async function nearPage(me) {
  const place = nearbyOn() ? await placeOf(me.id) : null;
  const seen = 'LEFT JOIN privacy_settings p ON p.user_id = u.id JOIN LATERAL (SELECT max(s.last_seen_at) AS seen FROM sessions s WHERE s.user_id = u.id) a ON true';
  const rule = `u.id <> $1 AND u.deleted_at IS NULL AND NOT ${unfinishedSql('u')} AND ${crewSeen('u.id', '$1')} AND ($2::text IS NULL OR u.gender IS NULL OR u.gender <> $2)
    AND ${unblocked('u.id', 1)} AND ${shows('u.id', 1)}`;
  const order = `(a.seen > now() - interval '${ONLINE_MS / 1000} seconds' AND coalesce(p.show_online, true)) DESC NULLS LAST, a.seen DESC NULLS LAST, u.created_at DESC`;
  const shownPlace = `n.located_at > now() - ${FRESH} AND NOT n.hidden`;
  let out = [];
  if (place) {
    const max = live().nearbyMaxKm;
    // The box around me first (index user_nearby_cell), then the distance itself.
    const dLat = max / 110.5;
    const dLon = max / (110.5 * Math.cos((Math.min(84, Math.abs(place.lat) + dLat) * Math.PI) / 180));
    const r = await db.query(
      `SELECT u.*, a.seen, 0 AS score, k.km
         FROM user_nearby n JOIN users u ON u.id = n.user_id ${seen}
         JOIN LATERAL (SELECT 12742 * asin(least(1, sqrt(sin(radians(n.lat - $3) / 2) ^ 2 + cos(radians($3)) * cos(radians(n.lat)) * sin(radians(n.lon - $4) / 2) ^ 2))) AS km) k ON true
        WHERE ($7 = 0 OR (n.lat BETWEEN $3 - $5 AND $3 + $5 AND n.lon BETWEEN $4 - $6 AND $4 + $6 AND k.km <= $7)) AND ${shownPlace} AND ${rule}
        ORDER BY greatest(1, ceil(k.km / 10 - 1e-9)), ${order} LIMIT ${NEAR_PAGE}`,
      [me.id, me.gender ?? null, place.lat, place.lon, dLat, dLon, max],
    );
    out.push(...r.rows);
  }
  const close = out.filter((x) => x.km <= CITY_AFTER_KM);
  if (me.city && close.length < NEAR_PAGE) {
    const r = await db.query(
      `SELECT u.*, a.seen, 0 AS score FROM users u ${seen}
        WHERE u.city = ANY($3::text[]) AND ${rule}
          ${place ? `AND NOT EXISTS (SELECT 1 FROM user_nearby n WHERE n.user_id = u.id AND ${shownPlace})` : ''}
        ORDER BY ${order} LIMIT ${NEAR_PAGE - close.length}`,
      [me.id, me.gender ?? null, await sameCityNames(me.city)],
    );
    out = [...close, ...r.rows, ...out.slice(close.length)].slice(0, NEAR_PAGE);
  }
  return { rows: out, located: !!place };
}

/** Empties `uid`'s location (the account waits for deletion, or they turned it off); what they chose and how often they moved stays. */
export const forgetPlace = (q, uid) => q.query('UPDATE user_nearby SET lat = NULL, lon = NULL, located_at = NULL WHERE user_id = $1 AND lat IS NOT NULL', [uid]);
/** Every location past its days: emptied (the hourly job). */
export const forgetOldPlaces = () => db.query(`UPDATE user_nearby SET lat = NULL, lon = NULL, located_at = NULL WHERE lat IS NOT NULL AND located_at < now() - ${FRESH}`);

let timer = null;
export function startNearby() {
  if (timer) return;
  const run = () => void forgetOldPlaces().catch((e) => console.error('nearby', String(e?.message ?? e).slice(0, 200)));
  run();
  timer = setInterval(run, 60 * 60_000);
  timer.unref();
}
export function stopNearby() {
  clearInterval(timer);
  timer = null;
}

async function mine(uid) {
  const r = await db.query(`SELECT hidden, located_at > now() - ${FRESH} AS located FROM user_nearby WHERE user_id = $1`, [uid]);
  return { hidden: r.rows[0]?.hidden ?? false, located: r.rows[0]?.located ?? false };
}

export const nearbyRoutes = {
  async 'GET /api/me/nearby'(req) {
    return mine((await auth(req)).id);
  },

  async 'POST /api/me/nearby/location'(req) {
    const me = await auth(req);
    limit(`nearby:${me.id}`, 10, 'Çok sık deniyorsun, biraz bekle');
    const b = await readJson(req);
    const at = cellOf(b.lat, b.lon);
    if (!at) throw new HttpError(400, 'Konumun okunamadı, tekrar dene');
    // The same cell only keeps it fresh. Another one counts as a move, also after it was emptied (turned off and on again:
    // no wait then, but it is one of the day's); one too many, or too soon, leaves the last one as it is and says so
    // (`kept`). A day is the server's.
    const r = await db.query(
      `INSERT INTO user_nearby AS n (user_id, lat, lon, located_at, moved_at, moves)
       SELECT id, $2, $3, now(), now(), 1 FROM users WHERE id = $1 AND deleted_at IS NULL
       ON CONFLICT (user_id) DO UPDATE SET lat = $2, lon = $3, located_at = now(),
         moved_at = CASE WHEN n.lat = $2 AND n.lon = $3 THEN n.moved_at ELSE now() END,
         moves = CASE WHEN n.lat = $2 AND n.lon = $3 THEN n.moves WHEN n.moved_at::date = now()::date THEN n.moves + 1 ELSE 1 END
       WHERE (n.lat = $2 AND n.lon = $3) OR n.moved_at IS NULL
          OR ((n.lat IS NULL OR n.moved_at < now() - interval '${MOVE_MINUTES} minutes') AND (n.moved_at::date < now()::date OR n.moves < ${MOVES_A_DAY}))`,
      [me.id, at.lat, at.lon],
    );
    return { ...(await mine(me.id)), ...(!r.rowCount && { kept: true }) };
  },

  async 'DELETE /api/me/nearby/location'(req) {
    const me = await auth(req);
    await forgetPlace(db, me.id);
    return mine(me.id);
  },

  async 'PATCH /api/me/nearby'(req) {
    const me = await auth(req);
    limit(`nearby-set:${me.id}`, 30, 'Çok sık değiştiriyorsun, biraz bekle');
    const b = await readJson(req);
    if (typeof b.hidden !== 'boolean') throw new HttpError(400, 'Geçersiz ayar değeri');
    await db.query('INSERT INTO user_nearby (user_id, hidden) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET hidden = EXCLUDED.hidden', [me.id, b.hidden]);
    return mine(me.id);
  },
};
