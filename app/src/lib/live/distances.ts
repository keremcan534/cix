// How far other people are from me in a live build, by server id, for Keşfet's cards, the profile and Anlar: by our two
// phones' approximate places when both have one (server/api/nearby.mjs), else between our two profile cities
// (server/api/city-coords.mjs). Always the server's rounded number, put by the lists and the profile screen when they
// read someone; never worked out here, so someone not read yet, with an unknown city or a profile private to me shows none.
import type { CityDistance, NearDistance } from '@/lib/api';

/** `near`: by the phones, not the cities. */
export type Distance = CityDistance & { near?: true };
const known = new Map<string, Distance | null>();

/** The one to show of a server answer's two. */
export function shownDistance(d: CityDistance | null | undefined, near?: NearDistance | null): Distance | null {
  if (near && Number.isFinite(near.km) && near.km > 0) return { km: near.km, sameCity: false, near: true };
  return d ? { km: d.km, sameCity: d.sameCity } : null;
}

/** What a server answer said about them; neither (an older server sends no field) keeps what was known. */
export function putDistance(serverId: string, d: CityDistance | null | undefined, near?: NearDistance | null) {
  if (d !== undefined || near) known.set(serverId, shownDistance(d, near));
}

/** Their distance, or null when there is none to show or it hasn't been read. */
export const distanceOf = (serverId: string) => known.get(serverId) ?? null;

/**
 * As the screens show it: "10 km içi" (by the phones, the least there is), "50 km içi" (one city, a phone's place not
 * known; owners, 30 Dec 2026: km, not "Aynı şehir"; the server lists them after 50 km, CITY_AFTER_KM), "40 km", "1.250 km";
 * null when there is none.
 */
export function cityDistanceText(d: Distance | null | undefined): string | null {
  if (!d) return null;
  if (d.sameCity) return '50 km içi';
  if (d.near && d.km <= 10) return '10 km içi';
  return Number.isFinite(d.km) && d.km > 0 ? `${Math.round(d.km).toLocaleString('tr-TR')} km` : null;
}
