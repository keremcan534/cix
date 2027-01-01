// The minutes I spend in a room, counted on this phone (Görevler's "odada kal", my own room's XP). Each one handed over
// draws every screen that reads the store and writes the whole saved state again, so while the app is in the background,
// where the room's timers go on, they are kept and handed over together.
import { AppState } from 'react-native';

import { trDay } from '@/lib/persist';

/** Handed over at least this often in the background too: the phone may close the app there without a word. */
export const AWAY_MINUTES = 15;

/**
 * `add` gets the minutes since the last time and how many of them are today's (the daily tasks start over at 00:00).
 * Returns how to stop; what is still kept is handed over then.
 */
export function countRoomMinutes(add: (minutes: number, today: number) => void): () => void {
  let kept = 0;
  let today = 0;
  let day = trDay();
  const newDay = () => {
    if (day === trDay()) return;
    day = trDay();
    today = 0;
  };
  const give = () => {
    if (!kept) return;
    newDay();
    const [all, now] = [kept, today];
    kept = today = 0;
    add(all, now);
  };
  const timer = setInterval(() => {
    newDay();
    kept += 1;
    today += 1;
    if (AppState.currentState !== 'background' || kept >= AWAY_MINUTES) give();
  }, 60_000);
  const sub = AppState.addEventListener('change', (state) => state === 'active' && give());
  return () => {
    clearInterval(timer);
    sub.remove();
    give();
  };
}
