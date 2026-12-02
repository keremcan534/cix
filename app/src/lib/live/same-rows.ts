// A list read again and again (rooms every 6 s, Keşfet's people every 30 s): what hasn't changed keeps its object, so
// only the rows that changed are drawn again. Pure, so the tests can run it.
import type { Room } from '@/data/mock';

/** `next` with each row that says the same as before kept as the object it was; `was` itself when the whole list is the same. */
export function keepRows<T extends { id: string }>(was: T[], next: T[], same: (a: T, b: T) => boolean): T[] {
  const old = new Map(was.map((r) => [r.id, r]));
  const rows = next.map((r) => {
    const o = old.get(r.id);
    return o && same(o, r) ? o : r;
  });
  return rows.length === was.length && rows.every((r, i) => r === was[i]) ? was : rows;
}

export const sameRow = <T>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);

/** How far the Patron's end may move between two reads and still be the same: each read makes it from "seconds left". */
export const UNTIL_SLACK_MS = 3_000;

export function sameRoom(a: Room, b: Room): boolean {
  const was = a.bossInfo?.until;
  const now = b.bossInfo?.until;
  const near = typeof was === 'number' && typeof now === 'number' && Math.abs(was - now) <= UNTIL_SLACK_MS;
  return sameRow(a, near ? { ...b, bossInfo: { ...b.bossInfo!, until: was } } : b);
}
