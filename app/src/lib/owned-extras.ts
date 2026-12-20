// Sticker packs and mic effects I own, as the server has them (server/api/economy.mjs GET /api/economy `items`:
// { sku: 'pack-<id>', kind: 'sticker' } and { sku: '<animation id>', kind: 'micfx' }). In live mode these lists on the
// phone follow the server on every read: a staff grant, an event reward or a purchase on another phone opens here, a
// revoked or expired one closes. A purchase on this phone stays open until a read asked after its answer came says whether it is mine.
// Çarşı's items (frames, entry effects, rides, bubbles, voice waves) follow the server the same way (ownedCosmeticsOf):
// the phone's list used only to grow, so an item whose term had ended stayed "Kullan" in Çarşı and couldn't be bought again.
// Pure (no React, no storage), so the tests run it.

/** The parts of a bag item this needs (lib/bag-core BagItem). */
type Item = { sku: string; kind: string; until: number | null };

export type OwnedExtras = { packs: string[]; micfx: string[] };

const PACK_ID = /^[a-z0-9-]{1,35}$/;

/**
 * The sticker pack ids and mic effect ids among `items`, read at the server's time `at`: one already over (an older
 * server may list it) and malformed rows are left out. Null for no list (a failed or malformed read): keep what there is.
 */
export function ownedExtrasOf(items: unknown, at: number): OwnedExtras | null {
  if (!Array.isArray(items)) return null;
  const packs = new Set<string>();
  const micfx = new Set<string>();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const x = raw as Partial<Item>;
    if (typeof x.sku !== 'string' || typeof x.kind !== 'string') continue;
    if (typeof x.until === 'number' ? !(x.until > at) : x.until !== null) continue;
    if (x.kind === 'sticker' && x.sku.startsWith('pack-') && PACK_ID.test(x.sku.slice(5))) packs.add(x.sku.slice(5));
    else if (x.kind === 'micfx' && x.sku) micfx.add(x.sku);
  }
  return { packs: [...packs], micfx: [...micfx] };
}

/** The skus among `items` of one of `kinds` that run at the server's time `at` (malformed and ended rows left out). */
export function ownedCosmeticsOf(items: unknown, at: number, kinds: ReadonlySet<string>): string[] {
  if (!Array.isArray(items)) return [];
  const out = new Set<string>();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const x = raw as Partial<Item>;
    if (typeof x.sku !== 'string' || !x.sku || typeof x.kind !== 'string' || !kinds.has(x.kind)) continue;
    if (x.until === null || (typeof x.until === 'number' && x.until > at)) out.add(x.sku);
  }
  return [...out];
}

/** The worn items that aren't mine any more (their term ended, taken back): [slot, sku]. `stay`: slots not looked at. */
export function wornGone<K extends string>(equipped: Partial<Record<K, string>>, mine: ReadonlySet<string>, stay: (slot: K) => boolean): [K, string][] {
  return (Object.entries(equipped) as [K, string | undefined][]).filter((x): x is [K, string] => typeof x[1] === 'string' && !stay(x[0]) && !mine.has(x[1]));
}

/** How long a purchase on this phone stays open without the server listing it, if its answer never comes. */
export const PENDING_MS = 5 * 60_000;

/**
 * A purchase on this phone the server may not list yet: `since` when it was bought, `settled` when its answer came (on
 * the phone's clock). It stays open until a bag read that started at or after `settled` says whether it is mine: a read
 * already on its way when the answer came was asked before the purchase and doesn't list it.
 */
export type Pending = { since: number; settled?: number };

/**
 * Forgets the purchases a read started at `readStarted` (phone's clock) already answers: their answer came before the
 * read was asked, so the server's list has them, or not if they were refused. Call it before `mergeOwned`.
 */
export function dropSettled(pending: Map<string, Pending>, readStarted: number) {
  for (const [id, p] of pending) if (p.settled !== undefined && readStarted >= p.settled) pending.delete(id);
}

/**
 * What the phone holds after a read: the server's list, plus `keep` (always open without buying: the app's own free
 * packs, free mic effects) that this phone has, plus purchases here the read can't answer yet (`pending`). Everything
 * else the phone had is gone.
 */
export function mergeOwned(had: ReadonlySet<string>, server: readonly string[], keep: (id: string) => boolean, pending: ReadonlyMap<string, Pending>, now: number): Set<string> {
  const out = new Set(server);
  for (const id of had) if (keep(id)) out.add(id);
  for (const [id, p] of pending) if (now - p.since < PENDING_MS && now >= p.since) out.add(id);
  return out;
}

/** The same set (no re-render) or a new one. */
export const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/** `had` itself when `list` holds the same ids, else a new set of them (a sync that changed nothing redraws nothing). */
export function keepSet(had: Set<string>, list: Iterable<string>): Set<string> {
  const next = new Set(list);
  return sameSet(had, next) ? had : next;
}
