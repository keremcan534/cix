// A Sahne dancer (components/ReactionArt DANCERS): eight drawn poses on one sheet, changed on the room's beat
// (lib/live/beat) and once between two beats, with a small native bounce on each. Without music it keeps its own time.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, View } from 'react-native';

import { onBeat, REST_BEAT_MS } from '@/lib/live/beat';

/** `more`: a second sheet of eight (poses 8–15), for a dance of sixteen. `story`: these poses one after another, `ms` each, instead of a dance (over and over with `loop`, else it stays on the last). */
export type DancerArt = { sheet: number; more?: number; story?: { poses: readonly number[]; ms: number; loop?: true } };
/** A pose's size and the clear gutter round it on the sheet (4 × 2). */
const POSE = 320;
const GUTTER = 2;
const CELL = POSE + 2 * GUTTER;
/** The dance: a pose, and whether it is turned round. */
const STEPS: readonly (readonly [number, boolean])[] = [
  [0, false], [1, false], [2, false], [3, false], [0, true], [4, false], [2, true], [4, true],
  [5, false], [7, false], [5, true], [7, false], [6, false], [1, false], [6, true], [3, false],
];
/** The dance of sixteen poses. */
const LONG_STEPS: readonly (readonly [number, boolean])[] = [
  [0, false], [1, false], [8, false], [3, false], [2, false], [4, false], [9, false], [10, false],
  [5, false], [11, false], [12, false], [13, false], [0, true], [14, false], [6, false], [15, false],
  [7, false], [4, true], [8, true], [5, true], [11, true], [2, true], [13, true], [7, true],
];

/** Counts half beats: on the room's beat, or its own when the room has none. */
function useSteps(onStep: () => void, storyMs?: number) {
  const now = useRef(onStep);
  useEffect(() => {
    now.current = onStep;
  });
  useEffect(() => {
    if (storyMs) {
      const t = setInterval(() => now.current(), storyMs);
      return () => clearInterval(t);
    }
    let half: ReturnType<typeof setTimeout> | undefined;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const beat = (gap: number) => {
      clearTimeout(half);
      clearTimeout(rest);
      now.current();
      half = setTimeout(() => now.current(), gap / 2);
      // The next beat didn't come: its own time from here.
      rest = setTimeout(() => beat(REST_BEAT_MS), gap > REST_BEAT_MS ? gap * 1.6 : REST_BEAT_MS * heard());
    };
    let last = 0;
    const heard = () => (Date.now() - last < 1_500 ? 1.8 : 1);
    beat(REST_BEAT_MS);
    const off = onBeat((gap) => {
      last = Date.now();
      beat(gap);
    });
    return () => {
      off();
      clearTimeout(half);
      clearTimeout(rest);
    };
  }, [storyMs]);
}

export function StageDancer({ art, size, label }: { art: DancerArt; size: number; label?: string }) {
  const { story } = art;
  const [step, setStep] = useState(0);
  const [hop] = useState(() => new Animated.Value(0));
  useSteps(() => {
    // A told story's last pose stays.
    if (story && !story.loop && step >= story.poses.length - 1) return;
    setStep((n) => n + 1);
    hop.setValue(0);
    Animated.timing(hop, { toValue: 1, duration: 170, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, story?.ms);
  const [pose, turned] = story ? ([story.poses[step % story.poses.length], false] as const) : art.more ? LONG_STEPS[step % LONG_STEPS.length] : STEPS[step % STEPS.length];
  const k = size / POSE;
  return (
    <Animated.View
      accessible={!!label}
      accessibilityLabel={label}
      style={{
        width: size,
        height: size,
        overflow: 'hidden',
        transform: [
          { translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [size * 0.035, 0] }) },
          { scaleY: hop.interpolate({ inputRange: [0, 1], outputRange: [0.93, 1] }) },
          { scaleX: hop.interpolate({ inputRange: [0, 1], outputRange: [1.05, 1] }) },
        ],
      }}
    >
      <View style={{ width: size, height: size, overflow: 'hidden', transform: [{ scaleX: turned ? -1 : 1 }] }}>
        {/* Both sheets stay drawn, so changing between them never blinks. */}
        {[art.sheet, ...(art.more ? [art.more] : [])].map((sheet, i) => (
          <Image
            key={i}
            source={sheet}
            fadeDuration={0}
            style={{ position: 'absolute', opacity: Math.floor(pose / 8) === i ? 1 : 0, left: -((pose % 4) * CELL + GUTTER) * k, top: -(Math.floor((pose % 8) / 4) * CELL + GUTTER) * k, width: 4 * CELL * k, height: 2 * CELL * k }}
            accessibilityIgnoresInvertColors
          />
        ))}
      </View>
    </Animated.View>
  );
}
