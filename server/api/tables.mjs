// Oyun masası (owners, 2 Dec 2026; docs/MASA_OYUNLARI.md): the one free game table a room may have: Okey, Pişti,
// Batak, Ludo or Fiske (tables/rules.mjs). No stake, no prize, no points kept: nothing here touches money. The server deals with a
// secure random, checks every move (seat, turn, rules) and sends each person only what they may see: a hand goes to
// its own seat alone.
//
//   GET  /api/tables?room=&watch=1                                     → { brief, table }   (null: none)
//     brief: what the whole room knows of it; table: the view of someone seated, or of the open screen (watch=1)
//   POST /api/tables { room, action, game?, options?, seat?, move? }   → { brief, table }
//     open { game, options? }  room staff; options: Okey and Batak { hands }, Pişti { seats: 2 | 4, to }, Ludo
//                              { seats: 2 | 4, pieces: 2 | 4, rockets?: 4 }, Fiske { seats: 2 | 4 }
//     join { seat? }           anyone in the room; into a running hand too, in a bot's seat
//     start                    whoever opened it, staff, or the first one seated once the opener left; bots fill up
//     move { move }            Okey { draw: 'pile' | 'side' } then { discard } · Pişti { card } · Batak { bid },
//                              { trump }, { card } · Ludo { roll: 1 }, { piece } · Fiske { x, a, p }
//     again                    a seated person, after a hand: the next one at once (it also starts by itself)
//     leave, close (as start)
//
// Clocks: one timer per table being played, in this process. A bot plays BOT_MS after the last move (and after the
// pause the phones need to show it), a person has their game's turnMs and then the table plays for them; after two of
// those in a row a bot takes the seat. The next hand of an unfinished match is dealt after NEXT_MS. With nobody left at
// it a table is deleted, so bots never play alone. The move itself is always checked under the row's lock against the
// row's own times, so a second process or a late timer can't play twice.
//
// Packets (LiveKit data, app lib/live/room-bus 'gtable'): the whole room hears only that a table opened, changed its
// people, started, ended or closed ({ brief }); the moves go to the seated and to whoever has the table open (read in
// the last WATCH_MS; the open screen reads again every 25 s), each with their own view ({ table }).
//
// The switch `tables` (Canlı ayarlar › Kapalı özellikler) stops new tables, seats and hands; a hand being played ends.
import crypto from 'node:crypto';

import { HttpError, auth, db, env, limit, readJson, tx } from './core.mjs';
import { assertOn, isOn } from './features.mjs';
import { presenceTracked, roomPacket, roomPacketTo } from './live.mjs';
import { inRoom } from './room-social.mjs';
import { liveKitName, rankOf, roomRow } from './rooms.mjs';
import { TABLE_GAMES, autoPlay, botMs, knownTable, leave, openTable, people, play, sameClock, sit, start, tableOptions, turnMs, viewOf } from './tables/rules.mjs';

const rnd = (n) => crypto.randomInt(n);
const ms = (name, fallback) => {
  const n = Number(env[name] ?? fallback);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
/** How long a bot takes. Tests shorten the clocks. */
const BOT_MS = ms('TABLE_BOT_MS', 1_100);
const NEXT_MS = ms('TABLE_NEXT_MS', 9_000);
const TURN_MS = ms('TABLE_TURN_MS', 0);
const WATCH_MS = 45_000;
/** Tables played at once on the whole server: the processor and LiveKit carry about a packet a second for each. */
const MAX_TABLES = ms('TABLES_MAX', 150);
const ACTIONS = ['open', 'join', 'start', 'move', 'again', 'leave', 'close'];

const no = (code, text) => {
  throw new HttpError(code, text);
};
const at = (d) => new Date(d).getTime();
const clockOf = (t) => TURN_MS || turnMs(t);

// --- The room and who may be at its table ------------------------------------------------------------------------
async function openRoom(id, uid) {
  const room = await roomRow(id);
  if (room.closed_at) no(404, 'Oda kapalı');
  const ban = await db.query('SELECT 1 FROM room_bans WHERE room_id = $1 AND user_id = $2 AND (until IS NULL OR until > now())', [room.id, uid]);
  if (ban.rowCount) no(403, 'Bu odaya giriş yasağın var');
  return room;
}

/** Refused unless they are in the room's voice: as the webhooks say, else as LiveKit itself does (a webhook can be late). */
async function mustBeHere(roomId, uid) {
  const seen = await db.query('SELECT 1 FROM room_presence WHERE room = $1 AND identity = $2', [liveKitName(roomId), uid]);
  if (seen.rowCount) return;
  const { mics, people: here } = await inRoom(roomId);
  if ((mics || presenceTracked()) && !here.has(uid)) no(403, 'Masa için önce odaya gir');
}

/** True when `uid` and anyone seated block each other (either way). */
async function blockedWith(c, uid, seated) {
  if (!seated.length) return false;
  const r = await c.query('SELECT 1 FROM blocks WHERE (blocker = $1 AND blocked = ANY($2::uuid[])) OR (blocked = $1 AND blocker = ANY($2::uuid[])) LIMIT 1', [uid, seated]);
  return r.rowCount > 0;
}

// --- The row -------------------------------------------------------------------------------------------------------
/** The room's table. One an older version left in a state this one can't play counts as none. */
async function tableRow(c, roomId, lock = '') {
  const row = (await c.query(`SELECT * FROM game_tables WHERE room_id = $1 ${lock}`, [roomId])).rows[0];
  return row && knownTable(row.state) ? row : undefined;
}

/** Saves `state`. `turn`: the turn's clock starts now; `acted`: a move was made (a bot's clock). Nobody left: deleted. */
async function save(c, row, state, { turn = true, acted = true } = {}) {
  if (!people(state).length) {
    await c.query('DELETE FROM game_tables WHERE room_id = $1', [row.room_id]);
    return null;
  }
  const r = await c.query(
    `UPDATE game_tables SET state = $2, players = $3, version = version + 1,
            turn_at = CASE WHEN $4 THEN now() ELSE turn_at END, acted_at = CASE WHEN $5 THEN now() ELSE acted_at END
      WHERE room_id = $1 RETURNING *`,
    [row.room_id, JSON.stringify(state), people(state), turn, acted],
  );
  return r.rows[0];
}

/** Someone sat down or got up: the clock starts again only when the seat on turn changed hands. */
const seatTurn = (before, after) => ({ acted: false, turn: before.seats[before.turn] !== after.seats[after.turn] });

/** When the table acts by itself next (ms), or null. */
function dueAt(row) {
  const t = row.state;
  const acted = at(row.acted_at) + (t.pause ?? 0);
  if (t.status === 'over') return t.done ? null : acted + NEXT_MS;
  if (t.status !== 'playing') return null;
  const bot = acted + botMs(t, BOT_MS);
  return t.seats[t.turn] === null ? bot : Math.max(at(row.turn_at) + (t.pause ?? 0) + clockOf(t), bot);
}

// --- What each person gets -----------------------------------------------------------------------------------------
async function seatsOf(c, seats) {
  const r = await c.query('SELECT id, name, avatar_url FROM users WHERE id = ANY($1::uuid[])', [seats.filter(Boolean)]);
  const by = new Map(r.rows.map((x) => [x.id, x]));
  return seats.map((id, i) => (id ? { id, name: by.get(id)?.name ?? 'Üye', avatarUrl: by.get(id)?.avatar_url ?? null } : { bot: true, name: `Bot ${i + 1}` }));
}

/** The table as everyone sees it; `forSeat` adds one seat's own cards. */
async function shared(c, row) {
  const t = row.state;
  const due = dueAt(row);
  const seats = await seatsOf(c, t.seats);
  return {
    room: row.room_id,
    version: Number(row.version),
    game: row.game,
    name: TABLE_GAMES[row.game].name,
    opts: t.opts,
    status: t.status,
    turn: t.turn,
    hand: t.hand,
    scores: t.scores,
    done: t.done,
    winners: t.winners,
    // Before the first hand an empty seat is empty; later a bot sits in it.
    seats: t.status === 'waiting' ? seats.map((s) => (s.bot ? null : s)) : seats,
    openedBy: row.opened_by,
    turnMs: clockOf(t),
    // Left of the person's turn, or until the next hand.
    leftMs: due !== null && (t.status === 'over' || t.seats[t.turn] !== null) ? Math.max(0, due - Date.now()) : null,
  };
}
const forSeat = (base, row, seat) => ({ ...base, mySeat: seat, ...viewOf(row.state, seat) });

const briefOf = (row) => row && { game: row.game, name: TABLE_GAMES[row.game].name, status: row.state.status, seats: row.state.seats.length, people: people(row.state).length, openedBy: row.opened_by };

/** room id → (person id → until): who has the table open without sitting at it. */
const watchers = new Map();
function watch(roomId, uid) {
  const m = watchers.get(roomId) ?? watchers.set(roomId, new Map()).get(roomId);
  m.set(uid, Date.now() + WATCH_MS);
}
function watching(roomId) {
  const m = watchers.get(roomId);
  if (!m) return [];
  for (const [uid, until] of m) if (until < Date.now()) m.delete(uid);
  if (!m.size) watchers.delete(roomId);
  return [...m.keys()];
}

/** Tells the phones, after the change is saved; best effort, never slows or fails the request. `base`: shared(row), when the caller has it. */
async function tell(row, brief, base) {
  const name = liveKitName(row.room_id);
  if (brief) roomPacket(name, { type: 'gtable', room: row.room_id, version: Number(row.version), brief: briefOf(row) });
  base ??= await shared(db, row);
  const seated = row.state.seats;
  seated.forEach((uid, seat) => uid && roomPacketTo(name, [uid], { type: 'gtable', room: row.room_id, version: base.version, table: forSeat(base, row, seat) }));
  const others = watching(row.room_id).filter((uid) => !seated.includes(uid));
  if (others.length) roomPacketTo(name, others, { type: 'gtable', room: row.room_id, version: base.version, table: forSeat(base, row, -1) });
}
const tellGone = (roomId) => {
  watchers.delete(roomId);
  roomPacket(liveKitName(roomId), { type: 'gtable', room: roomId, version: Date.now(), brief: null });
};
/** After a change: the packets and the next clock. `row` null: the table is gone. */
function changed(roomId, row, brief, base) {
  if (!row) {
    disarm(roomId);
    tellGone(roomId);
    return;
  }
  arm(row);
  tell(row, brief, base).catch((e) => console.error('table packets', roomId, String(e).slice(0, 200)));
}

// --- The clocks ------------------------------------------------------------------------------------------------------
const timers = new Map();
let stopped = false;
function disarm(roomId) {
  clearTimeout(timers.get(roomId));
  timers.delete(roomId);
}
function armIn(roomId, wait) {
  disarm(roomId);
  if (!stopped) timers.set(roomId, setTimeout(() => void tick(roomId), wait).unref());
}
function arm(row) {
  const due = dueAt(row);
  if (due === null) disarm(row.room_id);
  else armIn(row.room_id, Math.max(0, due - Date.now()));
}

/** The table's own move: a bot's, a run-out turn's, or the next hand. */
async function tick(roomId) {
  timers.delete(roomId);
  try {
    const out = await tx(async (c) => {
      const row = await tableRow(c, roomId, 'FOR UPDATE');
      if (!row) return undefined;
      if ((await c.query('SELECT 1 FROM rooms WHERE id = $1 AND closed_at IS NOT NULL', [roomId])).rowCount) {
        await c.query('DELETE FROM game_tables WHERE room_id = $1', [roomId]);
        return { row: null };
      }
      const due = dueAt(row);
      // Someone was quicker, or the clocks of two machines differ a little.
      if (due === null || due > Date.now() + 20) return { row, same: true };
      const t = row.state;
      if (t.status === 'over') {
        // Switched off: the match waits; `again` says why.
        if (!isOn('tables')) return { row, same: true, hold: true };
        return { row: await save(c, row, start(t, rnd)), brief: true };
      }
      const next = autoPlay(t, rnd);
      // Someone whose seat a bot just took still has the table open: they hear it like a watcher.
      people(t).forEach((uid) => next.seats.includes(uid) || watch(roomId, uid));
      return { row: await save(c, row, next, { turn: !sameClock(t, next, true) }), brief: next.status !== t.status || people(next).length !== people(t).length };
    });
    if (out === undefined) return;
    if (out.same) {
      if (!out.hold) arm(out.row);
      return;
    }
    changed(roomId, out.row, out.brief);
  } catch (e) {
    console.error('table tick', roomId, String(e?.stack ?? e).slice(0, 400));
    armIn(roomId, 5_000);
  }
}

/** On start: the tables left being played go on (a new version's deploy, a restart). */
export async function startTables() {
  stopped = false;
  try {
    const r = await db.query("SELECT * FROM game_tables WHERE state->>'status' IN ('playing', 'over') AND acted_at > now() - interval '1 day'");
    // A little apart: after a long stop they are all due at once.
    r.rows.filter((row) => knownTable(row.state)).forEach((row, i) => dueAt(row) !== null && armIn(row.room_id, Math.max(dueAt(row) - Date.now(), 2_000 + i * 50)));
  } catch (e) {
    console.error('tables start', String(e).slice(0, 200));
  }
}
export function stopTables() {
  stopped = true;
  for (const id of [...timers.keys()]) disarm(id);
}

// --- The routes ------------------------------------------------------------------------------------------------------
export const tableRoutes = {
  async 'GET /api/tables'(req, url) {
    const me = await auth(req);
    limit(`tables:${me.id}`, 90, 'Çok hızlı yeniliyorsun, biraz bekle');
    const room = await openRoom(url.searchParams.get('room'), me.id);
    const row = await tableRow(db, room.id);
    if (!row) return { brief: null, table: null };
    if (!timers.has(room.id)) arm(row);
    const seat = row.state.seats.indexOf(me.id);
    if (url.searchParams.get('watch') === '1') {
      if (seat < 0) await mustBeHere(room.id, me.id);
      watch(room.id, me.id);
    } else if (seat < 0) return { brief: briefOf(row), table: null };
    return { brief: briefOf(row), table: forSeat(await shared(db, row), row, seat) };
  },

  async 'POST /api/tables'(req) {
    const me = await auth(req);
    limit(`table:${me.id}`, 120, 'Çok hızlı oynuyorsun, biraz bekle');
    const b = await readJson(req);
    const { action } = b;
    if (!ACTIONS.includes(action)) no(400, 'Geçersiz işlem');
    // Getting up always works: banned meanwhile, the room closed.
    const room = action === 'leave' ? await roomRow(b.room) : await openRoom(b.room, me.id);
    const staff = (await rankOf(room, me.id)) > 0;
    if (['open', 'join', 'start', 'again'].includes(action)) assertOn('tables');
    if (action === 'open' || action === 'join') await mustBeHere(room.id, me.id);
    if (action === 'open') {
      if (typeof b.game !== 'string' || !Object.hasOwn(TABLE_GAMES, b.game)) no(400, 'Geçersiz oyun');
      if (!staff) no(403, 'Masayı oda sahibi veya yöneticiler açar');
      if (!tableOptions(b.game, b.options)) no(400, 'Geçersiz oyun ayarı');
    }
    const out = await tx((c) => act(c, me.id, room.id, staff, b));
    // One read of the seats' names for the packets and this answer (it used to be one each).
    const base = out.row ? await shared(db, out.row) : null;
    if (!out.same) changed(room.id, out.row, out.brief, base);
    if (out.row && b.action !== 'leave') watch(room.id, me.id);
    return { brief: briefOf(out.row ?? null), table: out.row ? forSeat(base, out.row, out.row.state.seats.indexOf(me.id)) : null };
  },
};

/** One action on the room's table, its row locked. → { row (null: gone), brief?, same? } */
async function act(c, uid, roomId, staff, b) {
  // Two people opening a table at the same time: the room's row is the lock when there is no table row yet.
  if (b.action === 'open') await c.query('SELECT 1 FROM rooms WHERE id = $1 FOR UPDATE', [roomId]);
  const row = await tableRow(c, roomId, 'FOR UPDATE');
  if (b.action === 'open') {
    if (row && people(row.state).length && !row.state.done) no(409, `Odada açık bir ${TABLE_GAMES[row.game].name} masası var`);
    // Tables nobody touched for a day go (every room's, a few at a time).
    await c.query("DELETE FROM game_tables WHERE room_id IN (SELECT room_id FROM game_tables WHERE acted_at < now() - interval '1 day' LIMIT 100 FOR UPDATE SKIP LOCKED)");
    const n = await c.query('SELECT count(*)::int AS n FROM game_tables');
    if (n.rows[0].n >= MAX_TABLES) no(503, 'Şu an çok fazla masa açık; biraz sonra tekrar dene');
    const state = openTable(b.game, tableOptions(b.game, b.options), uid);
    const r = await c.query(
      `INSERT INTO game_tables (room_id, game, opened_by, players, state, version) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (room_id) DO UPDATE SET game = $2, opened_by = $3, players = $4, state = $5,
             version = greatest($6, game_tables.version + 1), turn_at = now(), acted_at = now(), created_at = now()
       RETURNING *`,
      [roomId, b.game, uid, people(state), JSON.stringify(state), Date.now()],
    );
    return { row: r.rows[0], brief: true };
  }
  if (!row) {
    if (b.action === 'leave' || b.action === 'close') return { row: null, same: true };
    no(404, 'Odada açık masa yok');
  }
  const t = row.state;
  const seat = t.seats.indexOf(uid);
  // Whoever opened it, the room's staff, or the first one seated once the opener has left the table.
  const host = row.opened_by === uid || staff || (seat >= 0 && !t.seats.includes(row.opened_by) && people(t)[0] === uid);
  const done = async (next, how, brief) => (typeof next === 'string' ? no(409, next) : { row: await save(c, row, next, how), brief });
  switch (b.action) {
    case 'close':
      if (!host) no(403, 'Masayı açan veya oda yönetimi kapatır');
      await c.query('DELETE FROM game_tables WHERE room_id = $1', [roomId]);
      return { row: null };
    case 'join': {
      if (seat >= 0) return { row, same: true };
      if (await blockedWith(c, uid, people(t))) no(403, 'Bu masaya oturamazsın');
      const next = sit(t, uid, b.seat);
      return done(next, typeof next === 'string' ? {} : seatTurn(t, next), true);
    }
    case 'leave': {
      if (seat < 0) return { row, same: true };
      const next = leave(t, uid);
      return done(next, seatTurn(t, next), true);
    }
    case 'start':
      if (!host) no(403, 'Oyunu masayı açan veya oda yönetimi başlatır');
      if (t.status !== 'waiting') no(409, 'Oyun zaten başladı');
      if (seat < 0 && !people(t).length) no(409, 'Önce masaya otur');
      return done(start(t, rnd), {}, true);
    case 'again':
      if (seat < 0) no(403, 'Bu masada oturmuyorsun');
      if (t.status !== 'over') return { row, same: true };
      return done(start(t, rnd), {}, true);
    default: {
      const next = play(t, uid, b.move, rnd);
      return done(next, typeof next === 'string' ? {} : { turn: !sameClock(t, next, false) }, next.status !== t.status);
    }
  }
}
