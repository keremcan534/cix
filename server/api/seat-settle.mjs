// Bir mikrofonda tek kişi, her uygulama sürümüyle (owners, 13 Dec 2026: B 2 numarada oturuyordu,
// odadaki herkes orada A'yı görüyordu; B'nin telefonu kendini gösterdi, ötekiler onu hiç görmedi).
//
// A phone with an older voice token (every app so far: live.mjs GET /token without seats=1) writes which mic it sits
// on as its own `seat` attribute, straight to LiveKit. The server's seat turn (rooms.mjs inTurn) only covers the mics
// it is asked for; a phone that sits from its own screen (an older app), or puts its mic back after a reconnect, can
// write a mic someone else holds. Then each phone drew a different person there, and gifts, cilve and PK points went
// to whoever that phone drew.
//
// So every SEAT_SETTLE_MS (3 s; 0 = off) the server reads each open room's people from LiveKit and, where two or more
// claim one mic, keeps one and writes the others off it (`seat` ""), in the room's seat turn; whoever sits on a locked
// mic comes off it too (14 Dec 2026: their phone showed them seated, every other phone the lock and them in the Balkon). Their phone follows the
// server's write, as for an admin's "Mikrofondan indir" (app lib/livekit-engine seatFromServer): this needs no new app.
// Who keeps it: the room owner on mic 0 (the one there goes to a free mic: seat-settle-rules.mjs crownBumpSeat); else whoever the server last knew alone on it (sat there first, or was given
// it by the server: noteSeat); else, as every phone draws it (app lib/live/seat-claims), the one whose mic is on, then
// who came into the room first, then the lower id.
//
// Someone who dropped out during an outside call (call-hold.mjs) writes their old mic again when they are back. Still
// empty, it is theirs. Taken meanwhile, whoever sits there stays and they go to a free mic, the Balkon only when there
// is none (owners, 31 Dec 2026; before, the mic was refused to everyone while every phone drew it empty).
import { HOLD_MS, callersOf, onCall } from './call-hold.mjs';
import { db, env } from './core.mjs';
import { listVoiceRooms, roomPacket, voiceParticipantsDetail, writeSeat } from './live.mjs';
import { sweepMicGuests } from './mic-guests.mjs';
import { rulesOf } from './room-rules.mjs';
import { inTurn, unlockCrown } from './rooms.mjs';
import { roomRights } from './sanctions.mjs';
import { crownBumpSeat, freeMic, layoutMics, seatClashes } from './seat-settle-rules.mjs';

const ROOM = /^oda-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** room name → (mic → identity) the server last saw alone on it, or put there itself. */
const holders = new Map();

/** room name → identity → when they were first missed: off their mic during an outside call, not settled since. */
const dropped = new Map();
function noteDrop(room, identity) {
  if (!onCall(room.slice(4), identity)) return;
  if (!dropped.has(room)) dropped.set(room, new Map());
  if (!dropped.get(room).has(identity)) dropped.get(room).set(identity, Date.now());
}
function clearDrop(room, identity) {
  const m = dropped.get(room);
  if (m?.delete(identity) && !m.size) dropped.delete(room);
}
/** Who dropped during an outside call and isn't settled again; forgotten HOLD_MS after. */
function droppedOf(room) {
  for (const [id, at] of dropped.get(room) ?? []) if (Date.now() - at > HOLD_MS) clearDrop(room, id);
  return new Set(dropped.get(room)?.keys());
}

/** The server put `identity` on `seat` (null: off its mic) in `room` (live.mjs writeSeat through rooms.mjs seatWrite). */
export function noteSeat(room, identity, seat) {
  let m = holders.get(room);
  const was = seat === null ? undefined : m?.get(seat);
  if (was && was !== identity) noteDrop(room, was);
  clearDrop(room, identity);
  for (const [s, id] of m ?? []) if (id === identity) m.delete(s);
  if (seat === null) return;
  if (!m) holders.set(room, (m = new Map()));
  m.set(seat, identity);
}

/** The room's locked mics (rooms.mjs lock | unlock), as numbers. */
async function lockedSeats(roomId) {
  const r = await db.query('SELECT locked_seats FROM rooms WHERE id = $1', [roomId]);
  return new Set((r.rows[0]?.locked_seats ?? []).map(Number));
}

/** Nobody is in the voice room: no mic has a holder. */
function forgetEmpty(name) {
  for (const id of holders.get(name)?.values() ?? []) noteDrop(name, id);
  holders.delete(name);
}

/** One room: two on one mic leaves one, and nobody stays on a locked mic. Returns how many were written off a mic. */
export async function settleRoom(name) {
  const m = ROOM.exec(name);
  if (!m) return 0;
  const people = await voiceParticipantsDetail(name);
  if (!people?.length) {
    forgetEmpty(name);
    return 0;
  }
  const known = holders.get(name) ?? new Map();
  // The mics the server knew before this look (where the owner sat before they wrote themself onto mic 0).
  const before = new Map(known);
  // Who sits alone on a mic now is its holder from here on; a mic nobody claims has none.
  const claims = new Map();
  for (const p of people) if (p.seat !== null) claims.set(p.seat, (claims.get(p.seat) ?? 0) + 1);
  // Whoever is gone holds no mic; one gone during an outside call is remembered for their return.
  const here = new Set(people.map((p) => p.identity));
  for (const [s, id] of [...known]) {
    if (!here.has(id)) noteDrop(name, id);
    if (!claims.has(s) || !here.has(id)) known.delete(s);
  }
  for (const p of people)
    if (p.seat !== null && claims.get(p.seat) === 1) {
      known.set(p.seat, p.identity);
      clearDrop(name, p.identity);
    }
  holders.set(name, known);
  // Someone on a locked mic (their phone wrote it itself, or the mic was locked under them): every other phone draws
  // the lock and them in the Balkon while their own shows them seated (owners, 14 Dec 2026). They come off it.
  const locked = await lockedSeats(m[1]);
  const onLocked = people.some((p) => p.seat !== null && locked.has(p.seat));
  if (!onLocked && ![...claims.values()].some((n) => n > 1)) return 0;
  // A clash: read again in the room's seat turn, so a mic the server is giving right now is settled after it.
  return inTurn(m[1], async () => {
    const now = await voiceParticipantsDetail(name);
    const room = (await db.query('SELECT owner::text, layout_id, mic_count, rules FROM rooms WHERE id = $1', [m[1]])).rows[0];
    const owner = room?.owner ?? null;
    let off = 0;
    const lockedNow = await lockedSeats(m[1]);
    for (const p of now ?? []) {
      if (p.seat === null || !lockedNow.has(p.seat)) continue;
      // The owner on their own locked crowned mic (their phone sat them there on entering the room): the lock comes
      // off rather than the owner (rooms.mjs unlockCrown).
      if (p.seat === 0 && p.identity === owner) {
        await unlockCrown(m[1], owner).catch((e) => console.error('seat settle', name, String(e).slice(0, 200)));
        lockedNow.delete(0);
        continue;
      }
      try {
        if (await writeSeat(name, p.identity, null)) off++;
        noteSeat(name, p.identity, null);
        console.log('seat settle', name, 'mic', p.seat, 'locked, off 1');
      } catch (e) {
        console.error('seat settle', name, String(e).slice(0, 200));
      }
      p.seat = null;
    }
    const taken = new Set();
    const back = droppedOf(name);
    for (const [seat, [keep, ...rest]] of seatClashes(now ?? [], holders.get(name) ?? known, owner, back)) {
      for (const id of rest) {
        try {
          // The owner came back to their crowned mic (their phone wrote it itself): the one there goes to a free mic,
          // as with the server's own take (rooms.mjs ownerBump), the Balkon only when none is known free.
          const crown = seat === 0 && keep === owner;
          let to = null;
          if (crown) {
            const ownerWas = [...before].find(([s, who]) => who === owner && s !== 0)?.[0] ?? null;
            to = crownBumpSeat(now ?? [], lockedNow, ownerWas, taken);
          } else if (back.has(id) && (await roomRights(m[1], id)).mic) {
            // Back from an outside call, their mic taken meanwhile: a free one, as if they had never left.
            to = freeMic(now, id, { mics: layoutMics(room?.layout_id), classic: room?.mic_count, locked: lockedNow, taken, kept: rulesOf(room?.rules).ownerSeatOnly });
          }
          let done = await writeSeat(name, id, to);
          if (!done && to !== null) done = await writeSeat(name, id, (to = null));
          if (!done) continue;
          if (to === null) off++;
          else {
            taken.add(to);
            noteSeat(name, id, to);
          }
          if (crown) await roomPacket(name, { type: 'ownerSeat', user: id, seat: to });
        } catch (e) {
          console.error('seat settle', name, String(e).slice(0, 200));
        }
      }
      noteSeat(name, keep, seat);
      console.log('seat settle', name, 'mic', seat, 'kept 1, off', rest.length);
    }
    return off;
  });
}

/** Every open server room once. */
export async function settleSeats() {
  let off = 0;
  const open = await listVoiceRooms(5_000);
  const names = new Set(open.map((x) => x.name));
  for (const n of [...holders.keys()]) if (!names.has(n)) forgetEmpty(n);
  for (const x of open) {
    if (!ROOM.test(x.name)) continue;
    // One person can't clash; looked at only while someone of the room is on an outside call, to see them drop.
    if (x.people < 2 && !callersOf(x.name.slice(4)).length) continue;
    off += await settleRoom(x.name).catch((e) => (console.error('seat settle', x.name, String(e).slice(0, 200)), 0));
  }
  return off;
}

let timer = null;
/** SEAT_SETTLE_MS: how often (default 3 s; 0 turns it off; tests run it often). One run at a time. */
export function startSeatSettle() {
  if (timer || !env.LIVEKIT_API_URL) return;
  const every = env.SEAT_SETTLE_MS === undefined || env.SEAT_SETTLE_MS === '' ? 3_000 : Number(env.SEAT_SETTLE_MS);
  if (!Number.isFinite(every) || every <= 0) return;
  let running = false;
  timer = setInterval(
    () => {
      if (running) return;
      running = true;
      settleSeats()
        .catch((e) => console.error('seat settle', String(e).slice(0, 200)))
        .then(sweepMicGuests)
        .catch((e) => console.error('mic guests', String(e).slice(0, 200)))
        .finally(() => (running = false));
    },
    Math.max(100, every),
  );
  timer.unref();
}
export function stopSeatSettle() {
  clearInterval(timer);
  timer = null;
}
