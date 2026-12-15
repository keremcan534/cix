// Who keeps a mic two or more claim (seat-settle.mjs); no imports, so tests read it without a server.

const before = (a, b) => {
  if (a.micOn !== b.micOn) return a.micOn ? -1 : 1;
  if (a.joinedAt !== b.joinedAt) return a.joinedAt < b.joinedAt ? -1 : 1;
  return a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0;
};

/**
 * Of LiveKit's people in a room (voiceParticipantsDetail), mic → [the one who keeps it, ...those written off]: only
 * mics two or more claim. `known`: mic → identity the server last knew there; `owner`: the room owner's id.
 */
export function seatClashes(people, known = new Map(), owner = null) {
  const bySeat = new Map();
  for (const p of people) {
    if (p.seat === null) continue;
    const list = bySeat.get(p.seat);
    if (list) list.push(p);
    else bySeat.set(p.seat, [p]);
  }
  const out = new Map();
  for (const [seat, list] of bySeat) {
    if (list.length < 2) continue;
    const first = (seat === 0 && list.find((p) => p.identity === owner)) || list.find((p) => p.identity === known.get(seat)) || [...list].sort(before)[0];
    out.set(seat, [first.identity, ...list.filter((p) => p !== first).sort(before).map((p) => p.identity)]);
  }
  return out;
}

/**
 * Where someone goes when the room owner's own phone wrote them off the crowned mic 0 (an app that sits the owner from
 * its own screen: the owner opening their room takes mic 1 without asking the server first). As the server's own take
 * (rooms.mjs ownerBump): a free mic, the Balkon only when none is. The server doesn't know the room's layout, so only a
 * mic it knows exists: the one the owner just left (`ownerWas`), else the lowest free one below the highest mic anyone
 * sits on now (mics are numbered from 0 without gaps). Never a locked mic or one in `taken` (given in this pass).
 * Owners, 15 Dec 2026: whoever sat on mic 1 (agency owners included) went to the Balkon each time the owner came in.
 */
export function crownBumpSeat(people, locked = new Set(), ownerWas = null, taken = new Set()) {
  const claimed = new Set(people.filter((p) => p.seat !== null).map((p) => p.seat));
  const free = (s) => Number.isInteger(s) && s >= 1 && !claimed.has(s) && !locked.has(s) && !taken.has(s);
  if (free(ownerWas)) return ownerWas;
  const top = Math.max(-1, ...claimed);
  for (let s = 1; s < top; s++) if (free(s)) return s;
  return null;
}
