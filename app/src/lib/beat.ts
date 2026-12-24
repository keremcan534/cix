// The one clock of everything that moves only to look good: breathing frames, floating icons, halos, sparkles, hearts.
// Each of them used to run its own loop on the phone's native animation driver. Every such loop updates its views on
// every refresh of the screen (60 or 120 a second) and, as no two were in step, some view changed on every refresh: the
// phone redrew most of the screen all the time, even with nothing happening, and had little left for scrolling and
// gifts. Here they all take their steps together, `BEAT_FPS` a second, and between two steps nothing is drawn at all.
// What moves so slowly that no one sees its steps (the home sky's drift) takes them on the slow clock, `SLOW_FPS`.
// With the app in the background both clocks stand still, a room open or not (lib/while-shown).
// What answers a finger or tells something (a press, a flying gift, a speaker's ring) keeps its own full-speed motion.
import { useEffect, useMemo } from 'react';
import { Animated, Platform } from 'react-native';

import { useInSight } from '@/lib/motion-scope';
import { everyWhileShown } from '@/lib/while-shown';

export const BEAT_FPS = 30;
export const SLOW_FPS = 12;
/** The clocks go round once a minute; a motion's period is a whole part of it, so nothing jumps at the turn. */
const ROUND_MS = 60_000;
// Off on the web, which has no native driver.
const NATIVE = Platform.OS !== 'web';

/** 0 to 1 over one cycle; everything below hangs on it. */
export type Cycle = Animated.AnimatedInterpolation<number>;

/** What a still motion stands at (`at`: a thousandth of a turn): one value per place, never moved. */
const stills = new Map<number, Cycle>();
const stillAt = (at: number): Cycle => {
  const key = Math.round(at * 1000) / 1000;
  let v = stills.get(key);
  if (!v) stills.set(key, (v = new Animated.Value(key) as unknown as Cycle));
  return v;
};

/** A clock of `fps` steps a second, standing still with no one on it. */
function makeClock(fps: number) {
  const value = new Animated.Value(0);
  let users = 0;
  let stop: (() => void) | null = null;
  let native = false;
  const clock = { value, now: 0, hold };
  const tick = () => {
    clock.now = (Date.now() % ROUND_MS) / ROUND_MS;
    value.setValue(clock.now);
  };
  /** Keeps it going until the returned function is called. */
  function hold() {
    users += 1;
    if (!stop) {
      // Its value lives on the native side: a step moves every view in one go, and no component is drawn again.
      if (NATIVE && !native) {
        native = true;
        Animated.timing(value, { toValue: 0, duration: 1, useNativeDriver: true }).start();
      }
      stop = everyWhileShown(tick, Math.floor(1000 / fps));
    }
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      users -= 1;
      if (users > 0 || !stop) return;
      stop();
      stop = null;
    };
  }
  return clock;
}
const beat = makeClock(BEAT_FPS);
const slow = makeClock(SLOW_FPS);

/** How many times a motion of `ms` goes round in the clock's round: a whole number. */
export const turnsOf = (ms: number) => Math.max(1, Math.round(ROUND_MS / Math.max(1, ms)));

function useClockCycle(clock: ReturnType<typeof makeClock>, ms: number, on: boolean, phase: number, rest: number): Cycle {
  const inSight = useInSight();
  const going = on && inSight;
  useEffect(() => (going ? clock.hold() : undefined), [clock, going]);
  return useMemo(() => {
    if (!on) return stillAt(rest);
    const turns = turnsOf(ms);
    // Out of sight it stands where it had come to, so nothing jumps while the screen slides away or comes back.
    if (!inSight) return stillAt((clock.now * turns + phase) % 1);
    const round = turns === 1 ? clock.value : Animated.multiply(clock.value, turns);
    return Animated.modulo(phase ? Animated.add(round, phase) : round, 1) as unknown as Cycle;
  }, [clock, ms, on, inSight, phase, rest]);
}

/**
 * A value going 0 to 1 every `ms`, round and round, `phase` (0 to 1) ahead; while not `on` it stands at `rest`, and while
 * out of sight (lib/motion-scope) it waits where it was: still, it costs nothing. Make what hangs on it with `useMemo` on
 * the value, as it changes with these.
 */
export const useCycle = (ms: number, on: boolean, phase = 0, rest = 0): Cycle => useClockCycle(beat, ms, on, phase, rest);
/** The same on the slow clock. */
export const useSlowCycle = (ms: number, on: boolean, phase = 0, rest = 0): Cycle => useClockCycle(slow, ms, on, phase, rest);

const POINTS = Array.from({ length: 13 }, (_, i) => i / 12);
/** There and back over one cycle, softly at both ends: `from` at 0, `to` in the middle. */
export const swing = (t: Cycle, from: number, to: number) =>
  t.interpolate({ inputRange: POINTS, outputRange: POINTS.map((k) => from + ((to - from) * (1 - Math.cos(2 * Math.PI * k))) / 2) });
/** Once round over one cycle, steadily (`turns` times; below 0: the other way). */
export const spin = (t: Cycle, turns = 1) => t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${360 * turns}deg`] });
