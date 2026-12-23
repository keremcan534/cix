// The red dot on Ben › Çantam (owners, 23 Dec 2026: it was lit for anyone who owned anything): lit only while the bag
// holds something that came after I last looked into it. Pure, so the tests run it (tests/bag-seen.test.ts); the phone's
// copy is lib/bag-seen.
import { BAG_TABS, type BagItem } from '@/lib/bag-core';

/**
 * The bag as I last looked at it: its items' skus and how many of each free gift. A part that was never read yet is
 * absent: its first read becomes what I've seen, so an update of the app (or a new phone) lights nothing by itself.
 */
export type BagLook = { items?: string[]; gifts?: Record<string, number> };
export type BagGift = { giftId: string; source: string; count: number };

const SHOWN: readonly string[] = BAG_TABS.flatMap((t) => t.kinds as readonly string[]);

/** The bag now (null: not read yet). Kinds Çantam has no tab for (sticker packs, special ids) light nothing. */
export function bagNow(items: readonly Pick<BagItem, 'sku' | 'kind'>[] | null, gifts: readonly BagGift[] | null): BagLook {
  const g: Record<string, number> = {};
  for (const x of gifts ?? []) if (x.count > 0) g[`${x.source}:${x.giftId}`] = (g[`${x.source}:${x.giftId}`] ?? 0) + x.count;
  return {
    ...(items && { items: items.filter((x) => SHOWN.includes(x.kind)).map((x) => x.sku) }),
    ...(gifts && { gifts: g }),
  };
}

/** Whether something is there that wasn't when I last looked: an item, or more of a free gift. */
export function bagHasNew(now: BagLook, seen: BagLook | undefined): boolean {
  const { items, gifts } = seen ?? {};
  return (!!items && !!now.items?.some((x) => !items.includes(x))) || (!!gifts && Object.entries(now.gifts ?? {}).some(([k, n]) => n > (gifts[k] ?? 0)));
}

/**
 * What to keep as seen after reading `now` without looking: the first read of a part, and what is gone taken out, so
 * an item that ended and came back, or a gift sent and earned again, is new. The same object when nothing changes.
 */
export function bagKept(now: BagLook, seen: BagLook | undefined): BagLook {
  let out = seen ?? {};
  if (now.items) {
    const items = out.items ? out.items.filter((x) => now.items!.includes(x)) : now.items;
    if (items.length !== out.items?.length) out = { ...out, items };
  }
  if (now.gifts) {
    const old = out.gifts;
    const gifts = old ? Object.fromEntries(Object.entries(old).flatMap(([k, n]) => (now.gifts![k] ? [[k, Math.min(n, now.gifts![k])]] : []))) : now.gifts;
    if (!old || Object.keys(old).some((k) => old[k] !== gifts[k])) out = { ...out, gifts };
  }
  return out;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
/** The phone's copy (account → what it saw), read without trusting it. */
export function parseLooks(raw: unknown): Record<string, BagLook> {
  const out: Record<string, BagLook> = {};
  if (!isObj(raw)) return out;
  for (const [owner, v] of Object.entries(raw)) {
    if (!isObj(v)) continue;
    const look: BagLook = {};
    if (Array.isArray(v.items)) look.items = v.items.filter((x): x is string => typeof x === 'string');
    if (isObj(v.gifts)) look.gifts = Object.fromEntries(Object.entries(v.gifts).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0));
    out[owner] = look;
  }
  return out;
}
