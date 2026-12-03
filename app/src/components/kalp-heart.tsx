// Kalp Seviyesi (docs/ILISKI_SISTEMI_PLAN.md, Faz 2): the relationship's heart at its level. Each level has its own
// heart (assets/hearts/iliski, the owners' set of 3 Dec 2026: kalp-N-hareket.webp moves, beating and sparkling, more at
// each level; kalp-N.webp the same heart still; kalp-N-s.webp small, for lists). A heart staff designed in the panel (Bağ işaretleri › Kalp Seviyesi)
// takes its place: the moving one when motion may play, else the still one. A panel heart with no moving
// picture beats softly (faster and a little bigger at higher levels); every heart stands still with "Animasyonları azalt" or "Efektleri kapat"; the level's number
// is never part of the picture (spec §9): callers write it beside.
import { useEffect, useState } from 'react';
import { Animated, Easing, Image, View } from 'react-native';

import { useHeartLooks } from '@/lib/live/relationships';
import { lookAt } from '@/lib/relationship-view';
import { useSettings } from '@/store';

/** Each level's moving heart, the same heart standing still, and the small one for lists. */
const ART: Record<number, readonly [number, number, number]> = {
  1: [require('../../assets/hearts/iliski/kalp-1-hareket.webp'), require('../../assets/hearts/iliski/kalp-1.webp'), require('../../assets/hearts/iliski/kalp-1-s.webp')],
  2: [require('../../assets/hearts/iliski/kalp-2-hareket.webp'), require('../../assets/hearts/iliski/kalp-2.webp'), require('../../assets/hearts/iliski/kalp-2-s.webp')],
  3: [require('../../assets/hearts/iliski/kalp-3-hareket.webp'), require('../../assets/hearts/iliski/kalp-3.webp'), require('../../assets/hearts/iliski/kalp-3-s.webp')],
  4: [require('../../assets/hearts/iliski/kalp-4-hareket.webp'), require('../../assets/hearts/iliski/kalp-4.webp'), require('../../assets/hearts/iliski/kalp-4-s.webp')],
  5: [require('../../assets/hearts/iliski/kalp-5-hareket.webp'), require('../../assets/hearts/iliski/kalp-5.webp'), require('../../assets/hearts/iliski/kalp-5-s.webp')],
  6: [require('../../assets/hearts/iliski/kalp-6-hareket.webp'), require('../../assets/hearts/iliski/kalp-6.webp'), require('../../assets/hearts/iliski/kalp-6-s.webp')],
  7: [require('../../assets/hearts/iliski/kalp-7-hareket.webp'), require('../../assets/hearts/iliski/kalp-7.webp'), require('../../assets/hearts/iliski/kalp-7-s.webp')],
  8: [require('../../assets/hearts/iliski/kalp-8-hareket.webp'), require('../../assets/hearts/iliski/kalp-8.webp'), require('../../assets/hearts/iliski/kalp-8-s.webp')],
  9: [require('../../assets/hearts/iliski/kalp-9-hareket.webp'), require('../../assets/hearts/iliski/kalp-9.webp'), require('../../assets/hearts/iliski/kalp-9-s.webp')],
  10: [require('../../assets/hearts/iliski/kalp-10-hareket.webp'), require('../../assets/hearts/iliski/kalp-10.webp'), require('../../assets/hearts/iliski/kalp-10-s.webp')],
};
const artOf = (level: number) => ART[Math.min(10, Math.max(1, Math.floor(level) || 1))];
/** The app's own heart picture of a level (above 10: the top one's). */
export const kalpArt = (level: number, small = false) => artOf(level)[small ? 2 : 1];

/**
 * The heart of `level`, `size` points square. `small`: the plain heart (lists, badges); `still`: never moves (a list
 * of many: spec §14, not every heart at once).
 */
export function KalpHeart({ level, size, small = false, still = false }: { level: number; size: number; small?: boolean; still?: boolean }) {
  const settings = useSettings();
  const looks = useHeartLooks();
  const calm = still || small || settings.reduceMotion || settings.effectsOff;
  const look = lookAt(looks, level);
  const panel = !!look;
  const [beat] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (calm || !panel) {
      beat.setValue(0);
      return;
    }
    const period = Math.max(900, 2200 - level * 120);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(beat, { toValue: 1, duration: period * 0.35, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(beat, { toValue: 0, duration: period * 0.65, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [calm, level, beat, panel]);
  const scale = beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.03 + Math.min(10, level) * 0.004] });
  // The app's own heart plays its moving picture; the panel's beats here when it has none.
  const plays = !calm && !look;
  const uri = look ? (calm ? (look.art ?? look.motion) : (look.motion ?? look.art)) : null;
  const box = Math.round(size * (look?.size ?? 1));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityRole="image" accessibilityLabel={`Kalp Seviyesi ${level}`}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Image source={uri ? { uri } : plays ? artOf(level)[0] : kalpArt(level, small)} style={{ width: box, height: box }} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>
    </View>
  );
}
