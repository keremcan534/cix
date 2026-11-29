// Kalp Seviyesi (docs/ILISKI_SISTEMI_PLAN.md, Faz 2): the relationship's heart at its level. Each level has its own
// heart (assets/hearts/iliski: kalp-N.png with the level's ring and sparkles, kalp-N-s.png the plain heart for lists;
// drawn for Similar Club, the mockups' SVG). A heart staff designed in the panel (Bağ işaretleri › Kalp Seviyesi)
// takes its place: the moving one when motion may play, else the still one. The heart beats softly (faster and a
// little bigger at higher levels) and stands still with "Animasyonları azalt" or "Efektleri kapat"; the level's number
// is never part of the picture (spec §9): callers write it beside.
import { useEffect, useState } from 'react';
import { Animated, Easing, Image, View } from 'react-native';

import { useHeartLooks } from '@/lib/live/relationships';
import { lookAt } from '@/lib/relationship-view';
import { useSettings } from '@/store';

const ART: Record<number, readonly [number, number]> = {
  1: [require('../../assets/hearts/iliski/kalp-1.png'), require('../../assets/hearts/iliski/kalp-1-s.png')],
  2: [require('../../assets/hearts/iliski/kalp-2.png'), require('../../assets/hearts/iliski/kalp-2-s.png')],
  3: [require('../../assets/hearts/iliski/kalp-3.png'), require('../../assets/hearts/iliski/kalp-3-s.png')],
  4: [require('../../assets/hearts/iliski/kalp-4.png'), require('../../assets/hearts/iliski/kalp-4-s.png')],
  5: [require('../../assets/hearts/iliski/kalp-5.png'), require('../../assets/hearts/iliski/kalp-5-s.png')],
  6: [require('../../assets/hearts/iliski/kalp-6.png'), require('../../assets/hearts/iliski/kalp-6-s.png')],
  7: [require('../../assets/hearts/iliski/kalp-7.png'), require('../../assets/hearts/iliski/kalp-7-s.png')],
  8: [require('../../assets/hearts/iliski/kalp-8.png'), require('../../assets/hearts/iliski/kalp-8-s.png')],
  9: [require('../../assets/hearts/iliski/kalp-9.png'), require('../../assets/hearts/iliski/kalp-9-s.png')],
  10: [require('../../assets/hearts/iliski/kalp-10.png'), require('../../assets/hearts/iliski/kalp-10-s.png')],
};
/** The app's own heart picture of a level (above 10: the top one's). */
export const kalpArt = (level: number, small = false) => ART[Math.min(10, Math.max(1, Math.floor(level) || 1))][small ? 1 : 0];

/**
 * The heart of `level`, `size` points square. `small`: the plain heart (lists, badges); `still`: never moves (a list
 * of many: spec §14, not every heart at once).
 */
export function KalpHeart({ level, size, small = false, still = false }: { level: number; size: number; small?: boolean; still?: boolean }) {
  const settings = useSettings();
  const looks = useHeartLooks();
  const calm = still || small || settings.reduceMotion || settings.effectsOff;
  const look = lookAt(looks, level);
  const [beat] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (calm) {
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
  }, [calm, level, beat]);
  const scale = beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.03 + Math.min(10, level) * 0.004] });
  const uri = look ? (calm ? (look.art ?? look.motion) : (look.motion ?? look.art)) : null;
  const box = Math.round(size * (look?.size ?? 1));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityRole="image" accessibilityLabel={`Kalp Seviyesi ${level}`}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Image source={uri ? { uri } : kalpArt(level, small)} style={{ width: box, height: box }} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>
    </View>
  );
}
