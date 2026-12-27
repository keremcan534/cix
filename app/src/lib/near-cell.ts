// The phone's place as the server may know it (server/api/nearby-rules.mjs, the same sums; tests/nearby.test.ts holds
// the two together): only the middle of a cell about 5.5 km on a side. Worked out here, before anything is sent, so the
// real place never leaves the phone.
export const CELL_DEG = 0.05;
export type Cell = { lat: number; lon: number };

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;
const mid = (x: number, step: number) => (Math.floor(x / step + 1e-9) + 0.5) * step;

export function cellOf(lat: unknown, lon: unknown): Cell | null {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 85 || Math.abs(lon) > 182) return null;
  const la = mid(lat, CELL_DEG);
  const step = CELL_DEG / Math.cos((la * Math.PI) / 180);
  return { lat: round6(la), lon: round6(mid(lon, step)) };
}
