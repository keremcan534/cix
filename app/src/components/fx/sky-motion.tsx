// A night-sky backdrop that lives (the home screen's: the Milky Way over a mountain lake): the photo drifts in very
// slowly and back, a few stars twinkle in the sky part, and now and then a shooting star crosses the top. The drift and
// the stars take slow steps (lib/beat), as each one draws the whole screen again; only a shooting star runs at the
// screen's own speed, for the second it lasts. It stands still with "Animasyonları azalt" or "Tüm efektleri kapat", and
// stops while its screen is out of sight (another tab, a room over it).
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { swing, useSlowCycle } from '@/lib/beat';
import { useInSight } from '@/lib/motion-scope';
import { useSettings } from '@/store';

const STAR = require('../../../assets/fx/yildiz-parilti.png');

/** Twinkling stars: where (parts of the screen), how big (dp), one twinkle's length and the pause before it (ms). */
const TWINKLES = [
  { x: 0.12, y: 0.07, size: 18, ms: 2600, wait: 400 },
  { x: 0.78, y: 0.05, size: 14, ms: 3200, wait: 1900 },
  { x: 0.46, y: 0.13, size: 22, ms: 3600, wait: 900 },
  { x: 0.9, y: 0.21, size: 12, ms: 2400, wait: 2700 },
  { x: 0.24, y: 0.27, size: 16, ms: 3000, wait: 1300 },
  { x: 0.64, y: 0.32, size: 13, ms: 2800, wait: 3300 },
  { x: 0.06, y: 0.38, size: 11, ms: 2200, wait: 2100 },
  { x: 0.84, y: 0.42, size: 15, ms: 3400, wait: 600 },
] as const;

/** Shooting stars: where each starts (parts of the screen), how far it falls (dp), how long it waits between two (ms). */
const METEORS = [
  { x: 0.08, y: 0.06, dx: 230, dy: 96, every: 9000, first: 3500 },
  { x: 0.52, y: 0.03, dx: 170, dy: 72, every: 13000, first: 8500 },
] as const;

/** The photo's slow drift, there and back (ms). */
const DRIFT_MS = 60_000;

/** The photo (its `children`) drifting in slowly, with the stars and shooting stars over it. */
export function SkyMotion({ children }: { children: ReactNode }) {
  const { reduceMotion, effectsOff } = useSettings();
  const calm = reduceMotion || effectsOff;
  const on = useInSight() && !calm;
  // On the slow clock: at this pace a step is a fifth of a pixel, and each one draws the whole screen again.
  const t = useSlowCycle(DRIFT_MS, !calm);
  const drift = useMemo(() => ({ transform: [{ scale: swing(t, 1.02, 1.09) }, { translateY: swing(t, 0, -14) }] }), [t]);
  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, drift]}>{children}</Animated.View>
      {on && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {TWINKLES.map((w, i) => (
            <Twinkle key={i} {...w} />
          ))}
          {METEORS.map((m, i) => (
            <Meteor key={i} {...m} />
          ))}
        </View>
      )}
    </>
  );
}

/** One star: dark for `wait`, then it lights up and goes out over `ms`. */
const Twinkle = memo(function Twinkle({ x, y, size, ms, wait }: { x: number; y: number; size: number; ms: number; wait: number }) {
  const t = useSlowCycle(ms + wait, true, y);
  const look = useMemo(() => {
    const dark = wait / (ms + wait);
    const at = [0, dark, dark + (1 - dark) * 0.25, (1 + dark) / 2, dark + (1 - dark) * 0.75, 1];
    const line = (lo: number, hi: number) => t.interpolate({ inputRange: at, outputRange: [lo, lo, (lo + hi) / 2, hi, (lo + hi) / 2, lo] });
    return { opacity: line(0, 0.95), transform: [{ scale: line(0.4, 1) }] };
  }, [t, ms, wait]);
  return (
    <Animated.Image
      source={STAR}
      style={[
        {
          position: 'absolute',
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          width: size,
          height: size,
          marginLeft: -size / 2,
          marginTop: -size / 2,
        },
        look,
      ]}
      fadeDuration={0}
    />
  );
});

/** One shooting star: a thin streak, bright at its head, crossing and fading out. */
function Meteor({ x, y, dx, dy, every, first }: { x: number; y: number; dx: number; dy: number; every: number; first: number }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    // Nothing runs between two: a waiting loop kept the native driver going.
    let timer: ReturnType<typeof setTimeout>;
    const run = () => {
      t.setValue(0);
      Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.in(Easing.quad), useNativeDriver: true }).start();
      timer = setTimeout(run, every);
    };
    timer = setTimeout(run, first);
    return () => {
      clearTimeout(timer);
      t.stopAnimation();
    };
  }, [t, every, first]);
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <Animated.View
      style={[
        s.meteor,
        {
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          opacity: t.interpolate({ inputRange: [0, 0.12, 0.7, 1], outputRange: [0, 1, 0.9, 0] }),
          transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, dx] }) }, { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, dy] }) }, { rotate: `${deg}deg` }],
        },
      ]}
    >
      <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(232,214,255,0.55)', '#FFFFFF']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={s.streak} />
    </Animated.View>
  );
}

const s = StyleSheet.create({
  // The streak trails its head (the right end), so it is drawn to the left of where it stands.
  meteor: { position: 'absolute', width: 120, height: 2, marginLeft: -120 },
  streak: { flex: 1, borderRadius: 1 },
});
