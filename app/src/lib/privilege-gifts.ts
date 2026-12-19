// Ayrıcalık rafı (owners, 18 Dec 2026): one shelf, right before Sezonluk, for every gift a privilege opens. Each
// privilege system is one entry of PRIVILEGE_SOURCES (today VIP and Rütbe): the server's category it fills (the
// catalog ids stay 'privilege' and 'rank', so an older app keeps its own VIP and Rütbe shelves), the level a gift
// asks for and the level I hold. A new system is one more entry here and one badge in the gift sheet.
import type { Gift, GiftCat } from '@/data/mock';

/** What I hold in each privilege system (the store's svipLevel, nobleTier; 0: none). */
export type PrivilegeHold = { svipLevel: number; nobleTier: number; /** The Abonelik is running. */ sub?: boolean };
export type PrivilegeKey = 'vip' | 'rank';
export type PrivilegeSource = {
  key: PrivilegeKey;
  /** The system's name in Turkish copy ("VIP 3", "Kont"). */
  name: string;
  /** The server's gift category this system fills. */
  cat: GiftCat;
  /** The level the gift asks for (0: none). */
  need: (g: Gift) => number;
  have: (h: PrivilegeHold) => number;
};

export const PRIVILEGE_SOURCES: readonly PrivilegeSource[] = [
  { key: 'vip', name: 'VIP', cat: 'privilege', need: (g) => g.minSvip ?? 0, have: (h) => h.svipLevel },
  { key: 'rank', name: 'Rütbe', cat: 'rank', need: (g) => g.minRank ?? 0, have: (h) => h.nobleTier },
];
/** The categories folded into Ayrıcalık (no shelf of their own in this app). */
export const PRIVILEGE_CATS: ReadonlySet<GiftCat> = new Set(PRIVILEGE_SOURCES.map((s) => s.cat));

/** One privilege a gift comes from: the system and the level it opens at (at least 1). */
export type GiftPrivilege = { source: PrivilegeSource; level: number; open: boolean };

/** Every privilege a gift comes from, in the registry's order: its category's system, and any that asks a level. */
export function privilegesOf(g: Gift, hold: PrivilegeHold): GiftPrivilege[] {
  return PRIVILEGE_SOURCES.flatMap((s) => {
    const need = s.need(g);
    if (need <= 0 && (g.cat ?? 'hot') !== s.cat) return [];
    const level = Math.max(1, need);
    return [{ source: s, level, open: need <= s.have(hold) }];
  });
}
export const isPrivilegeGift = (g: Gift) => PRIVILEGE_CATS.has(g.cat ?? 'hot') || PRIVILEGE_SOURCES.some((s) => s.need(g) > 0);
/** Whether every privilege the gift asks for is mine now. */
export const privilegeOpen = (g: Gift, hold: PrivilegeHold) => privilegesOf(g, hold).every((p) => p.open);

/** Whether I hold any privilege now: a VIP level, a Rütbe or the Abonelik. */
export const hasPrivilege = (h: PrivilegeHold) => h.sub === true || PRIVILEGE_SOURCES.some((s) => s.have(h) > 0);
/**
 * The gifts offered to me (owners, 19 Dec 2026: only those with a VIP level, a Rütbe or another privilege see these):
 * without any privilege none of them, so the room's Ayrıcalık shelf isn't there either. Only what I may pick; a gift
 * someone else sends is still drawn (catalog-live giftById).
 */
export const offeredGifts = (gifts: Gift[], hold: PrivilegeHold) => (hasPrivilege(hold) ? gifts : gifts.filter((g) => !isPrivilegeGift(g)));
/** The same for the small panels (profile, chat, call, Anlar, family), which draw a VIP lock but no Rütbe's: a Rütbe gift only once mine. */
export const offeredInSmall = (gifts: Gift[], hold: PrivilegeHold) => offeredGifts(gifts, hold).filter((g) => (g.minRank ?? 0) <= hold.nobleTier);

/**
 * The shelf: the open gifts first, the locked after them; within each, by system (the registry's order) and the level
 * it opens at, or by price when the user sorts. The sort is stable, so the catalog's own order breaks ties.
 */
export function privilegeShelf(gifts: readonly Gift[], hold: PrivilegeHold, sort: 'default' | 'asc' | 'desc' = 'default'): Gift[] {
  const rows = gifts
    .filter(isPrivilegeGift)
    .map((g, i) => {
      const ps = privilegesOf(g, hold);
      const first = ps[0];
      return { g, i, open: ps.every((p) => p.open), src: first ? PRIVILEGE_SOURCES.indexOf(first.source) : 0, level: first?.level ?? 0 };
    });
  rows.sort((a, b) => {
    if (a.open !== b.open) return a.open ? -1 : 1;
    if (sort !== 'default' && a.g.price !== b.g.price) return sort === 'asc' ? a.g.price - b.g.price : b.g.price - a.g.price;
    return a.src - b.src || a.level - b.level || a.i - b.i;
  });
  return rows.map((r) => r.g);
}
