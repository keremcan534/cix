// Whether ornaments may move here and now. A screen left behind (another tab, a pushed screen, a minimized room) keeps
// its views and its loops went on, unseen; a full-screen window (a game table) over the room left the whole room moving
// under it. `MotionScope` says what is in sight; `MotionCover` goes inside a full-screen window and stills everything
// under it. "Animasyonları azalt" and "Tüm efektleri kapat" still everything everywhere.
import { createContext, useCallback, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';

import { useSettings } from '@/store';

const InSight = createContext(true);
/** How many covering windows this part of the app stands on. */
const Level = createContext(0);

/** The windows covering the app now, by the level their content is at. */
const covers = new Set<{ level: number; window: boolean }>();
const listeners = new Set<() => void>();
const top = (windows = false) => {
  let max = 0;
  for (const c of covers) if (c.window || !windows) max = Math.max(max, c.level);
  return max;
};
const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const tell = () => listeners.forEach((l) => l());

/** A part of the app that is in sight (`on`) or not; a part inside another that is out of sight is out of sight too. */
export function MotionScope({ on, children }: { on: boolean; children: ReactNode }) {
  const outer = useContext(InSight);
  return <InSight.Provider value={outer && on}>{children}</InSight.Provider>;
}

/**
 * Inside a window that hides the whole screen: while it is mounted, only what it holds moves. `window`: nothing under it
 * shows at all (a game table's own window; Ludo and Fiske lie over a part of the room instead): useUnderWindow.
 */
export function MotionCover({ window = false, children }: { window?: boolean; children: ReactNode }) {
  const level = useContext(Level) + 1;
  useEffect(() => {
    const c = { level, window };
    covers.add(c);
    tell();
    return () => {
      covers.delete(c);
      tell();
    };
  }, [level, window]);
  return (
    <InSight.Provider value={true}>
      <Level.Provider value={level}>{children}</Level.Provider>
    </InSight.Provider>
  );
}

/** Whether this part of the app can be seen: its screen is in front and no full-screen window is over it. */
export function useInSight() {
  const on = useContext(InSight);
  const level = useContext(Level);
  const covered = useCallback(() => top() > level, [level]);
  const under = useSyncExternalStore(listen, covered, covered);
  return on && !under;
}

/** Whether a window that shows nothing of what is under it stands over this part of the app. */
export function useUnderWindow() {
  const level = useContext(Level);
  const under = useCallback(() => top(true) > level, [level]);
  return useSyncExternalStore(listen, under, under);
}

/** Whether ornaments move here: in sight, and the person's settings let them. */
export function useMotionOn() {
  const { reduceMotion, effectsOff } = useSettings();
  return useInSight() && !reduceMotion && !effectsOff;
}
