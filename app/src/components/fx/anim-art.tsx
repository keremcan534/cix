// Effect and animation pictures (docs/GORSEL_URETIM_LISTESI.md §2): the still image a catalog record
// draws with its motion preset (asset kind 'art'), 192 px for the panel and seat effects, 512 px for
// full-screen plays. Moving versions (Lottie / transparent video) are separate work; until then the
// motion presets in anim-player move these stills.
import { Image } from 'react-native';

const ART = {
  alkis: { sm: require('../../../assets/anim/192/animasyon-alkis.webp'), lg: require('../../../assets/anim/512/animasyon-alkis.webp') },
  'anka-kusu': { sm: require('../../../assets/anim/192/animasyon-anka-kusu.webp'), lg: require('../../../assets/anim/512/animasyon-anka-kusu.webp') },
  'dans-eden-panda': { sm: require('../../../assets/anim/192/animasyon-dans-eden-panda.webp'), lg: require('../../../assets/anim/512/animasyon-dans-eden-panda.webp') },
  'donen-yildizlar': { sm: require('../../../assets/anim/192/animasyon-donen-yildizlar.webp'), lg: require('../../../assets/anim/512/animasyon-donen-yildizlar.webp') },
  ejderha: { sm: require('../../../assets/anim/192/animasyon-ejderha.webp'), lg: require('../../../assets/anim/512/animasyon-ejderha.webp') },
  'galaksi-tuneli': { sm: require('../../../assets/anim/192/animasyon-galaksi-tuneli.webp'), lg: require('../../../assets/anim/512/animasyon-galaksi-tuneli.webp') },
  'gul-buketi': { sm: require('../../../assets/anim/192/animasyon-gul-buketi.webp'), lg: require('../../../assets/anim/512/animasyon-gul-buketi.webp') },
  'havai-fisek': { sm: require('../../../assets/anim/192/animasyon-havai-fisek.webp'), lg: require('../../../assets/anim/512/animasyon-havai-fisek.webp') },
  kahkaha: { sm: require('../../../assets/anim/192/animasyon-kahkaha.webp'), lg: require('../../../assets/anim/512/animasyon-kahkaha.webp') },
  'kalp-yagmuru': { sm: require('../../../assets/anim/192/animasyon-kalp-yagmuru.webp'), lg: require('../../../assets/anim/512/animasyon-kalp-yagmuru.webp') },
  kelebekler: { sm: require('../../../assets/anim/192/animasyon-kelebekler.webp'), lg: require('../../../assets/anim/512/animasyon-kelebekler.webp') },
  'kristal-kale': { sm: require('../../../assets/anim/192/animasyon-kristal-kale.webp'), lg: require('../../../assets/anim/512/animasyon-kristal-kale.webp') },
  'muzik-notalari': { sm: require('../../../assets/anim/192/animasyon-muzik-notalari.webp'), lg: require('../../../assets/anim/512/animasyon-muzik-notalari.webp') },
  'neon-halka': { sm: require('../../../assets/anim/192/animasyon-neon-halka.webp'), lg: require('../../../assets/anim/512/animasyon-neon-halka.webp') },
  'ozel-jet': { sm: require('../../../assets/anim/192/animasyon-ozel-jet.webp'), lg: require('../../../assets/anim/512/animasyon-ozel-jet.webp') },
  'pelus-ayi': { sm: require('../../../assets/anim/192/animasyon-pelus-ayi.webp'), lg: require('../../../assets/anim/512/animasyon-pelus-ayi.webp') },
  'roket-firlatma': { sm: require('../../../assets/anim/192/animasyon-roket-firlatma.webp'), lg: require('../../../assets/anim/512/animasyon-roket-firlatma.webp') },
  'ses-dalgasi': { sm: require('../../../assets/anim/192/animasyon-ses-dalgasi.webp'), lg: require('../../../assets/anim/512/animasyon-ses-dalgasi.webp') },
  'spor-araba': { sm: require('../../../assets/anim/192/animasyon-spor-araba.webp'), lg: require('../../../assets/anim/512/animasyon-spor-araba.webp') },
  'ucan-kalpler': { sm: require('../../../assets/anim/192/animasyon-ucan-kalpler.webp'), lg: require('../../../assets/anim/512/animasyon-ucan-kalpler.webp') },
  'yilbasi-kutlamasi': { sm: require('../../../assets/anim/192/animasyon-yilbasi-kutlamasi.webp'), lg: require('../../../assets/anim/512/animasyon-yilbasi-kutlamasi.webp') },
} as const;
export type AnimArtName = keyof typeof ART;
export const ANIM_ART_NAMES = Object.keys(ART) as AnimArtName[];

/** Category icons (data/animations ANIM_CATEGORIES ids). */
export const ANIM_CATEGORY_ART: Record<string, number> = {
  mic: require('../../../assets/anim/192/animasyon-kategori-mikrofon-ve-ses.webp'),
  love: require('../../../assets/anim/192/animasyon-kategori-romantik.webp'),
  ride: require('../../../assets/anim/192/animasyon-kategori-araclar.webp'),
  fantasy: require('../../../assets/anim/192/animasyon-kategori-fantastik.webp'),
  royal: require('../../../assets/anim/192/animasyon-kategori-ihtisam.webp'),
  space: require('../../../assets/anim/192/animasyon-kategori-uzay-ve-gosteri.webp'),
  wealth: require('../../../assets/anim/192/animasyon-kategori-zenginlik.webp'),
  cute: require('../../../assets/anim/192/animasyon-kategori-sevimli.webp'),
  event: require('../../../assets/anim/192/animasyon-kategori-ozel-gun.webp'),
};

export function AnimArt({ name, size }: { name: AnimArtName; size: number }) {
  const a = ART[name];
  // 192 px covers up to ~64 pt on 3x screens.
  return <Image source={size > 64 ? a.lg : a.sm} style={{ width: size, height: size }} resizeMode="contain" accessibilityIgnoresInvertColors />;
}
