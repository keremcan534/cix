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

/** After a read that brought nothing: tried again this long after the first, the second and the third try. */
export const RETRY_MS = [2_000, 5_000, 15_000];

/**
 * For a screen in front (owners, 20 Dec 2026: Ben's Takipçiler, Takip, Arkadaşlar and Ziyaretçiler stayed "–" on
 * iPhone now and then): `read` now; while `done` says nothing came yet (the read failed, as the first requests after
 * coming back from the background can), again after RETRY_MS; and once more each time the app comes back to the screen.
 * Returns how to stop.
 */
export function readWhileShown(read: () => Promise<unknown>, done: () => boolean): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let away = AppState.currentState === 'background';
  const attempt = (tries: number) => {
    clearTimeout(timer);
    void read()
      .catch(() => {})
      .then(() => {
        if (stopped || done() || tries >= RETRY_MS.length) return;
        timer = setTimeout(() => attempt(tries + 1), RETRY_MS[tries]);
      });
  };
  attempt(0);
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') away = true;
    else if (state === 'active' && away) {
      away = false;
      attempt(0);
    }
  });
  return () => {
    stopped = true;
    clearTimeout(timer);
    sub.remove();
  };
}
