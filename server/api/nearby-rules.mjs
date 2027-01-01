// Yakındakiler by the phone's approximate location (nearby.mjs, docs/YAKINDAKILER.md): the numbers and sums. Pure, with
// no database, so the app's tests hold its own copy (app/src/lib/near-cell.ts) to this one.
import { kmBetween } from './city-coords.mjs';

/** A location is only ever its cell on the map: about 5.5 km on a side. The phone sends the cell's middle, never itself. */
export const CELL_DEG = 0.05;
/** A location not sent again for this long is no longer used, and then deleted. */
export const KEEP_DAYS = 7;
/**
 * How often someone's cell may change: a phone doesn't jump about, and an account that says it is here, then there, to
 * measure someone's distance from many sides gets nowhere (and at best finds their cell, never their place).
 */
export const MOVE_MINUTES = 15;
export const MOVES_A_DAY = 12;
/** People on one Yakındakiler list. */
export const NEAR_PAGE = 100;
/** The people of my city whose phone's place I don't know come after those this near, before those farther away: the app writes "50 km içi" for them. */
export const CITY_AFTER_KM = 50;

const round6 = (x) => Math.round(x * 1e6) / 1e6;
const mid = (x, step) => (Math.floor(x / step + 1e-9) + 0.5) * step;
/** The middle of the cell `lat`, `lon` is in; the middle of a cell gives itself. Null for something not on the map. */
export function cellOf(lat, lon) {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 85 || Math.abs(lon) > 182) return null; // the last cell's middle lies just past 180
  const la = mid(lat, CELL_DEG);
  // As wide as it is tall: a degree of longitude shrinks towards the poles.
  const step = CELL_DEG / Math.cos((la * Math.PI) / 180);
  return { lat: round6(la), lon: round6(mid(lon, step)) };
}

/** Km as people see it: up to the next 10 ("10 km içi", 20, 30…), never less than 10; past 100 to the next 50. */
export const nearKm = (km) => (km <= 100 ? Math.max(10, Math.ceil(km / 10 - 1e-9) * 10) : Math.ceil(km / 50 - 1e-9) * 50);
/** How far apart two cells are, as people see it. */
export const cellsKm = (a, b) => nearKm(kmBetween(a, b));

/** Canlı ayarlar (live-registry.mjs, the room keys' shape). The switch is the feature 'nearby' (FEATURES). */
export const NEARBY_AMOUNTS = {
  nearby_max_km: {
    group: 'Keşfet',
    field: 'nearbyMaxKm',
    label: 'Yakındakiler en çok uzaklık',
    // 0 is no limit (owners, 28 Dec 2026: there are people in Azerbaijan too, shown as far as they are).
    default: 0,
    bounds: { min: 0, max: 5000, step: 10 },
    unit: ' km',
    help: 'Yakındakiler listesi, telefonunun yaklaşık konumunu paylaşan kişilerden en çok bu kadar uzaktakileri gösterir. 0: sınır yok, uzaktakiler de uzaklığıyla görünür.',
    text: (a, b) => `Yakındakiler en çok uzaklık: ${a === '0' ? 'sınır yok' : `${a} km`} → ${b === '0' ? 'sınır yok' : `${b} km`}.`,
  },
};
