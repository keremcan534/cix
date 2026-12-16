// Özel profil animasyonu (the owners' Rütbe şartnamesi §19; made whole 16 Dec 2026): the tier's emblem, faint, in a
// corner of the profile's cover with a slow light on it, and the tier's own motes of light rising over the cover, more
// of them and richer toward Dük (Kont 3, Markiz 5, Dük 7 with a gold shimmer). Drawn in code on the shared slow clock
// (lib/beat: no loop of its own), never over the person's details, never catching a tap, and still when the phone asks
// for less motion (Animasyonları azalt, Hafif efektler).
import { useMemo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { Art } from '@/components/Art';
import { nobleInfo } from '@/data/status';
import { swing, useCycle, useSlowCycle } from '@/lib/beat';

/** Each tier's motes: their colours and how many rise at once. */
const MOTES: Record<number, { colors: readonly string[]; count: number; shimmer?: boolean }> = {
  1: { colors: ['#E2E8F0', '#FF6576'], count: 2 },
  2: { colors: ['#CCFBF1', '#E8A08C'], count: 3 },
  3: { colors: ['#DBEAFE', '#F6BD60'], count: 3 },
  4: { colors: ['#FFC1D3', '#F6BD60', '#FFFFFF'], count: 5 },
  5: { colors: ['#FDE68A', '#FFF4DE', '#FCD34D'], count: 7, shimmer: true },
};
/** Where each mote rises across the cover (share of its width) and how far through the clock it starts. */
const PLACES = [0.08, 0.22, 0.37, 0.52, 0.66, 0.8, 0.93];
const PHASES = [0, 0.43, 0.71, 0.18, 0.86, 0.33, 0.58];
const RISE = 130;

export const rankMotesOf = (tier: number) => MOTES[Math.min(5, Math.max(0, Math.floor(Number(tier) || 0)))] ?? null;

export function RankGlow({ tier, still, size = 72 }: { tier: number; still: boolean; size?: number }) {
  const t = useCycle(4000, !still);
  const drift = useSlowCycle(9000, !still);
  const light = useMemo(() => (still ? 0.35 : swing(t, 0.18, 0.45)), [t, still]);
  const shimmer = useMemo(() => swing(t, 0, 0.12), [t]);
  const motes = rankMotesOf(tier);
  // One rising mote: `drift` plus its phase runs 0–2; each half is one rise from the bottom, fading out at the top.
  const rising = useMemo(
    () =>
      PHASES.map((ph) => {
        const p = Animated.add(drift, ph);
        return {
          up: p.interpolate({ inputRange: [0, 0.999, 1, 1.999, 2], outputRange: [0, -RISE, 0, -RISE, -RISE] }),
          fade: p.interpolate({ inputRange: [0, 0.15, 0.75, 0.999, 1, 1.15, 1.75, 1.999, 2], outputRange: [0, 0.9, 0.6, 0, 0, 0.9, 0.6, 0, 0] }),
        };
      }),
    [drift],
  );
  const art = nobleInfo(tier)?.art;
  if (!art) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {motes?.shimmer && !still && <Animated.View style={[s.shimmer, { opacity: shimmer }]} />}
      {!still &&
        motes &&
        PLACES.slice(0, motes.count).map((x, i) => {
          const d = 4 + (i % 3) * 2;
          const c = motes.colors[i % motes.colors.length];
          return (
            <Animated.View
              key={i}
              style={[s.mote, { left: `${x * 100}%`, width: d, height: d, borderRadius: d, backgroundColor: c, boxShadow: `0 0 ${d * 2}px ${c}`, opacity: rising[i].fade, transform: [{ translateY: rising[i].up }] }]}
            />
          );
        })}
      <Animated.View style={[s.glow, { opacity: light }]}>
        <Art name={art} size={size} />
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  glow: { position: 'absolute', right: 12, top: 10 },
  mote: { position: 'absolute', bottom: 6 },
  shimmer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: '#FCD34D' },
});
