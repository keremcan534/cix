// The phone's approximate place for Yakındakiler. This file is for where there is none (web, tests): the phone's is
// phone-place.native.ts.
import type { PhonePlace } from '@/lib/live/nearby-core';

export const phonePlace: PhonePlace = {
  permission: async () => 'denied',
  ask: async () => 'denied',
  cell: async () => null,
};
