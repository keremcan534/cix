// Oda Süslemesi's backgrounds as the finance panel has them (Mağaza › Oda arka planı, server/api/room-bgs.mjs): the
// catalog's `roomBgs` (GET /api/catalog?roombg=1, lib/live/catalog-live) gives each one's name, section, price and
// days (null: for good) or room level, whether it is offered, and its picture's address when the panel gave it one.
// The app's own (data/catalog ROOM_BACKGROUNDS, ROOM_BG_PAID, their art in components/room/stage-backdrop) stand in
// before it comes, from an older server and in the demo. Pure: no React, no network (tests/room-bgs.test.ts).
import { ROOM_BACKGROUNDS, ROOM_BG_PAID } from '@/data/catalog';

/** A background as the catalog says it is now. `days` null: for good; `url`: its picture (absent: the app's own art). */
export type LiveRoomBg = {
  id: string;
  section: 'free' | 'paid';
  name: string;
  price: number;
  days: number | null;
  minLevel: number;
  onSale: boolean;
  url?: string;
  builtin?: true;
};

const ID = /^[a-z][a-z0-9-]{1,19}$/;
const URL_RE = /^https?:\/\/[^\s"'<>\\]{1,600}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const whole = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : null);

/** A picture address phones may load (http or https, no spaces), or null. */
export const roomBgUrlOk = (v: unknown): v is string => typeof v === 'string' && URL_RE.test(v);

/**
 * The catalog's `roomBgs` ({ items } from the server, or the list itself as the phone keeps it); an entry with anything
 * malformed is left out. Null when there is no list (an older server): the app's own stand in.
 */
export function parseRoomBgs(raw: unknown): LiveRoomBg[] | null {
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.items) ? raw.items : null;
  if (!list) return null;
  const out: LiveRoomBg[] = [];
  const seen = new Set<string>();
  for (const x of list) {
    if (!isRecord(x) || typeof x.id !== 'string' || !ID.test(x.id) || seen.has(x.id)) continue;
    const section = x.section === 'free' || x.section === 'paid' ? x.section : null;
    const name = typeof x.name === 'string' ? x.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    if (!section || !name) continue;
    const price = section === 'paid' ? whole(x.price, 0, 10_000_000) : 0;
    const days = section === 'paid' ? (x.days === null ? null : whole(x.days, 1, 365)) : null;
    const minLevel = section === 'free' ? whole(x.minLevel, 1, 15) : 1;
    if (price === null || minLevel === null || (section === 'paid' && days === null && x.days !== null)) continue;
    seen.add(x.id);
    out.push({
      id: x.id,
      section,
      name,
      price,
      days,
      minLevel,
      onSale: x.onSale === true,
      ...(roomBgUrlOk(x.url) ? { url: x.url } : {}),
      ...(x.builtin === true ? { builtin: true as const } : {}),
    });
  }
  return out;
}

let live: readonly LiveRoomBg[] | null = null;
let byId = new Map<string, LiveRoomBg>();
/** The catalog's backgrounds (lib/live/catalog-live publish); null: the app's own. */
export function setLiveRoomBgs(list: readonly LiveRoomBg[] | null) {
  live = list;
  byId = new Map((list ?? []).map((x) => [x.id, x]));
}
/** The catalog's list now (null before it came or from an older server). */
export const liveRoomBgs = () => live;
/** A background as the catalog has it, or undefined (not listed, deleted, no catalog). */
export const liveRoomBg = (id: string | null | undefined) => (id ? byId.get(id) : undefined);

/** A background's name: the catalog's, else the app's own; undefined for one neither knows. */
export function roomBgName(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  return byId.get(id)?.name ?? ROOM_BACKGROUNDS.find((b) => b.id === id)?.name ?? ROOM_BG_PAID.find((b) => b.id === id)?.name;
}
/** A background's picture address from the catalog, or null (the app's own art, or none known). */
export const roomBgUrl = (id: string | null | undefined): string | null => (id ? (byId.get(id)?.url ?? null) : null);

/** "30 gün" or "Süresiz". */
export const roomBgTerm = (days: number | null | undefined) => (days ? `${days} gün` : 'Süresiz');
