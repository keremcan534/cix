// A timed read of the server that rests while the app is in the background and runs once when the person is back,
// unless it ran a moment ago. What a packet from the server announces is read in the background too, as before.
import { AppState } from 'react-native';

/** Coming back this soon after a read doesn't read again: the next timed read is near anyway. */
export const BACK_GAP_MS = 10_000;

/** Runs `read` every `ms` while the app is on screen; returns how to stop. The first run is after `ms`. */
export function everyWhileActive(read: () => void, ms: number): () => void {
  let last = Date.now();
  let away = AppState.currentState === 'background';
  const run = () => {
    last = Date.now();
    read();
  };
  const timer = setInterval(() => AppState.currentState !== 'background' && run(), ms);
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') away = true;
    else if (state === 'active' && away) {
      away = false;
      if (Date.now() - last >= Math.min(ms, BACK_GAP_MS)) run();
    }
  });
  return () => {
    clearInterval(timer);
    sub.remove();
  };
}
