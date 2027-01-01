// Cömertlik and Yankı rozetleri (the owners' design sets, 22–23 Nov 2026): for each level group (11 Cömertlik, 10 Yankı)
// a big emblem (its stone in a crown of wings with the group's name on a ribbon; the level range is written under it
// as live text, since Seviye ve VIP ayarları can move the ranges) and a long plate drawn next to a name with the
// person's level written live in its number field. The pictures were cut from the designer's sheets
// (assets/levels/comertlik, made by the package's own cutouts: the range chip taken off the emblems, the plates'
// printed numbers painted out from the numbered sheet). Each group's look is found by its key (data/wealth
// LevelTier.look), so the groups the server sends keep the pictures of the app's group in the same place.
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { LevelMark } from '@/components/level-marks';
import { Text } from '@/components/text';
import type { TierLook } from '@/data/wealth';
import type { LevelKind } from '@/lib/level-link';

/**
 * Each group's pictures: the emblem (`ratio` its width over height) and the plate (`ratio`, and where its number
 * field is: the centre `cx`, `cy` and the printed digits' height `h`, as fractions of the plate).
 */
const ART: Record<TierLook, { emblem: number; emblemRatio: number; plate: number; plateRatio: number; cx: number; cy: number; h: number }> = {
  kuvars: { emblem: require('../../assets/levels/comertlik/rozet-kuvars.webp'), emblemRatio: 384 / 310, plate: require('../../assets/levels/comertlik/plaka-kuvars.webp'), plateRatio: 288 / 102, cx: 0.75, cy: 0.533, h: 0.367 },
  opal: { emblem: require('../../assets/levels/comertlik/rozet-opal.webp'), emblemRatio: 384 / 308, plate: require('../../assets/levels/comertlik/plaka-opal.webp'), plateRatio: 288 / 114, cx: 0.774, cy: 0.582, h: 0.365 },
  akik: { emblem: require('../../assets/levels/comertlik/rozet-akik.webp'), emblemRatio: 384 / 305, plate: require('../../assets/levels/comertlik/plaka-akik.webp'), plateRatio: 288 / 116, cx: 0.784, cy: 0.55, h: 0.351 },
  ametist: { emblem: require('../../assets/levels/comertlik/rozet-ametist.webp'), emblemRatio: 384 / 318, plate: require('../../assets/levels/comertlik/plaka-ametist.webp'), plateRatio: 288 / 122, cx: 0.728, cy: 0.541, h: 0.31 },
  topaz: { emblem: require('../../assets/levels/comertlik/rozet-topaz.webp'), emblemRatio: 384 / 330, plate: require('../../assets/levels/comertlik/plaka-topaz.webp'), plateRatio: 288 / 105, cx: 0.748, cy: 0.558, h: 0.361 },
  zumrut: { emblem: require('../../assets/levels/comertlik/rozet-zumrut.webp'), emblemRatio: 384 / 318, plate: require('../../assets/levels/comertlik/plaka-zumrut.webp'), plateRatio: 288 / 108, cx: 0.757, cy: 0.539, h: 0.368 },
  yakut: { emblem: require('../../assets/levels/comertlik/rozet-yakut.webp'), emblemRatio: 384 / 322, plate: require('../../assets/levels/comertlik/plaka-yakut.webp'), plateRatio: 288 / 116, cx: 0.783, cy: 0.532, h: 0.355 },
  safir: { emblem: require('../../assets/levels/comertlik/rozet-safir.webp'), emblemRatio: 384 / 316, plate: require('../../assets/levels/comertlik/plaka-safir.webp'), plateRatio: 288 / 118, cx: 0.738, cy: 0.527, h: 0.327 },
  pirlanta: { emblem: require('../../assets/levels/comertlik/rozet-pirlanta.webp'), emblemRatio: 384 / 320, plate: require('../../assets/levels/comertlik/plaka-pirlanta.webp'), plateRatio: 288 / 101, cx: 0.759, cy: 0.578, h: 0.348 },
  hazine: { emblem: require('../../assets/levels/comertlik/rozet-hazine.webp'), emblemRatio: 384 / 337, plate: require('../../assets/levels/comertlik/plaka-hazine.webp'), plateRatio: 288 / 110, cx: 0.806, cy: 0.585, h: 0.324 },
  efsane: { emblem: require('../../assets/levels/comertlik/rozet-efsane.webp'), emblemRatio: 384 / 335, plate: require('../../assets/levels/comertlik/plaka-efsane.webp'), plateRatio: 288 / 118, cx: 0.81, cy: 0.622, h: 0.26 },
  // Yankı (the owners' "Yankı Rozetleri – Tam Tasarım Seti", 23 Nov 2026): the same two pictures for its 10 groups.
  'kivilcim': { emblem: require('../../assets/levels/yanki/rozet-kivilcim.webp'), emblemRatio: 384 / 299, plate: require('../../assets/levels/yanki/plaka-kivilcim.webp'), plateRatio: 288 / 112, cx: 0.77, cy: 0.524, h: 0.326 },
  'isilti': { emblem: require('../../assets/levels/yanki/rozet-isilti.webp'), emblemRatio: 384 / 306, plate: require('../../assets/levels/yanki/plaka-isilti.webp'), plateRatio: 288 / 118, cx: 0.754, cy: 0.51, h: 0.326 },
  'parilti': { emblem: require('../../assets/levels/yanki/rozet-parilti.webp'), emblemRatio: 384 / 311, plate: require('../../assets/levels/yanki/plaka-parilti.webp'), plateRatio: 288 / 116, cx: 0.754, cy: 0.514, h: 0.333 },
  'safak': { emblem: require('../../assets/levels/yanki/rozet-safak.webp'), emblemRatio: 384 / 301, plate: require('../../assets/levels/yanki/plaka-safak.webp'), plateRatio: 288 / 120, cx: 0.748, cy: 0.535, h: 0.319 },
  'ay-isigi': { emblem: require('../../assets/levels/yanki/rozet-ay-isigi.webp'), emblemRatio: 384 / 315, plate: require('../../assets/levels/yanki/plaka-ay-isigi.webp'), plateRatio: 288 / 121, cx: 0.753, cy: 0.542, h: 0.319 },
  'yildiz': { emblem: require('../../assets/levels/yanki/rozet-yildiz.webp'), emblemRatio: 384 / 311, plate: require('../../assets/levels/yanki/plaka-yildiz.webp'), plateRatio: 288 / 132, cx: 0.756, cy: 0.552, h: 0.299 },
  'kutup-yildizi': { emblem: require('../../assets/levels/yanki/rozet-kutup-yildizi.webp'), emblemRatio: 384 / 294, plate: require('../../assets/levels/yanki/plaka-kutup-yildizi.webp'), plateRatio: 288 / 126, cx: 0.761, cy: 0.538, h: 0.312 },
  'gokkusagi': { emblem: require('../../assets/levels/yanki/rozet-gokkusagi.webp'), emblemRatio: 384 / 314, plate: require('../../assets/levels/yanki/plaka-gokkusagi.webp'), plateRatio: 288 / 130, cx: 0.755, cy: 0.556, h: 0.306 },
  'kutup-isigi': { emblem: require('../../assets/levels/yanki/rozet-kutup-isigi.webp'), emblemRatio: 384 / 314, plate: require('../../assets/levels/yanki/plaka-kutup-isigi.webp'), plateRatio: 288 / 133, cx: 0.757, cy: 0.549, h: 0.292 },
  'efsane-yanki': { emblem: require('../../assets/levels/yanki/rozet-efsane-yanki.webp'), emblemRatio: 384 / 272, plate: require('../../assets/levels/yanki/plaka-efsane-yanki.webp'), plateRatio: 288 / 146, cx: 0.761, cy: 0.611, h: 0.264 },
};

/** The group's big emblem, `width` points wide; its name is on its ribbon. Decoration: a screen reader reads the caller's label. */
export function WealthEmblem({ look, width, dim = false }: { look: TierLook; width: number; dim?: boolean }) {
  const a = ART[look];
  return (
    <Image
      source={a.emblem}
      style={{ width, height: width / a.emblemRatio, opacity: dim ? 0.45 : 1 }}
      resizeMode="contain"
      accessibilityElementsHidden
      importantForAccessibility="no"
      accessibilityIgnoresInvertColors
    />
  );
}

/**
 * The group's plate with the person's level in its number field, `height` points tall. The plate's art reaches a
 * little above and below its pill (the stone's points, a glow), so it is drawn `bleed` times the row's height and
 * hangs over the row by as much: the row keeps the height it had with the old chip. `kind`: the level's mark (💎 or
 * Yankı's sound wave, components/level-marks) goes before the number, so the two plates side by side read apart.
 */
export function WealthPlate({ look, level, height, label, kind, style }: { look: TierLook; level: number; height: number; label: string; kind?: LevelKind; style?: StyleProp<ViewStyle> }) {
  const a = ART[look];
  const h = Math.round(height * BLEED);
  const w = Math.round(h * a.plateRatio);
  // The printed digits' height in the art is the cap height of the live number: about 0.7 of a font size.
  const font = Math.max(8, Math.round((a.h * h) / 0.7));
  const over = (h - height) / 2;
  return (
    <View style={[{ width: w, height, marginVertical: 0 }, style]} accessibilityRole="image" accessibilityLabel={label}>
      <Image source={a.plate} style={{ position: 'absolute', left: 0, top: -over, width: w, height: h }} resizeMode="contain" accessibilityIgnoresInvertColors />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: -over, height: h }]}>
        {/* The mark and the number side by side, centred on the number field. */}
        <View style={[s.field, { left: a.cx * w - w * 0.25, width: w * 0.5, top: a.cy * h - font * 0.6, height: Math.round(font * 1.15), gap: Math.max(1, Math.round(font * 0.15)) }]}>
          {kind && <LevelMark kind={kind} size={Math.round(font * 0.72)} color="#FFF4E2" />}
          <Text style={[s.num, { fontSize: font, lineHeight: Math.round(font * 1.15) }]} numberOfLines={1} allowFontScaling={false}>
            {level}
          </Text>
        </View>
      </View>
    </View>
  );
}

/**
 * Cömertlik taşları (owners, 21 Dec 2026: "cömertlik için seviyelere göre taşları ayırdım, bunları kullan"): a plain
 * jewelled plate for each of the 11 groups, cut from their sheet (its order is the groups' order), drawn behind the
 * small level badge in the name rows (components/ui LevelBubble) with the 💎 and the level written live in the middle.
 * Yankı's 10 the same way (owners, 21 Dec 2026: "yankı için seviyelere göre görselleri ayırdım"), with its wave.
 * Each picture is 72 px tall, 3 × the 24 points it is drawn at.
 */
const STONE: Partial<Record<TierLook, number>> = {
  kuvars: require('../../assets/levels/comertlik/tas-kuvars.webp'),
  opal: require('../../assets/levels/comertlik/tas-opal.webp'),
  akik: require('../../assets/levels/comertlik/tas-akik.webp'),
  ametist: require('../../assets/levels/comertlik/tas-ametist.webp'),
  topaz: require('../../assets/levels/comertlik/tas-topaz.webp'),
  zumrut: require('../../assets/levels/comertlik/tas-zumrut.webp'),
  yakut: require('../../assets/levels/comertlik/tas-yakut.webp'),
  safir: require('../../assets/levels/comertlik/tas-safir.webp'),
  pirlanta: require('../../assets/levels/comertlik/tas-pirlanta.webp'),
  hazine: require('../../assets/levels/comertlik/tas-hazine.webp'),
  efsane: require('../../assets/levels/comertlik/tas-efsane.webp'),
  'kivilcim': require('../../assets/levels/yanki/tas-kivilcim.webp'),
  'isilti': require('../../assets/levels/yanki/tas-isilti.webp'),
  'parilti': require('../../assets/levels/yanki/tas-parilti.webp'),
  'safak': require('../../assets/levels/yanki/tas-safak.webp'),
  'ay-isigi': require('../../assets/levels/yanki/tas-ay-isigi.webp'),
  'yildiz': require('../../assets/levels/yanki/tas-yildiz.webp'),
  'kutup-yildizi': require('../../assets/levels/yanki/tas-kutup-yildizi.webp'),
  'gokkusagi': require('../../assets/levels/yanki/tas-gokkusagi.webp'),
  'kutup-isigi': require('../../assets/levels/yanki/tas-kutup-isigi.webp'),
  'efsane-yanki': require('../../assets/levels/yanki/tas-efsane-yanki.webp'),
};
/** The stone's width over its height: Cömertlik's 11 are cut alike (2.19–2.22), Yankı's 10 too (2.09–2.15). */
const STONE_RATIO: Record<LevelKind, number> = { wealth: 2.21, charm: 2.12 };
/** How far the stone reaches above and below the badge's row. */
export const STONE_BLEED = 2;

/** Whether a group has its stone. */
export const hasStone = (look: TierLook | undefined): look is TierLook => !!look && !!STONE[look];

/** The small level badge on its group's stone, `height` points tall (the row's), its mark and the level written live. */
export function WealthStone({ kind, look, level, height, label }: { kind: LevelKind; look: TierLook; level: number; height: number; label: string }) {
  const h = height + 2 * STONE_BLEED;
  const w = Math.round(h * STONE_RATIO[kind]);
  return (
    <View style={{ width: w, height, justifyContent: 'center' }} accessibilityRole="image" accessibilityLabel={label}>
      <Image source={STONE[look]!} style={{ position: 'absolute', left: 0, top: -STONE_BLEED, width: w, height: h }} resizeMode="contain" accessibilityIgnoresInvertColors />
      <View pointerEvents="none" style={[s.field, { position: 'relative', gap: 3 }]}>
        <LevelMark kind={kind} size={11} color="#FFF4E2" />
        <Text style={[s.num, { fontSize: 12, lineHeight: 16 }]} numberOfLines={1} allowFontScaling={false}>
          {level}
        </Text>
      </View>
    </View>
  );
}

/** How much taller than the row the plate's picture is drawn. */
const BLEED = 1.45;

const s = StyleSheet.create({
  field: { position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  num: {
    color: '#FFF4E2',
    fontWeight: '900',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textShadowColor: 'rgba(0,0,0,0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});
