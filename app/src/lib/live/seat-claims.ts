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
