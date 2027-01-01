import type { NativeScrollEvent } from 'react-native';

import type { ReadCell } from '@/lib/cell';

/** The end of the list is on screen, or this close under it (dp). */
export const nearEnd = (e: Pick<NativeScrollEvent, 'contentOffset' | 'layoutMeasurement' | 'contentSize'>, within = 400) =>
  e.contentOffset.y + e.layoutMeasurement.height >= e.contentSize.height - within;

/** Whether a list stands near its end, for its footer alone: the list isn't drawn again when it changes. */
export type NearEnd = ReadCell<boolean>;
