// A dressed chat bubble (data/bubbles): its body's two colours, a thin bright rim, a soft light along the top and its
// ornament resting on the top right corner. The words keep the bubble's own style and width; the ornament hangs over
// the edge, so the bubble leaves it a little room above and at the side. Nothing in it moves (a chat shows many).
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { RANK_BUBBLES, SHOP_BUBBLES, type BubbleDress } from '@/data/bubbles';

const ART: Record<string, number> = {
  kiraz: require('../../../assets/balon/kiraz.webp'),
  nota: require('../../../assets/balon/nota.webp'),
  okyanus: require('../../../assets/balon/okyanus.webp'),
  kedi: require('../../../assets/balon/kedi.webp'),
  panda: require('../../../assets/balon/panda.webp'),
  ayicik: require('../../../assets/balon/ayicik.webp'),
  gul: require('../../../assets/balon/gul.webp'),
  kelebek: require('../../../assets/balon/kelebek.webp'),
  ay: require('../../../assets/balon/ay.webp'),
  buz: require('../../../assets/balon/buz.webp'),
  lotus: require('../../../assets/balon/lotus.webp'),
  fiyonk: require('../../../assets/balon/fiyonk.webp'),
  alev: require('../../../assets/balon/alev.webp'),
  gezegen: require('../../../assets/balon/gezegen.webp'),
  simsek: require('../../../assets/balon/simsek.webp'),
  tavus: require('../../../assets/balon/tavus.webp'),
  melek: require('../../../assets/balon/melek.webp'),
  elmas: require('../../../assets/balon/elmas.webp'),
  anka: require('../../../assets/balon/anka.webp'),
  aslan: require('../../../assets/balon/aslan.webp'),
  'rutbe-1': require('../../../assets/balon/rutbe-1.webp'),
  'rutbe-2': require('../../../assets/balon/rutbe-2.webp'),
  'rutbe-3': require('../../../assets/balon/rutbe-3.webp'),
  'rutbe-4': require('../../../assets/balon/rutbe-4.webp'),
  'rutbe-5': require('../../../assets/balon/rutbe-5.webp'),
  'dogum-kadin': require('../../../assets/balon/dogum-kadin.webp'),
  'dogum-erkek': require('../../../assets/balon/dogum-erkek.webp'),
};

export const shopDressOf = (id?: string | null): BubbleDress | null => (id ? (SHOP_BUBBLES[id] ?? null) : null);
export const rankDressOf = (tier?: number | null): BubbleDress | null => RANK_BUBBLES[Math.min(5, Math.max(0, Math.floor(Number(tier) || 0)))] ?? null;

/** How far the ornament hangs over the bubble's top and right edge, and its size. */
const ORNAMENT = 30;
const OVER = 11;
const RADII = ['borderRadius', 'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'] as const;

const cornersOf = (style: StyleProp<ViewStyle>): ViewStyle => {
  const flat = StyleSheet.flatten(style) ?? {};
  const out: { [K in (typeof RADII)[number]]?: number } = {};
  for (const k of RADII) if (flat[k] !== undefined) out[k] = flat[k] as number;
  return out;
};

/** The dress alone, behind a bubble's words: the first child of a bubble that isn't clipped. `style`: the bubble's. */
export function BubbleSkin({ dress, style }: { dress: BubbleDress; style?: StyleProp<ViewStyle> }) {
  const corners = cornersOf(style);
  return (
    <>
      <LinearGradient colors={dress.body} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, corners, { pointerEvents: 'none' }]} />
      <LinearGradient colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0)']} style={[s.light, corners, { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, pointerEvents: 'none' }]} />
      <View style={[StyleSheet.absoluteFill, corners, { borderWidth: 1.5, borderColor: dress.rim, pointerEvents: 'none' }]} />
      <Image source={ART[dress.art]} style={s.art} resizeMode="contain" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
    </>
  );
}

/** `style`: the bubble's own (corners, padding, width); its colours are the dress's. */
export function DressedBubble({ dress, style, children }: { dress: BubbleDress; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return (
    <View style={[style, DRESSED]}>
      <BubbleSkin dress={dress} style={style} />
      {children}
    </View>
  );
}

/** What a dressed bubble's box adds to its style: no colour of its own, room for the ornament. */
export const DRESSED: ViewStyle = { marginTop: OVER, marginRight: OVER, paddingRight: 20, minWidth: 54, backgroundColor: 'transparent', borderWidth: 0 };

const s = StyleSheet.create({
  light: { position: 'absolute', left: 0, right: 0, top: 0, height: 14 },
  art: { position: 'absolute', right: -OVER, top: -OVER - 2, width: ORNAMENT, height: ORNAMENT, pointerEvents: 'none' },
});
