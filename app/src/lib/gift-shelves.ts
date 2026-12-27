// The gift sheet's tabs (Yönetim › Hediyeler › Kategoriler, 25 Dec 2026): the app's own shelves, and between them the
// categories as the server's catalog has them (`giftCategories`, asked for with giftcats=1): the app's four and the
// team's own, in the panel's order, a renamed one under its new name, a hidden one not there. VIP and Rütbe share
// Ayrıcalık, which stands at the first of the two. An older server names no categories: the app's own order.
import type { Gift, GiftCat } from '@/data/mock';
import type { LiveCatalog } from '@/lib/live/catalog-live';

/** One of the team's own categories (server/api/custom-gifts.mjs gift_categories). */
export type OwnShelf = `k${number}`;
export type Shelf = GiftCat | 'lucky' | 'fav' | 'bag' | 'global' | 'season' | 'ayricalik' | OwnShelf;
/** A category the server lists; `name` for the team's own and for one of the app's that was renamed. */
export type GiftCategory = { id: string; name?: string };
export type ShelfTab = { key: Shelf; label: string; icon?: 'globe' | 'leaf' | 'diamond' | 'calendar' | 'star' };

const OWN = /^k[0-9]{1,9}$/;
export const isOwnShelf = (id: unknown): id is OwnShelf => typeof id === 'string' && OWN.test(id);

export const SHELVES: ShelfTab[] = [
  // Global first, the sheet still opens on Popüler (owners, 3 Dec 2026).
  { key: 'global', label: 'Global', icon: 'globe' },
  { key: 'hot', label: 'Popüler' },
  // Şanslı (back on 11 Dec 2026): only while the server has it on (Canlı ayarlar › Şanslı hediye).
  { key: 'lucky', label: 'Şanslı', icon: 'leaf' },
  { key: 'couple', label: 'Çift' },
  { key: 'family', label: 'Aile ve Dost' },
  // Muzip (the owners' name, 20 Nov 2026; Kutlama before): the id stays, an older app keeps its own name.
  { key: 'gameplay', label: 'Muzip' },
  // Ayrıcalık (owners, 18 Dec 2026): right before Sezonluk, every gift a privilege opens (VIP, Rütbe; lib/privilege-gifts),
  // the open ones first, each with the badge of where it comes from. It takes the old VIP and Rütbe shelves' place; their
  // server categories stay, so an older app keeps its own two shelves.
  { key: 'ayricalik', label: 'Ayrıcalık', icon: 'diamond' },
  // Sezonluk (owner, 8 Dec 2026): the burç seasons' and special days' gifts, grouped by the event (lib/season-core);
  // Right after Muzip (owners, 13 Dec 2026). Always there: until the calendar is open (Canlı ayarlar calendar_on) and a gift is linked, it says Yakında.
  { key: 'season', label: 'Sezonluk', icon: 'calendar' },
  { key: 'fav', label: 'Favoriler', icon: 'star' },
  // Drawn as the 3D bag with its count (the label is for screen readers).
  { key: 'bag', label: 'Çantam' },
];
/** The app's shelves that are a gift category: one with no gift left on it (all off the shelf for now) isn't shown. */
const CATEGORY_SHELVES = new Set<Shelf>(['hot', 'couple', 'family', 'gameplay']);
/** Whether a tab is a category's, shown only while a gift stands on it. */
export const isCategoryShelf = (s: Shelf) => CATEGORY_SHELVES.has(s) || isOwnShelf(s);
/** What comes before the categories and after them, whatever their order. Şanslı stays right after Popüler. */
const FIRST: Shelf[] = ['global'];
const LAST: Shelf[] = ['season', 'fav', 'bag'];

/** The tabs in their order: the app's own from an older server, else with the server's categories in theirs. */
export function shelfTabs(categories: GiftCategory[] | null | undefined): ShelfTab[] {
  if (!categories?.length) return SHELVES;
  const tab = (key: Shelf) => SHELVES.find((s) => s.key === key)!;
  const mid: ShelfTab[] = [];
  for (const c of categories) {
    if (c.id === 'privilege' || c.id === 'rank') {
      if (!mid.some((s) => s.key === 'ayricalik')) mid.push(tab('ayricalik'));
    } else if (isOwnShelf(c.id)) {
      if (c.name) mid.push({ key: c.id, label: c.name });
    } else if (CATEGORY_SHELVES.has(c.id as Shelf)) {
      const own = tab(c.id as Shelf);
      mid.push(c.name ? { ...own, label: c.name } : own);
    }
  }
  // Popüler can't be hidden; should a list come without it, the sheet still has the shelf it opens on.
  if (!mid.some((s) => s.key === 'hot')) mid.unshift(tab('hot'));
  mid.splice(mid.findIndex((s) => s.key === 'hot') + 1, 0, tab('lucky'));
  return [...FIRST.map(tab), ...mid, ...LAST.map(tab)];
}

/** The category a gift stands in now: one of the team's, else its own shelf. */
export const shelfOfGift = (g: Gift, c: Pick<LiveCatalog, 'giftShelves'> | null): Shelf => c?.giftShelves?.[g.id] ?? g.cat ?? 'hot';

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const KNOWN = new Set(['hot', 'couple', 'family', 'gameplay', 'privilege', 'rank']);
/** The catalog's `giftCategories`; malformed ones are left out, undefined when none is left (an older server). */
export function parseGiftCategories(list: unknown): GiftCategory[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out: GiftCategory[] = [];
  for (const x of list.slice(0, 60)) {
    const c = obj(x);
    const name = typeof c.name === 'string' ? c.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    if (typeof c.id !== 'string' || out.some((o) => o.id === c.id)) continue;
    if (KNOWN.has(c.id) ? false : !isOwnShelf(c.id) || !name) continue;
    out.push({ id: c.id, ...(name ? { name } : {}) });
  }
  return out.length ? out : undefined;
}
/** Which gifts stand in one of the team's categories that the server lists: gift id → the category. */
export function parseGiftShelves(rows: { id: unknown; category: unknown }[], categories: GiftCategory[] | undefined): Record<string, OwnShelf> | undefined {
  const known = new Set(categories?.map((c) => c.id));
  const out: Record<string, OwnShelf> = {};
  for (const r of rows) if (typeof r.id === 'string' && isOwnShelf(r.category) && known.has(r.category)) out[r.id] = r.category;
  return Object.keys(out).length ? out : undefined;
}
