// The Skia drawings' clock (waves, shining icons, the treasury's air): milliseconds since it started, moving in steps.
// Skia's own clock (useClock) draws each canvas again on every refresh of the screen, 60 or 120 times a second. Every
// canvas is a window of its own to the phone, handed over on the UI thread each time it is drawn, so what counts is how
// many are drawn a second: few of them take 30 steps a second, more of them fewer, in turns, so that a room where
// everyone speaks stays as smooth as one where one does.
import { useEffect } from 'react';
import { useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';

/** A step's length (ms) with `n` canvases moving. */
export const stepMs = (n: number) => 1000 / (n <= 2 ? 30 : n <= 4 ? 20 : 15);

/** The canvases moving now, in the order they started; each is told when their number changes. */
const moving: ((place: number, all: number) => void)[] = [];
const tell = () => moving.forEach((f, i) => f(i, moving.length));
function join(f: (place: number, all: number) => void) {
  moving.push(f);
  tell();
  return () => {
    moving.splice(moving.indexOf(f), 1);
    tell();
  };
}

/** The clock while `on`; off, it stands where it was and costs nothing. */
export function useStepClock(on = true): SharedValue<number> {
  const time = useSharedValue(0);
  // The step last drawn and its time on the system's clock; -1 until the first one after starting.
  const last = useSharedValue(-1);
  const at = useSharedValue(-1);
  const step = useSharedValue(stepMs(1));
  const shift = useSharedValue(0);
  const frame = useFrameCallback(({ timestamp }) => {
    'worklet';
    const n = Math.floor((timestamp + shift.value) / step.value);
    if (n === last.value) return;
    last.value = n;
    // Coming back from a rest it goes on from where it stopped.
    if (at.value >= 0) time.value += Math.min(timestamp - at.value, 250);
    at.value = timestamp;
  }, false);
  useEffect(() => {
    if (!on) return;
    const leave = join((place, all) => {
      step.set(stepMs(all));
      shift.set(all <= 2 ? 0 : (place % 3) * (1000 / 60));
    });
    at.set(-1);
    last.set(-1);
    frame.setActive(true);
    return () => {
      leave();
      frame.setActive(false);
    };
  }, [frame, on, step, shift, at, last]);
  return time;
}
