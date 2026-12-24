// What runs only to be looked at (the ornaments' clocks, a countdown's text) rests while the app is in the background.
// The phone stops an app's timers there by itself, but not while a room or a call is open: its voice goes on behind the
// home screen (modules/similar-room-service), and every timer of the app with it. Nothing that is heard, counted or
// told to the server belongs here. For a timed read of the server: lib/live/while-active.
import { AppState } from 'react-native';

/**
 * Runs `start` now and again on each return from the background, and what it returned when the app goes there. iOS's
 * 'inactive' (a panel pulled over the app) isn't the background. Returns how to end it for good.
 */
export function whileShown(start: () => () => void): () => void {
  let stop = AppState.currentState === 'background' ? null : start();
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') {
      stop?.();
      stop = null;
    } else if (state === 'active') stop ??= start();
  });
  return () => {
    sub.remove();
    stop?.();
    stop = null;
  };
}

/** `look` every `ms` while the app is on screen, and at once on the way back. The first one is after `ms`. */
export function everyWhileShown(look: () => void, ms: number): () => void {
  let begun = false;
  const end = whileShown(() => {
    if (begun) look();
    const timer = setInterval(look, ms);
    return () => clearInterval(timer);
  });
  begun = true;
  return end;
}
