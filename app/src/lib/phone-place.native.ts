// The phone's approximate place for Yakındakiler (docs/YAKINDAKILER.md). Only while the app is in use, only the
// approximate permission: Android's precise one is not in the app (plugins/with-coarse-location), and iPhone gives a
// reduced place (NSLocationDefaultAccuracyReduced in app.json). What leaves this file is already a cell's middle.
import * as Location from 'expo-location';

import type { PhonePlace, PlacePermission } from '@/lib/live/nearby-core';
import { cellOf } from '@/lib/near-cell';

/** A place this old is still good enough: nobody waits for a new one. */
const LAST_MS = 30 * 60_000;
const WAIT_MS = 12_000;

const said = (p: Location.LocationPermissionResponse): PlacePermission => (p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'denied');

export const phonePlace: PhonePlace = {
  permission: async () => said(await Location.getForegroundPermissionsAsync()),
  ask: async () => said(await Location.requestForegroundPermissionsAsync()),
  cell: async () => {
    // The phone's own location switch is off: say so at once.
    if (!(await Location.hasServicesEnabledAsync())) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: LAST_MS }).catch(() => null);
    if (last) return cellOf(last.coords.latitude, last.coords.longitude);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const now = await Promise.race([
      // mayShowUserSettingsDialog off: no second system question after the permission's.
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low, mayShowUserSettingsDialog: false }).catch(() => null),
      new Promise<null>((done) => (timer = setTimeout(() => done(null), WAIT_MS))),
    ]);
    clearTimeout(timer);
    return now ? cellOf(now.coords.latitude, now.coords.longitude) : null;
  },
};
