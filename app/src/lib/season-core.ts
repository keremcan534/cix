// Sezonluk (owner, 8 Dec 2026): the gifts, frames and chat bubbles linked to a calendar event (a burç season, a special
// day; server/api/calendar.mjs seasonOf) come with `season: { key, name }` in the catalog. The gift panel's Sezonluk
// shelf and Mağaza's Sezonluk tab show them there, grouped by the event, and not on their own shelf. Pure, for the
// unit tests; anything malformed is left out, never thrown.

/** The event an item waits or sells under: its key (burc-koc, yilbasi, e12) and its name as the app shows it. */
export type Season = { key: string; name: string };

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const KEY = /^[a-z0-9-]{1,40}$/;
const GIFT_ID = /^[A-Za-z0-9_-]{1,32}$/;

/** A catalog row's `season`, or null. */
export function parseSeason(raw: unknown): Season | null {
  const s = obj(raw);
  const name = typeof s.name === 'string' ? s.name.trim() : '';
  return typeof s.key === 'string' && KEY.test(s.key) && name.length >= 1 && name.length <= 60 ? { key: s.key, name } : null;
}

/** The catalog's gifts → gift id → its season (only the seasonal ones). */
export function parseSeasonGifts(list: unknown): Record<string, Season> {
  const out: Record<string, Season> = {};
  if (!Array.isArray(list)) return out;
  for (const x of list.slice(0, 1000)) {
    const g = obj(x);
    const s = parseSeason(g.season);
    if (s && typeof g.id === 'string' && GIFT_ID.test(g.id)) out[g.id] = s;
  }
  return out;
}

/**
 * Items in their seasons' order (the order the catalog first names each season), each season's own in the order they
 * came: what the Sezonluk shelf and tab draw, with the season's name over its first item.
 */
export function bySeason<T>(items: readonly T[], seasonOf: (x: T) => Season | null | undefined): { season: Season; items: T[] }[] {
  const groups = new Map<string, { season: Season; items: T[] }>();
  for (const x of items) {
    const s = seasonOf(x);
    if (!s) continue;
    const g = groups.get(s.key) ?? { season: s, items: [] };
    g.items.push(x);
    groups.set(s.key, g);
  }
  return [...groups.values()];
}
