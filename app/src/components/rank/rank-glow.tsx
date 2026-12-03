// Özel profil animasyonu (the owners' Rütbe şartnamesi §19): the tier's emblem, faint, in a corner of the profile's
// cover with a slow light on it. Never over the person's details, never catching a tap, and still when the phone asks
// for less motion (Animasyonları azalt, Hafif efektler).
import { useMemo } from 'react';
import { Animated, StyleSheet } from 'react-native';

import { Art } from '@/components/Art';
import { nobleInfo } from '@/data/status';
import { swing, useCycle } from '@/lib/beat';

export function RankGlow({ tier, still, size = 72 }: { tier: number; still: boolean; size?: number }) {
  const t = useCycle(4000, !still);
  const light = useMemo(() => (still ? 0.35 : swing(t, 0.18, 0.45)), [t, still]);
  const art = nobleInfo(tier)?.art;
  if (!art) return null;
  return (
    <Animated.View style={[s.glow, { opacity: light }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Art name={art} size={size} />
    </Animated.View>
  );
}

const s = StyleSheet.create({ glow: { position: 'absolute', right: 12, top: 10 } });
