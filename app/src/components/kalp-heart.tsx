// Kalp Seviyesi (docs/ILISKI_SISTEMI_PLAN.md, Faz 2): the relationship's heart at its level. Each level has its own
// heart (assets/hearts/iliski, the owners' set of 3 Dec 2026: kalp-N-hareket.webp moves, beating and sparkling, more at
// each level; kalp-N.webp the same heart still; kalp-N-s.webp small, for lists). A heart staff designed in the panel (Bağ işaretleri › Kalp Seviyesi)
// takes its place: the moving one when motion may play, else the still one. A panel heart with no moving
// picture beats softly (faster and a little bigger at higher levels); every heart stands still with "Animasyonları azalt" or "Efektleri kapat"; the level's number
// is never part of the picture (spec §9): callers write it beside.
import { useMemo } from 'react';
import { Animated, Image, View } from 'react-native';

import { MovingImage } from '@/components/moving-image';

import { useCycle } from '@/lib/beat';
import { useHeartLooks } from '@/lib/live/relationships';
import { lookAt } from '@/lib/relationship-view';
import { useInSight } from '@/lib/motion-scope';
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
  // Out of sight (another screen or a full-screen window over it) it rests, its moving picture too.
  const inSight = useInSight();
  const calm = still || small || settings.reduceMotion || settings.effectsOff || !inSight;
  const look = lookAt(looks, level);
  const panel = !!look;
  const t = useCycle(Math.max(900, 2200 - level * 120), !calm && panel);
  // Quick out, slow back.
  const scale = useMemo(() => {
    const up = 0.03 + Math.min(10, level) * 0.004;
    return t.interpolate({ inputRange: [0, 0.12, 0.35, 0.6, 0.85, 1], outputRange: [1, 1 + up * 0.6, 1 + up, 1 + up * 0.6, 1 + up * 0.12, 1] });
  }, [t, level]);
  // The app's own heart plays its moving picture; the panel's beats here when it has none.
  const plays = !calm && !look;
  const uri = look ? (calm ? (look.art ?? look.motion) : (look.motion ?? look.art)) : null;
  const box = Math.round(size * (look?.size ?? 1));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityRole="image" accessibilityLabel={`Kalp Seviyesi ${level}`}>
      <Animated.View style={{ transform: [{ scale }] }}>
        {uri || plays ? (
          // A moving heart (an animated WebP): iOS plays it only through expo-image (components/moving-image).
          <MovingImage source={uri ? { uri } : artOf(level)[0]} style={{ width: box, height: box }} resizeMode="contain" accessibilityIgnoresInvertColors />
        ) : (
          <Image source={kalpArt(level, small)} style={{ width: box, height: box }} resizeMode="contain" accessibilityIgnoresInvertColors />
        )}
      </Animated.View>
    </View>
  );
}
