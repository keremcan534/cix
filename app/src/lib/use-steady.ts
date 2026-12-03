import { useCallback, useEffect, useRef } from 'react';

/**
 * A function that stays the same from draw to draw and calls the latest one it was given, so a list can hand it to
 * memoised rows without drawing them all again. For event handlers only (a press): it is up to date once the draw is
 * on screen, not while drawing.
 */
export function useSteady<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}
