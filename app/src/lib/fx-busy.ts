// Whether a gift or an effect is on the screen now: the stage's effect (a gift's video, a big gift's show, a gift's pop,
// a full-screen Hareketli, the Oda roketi), gifts flying to the seats, an entry effect, a seat's Hareketli. The memory
// collector (lib/native-gc) waits while one plays: its full collection holds the JS thread and shows mid-gift.
// Each piece marks itself while it is drawn (`useFxPlaying`); a count, so pieces playing together don't clear each other.
import { useEffect } from 'react';

let playing = 0;

/** Marks one effect as playing; the returned end unmarks it (once, however often it is called). */
export function fxBegin(): () => void {
  playing += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    playing -= 1;
  };
}

/** Whether any effect plays now. */
export const fxPlaying = () => playing > 0;

/** Marks the component's effect as playing while it is drawn and `on`. */
export function useFxPlaying(on = true): void {
  useEffect(() => (on ? fxBegin() : undefined), [on]);
}
