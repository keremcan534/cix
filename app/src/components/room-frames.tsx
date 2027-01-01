// A room's frames in the room list, opened by its level (the panel's Oda seviyeleri; data/room-level-values): one around
// its picture and one around its whole card. The card's is three pictures: its two ends keep their shape and the plain
// lines between them stretch to the card's width.
import { Image, StyleSheet, View } from 'react-native';

import type { CoverFrame, RowFrame } from '@/data/room-level-values';

const COVER: Record<CoverFrame, number> = {
  altin: require('../../assets/room/kart-cerceve-altin.webp'),
  yakut: require('../../assets/room/kart-cerceve-yakut.webp'),
  efsane: require('../../assets/room/kart-cerceve-efsane.webp'),
};
const ROW: Record<RowFrame, { left: number; mid: number; right: number }> = {
  'satir-kristal': { left: require('../../assets/room/satir-kristal-sol.webp'), mid: require('../../assets/room/satir-kristal-orta.webp'), right: require('../../assets/room/satir-kristal-sag.webp') },
  'satir-zirve': { left: require('../../assets/room/satir-zirve-sol.webp'), mid: require('../../assets/room/satir-zirve-orta.webp'), right: require('../../assets/room/satir-zirve-sag.webp') },
  'satir-kraliyet': { left: require('../../assets/room/satir-kraliyet-sol.webp'), mid: require('../../assets/room/satir-kraliyet-orta.webp'), right: require('../../assets/room/satir-kraliyet-sag.webp') },
  'satir-anka': { left: require('../../assets/room/satir-anka-sol.webp'), mid: require('../../assets/room/satir-anka-orta.webp'), right: require('../../assets/room/satir-anka-sag.webp') },
};
/** The glow under a framed picture or card. */
export const FRAME_GLOW: Record<CoverFrame | RowFrame, string> = {
  altin: 'rgba(255,211,77,0.55)',
  yakut: 'rgba(255,77,77,0.55)',
  efsane: 'rgba(255,215,0,0.75)',
  'satir-kristal': 'rgba(123,97,255,0.45)',
  'satir-zirve': 'rgba(255,138,0,0.45)',
  'satir-kraliyet': 'rgba(198,40,40,0.45)',
  'satir-anka': 'rgba(255,215,0,0.55)',
};

/** Laid over the picture's box. */
export function CoverFrameArt({ frame, size }: { frame: CoverFrame; size: number }) {
  return <Image source={COVER[frame]} style={{ position: 'absolute', left: 0, top: 0, width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no" />;
}

/** Laid over the card, a few pixels past its edge; touches go through it. */
export function RowFrameArt({ frame }: { frame: RowFrame }) {
  const a = ROW[frame];
  return (
    <View pointerEvents="none" style={s.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={s.end}>
        <Image source={a.left} style={s.fill} resizeMode="stretch" />
      </View>
      <View style={s.mid}>
        <Image source={a.mid} style={s.fill} resizeMode="stretch" />
      </View>
      <View style={s.end}>
        <Image source={a.right} style={s.fill} resizeMode="stretch" />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { position: 'absolute', left: -4, right: -4, top: -3, bottom: -3, flexDirection: 'row' },
  // The cut pictures are 3 wide to 4 high. Sized by a box: a picture alone would keep its own width on some platforms.
  end: { height: '100%', aspectRatio: 3 / 4 },
  // Over its neighbours by a hair, so no gap shows between the pieces.
  mid: { flex: 1, height: '100%', marginHorizontal: -0.5 },
  fill: { width: '100%', height: '100%' },
});
