// Çantam (server/api/economy.mjs GET /api/economy `items`, docs/CANTA.md): what I own on the server, until when, and
// where each came from (Çarşı, a staff gift, an event, a task, a level reached, a Mağaza hediyesi: its giver as origin), read without trusting it. Pure (no
// React, no storage), so the tests run it. An older server sends no `source`: everything reads as Çarşı's.

export type BagSource = 'shop' | 'admin' | 'event' | 'task' | 'level' | 'gift';
/** One item I own: `until` null for good; `origin` a few words of where (the event's title, "VIP 5"). */
export type BagItem = { sku: string; kind: string; until: number | null; source: BagSource; origin?: string };
/** `at`: the server's time of the read, so days left don't follow the phone's clock. */
export type Bag = { items: BagItem[]; at: number };

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const SKU = /^[a-z0-9-]{2,40}$/;
const SOURCE: Record<string, BagSource> = { buy: 'shop', bridge: 'shop', migrate: 'shop', admin: 'admin', event: 'event', task: 'task', level: 'level', gift: 'gift' };
const DAY = 86_400_000;

/** GET /api/economy as the bag: null when it has no item list. A malformed item is left out. */
export function parseBag(raw: unknown): Bag | null {
  const r = obj(raw);
  if (!Array.isArray(r.items)) return null;
  const items: BagItem[] = [];
  const seen = new Set<string>();
  for (const x of r.items.slice(0, 500)) {
    const o = obj(x);
    if (typeof o.sku !== 'string' || !SKU.test(o.sku) || seen.has(o.sku) || typeof o.kind !== 'string' || !o.kind) continue;
    const until = o.until === null ? null : typeof o.until === 'string' && Number.isFinite(Date.parse(o.until)) ? Date.parse(o.until) : undefined;
    if (until === undefined) continue;
    seen.add(o.sku);
    const origin = typeof o.origin === 'string' ? o.origin.trim().slice(0, 60) : '';
    items.push({ sku: o.sku, kind: o.kind, until, source: SOURCE[String(o.source)] ?? 'shop', ...(origin ? { origin } : {}) });
  }
  const at = typeof r.serverNow === 'string' && Number.isFinite(Date.parse(r.serverNow)) ? Date.parse(r.serverNow) : Date.now();
  return { items, at };
}

/** The longest wait between two looks at the clock (a longer timer isn't safe on phones). */
const MAX_WAIT_MS = 3_600_000;
/**
 * How long until the bag is worth looking at again, `elapsed` ms after it arrived: the soonest end among its items (a
 * second after it, so the server has ended it too), at most an hour; 0 when one has ended; null when none ever ends.
 */
export function nextEndIn(bag: Bag, elapsed: number): number | null {
  const ends = bag.items.flatMap((x) => (x.until === null ? [] : [x.until]));
  if (!ends.length) return null;
  return Math.min(MAX_WAIT_MS, Math.max(0, Math.min(...ends) + 1000 - bag.at - elapsed));
}

const SOURCE_TEXT: Record<BagSource, string> = { shop: 'Çarşı', admin: 'Yetkili hediyesi', event: 'Etkinlik ödülü', task: 'Görev ödülü', level: 'Seviye ödülü', gift: 'Hediye' };
/** Where it came from, as the bag says it: "Çarşı", "Yetkili hediyesi", "Seviye ödülü · VIP 5". */
export const sourceText = (x: Pick<BagItem, 'source' | 'origin'>) => (x.origin && x.source !== 'shop' ? `${SOURCE_TEXT[x.source]} · ${x.origin}` : SOURCE_TEXT[x.source]);

/**
 * The VIP level wearing an item needs when mine is below it, else 0 (server/api/vip-lapse.mjs, owners 16 Dec 2026): a
 * VIP item stays in Çantam when the level drops, locked ("VIP N gerekli") till the level is back.
 */
export const wearNeed = (minVip: number | undefined, myVip: number) => (minVip && minVip > 0 && myVip < minVip ? minVip : 0);

/**
 * What I wear as my phone shows it: a VIP item past my VIP level now left out (the server took it off). The same
 * object when nothing is left out; the stored choice isn't changed, so a level read late doesn't lose it.
 */
export function wornAtLevel<K extends string>(equipped: Partial<Record<K, string>>, minVipOf: (sku: string) => number | undefined, myVip: number): Partial<Record<K, string>> {
  let out: Partial<Record<K, string>> | null = null;
  for (const k of Object.keys(equipped) as K[]) {
    const sku = equipped[k];
    if (typeof sku !== 'string' || !wearNeed(minVipOf(sku), myVip)) continue;
    out ??= { ...equipped };
    delete out[k];
  }
  return out ?? equipped;
}

/** How long it lasts at `now`: "Kalıcı", "12 gün kaldı", "Bugün bitiyor" (its last day), "Bitti". */
export function termText(until: number | null, now: number): string {
  if (until === null) return 'Kalıcı';
  const left = until - now;
  if (left <= 0) return 'Bitti';
  if (left <= DAY) return 'Bugün bitiyor';
  return `${Math.ceil(left / DAY)} gün kaldı`;
}

/**
 * An event's reward for those who come (server/api/events.mjs `reward`), as the event's page says it: what they will
 * get, or once given how many got it. Null without one, a malformed one, or an event that won't give it.
 */
export function eventRewardText(e: { state: string; reward?: unknown }): string | null {
  const r = obj(e.reward);
  if (typeof r.name !== 'string' || !r.name.trim() || e.state === 'cancelled' || e.state === 'rejected') return null;
  const name = r.name.trim().slice(0, 60);
  const term = typeof r.days === 'number' && r.days > 0 ? `${Math.round(r.days)} gün` : 'kalıcı';
  if (e.state === 'ended') return typeof r.given === 'number' && r.given > 0 ? `${r.given.toLocaleString('tr-TR')} kişi ${name} (${term}) kazandı; Çantam’a geldi.` : null;
  return `Etkinlik sürerken odaya gelen herkes ${name} (${term}) kazanır; etkinlik bitince Çantam’a gelir.`;
}

/** A task's items for Çantam (server/api/task-rewards.mjs, the call task's `items`): their names, read without trusting it. */
export function taskItemNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 10)
    .map((x) => obj(x).name)
    .filter((n): n is string => typeof n === 'string' && !!n.trim())
    .map((n) => n.trim().slice(0, 60));
}

/** Çantam's tabs of items (gifts have their own): rides are with the entry effects, as in Çarşı. */
export const BAG_TABS = [
  { key: 'frame', label: 'Çerçeveler', kinds: ['frame'] },
  { key: 'entry', label: 'Giriş efektleri', kinds: ['entry', 'ride'] },
  { key: 'bubble', label: 'Sohbet balonları', kinds: ['bubble'] },
  { key: 'wave', label: 'Ses dalgaları', kinds: ['wave'] },
] as const;
export type BagTab = (typeof BAG_TABS)[number]['key'];
