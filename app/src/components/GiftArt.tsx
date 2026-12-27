// Produced gift visuals (docs/GORSEL_URETIM_LISTESI.md §1, all 60 delivered): transparent PNGs,
// 192 px for lists, chat and flights, 512 px for the full-screen send animation. Keyed by gift id
// (GIFTS), so an admin renaming a gift or editing its emoji keeps its image.
// A gift with no image (a new catalog entry) keeps its emoji until one is delivered. An admin's gift (Yönetim ›
// Hediyeler), and one of the app's whose icon was replaced there, is drawn from the icon address the server's catalog
// gives (lib/live/catalog-live remoteIconOf), one file for both sizes; the phone keeps it in its image cache. A
// Şanslı package (ids `lk…`, lib/lucky) is drawn from the icon the panel gave it (lib/lucky-art luckyIconOf) before
// the app's own picture (lk1–lk4); one with neither (a package the panel added) gets the app's Şanslı gift box.
import { useEffect, useState } from 'react';
import { Image, View, type ImageSourcePropType, type ImageStyle, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { Text } from '@/components/text';
import { remoteIconOf } from '@/lib/live/catalog-live';
import { isLuckyId, luckyIconOf } from '@/lib/lucky-art';

type Art = { sm: ImageSourcePropType; lg: ImageSourcePropType };
const ART: Record<string, Art> = {
  g1: { sm: require('../../assets/gifts/192/hediye-gul.webp'), lg: require('../../assets/gifts/512/hediye-gul.webp') },
  g2: { sm: require('../../assets/gifts/192/hediye-kalp.webp'), lg: require('../../assets/gifts/512/hediye-kalp.webp') },
  g3: { sm: require('../../assets/gifts/192/hediye-kahve.webp'), lg: require('../../assets/gifts/512/hediye-kahve.webp') },
  g4: { sm: require('../../assets/gifts/192/hediye-pasta.webp'), lg: require('../../assets/gifts/512/hediye-pasta.webp') },
  g5: { sm: require('../../assets/gifts/192/hediye-tac.webp'), lg: require('../../assets/gifts/512/hediye-tac.webp') },
  g6: { sm: require('../../assets/gifts/192/hediye-roket.webp'), lg: require('../../assets/gifts/512/hediye-roket.webp') },
  g7: { sm: require('../../assets/gifts/192/hediye-elmas.webp'), lg: require('../../assets/gifts/512/hediye-elmas.webp') },
  g8: { sm: require('../../assets/gifts/192/hediye-sato.webp'), lg: require('../../assets/gifts/512/hediye-sato.webp') },
  h1: { sm: require('../../assets/gifts/192/hediye-oyun-zamani.webp'), lg: require('../../assets/gifts/512/hediye-oyun-zamani.webp') },
  h2: { sm: require('../../assets/gifts/192/hediye-dunya-turu.webp'), lg: require('../../assets/gifts/512/hediye-dunya-turu.webp') },
  h3: { sm: require('../../assets/gifts/192/hediye-seni-seviyorum.webp'), lg: require('../../assets/gifts/512/hediye-seni-seviyorum.webp') },
  h4: { sm: require('../../assets/gifts/192/hediye-panda-sarilmasi.webp'), lg: require('../../assets/gifts/512/hediye-panda-sarilmasi.webp') },
  h5: { sm: require('../../assets/gifts/192/hediye-tatil-keyfi.webp'), lg: require('../../assets/gifts/512/hediye-tatil-keyfi.webp') },
  h6: { sm: require('../../assets/gifts/192/hediye-ucan-opucuk.webp'), lg: require('../../assets/gifts/512/hediye-ucan-opucuk.webp') },
  h7: { sm: require('../../assets/gifts/192/hediye-gece-krali.webp'), lg: require('../../assets/gifts/512/hediye-gece-krali.webp') },
  h8: { sm: require('../../assets/gifts/192/hediye-birlikte-bisiklet.webp'), lg: require('../../assets/gifts/512/hediye-birlikte-bisiklet.webp') },
  h9: { sm: require('../../assets/gifts/192/hediye-parti-zamani.webp'), lg: require('../../assets/gifts/512/hediye-parti-zamani.webp') },
  h10: { sm: require('../../assets/gifts/192/hediye-ani-fotografi.webp'), lg: require('../../assets/gifts/512/hediye-ani-fotografi.webp') },
  h11: { sm: require('../../assets/gifts/192/hediye-altin-can.webp'), lg: require('../../assets/gifts/512/hediye-altin-can.webp') },
  h12: { sm: require('../../assets/gifts/192/hediye-altin-kugu.webp'), lg: require('../../assets/gifts/512/hediye-altin-kugu.webp') },
  // Cut out of their full-screen videos (components/fx/video-fx).
  h13: { sm: require('../../assets/gifts/192/hediye-tatli-ayicik.webp'), lg: require('../../assets/gifts/512/hediye-tatli-ayicik.webp') },
  h14: { sm: require('../../assets/gifts/192/hediye-kraliyet-taci.webp'), lg: require('../../assets/gifts/512/hediye-kraliyet-taci.webp') },
  h15: { sm: require('../../assets/gifts/192/hediye-sevimli-panda.webp'), lg: require('../../assets/gifts/512/hediye-sevimli-panda.webp') },
  h16: { sm: require('../../assets/gifts/192/hediye-hazine-sandigi.webp'), lg: require('../../assets/gifts/512/hediye-hazine-sandigi.webp') },
  h17: { sm: require('../../assets/gifts/192/hediye-efsanevi-tek-boynuz.webp'), lg: require('../../assets/gifts/512/hediye-efsanevi-tek-boynuz.webp') },
  h18: { sm: require('../../assets/gifts/192/hediye-anka-kusu.webp'), lg: require('../../assets/gifts/512/hediye-anka-kusu.webp') },
  h19: { sm: require('../../assets/gifts/192/hediye-altin-gemi.webp'), lg: require('../../assets/gifts/512/hediye-altin-gemi.webp') },
  h20: { sm: require('../../assets/gifts/192/hediye-kristal-saray.webp'), lg: require('../../assets/gifts/512/hediye-kristal-saray.webp') },
  h21: { sm: require('../../assets/gifts/192/hediye-altin-super-otomobil.webp'), lg: require('../../assets/gifts/512/hediye-altin-super-otomobil.webp') },
  h22: { sm: require('../../assets/gifts/192/hediye-altin-aslan.webp'), lg: require('../../assets/gifts/512/hediye-altin-aslan.webp') },
  p1: { sm: require('../../assets/gifts/192/hediye-kar-topu.webp'), lg: require('../../assets/gifts/512/hediye-kar-topu.webp') },
  p2: { sm: require('../../assets/gifts/192/hediye-sulu-balon.webp'), lg: require('../../assets/gifts/512/hediye-sulu-balon.webp') },
  p3: { sm: require('../../assets/gifts/192/hediye-domates-at.webp'), lg: require('../../assets/gifts/512/hediye-domates-at.webp') },
  p4: { sm: require('../../assets/gifts/192/hediye-kagit-ucak.webp'), lg: require('../../assets/gifts/512/hediye-kagit-ucak.webp') },
  p5: { sm: require('../../assets/gifts/192/hediye-su-kovasi.webp'), lg: require('../../assets/gifts/512/hediye-su-kovasi.webp') },
  p6: { sm: require('../../assets/gifts/192/hediye-pasta-at.webp'), lg: require('../../assets/gifts/512/hediye-pasta-at.webp') },
  p7: { sm: require('../../assets/gifts/192/hediye-yumurta-at.png'), lg: require('../../assets/gifts/512/hediye-yumurta-at.webp') },
  p8: { sm: require('../../assets/gifts/192/hediye-terlik-at.webp'), lg: require('../../assets/gifts/512/hediye-terlik-at.webp') },
  p9: { sm: require('../../assets/gifts/192/hediye-konfeti-topu.webp'), lg: require('../../assets/gifts/512/hediye-konfeti-topu.webp') },
  p10: { sm: require('../../assets/gifts/192/hediye-ask-oku.webp'), lg: require('../../assets/gifts/512/hediye-ask-oku.webp') },
  // Profil izleri (drawn by scripts/mark-art.py).
  k1: { sm: require('../../assets/gifts/192/hediye-kaka.png'), lg: require('../../assets/gifts/512/hediye-kaka.png') },
  k2: { sm: require('../../assets/gifts/192/hediye-su.png'), lg: require('../../assets/gifts/512/hediye-su.png') },
  c1: { sm: require('../../assets/gifts/192/hediye-can-dostum.webp'), lg: require('../../assets/gifts/512/hediye-can-dostum.webp') },
  c2: { sm: require('../../assets/gifts/192/hediye-dilek-kavanozu.webp'), lg: require('../../assets/gifts/512/hediye-dilek-kavanozu.webp') },
  c3: { sm: require('../../assets/gifts/192/hediye-masal-kalesi.webp'), lg: require('../../assets/gifts/512/hediye-masal-kalesi.webp') },
  koruma: { sm: require('../../assets/gifts/192/hediye-koruma-karti.webp'), lg: require('../../assets/gifts/512/hediye-koruma-karti.webp') },
  // The bond gifts (Aile ve Dost): one picture for both sizes.
  'bag-kardes': { sm: require('../../assets/bonds/bag-kardes.png'), lg: require('../../assets/bonds/bag-kardes.png') },
  'bag-baci': { sm: require('../../assets/bonds/bag-baci.png'), lg: require('../../assets/bonds/bag-baci.png') },
  'bag-agabey': { sm: require('../../assets/bonds/bag-agabey.png'), lg: require('../../assets/bonds/bag-agabey.png') },
  'bag-abla': { sm: require('../../assets/bonds/bag-abla.png'), lg: require('../../assets/bonds/bag-abla.png') },
  'bag-yenge': { sm: require('../../assets/bonds/bag-yenge.png'), lg: require('../../assets/bonds/bag-yenge.png') },
  'bag-enishte': { sm: require('../../assets/bonds/bag-enishte.png'), lg: require('../../assets/bonds/bag-enishte.png') },
  'bag-kanka': { sm: require('../../assets/bonds/bag-kanka.png'), lg: require('../../assets/bonds/bag-kanka.png') },
  'bag-cift': { sm: require('../../assets/bonds/bag-cift.png'), lg: require('../../assets/bonds/bag-cift.png') },
  c4: { sm: require('../../assets/gifts/192/hediye-ask-mektubu.webp'), lg: require('../../assets/gifts/512/hediye-ask-mektubu.webp') },
  c5: { sm: require('../../assets/gifts/192/hediye-sevgi-tatlisi.webp'), lg: require('../../assets/gifts/512/hediye-sevgi-tatlisi.webp') },
  c6: { sm: require('../../assets/gifts/192/hediye-yildiz-faytonu.webp'), lg: require('../../assets/gifts/512/hediye-yildiz-faytonu.webp') },
  c7: { sm: require('../../assets/gifts/192/hediye-evlilik-teklifi.webp'), lg: require('../../assets/gifts/512/hediye-evlilik-teklifi.webp') },
  c8: { sm: require('../../assets/gifts/192/hediye-dugun-gunu.webp'), lg: require('../../assets/gifts/512/hediye-dugun-gunu.webp') },
  c9: { sm: require('../../assets/gifts/192/hediye-sonsuz-opucuk.webp'), lg: require('../../assets/gifts/512/hediye-sonsuz-opucuk.webp') },
  c10: { sm: require('../../assets/gifts/192/hediye-kristal-kolye.webp'), lg: require('../../assets/gifts/512/hediye-kristal-kolye.webp') },
  c11: { sm: require('../../assets/gifts/192/hediye-lunapark-randevusu.webp'), lg: require('../../assets/gifts/512/hediye-lunapark-randevusu.webp') },
  c12: { sm: require('../../assets/gifts/192/hediye-ask-atesi.webp'), lg: require('../../assets/gifts/512/hediye-ask-atesi.webp') },
  c13: { sm: require('../../assets/gifts/192/hediye-pirlanta-yuzuk.webp'), lg: require('../../assets/gifts/512/hediye-pirlanta-yuzuk.webp') },
  v1: { sm: require('../../assets/gifts/192/hediye-zumrut-saat.webp'), lg: require('../../assets/gifts/512/hediye-zumrut-saat.webp') },
  v2: { sm: require('../../assets/gifts/192/hediye-gizemli-gul.webp'), lg: require('../../assets/gifts/512/hediye-gizemli-gul.webp') },
  v3: { sm: require('../../assets/gifts/192/hediye-sihirli-sapka.webp'), lg: require('../../assets/gifts/512/hediye-sihirli-sapka.webp') },
  v4: { sm: require('../../assets/gifts/192/hediye-kristal-ayakkabi.webp'), lg: require('../../assets/gifts/512/hediye-kristal-ayakkabi.webp') },
  v5: { sm: require('../../assets/gifts/192/hediye-altin-kilic.png'), lg: require('../../assets/gifts/512/hediye-altin-kilic.webp') },
  v6: { sm: require('../../assets/gifts/192/hediye-kartal.webp'), lg: require('../../assets/gifts/512/hediye-kartal.webp') },
  v7: { sm: require('../../assets/gifts/192/hediye-uzay-yolculugu.webp'), lg: require('../../assets/gifts/512/hediye-uzay-yolculugu.webp') },
  v8: { sm: require('../../assets/gifts/192/hediye-gokyuzu-turu.webp'), lg: require('../../assets/gifts/512/hediye-gokyuzu-turu.webp') },
  v9: { sm: require('../../assets/gifts/192/hediye-altin-kanatlar.webp'), lg: require('../../assets/gifts/512/hediye-altin-kanatlar.webp') },
  v10: { sm: require('../../assets/gifts/192/hediye-luks-yat.webp'), lg: require('../../assets/gifts/512/hediye-luks-yat.webp') },
  v11: { sm: require('../../assets/gifts/192/hediye-altin-tavus.webp'), lg: require('../../assets/gifts/512/hediye-altin-tavus.webp') },
  v12: { sm: require('../../assets/gifts/192/hediye-atlikarinca-gecesi.webp'), lg: require('../../assets/gifts/512/hediye-atlikarinca-gecesi.webp') },
  // Şanslı hediye packages (server/api/lucky-rules.mjs DEFAULT_CONFIG).
  lk1: { sm: require('../../assets/gifts/192/lucky-sans-yoncasi.png'), lg: require('../../assets/gifts/512/lucky-sans-yoncasi.png') },
  lk2: { sm: require('../../assets/gifts/192/lucky-ugur-bocegi.png'), lg: require('../../assets/gifts/512/lucky-ugur-bocegi.png') },
  lk3: { sm: require('../../assets/gifts/192/lucky-altin-nal.png'), lg: require('../../assets/gifts/512/lucky-altin-nal.png') },
  lk4: { sm: require('../../assets/gifts/192/lucky-kayan-yildiz.png'), lg: require('../../assets/gifts/512/lucky-kayan-yildiz.png') },
};
/** A Şanslı package the panel added, with no icon of its own yet. */
const LUCKY_NEW: Art = { sm: require('../../assets/gifts/192/lucky-yeni-lucky.png'), lg: require('../../assets/gifts/512/lucky-yeni-lucky.png') };

/** Corner badge on gift tiles whose effect plays music. */

/** One source object per icon address, so an image isn't handed a new source on every render. */
const remoteArt = new Map<string, Art>();
function remoteArtOf(giftId: string): Art | undefined {
  // A Şanslı package is never a catalog gift (server/api/lucky-art.mjs): its icon comes with the packages.
  const uri = isLuckyId(giftId) ? luckyIconOf(giftId) : remoteIconOf(giftId);
  if (!uri) return undefined;
  let art = remoteArt.get(uri);
  if (!art) {
    const source = { uri };
    art = { sm: source, lg: source };
    remoteArt.set(uri, art);
  }
  return art;
}

/**
 * The image for a gift: the icon the server gave (an admin's gift, a replaced one), else the app's own; undefined (the
 * emoji is drawn) for one with neither.
 */
export const giftArtOf = (giftId?: string): Art | undefined => (giftId ? (remoteArtOf(giftId) ?? ART[giftId] ?? (isLuckyId(giftId) ? LUCKY_NEW : undefined)) : undefined);
/** Picks the file for the size it is drawn at (192 px covers up to ~64 pt on 3x screens). */
export const giftSource = (art: Art, size: number) => (size > 64 ? art.lg : art.sm);

/** Icons drawn at least once since the app opened: they are on the phone, so nothing stands in for them again. */
const drawn = new Set<string>();
/** An icon already on the phone is there before this; only one that really has to come shows the emoji meanwhile. */
const STAND_IN_MS = 250;

/** An icon from the server: until it comes, and when it can't, the gift's emoji stands in its place instead of a hole. */
function RemoteArt({ uri, source, emoji, size, style, textStyle }: { uri: string; source: ImageSourcePropType; emoji: string; size: number; style?: StyleProp<ImageStyle>; textStyle?: StyleProp<TextStyle> }) {
  const [here, setHere] = useState(() => drawn.has(uri));
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (here) return;
    const t = setTimeout(() => setLate(true), STAND_IN_MS);
    return () => clearTimeout(t);
  }, [here]);
  return (
    <View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style as StyleProp<ViewStyle>]}>
      {!here && late && <EmojiArt emoji={emoji} size={size} textStyle={textStyle} />}
      <Image
        source={source}
        style={{ position: 'absolute', width: size, height: size }}
        resizeMode="contain"
        resizeMethod="resize"
        accessibilityIgnoresInvertColors
        onLoad={() => {
          drawn.add(uri);
          setHere(true);
        }}
      />
    </View>
  );
}
const EmojiArt = ({ emoji, size, textStyle }: { emoji: string; size: number; textStyle?: StyleProp<TextStyle> }) => <Text style={[{ fontSize: Math.round(size * 0.8), lineHeight: Math.round(size * 1.0) }, textStyle]}>{emoji}</Text>;

/** A gift's picture: the produced image when there is one, otherwise its emoji at the same size. */
export function GiftArt({ giftId, emoji, size, style, textStyle }: { giftId?: string; emoji: string; size: number; style?: StyleProp<ImageStyle>; textStyle?: StyleProp<TextStyle> }) {
  const art = giftArtOf(giftId);
  const source = art && giftSource(art, size);
  const uri = source && typeof source === 'object' && 'uri' in source ? source.uri : undefined;
  if (source && uri) return <RemoteArt key={uri} uri={uri} source={source} emoji={emoji} size={size} style={style} textStyle={textStyle} />;
  if (source) return <Image source={source} style={[{ width: size, height: size }, style]} resizeMode="contain" accessibilityIgnoresInvertColors />;
  return <EmojiArt emoji={emoji} size={size} textStyle={textStyle} />;
}
