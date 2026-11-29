// Cilveli Mod (server/api/cilve.mjs), the pure part: the server's answer read defensively, and how a value is shown
// under a mic. lib/live/cilve keeps it per room and reads it again when the server says so.

/** The mode in a room: on or off, each person's value by this phone's user ids, whether a PK runs (values from its start). */
export type Cilve = { on: boolean; values: Record<string, number>; pk: boolean };
export const CILVE_OFF: Cilve = { on: false, values: {}, pk: false };

/** The server's answer, or null when it isn't one (an older server, a broken answer): the room keeps what it had. */
export function parseCilve(raw: unknown, toLocal: (id: string) => string = (id) => id): Cilve | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.on !== 'boolean') return null;
  const values: Record<string, number> = {};
  if (r.on && r.values && typeof r.values === 'object' && !Array.isArray(r.values)) {
    for (const [id, v] of Object.entries(r.values as Record<string, unknown>)) {
      if (typeof id === 'string' && id.length <= 64 && typeof v === 'number' && Number.isSafeInteger(v) && v > 0) values[toLocal(id)] = v;
    }
  }
  return { on: r.on, values, pk: r.on && r.pk === true };
}

/** A value under a mic: 0, 950, 1,2B (bin), 12,5B, 1,2M (milyon). */
export function cilveText(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  const short = (v: number, unit: string) => `${(Math.floor(v * 10) / 10).toLocaleString('tr-TR', { maximumFractionDigits: v < 100 ? 1 : 0 })}${unit}`;
  if (n >= 1_000_000) return short(n / 1_000_000, 'M');
  if (n >= 1_000) return short(n / 1_000, 'B');
  return String(Math.floor(n));
}

/**
 * Who wears the crown: the people on a mic (`seated`, null for an empty mic) with the most cilve, when it is more than
 * zero. A tie crowns each of them.
 */
export function cilveLeaders(values: Record<string, number>, seated: readonly (string | null)[]): Set<string> {
  const on = seated.filter((u): u is string => !!u);
  const top = Math.max(0, ...on.map((u) => values[u] ?? 0));
  return new Set(top > 0 ? on.filter((u) => (values[u] ?? 0) === top) : []);
}
