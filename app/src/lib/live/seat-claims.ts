/**
 * Who each phone draws on a mic two people claim at once. Each phone writes its own `seat` attribute (older apps, and
 * anyone sitting before the server's answer), so two can sit on the same mic; drawn in the order the phone happened to
 * list them, one of them spoke from a mic every other phone showed someone else on (owners, 12 Dec 2026: SanalÂlim
 * talked on a mic that showed another person, muted). The same rule on every phone: the one whose mic is on, then whoever
 * came into the room first, then the lower id.
 */
export type SeatClaim = { seat: number | null; micOn: boolean; joinedAt?: number };

const before = (a: [string, SeatClaim], b: [string, SeatClaim]) => {
  if (a[1].micOn !== b[1].micOn) return a[1].micOn ? -1 : 1;
  // A missing join time (0) counts as the latest.
  const ja = a[1].joinedAt || Infinity;
  const jb = b[1].joinedAt || Infinity;
  if (ja !== jb) return ja < jb ? -1 : 1;
  return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
};

/**
 * Mic → the person drawn on it, from the people the voice connection lists (`here`: local id → their claim). A mic
 * my own phone has me on (`seats[i] === 'me'`) stays mine here: my screen shows where I sit.
 */
export function seatWinners(here: ReadonlyMap<string, SeatClaim>, seats: readonly (string | null)[]): Map<number, string> {
  const bySeat = new Map<number, [string, SeatClaim][]>();
  for (const entry of here) {
    const s = entry[1].seat;
    if (s === null || s < 0 || s >= seats.length || seats[s] === 'me') continue;
    const list = bySeat.get(s);
    if (list) list.push(entry);
    else bySeat.set(s, [entry]);
  }
  const wins = new Map<number, string>();
  for (const [s, list] of bySeat) wins.set(s, list.sort(before)[0][0]);
  return wins;
}

/**
 * My mic as this phone has it (`mine`) against my `seat` attribute as the voice server holds it (`there`). They differ
 * when the server took me off a mic two claimed (server/api/seat-settle.mjs), or moved me, and that write never reached
 * this phone (missed while reconnecting, or taken for the echo of my own older write); or when my own write never got
 * there. Owners, 13 Dec 2026: one phone showed its user on mic 2 while every other phone showed someone else there.
 * Once they have differed for `graceMs` with no write of mine younger than that: the phone takes the server's mic
 * ('adopt'), or, sitting on none, sends its "off the mic" again ('push'). `since`: when the difference was first seen
 * (0 = not); the answer says what to keep for the next look.
 */
export function seatHeal(
  mine: number | null,
  there: number | null,
  { since, lastWrite, now, graceMs }: { since: number; lastWrite: number; now: number; graceMs: number },
): { act: 'none' | 'wait' | 'adopt' | 'push'; since: number } {
  if (mine === there) return { act: 'none', since: 0 };
  if (now - lastWrite < graceMs) return { act: 'wait', since };
  if (!since) return { act: 'wait', since: now };
  if (now - since < graceMs) return { act: 'wait', since };
  return { act: mine === null ? 'push' : 'adopt', since: 0 };
}
