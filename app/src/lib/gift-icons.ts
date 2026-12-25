// The gift icons the panel gave, brought to the phone before the gift box opens (105 of them, 5 MB, on 26 Dec 2026): each
// came only once its tile was drawn, so a shelf opened empty and filled in. A few at a time, the head of every category
// first; not in Düşük veri modu. The phone's own image cache keeps them.
import type { Gift } from '@/data/mock';

/** Each category's first this many before anyone's next. */
const HEAD = 12;
/** A huge shelf's tail comes when it is scrolled to. */
export const ICONS_AHEAD = 400;
const AT_ONCE = 4;

/** The icons in the order to fetch them; `iconOf`: a gift's address, none for one drawn from the app itself. */
export function iconOrder(gifts: readonly Gift[], iconOf: (id: string) => string | undefined, max = ICONS_AHEAD): string[] {
  const seen = new Map<string, number>();
  const head: string[] = [];
  const rest: string[] = [];
  for (const g of gifts) {
    const url = iconOf(g.id);
    if (!url) continue;
    const shelf = g.cat ?? '';
    const n = seen.get(shelf) ?? 0;
    seen.set(shelf, n + 1);
    (n < HEAD ? head : rest).push(url);
  }
  return [...new Set([...head, ...rest])].slice(0, max);
}

const asked = new Set<string>();
let turn = 0;
/** Fetches the ones not asked for yet; a newer call takes over from the one before it. */
export async function fetchIcons(urls: readonly string[], get: (url: string) => Promise<unknown>): Promise<void> {
  const mine = ++turn;
  const left: string[] = urls.filter((u) => !asked.has(u));
  const worker = async () => {
    while (left.length && mine === turn) {
      const u = left.shift()!;
      asked.add(u);
      // No network: asked for again with the next catalog.
      await get(u).catch(() => asked.delete(u));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}
