// Who keeps a mic two or more claim (seat-settle.mjs); no imports, so tests read it without a server.

const before = (a, b) => {
  if (a.micOn !== b.micOn) return a.micOn ? -1 : 1;
  if (a.joinedAt !== b.joinedAt) return a.joinedAt < b.joinedAt ? -1 : 1;
  return a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0;
};

/**
 * Of LiveKit's people in a room (voiceParticipantsDetail), mic → [the one who keeps it, ...those written off]: only
 * mics two or more claim. `known`: mic → identity the server last knew there; `back`: who dropped out during an outside
 * call and is back (seat-settle.mjs): whoever sat down meanwhile stays. The same on every mic and for everyone: the room
 * owner doesn't push anyone off the crowned mic 0 either (owner, 1 Jan 2027).
 */
export function seatClashes(people, known = new Map(), back = new Set()) {
  const order = (a, b) => back.has(a.identity) - back.has(b.identity) || before(a, b);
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
    const first = list.find((p) => p.identity === known.get(seat)) || [...list].sort(order)[0];
    out.set(seat, [first.identity, ...list.filter((p) => p !== first).sort(order).map((p) => p.identity)]);
  }
  return out;
}

/**
 * A free mic for someone back from an outside call whose own was taken meanwhile, or for the room owner whose phone
 * wrote them onto a mic someone sits on (seat-settle.mjs): the lowest one, mic 1 (seat 0) last and never while the owner keeps it (`kept`); null: none, the Balkon. `mics`: how many the room's layout has; null
 * for the classic grid, where only mics every phone has are given: `classic` (its count) up to the fewest a room's
 * level gives, or below the highest one someone else sits on.
 */
export function freeMic(people, who, { mics = null, classic = null, locked = new Set(), taken = new Set(), kept = false } = {}) {
  const claimed = new Set(people.filter((p) => p.seat !== null).map((p) => p.seat));
  const top = Math.max(-1, ...people.filter((p) => p.identity !== who && p.seat !== null).map((p) => p.seat));
  const n = mics ?? Math.max(top + 1, Math.min(classic ?? CLASSIC_MICS, CLASSIC_MICS));
  const free = (s) => !claimed.has(s) && !locked.has(s) && !taken.has(s);
  for (let s = 1; s < n; s++) if (free(s)) return s;
  return !kept && free(0) ? 0 : null;
}
/** The classic grid's mics at the lowest room level (app data/catalog micCapacity). */
export const CLASSIC_MICS = 10;

/**
 * How many mics a stage layout has, from its id (app data/room-layouts: `audio-6-grid` has 6; the couple ones by name);
 * null for the classic grid or an id this server doesn't know.
 */
export function layoutMics(id) {
  if (id === 'couple-date') return 5;
  if (id === 'couple-wedding') return 10;
  if (id === 'couple-engagement') return 14;
  if (id === 'couple-ball') return 20;
  const m = /^(?:audio|video|cinema)-(\d{1,2})(?:-|$)/.exec(id ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * Who moves when a room goes to `mics` mics, as [{ identity, from, to }] in the order to write them (`to` null: the
 * Balkon). Owners, 22 Dec 2026: the layout always changes, nobody is asked to come down first. The owner sitting beyond
 * it goes to mic 1 (seat 0) when it is empty, else to the lowest free mic: whoever sits on mic 1 stays (owner, 1 Jan
 * 2027). Only with no mic free does that one make way, so the owner changing the layout doesn't lose their own mic.
 * Everyone else beyond it, in the order they sit, goes to a free, unlocked mic (mic 1 last, and never while the owner
 * keeps it: `kept`), or to the Balkon when none is left. Whoever sits inside it stays.
 */
export function fitPlan(people, { mics, owner, locked = [], kept = false }) {
  const seated = people.filter((p) => p.seat !== null).sort((a, b) => a.seat - b.seat);
  const beyond = seated.filter((p) => p.seat >= mics);
  const ownerOut = beyond.find((p) => p.identity === owner);
  const free = [];
  for (let s = 1; s < mics; s++) if (!locked.includes(s) && !seated.some((p) => p.seat === s)) free.push(s);
  const crowned = seated.find((p) => p.seat === 0);
  if (!ownerOut && !kept && !locked.includes(0) && !crowned) free.push(0);
  const ownerTo = ownerOut && crowned && free.length ? free.shift() : 0;
  const give = (p) => ({ identity: p.identity, from: p.seat, to: free.shift() ?? null });
  return [
    ...(ownerOut && crowned && ownerTo === 0 ? [give(crowned)] : []),
    ...(ownerOut ? [{ identity: owner, from: ownerOut.seat, to: ownerTo }] : []),
    ...beyond.filter((p) => p !== ownerOut).map(give),
  ];
}
