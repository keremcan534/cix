import { useCallback, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** Tiles drawn at once and added at a time: about two screens of the gift box. */
const STEP = 24;
/** The next ones come while this much of the drawn ones is still below the screen. */
const AHEAD = 700;

/** Whether the end of what is drawn is near. */
export const nearEnd = (e: Pick<NativeScrollEvent, 'contentOffset' | 'contentSize' | 'layoutMeasurement'>, ahead = AHEAD) =>
  e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height < ahead;

/**
 * How many of a long grid's tiles to draw: the first ones, and more as the person scrolls towards them, so a shelf of
 * hundreds opens as fast as one of twenty. `key`: another list (a shelf, an order) starts again from the first ones.
 * Give `onScroll` to the ScrollView with scrollEventThrottle.
 */
export function useGrow(key: string, total: number, step = STEP) {
  const [at, setAt] = useState({ key, count: step });
  const count = at.key === key ? at.count : step;
  const more = count < total;
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (more && nearEnd(e.nativeEvent)) setAt({ key, count: count + step });
    },
    [key, count, more, step],
  );
  return { count, onScroll };
}
