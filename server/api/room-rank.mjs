// Dinamik oda sıralaması (owners, 29 Nov 2026; the sum and its rules: room-rank-rules.mjs, docs/ODA_SIRALAMA.md): every
// open room gets a score every `rankEverySec` from who is really in it and what they do, and the Odalar list is
// ordered by it, after the rooms staff pinned. All on the server: a phone can't send a score.
//
//   POST /api/rooms/activity      { room, talkSec, chats, idleSec, background, onCall, notCall } → { ok }   (phones in a room, each
//     minute; onCall: an outside call was answered, call-hold.mjs, also said once more when it is over or the room was left)
//   GET  /api/admin/room-rank                                     → { rooms, pins, rules, computedAt }   (admin, panel)
//   POST /api/admin/room-rank/pin   { owner, position, until?, note? } → { pin }  (admin; owner: id or 8-digit number)
//   POST /api/admin/room-rank/unpin { owner }                     → { ok }        (admin)
//   POST /api/admin/room-rank/recompute                           → { rooms, computedAt } (admin: now, not in a minute)
//
// Where each part comes from:
//   - who is in a room and since when: LiveKit (its participants; their mic and seat), else the webhooks' room_presence;
//     only real accounts (a uuid identity, not deleted) count;
//   - talking and writing: the server can't hear the rooms and their chat goes phone to phone (lib/live/room-bus), so
//     each phone reports its own seconds of talking and whether it wrote, and whether it is idle (AFK: the app in the
//     background or untouched for `rankAfkMin` minutes). A report counts only for someone in the room at the count; talk
//     only for someone on a mic with their microphone on, at most a minute per report; one writer counts once. An older
//     app sends no reports: its people count as present and not AFK, never as talking or writing;
//   - gifts: gift_events of the room in the window (cancelled ones never become a row);
//   - returning: room_returns, by the room's owner (a room opened again is the same room to its regulars), written when
//     someone takes a voice token (live.mjs GET /token, noteRoomVisit) and while they are in the room (each count).
// The scores live in memory for the list and in room_rank for the panel; pins in room_rank_pins.
import { HttpError, PLAN_PER_CALL, UUID, auth, clientIp, db, env, int, limit, readJson, tx } from './core.mjs';
import { notCrew } from './crew-rule.mjs';
import { live } from './live-settings.mjs';
import { presenceTracked, roomPacket, voiceParticipants, voiceParticipantsDetail, writeSeat } from './live.mjs';
import { afkExempt, afkSeatAction } from './afk-seat-rules.mjs';
import { noteCall, onCall } from './call-hold.mjs';
import { whoIs } from './public-no.mjs';
import { RANK_PARTS, rankRulesOf, scoreRoom } from './room-rank-rules.mjs';
import { roomTick } from './relationship-xp.mjs';

const REPORT_MAX_TALK = 60;
/** A phone's report is about its last minute; one this old says nothing about now (AFK). */
const REPORT_FRESH_MS = 3 * 60_000;

/** roomId → userId → { talk: [{ at, sec }], chats: [at], idleSec, background, at } (the phones' reports; lost on restart). */
const reports = new Map();
/** roomId → { score, parts, counts } (the last count). */
let scores = new Map();
let computedAt = null;

const roomIdOf = (v) => {
  const s = typeof v === 'string' ? v.replace(/^oda-/, '') : '';
  return UUID.test(s) ? s : null;
};

/** Someone took a voice token for a room (live.mjs): a visit to its owner's room, and a return after a while away. */
export async function noteRoomVisit(roomId, uid) {
  const r = rankRulesOf(live());
  await db
    .query(
      `INSERT INTO room_returns (owner, user_id, last_seen)
       SELECT owner, $2, now() FROM rooms WHERE id = $1 AND owner <> $2
       ON CONFLICT (owner, user_id) DO UPDATE SET
         returned_at = CASE WHEN room_returns.last_seen < now() - make_interval(mins => $3) AND room_returns.last_seen > now() - make_interval(hours => $4)
                            THEN now() ELSE room_returns.returned_at END,
         last_seen = now()`,
      [roomId, uid, r.rankReturnGapMin, r.rankReturnWindowH],
    )
    .catch((e) => console.error('room visit', String(e?.message ?? e).slice(0, 200)));
}

/** Who is in each room now: LiveKit's people (with mic and seat), else room_presence (tests, development). */
async function peopleOf(roomIds) {
  const out = new Map();
  const keyed = roomIds.map((id) => [id, `oda-${id}`]);
  let viaLiveKit = true;
  for (const [id, name] of keyed) {
    let list;
    try {
      list = await voiceParticipantsDetail(name);
    } catch (e) {
      console.error('room rank participants', name, String(e?.message ?? e).slice(0, 200));
      list = undefined;
    }
    if (list === null) {
      viaLiveKit = false;
      break;
    }
    if (list) out.set(id, list);
  }
  if (!viaLiveKit) {
    const r = await db.query(`SELECT room, identity, joined_at FROM room_presence WHERE room = ANY($1::text[])`, [keyed.map(([, n]) => n)]);
    for (const x of r.rows) {
      const id = x.room.replace(/^oda-/, '');
      if (!out.has(id)) out.set(id, []);
      out.get(id).push({ identity: x.identity, seat: null, joinedAt: x.joined_at.getTime(), micOn: null });
    }
  }
  return out;
}

/** Counts every open room now: the scores, room_rank, and everyone's "last seen" for the returning count. */
export async function computeRanks(now = Date.now()) {
  const rules = rankRulesOf(live());
  const rooms = (await db.query(`SELECT r.id, r.owner, r.boss_id, r.boss_until FROM rooms r JOIN users u ON u.id = r.owner WHERE r.closed_at IS NULL AND r.paused_at IS NULL AND u.deleted_at IS NULL AND ${notCrew('r.owner')} ORDER BY r.id`)).rows;
  const ids = rooms.map((r) => r.id);
  const people = ids.length ? await peopleOf(ids) : new Map();
  // Only real accounts: a uuid identity that isn't deleted (no bots, no agents, no test identities).
  const identities = [...new Set([...people.values()].flat().map((p) => p.identity))].filter((x) => UUID.test(x));
  const real = new Set(identities.length ? (await db.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL', [identities])).rows.map((x) => x.id) : []);
  const gifts = new Map(
    (
      await db.query(
        `${PLAN_PER_CALL} SELECT regexp_replace(room, '^oda-', '') AS rid, sum(total)::bigint AS coins FROM gift_events
          WHERE room IS NOT NULL AND created_at >= now() - make_interval(mins => $1) AND ${notCrew('sender')} GROUP BY 1`,
        [rules.rankGiftWindowMin],
      )
    ).rows.map((x) => [x.rid, Number(x.coins)]),
  );
  const owners = new Map(rooms.map((r) => [r.id, r.owner]));
  const returns = new Map();
  if (rooms.length) {
    const r = await db.query('SELECT owner, user_id FROM room_returns WHERE owner = ANY($1::uuid[]) AND returned_at > now() - make_interval(hours => $2)', [rooms.map((x) => x.owner), rules.rankReturnWindowH]);
    for (const x of r.rows) {
      if (!returns.has(x.owner)) returns.set(x.owner, new Set());
      returns.get(x.owner).add(x.user_id);
    }
  }
  const next = new Map();
  const seen = [];
  // İlişki (relationship-xp.mjs roomTick): who is in each room, on a mic, talking.
  const relRooms = [];
  for (const id of ids) {
    const here = (people.get(id) ?? []).filter((p) => real.has(p.identity));
    const rep = reports.get(id) ?? new Map();
    const voiceFrom = now - rules.rankVoiceWindowMin * 60_000;
    const chatFrom = now - rules.rankChatWindowMin * 60_000;
    const talk = new Map();
    const chatters = new Set();
    const list = here.map((p) => {
      const x = rep.get(p.identity);
      const fresh = x && now - x.at <= REPORT_FRESH_MS;
      // Talk counts only from someone on a mic with their microphone on now (LiveKit's word; without it, any report).
      if (x && (p.micOn === null || (p.seat !== null && p.micOn))) talk.set(p.identity, x.talk.filter((t) => t.at >= voiceFrom).reduce((a, t) => a + t.sec, 0));
      if (x && x.chats.some((at) => at >= chatFrom)) chatters.add(p.identity);
      seen.push([owners.get(id), p.identity]);
      // AFK: the app in the background, or no touch for rankAfkMin minutes (counted on to now from the report).
      const afk = !!(fresh && (x.background || x.idleSec + (now - x.at) / 1000 >= rules.rankAfkMin * 60));
      return { user: p.identity, joinedAt: p.joinedAt, afk };
    });
    next.set(id, scoreRoom({ people: list, talk, chatters, giftCoins: gifts.get(id) ?? 0, returners: returns.get(owners.get(id)) ?? new Set() }, rules, now));
    relRooms.push({ people: here.map((p) => ({ identity: p.identity, seat: p.seat ?? null, micOn: p.micOn ?? null, talkSec: talk.get(p.identity) ?? 0 })) });
  }
  // Mikrofonda AFK (afk-seat-rules.mjs): warned once, then taken off the mic (never fails the ranking).
  await afkSeats(rooms, people, real, rules.rankAfkSeatMin, rules.rankAfkSeatHoldMin, now).catch((e) => console.error('afk seat', String(e?.message ?? e).slice(0, 200)));
  // Partners together in a room: their time counts (never fails the ranking).
  await roomTick(relRooms, rules.rankEverySec, now).catch((e) => console.error('relationship room', e.message));
  scores = next;
  computedAt = new Date(now);
  // Reports of rooms that closed, and of people long gone, go.
  for (const [rid, m] of reports) {
    if (!next.has(rid)) reports.delete(rid);
    else for (const [u, x] of m) if (now - x.at > 3 * 60 * 60_000) m.delete(u);
  }
  await tx(async (c) => {
    await c.query('DELETE FROM room_rank WHERE NOT (room_id = ANY($1::uuid[]))', [ids]);
    // In room id order (the query above): a room's first row here holds the room itself (the foreign key) until the commit,
    // and whoever locks several rooms takes them in that order (music.mjs dropFromQueues, pk-cross.mjs lockRooms).
    for (const [id, s] of next) {
      await c.query(
        `INSERT INTO room_rank (room_id, score, parts, counts, computed_at) VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (room_id) DO UPDATE SET score = EXCLUDED.score, parts = EXCLUDED.parts, counts = EXCLUDED.counts, computed_at = now()`,
        [id, s.score, JSON.stringify(s.parts), JSON.stringify(s.counts)],
      );
    }
    // Everyone here now was "last seen" in this owner's room now: a return is counted from when they left.
    if (seen.length)
      await c.query(
        `UPDATE room_returns r SET last_seen = now() FROM unnest($1::uuid[], $2::uuid[]) AS s(owner, user_id)
          WHERE r.owner = s.owner AND r.user_id = s.user_id`,
        [seen.map((x) => x[0]), seen.map((x) => x[1])],
      );
    await c.query("DELETE FROM room_returns WHERE last_seen < now() - interval '2 days'");
  });
  return next;
}

/** room:user → when the warning went (one warning per idle stretch; forgotten once they act or leave the mic). */
const afkWarned = new Map();
/**
 * room:user → until when someone moved to the Balkon may not take a mic (rank_afk_seat_hold_min). In memory: a few
 * entries at a time, gone with a restart (the wait then ends early, nothing worse).
 */
const afkHolds = new Map();
/** Minutes left of `uid`'s wait in room `roomId` (0: none). */
export const afkHoldLeft = (roomId, uid, now = Date.now()) => Math.max(0, Math.ceil(((afkHolds.get(`${roomId}:${uid}`) ?? 0) - now) / 60_000));
/** Of these accounts ($1), the owners of an active (approved) agency: Mikrofonda AFK never moves them. */
export const AGENCY_OWNERS_SQL = "SELECT DISTINCT owner_id FROM agencies WHERE owner_id = ANY($1::uuid[]) AND status = 'approved'";
async function activeAgencyOwners(ids) {
  const list = ids.filter((x) => UUID.test(x));
  if (!list.length) return new Set();
  const r = await db.query(AGENCY_OWNERS_SQL, [list]);
  return new Set(r.rows.map((x) => x.owner_id));
}

/**
 * Mikrofonda AFK: each person on a mic with their microphone off and no touch for `minutes` is taken off it (their
 * `seat` attribute emptied, as staff do, rooms.mjs POST /api/rooms/seat), after one warning; the room gets a line.
 */
async function afkSeats(rooms, people, real, minutes, holdMin, now) {
  for (const [k, until] of afkHolds) if (until <= now) afkHolds.delete(k);
  if (!(minutes > 0)) return afkWarned.clear();
  const keep = new Set();
  // Agency owners are never moved (owners, 13 Dec 2026): only those on a mic now, read fresh each count.
  const seated = [...new Set(rooms.flatMap((r) => (people.get(r.id) ?? []).filter((p) => real.has(p.identity) && p.seat !== null && p.seat !== undefined).map((p) => p.identity)))];
  const agencyOwners = await activeAgencyOwners(seated);
  for (const r of rooms) {
    const name = `oda-${r.id}`;
    const rep = reports.get(r.id) ?? new Map();
    const boss = r.boss_id && (r.boss_until === null || new Date(r.boss_until).getTime() > now) ? r.boss_id : null;
    for (const p of people.get(r.id) ?? []) {
      if (!real.has(p.identity)) continue;
      const x = rep.get(p.identity);
      const key = `${r.id}:${p.identity}`;
      // Still waiting after a move and back on a mic (an older app doesn't know the wait): off again.
      const held = afkHolds.get(key);
      const exempt = afkExempt(p.identity, { owner: r.owner, boss, agencyOwners });
      if (held && held > now && p.seat !== null && p.seat !== undefined && !exempt) {
        const done = await writeSeat(name, p.identity, null).catch(() => false);
        if (done) await roomPacket(name, { type: 'afkSeat', user: p.identity, minutes, until: held, again: true });
        continue;
      }
      // On an outside call their mic is off by itself and they can't touch the room: not AFK (owners, 27 Dec 2026).
      if (onCall(r.id, p.identity, now)) continue;
      const act = afkSeatAction({ seat: p.seat, micOn: p.micOn, report: x ? { idleSec: x.idleSec, at: x.at, background: x.background } : null, exempt, minutes, now });
      if (act === 'warn') {
        keep.add(key);
        if (!afkWarned.has(key)) {
          afkWarned.set(key, now);
          await roomPacket(name, { type: 'afkWarn', user: p.identity, left: Math.max(1, Math.ceil(minutes - (x.idleSec * 1000 + (now - x.at)) / 60_000)) });
        }
      } else if (act === 'remove') {
        afkWarned.delete(key);
        // Off the mic: a seat-bound connection loses the right to speak with it (live.mjs writeSeat).
        const done = await writeSeat(name, p.identity, null).catch((e) => (console.error('afk seat move', String(e).slice(0, 200)), false));
        if (done) {
          const until = holdMin > 0 ? now + holdMin * 60_000 : 0;
          if (until) afkHolds.set(key, until);
          await roomPacket(name, { type: 'afkSeat', user: p.identity, minutes, ...(until ? { until } : {}) });
          console.log('afk seat: off the mic', r.id);
        }
      }
    }
  }
  for (const k of afkWarned.keys()) if (!keep.has(k)) afkWarned.delete(k);
}

/** The score of a room as last counted (null before the first count, or a room opened since). */
export const rankOf = (roomId) => scores.get(roomId) ?? null;

/** The pins in force: owner → { position, until, createdAt }. */
export async function activePins(q = db) {
  const r = await q.query('SELECT owner, position, until, created_at FROM room_rank_pins WHERE until IS NULL OR until > now()');
  return new Map(r.rows.map((x) => [x.owner, { position: x.position, until: x.until?.toISOString() ?? null, createdAt: x.created_at.toISOString() }]));
}

let timer = null;
let running = false;
export function startRoomRank() {
  if (timer) return;
  const tick = async () => {
    if (!running) {
      running = true;
      await computeRanks().catch((e) => console.error('room rank', String(e?.message ?? e).slice(0, 300)));
      running = false;
    }
    timer = setTimeout(tick, rankRulesOf(live()).rankEverySec * 1000);
    timer.unref?.();
  };
  timer = setTimeout(tick, 5_000);
  timer.unref?.();
}
export function stopRoomRank() {
  clearTimeout(timer);
  timer = null;
}

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
/** An account from the panel: its id, or its 8-digit number (or a special ID). */
async function ownerOf(v) {
  if (typeof v === 'string' && UUID.test(v)) {
    const r = await db.query('SELECT id, name, public_no FROM users WHERE id = $1 AND deleted_at IS NULL', [v]);
    if (r.rowCount) return r.rows[0];
  }
  const u = typeof v === 'string' || typeof v === 'number' ? await whoIs(String(v)) : null;
  if (!u) throw new HttpError(404, 'Bu numarada kimse yok: oda sahibinin ID’sini kontrol et');
  return u;
}
/** A person from the panel, by their id or their 8-digit number. */
async function userOf(v) {
  if (typeof v === 'string' && UUID.test(v)) {
    const r = await db.query('SELECT id, name, public_no FROM users WHERE id = $1 AND deleted_at IS NULL', [v]);
    if (r.rowCount) return r.rows[0];
  }
  const u = typeof v === 'string' || typeof v === 'number' ? await whoIs(String(v).trim()) : null;
  if (!u) throw new HttpError(404, 'Bu ID’de kimse yok: kişinin ID’sini kontrol et');
  return u;
}
const audit = (c, actor, action, target, detail, ip) => c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5)', [actor, action, target, JSON.stringify(detail), ip]);

/** Every open room with its score and parts, the pins (open room or not), for the panel. */
async function panelView() {
  const pins = await db.query(
    `SELECT p.owner, p.position, p.until, p.note, p.created_at, u.name, u.public_no, c.name AS by_name,
            (SELECT r.id FROM rooms r WHERE r.owner = p.owner AND r.closed_at IS NULL LIMIT 1) AS room
       FROM room_rank_pins p JOIN users u ON u.id = p.owner JOIN users c ON c.id = p.created_by
      ORDER BY p.position, p.created_at`,
  );
  const rooms = await db.query(
    `SELECT r.id, r.title, r.owner, u.name AS owner_name, u.public_no, k.score, k.parts, k.counts, k.computed_at,
            (SELECT count(*)::int FROM room_presence p WHERE p.room = 'oda-' || r.id::text) AS listeners
       FROM rooms r JOIN users u ON u.id = r.owner LEFT JOIN room_rank k ON k.room_id = r.id
      WHERE r.closed_at IS NULL AND u.deleted_at IS NULL
      ORDER BY k.score DESC NULLS LAST, r.created_at DESC LIMIT 300`,
  );
  const grants = await db.query(
    `SELECT g.user_id, g.note, g.created_at, u.name, u.public_no, c.name AS by_name,
            (SELECT r.id FROM rooms r WHERE r.owner = g.user_id AND r.closed_at IS NULL LIMIT 1) AS room
       FROM room_open_grants g JOIN users u ON u.id = g.user_id JOIN users c ON c.id = g.created_by
      ORDER BY g.created_at DESC`,
  );
  const live_ = new Set(pins.rows.filter((p) => !p.until || p.until > new Date()).map((p) => p.owner));
  return {
    rooms: rooms.rows.map((x) => ({
      id: x.id,
      title: x.title,
      owner: { id: x.owner, name: x.owner_name, publicNo: x.public_no === null ? null : String(x.public_no) },
      score: x.score ?? null,
      parts: x.parts ?? null,
      counts: x.counts ?? null,
      listeners: x.listeners,
      pinned: live_.has(x.owner),
      computedAt: x.computed_at?.toISOString() ?? null,
    })),
    pins: pins.rows.map((p) => ({
      owner: { id: p.owner, name: p.name, publicNo: p.public_no === null ? null : String(p.public_no) },
      position: p.position,
      until: p.until?.toISOString() ?? null,
      expired: !!p.until && p.until <= new Date(),
      note: p.note,
      by: p.by_name,
      createdAt: p.created_at.toISOString(),
      room: p.room ?? null,
    })),
    // Oda açma izni (owners, 5 Dec 2026): who may open a room without the Cömertlik level (rooms.mjs mayOpenRoom).
    openGrants: grants.rows.map((g) => ({
      user: { id: g.user_id, name: g.name, publicNo: g.public_no === null ? null : String(g.public_no) },
      note: g.note,
      by: g.by_name,
      createdAt: g.created_at.toISOString(),
      room: g.room ?? null,
    })),
    parts: RANK_PARTS,
    rules: rankRulesOf(live()),
    computedAt: computedAt?.toISOString() ?? null,
    presence: presenceTracked(),
  };
}

/**
 * The talk the phones reported after `since` (ms), room by room (Aile Faz 3: talking with family in a family room,
 * family-score.mjs). Who was really in the room the caller checks against presence.
 */
export function talkReports(since) {
  const out = [];
  for (const [room, m] of reports) for (const [user, x] of m) for (const t of x.talk) if (t.at > since) out.push({ room, user, sec: t.sec });
  return out;
}

/** Whether `uid` is in the room's voice room now (LiveKit's webhooks, else its own word); false when it can't be told. */
async function inVoice(roomId, uid) {
  if ((await db.query('SELECT 1 FROM room_presence WHERE room = $1 AND identity = $2', [`oda-${roomId}`, uid])).rowCount) return true;
  if (!env.LIVEKIT_API_URL) return false;
  return (await voiceParticipants(`oda-${roomId}`).catch(() => [])).some((p) => p.identity === uid);
}

export const roomRankRoutes = {
  /** A phone in a room says what it did in about the last minute; counted at the next count, never trusted alone. */
  async 'POST /api/rooms/activity'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = roomIdOf(b.room);
    if (!room) throw new HttpError(400, 'Geçersiz oda');
    limit(`rank-activity:${me.id}`, 6, 'Çok sık');
    const talk = Math.min(REPORT_MAX_TALK, Math.max(0, int(b.talkSec, 0, 3600) ?? 0));
    const chats = Math.max(0, int(b.chats, 0, 10_000) ?? 0);
    if (!reports.has(room)) reports.set(room, new Map());
    const m = reports.get(room);
    const now = Date.now();
    const x = m.get(me.id) ?? { talk: [], chats: [], idleSec: 0, background: false, at: 0 };
    // Two reports closer than 20 s are one minute's: the second adds no talk (a phone can't send its talk twice).
    if (talk > 0 && now - x.at >= 20_000) x.talk.push({ at: now, sec: talk });
    if (chats > 0) x.chats.push(now);
    // Seconds since the phone's last touch; `idle: true` (an early build) is as idle as can be.
    x.idleSec = b.idle === true ? 86_400 : Math.max(0, int(b.idleSec, 0, 86_400) ?? 0);
    x.background = b.background === true;
    x.at = now;
    // Holds a place only for someone who was in the room when the call came: else anyone could say it to get into a full one.
    noteCall(room, me.id, b.onCall === true && (onCall(room, me.id, now) || (await inVoice(room, me.id))), now);
    // "Aramada değilim": what their phone had wrongly taken for a call (app lib/outside-call); only the log keeps it.
    if (typeof b.notCall === 'string' && /^[\w .+-]{1,120}$/.test(b.notCall)) console.log('not on a call:', me.id, b.notCall);
    // Two hours of reports at most (the widest window is the voice and chat ones, minutes).
    x.talk = x.talk.filter((t) => now - t.at <= 2 * 60 * 60_000).slice(-150);
    x.chats = x.chats.filter((t) => now - t <= 2 * 60 * 60_000).slice(-150);
    m.set(me.id, x);
    return { ok: true };
  },

  async 'GET /api/admin/room-rank'(req) {
    await admin(req);
    return panelView();
  },

  async 'POST /api/admin/room-rank/recompute'(req) {
    await admin(req);
    await computeRanks();
    return panelView();
  },

  async 'POST /api/admin/room-rank/pin'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const owner = await ownerOf(b.owner);
    const position = int(b.position, 1, 100);
    if (!position) throw new HttpError(400, 'Sıra 1 ile 100 arasında olmalı');
    let until = null;
    if (b.until !== undefined && b.until !== null && b.until !== '') {
      const t = new Date(b.until);
      if (Number.isNaN(t.getTime()) || t <= new Date()) throw new HttpError(400, 'Bitiş zamanı ileride olmalı');
      until = t;
    }
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, 200) : '';
    const out = await tx(async (c) => {
      const before = (await c.query('SELECT position, until, note FROM room_rank_pins WHERE owner = $1', [owner.id])).rows[0] ?? null;
      const r = await c.query(
        `INSERT INTO room_rank_pins (owner, position, until, note, created_by) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (owner) DO UPDATE SET position = EXCLUDED.position, until = EXCLUDED.until, note = EXCLUDED.note, created_by = EXCLUDED.created_by, created_at = now()
         RETURNING position, until, note`,
        [owner.id, position, until, note, a.id],
      );
      await audit(c, a.id, 'room_rank.pin', owner.id, { before, after: { position, until: until?.toISOString() ?? null, note } }, clientIp(req));
      return r.rows[0];
    });
    return { pin: { owner: { id: owner.id, name: owner.name, publicNo: owner.public_no === null || owner.public_no === undefined ? null : String(owner.public_no) }, position: out.position, until: out.until?.toISOString() ?? null, note: out.note } };
  },

  /**
   * Oda açma izni (owners, 5 Dec 2026): this person, by their ID, may open a room of their own without the Cömertlik
   * level (rooms.mjs mayOpenRoom), e.g. the management's support room. Given again: the note is updated.
   */
  async 'POST /api/admin/room-rank/allow'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const who = await userOf(b.user);
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, 200) : '';
    await tx(async (c) => {
      const before = (await c.query('SELECT note FROM room_open_grants WHERE user_id = $1', [who.id])).rows[0] ?? null;
      await c.query(
        `INSERT INTO room_open_grants (user_id, note, created_by) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET note = EXCLUDED.note`,
        [who.id, note, a.id],
      );
      await audit(c, a.id, 'room_open.allow', who.id, { before, after: { note } }, clientIp(req));
    });
    return { grant: { user: { id: who.id, name: who.name, publicNo: who.public_no === null || who.public_no === undefined ? null : String(who.public_no) }, note } };
  },

  /** Taking the permission back. A room they opened stays; one they owned once they may open again (mayOpenRoom). */
  async 'POST /api/admin/room-rank/disallow'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const who = await userOf(b.user);
    await tx(async (c) => {
      const before = (await c.query('DELETE FROM room_open_grants WHERE user_id = $1 RETURNING note', [who.id])).rows[0];
      if (!before) throw new HttpError(404, 'Bu kişinin oda açma izni yok');
      await audit(c, a.id, 'room_open.disallow', who.id, { before, after: null }, clientIp(req));
    });
    return { ok: true };
  },

  async 'POST /api/admin/room-rank/unpin'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const owner = await ownerOf(b.owner);
    await tx(async (c) => {
      const before = (await c.query('DELETE FROM room_rank_pins WHERE owner = $1 RETURNING position, until, note', [owner.id])).rows[0];
      if (!before) throw new HttpError(404, 'Bu oda sabitlenmemiş');
      await audit(c, a.id, 'room_rank.unpin', owner.id, { before, after: null }, clientIp(req));
    });
    return { ok: true };
  },
};
