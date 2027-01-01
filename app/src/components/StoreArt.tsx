// Store visuals (docs/GORSEL_URETIM_LISTESI.md §4, 3D partial delivery): 192 px PNGs for the store tabs
// and for the entry effects, rides, chat bubbles and special IDs that have one, keyed by cosmetic id.
// Items with no picture keep their emoji. Illustrated frames (components/fx/frame-art.tsx) need none;
// code-drawn frames get a small badge (FRAME_BADGE_ART) next to the drawn frame.
import { artSource } from '@/components/Art';
import type { CosmeticKind } from '@/data/catalog';

export const STORE_TAB_ART: Partial<Record<CosmeticKind, number>> = {
  frame: require('../../assets/store/magaza-sekme-cerceve.webp'),
  entry: require('../../assets/store/magaza-sekme-giris-efekti.webp'),
  bubble: require('../../assets/store/magaza-sekme-sohbet-balonu.webp'),
  specialId: artSource('magaza-sekme-ozel-id'),
};

/** The badge for each code-drawn frame (the store shows the frame itself; this marks its theme). */
const FRAME_BADGE_ART: Record<string, number> = {
  'fr-neon': artSource('cerceve-ses-dalgasi'),
  'fr-ocean': artSource('cerceve-yorunge'),
  'fr-aurora': artSource('cerceve-aurora'),
  'fr-fire': artSource('cerceve-ates'),
  'fr-gold': artSource('cerceve-altin-tac'),
};

export const frameBadgeArtOf = (id?: string | null): number | undefined => (id ? FRAME_BADGE_ART[id] : undefined);

/**
 * The special ID's picture, drawn above the number: the Özel ID tab's own "#88" (owners, 30 Nov 2026: the old
 * medallion is gone; the owners didn't want its look in the app).
 */
export const SPECIAL_ID_ART = artSource('magaza-sekme-ozel-id');
/** Takma isim oluştur's picture: a name tag. */
export const NICKNAME_ART = artSource('ayricalik-asil-etiketi');

const ART: Record<string, number> = {
  'en-sparkle': require('../../assets/store/giris-efekti-isilti.webp'),
  'en-thunder': require('../../assets/store/giris-efekti-simsek.webp'),
  'en-comet': require('../../assets/store/giris-efekti-kuyruklu-yildiz.webp'),
  'en-dragon': require('../../assets/store/giris-efekti-ejderha.webp'),
  // The video entries show their gift's picture.
  'en-roket': require('../../assets/gifts/192/hediye-roket.webp'),
  'en-ayicik': require('../../assets/gifts/192/hediye-tatli-ayicik.webp'),
  'en-panda': require('../../assets/gifts/192/hediye-sevimli-panda.webp'),
  'en-tac': require('../../assets/gifts/192/hediye-kraliyet-taci.webp'),
  'en-tekboynuz': require('../../assets/gifts/192/hediye-efsanevi-tek-boynuz.webp'),
  'en-anka': require('../../assets/gifts/192/hediye-anka-kusu.webp'),
  'en-gemi': require('../../assets/gifts/192/hediye-altin-gemi.webp'),
  'en-saray': require('../../assets/gifts/192/hediye-kristal-saray.webp'),
  'en-otomobil': require('../../assets/gifts/192/hediye-altin-super-otomobil.webp'),
  'en-aslan': require('../../assets/gifts/192/hediye-altin-aslan.webp'),
  'rd-sport': require('../../assets/store/binek-spor-araba.webp'),
  'rd-jet': require('../../assets/store/binek-ozel-jet.webp'),
  'rd-scooter': artSource('binek-scooter'),
  'bb-gold': require('../../assets/store/balon-altin.webp'),
  'bb-candy': artSource('balon-seker'),
  'bb-galaxy': artSource('balon-galaksi'),
};

export const storeArtOf = (id?: string | null): number | undefined => (id ? ART[id] : undefined);

/** Coin packs grow with their size: coins, stacks, bags, chests; one picture for each pack on sale (jeton-yukle-01…12). */
const COIN_PACK_ART: { from: number; art: number }[] = [
  { from: 0, art: require('../../assets/store/jeton-yukle-01.webp') },
  { from: 2_500, art: require('../../assets/store/jeton-yukle-02.webp') },
  { from: 5_000, art: require('../../assets/store/jeton-yukle-03.webp') },
  { from: 7_500, art: require('../../assets/store/jeton-yukle-04.webp') },
  { from: 10_000, art: require('../../assets/store/jeton-yukle-05.webp') },
  { from: 15_000, art: require('../../assets/store/jeton-yukle-06.webp') },
  { from: 20_000, art: require('../../assets/store/jeton-yukle-07.webp') },
  { from: 25_000, art: require('../../assets/store/jeton-yukle-08.webp') },
  { from: 30_000, art: require('../../assets/store/jeton-yukle-09.webp') },
  { from: 50_000, art: require('../../assets/store/jeton-yukle-10.webp') },
  { from: 75_000, art: require('../../assets/store/jeton-yukle-11.webp') },
  { from: 100_000, art: require('../../assets/store/jeton-yukle-12.webp') },
];

/** The picture for a pack of `coins` (a live store pack of any size takes the largest step it reaches). */
export const coinPackArtOf = (coins: number): number => COIN_PACK_ART.reduce((pick, step) => (coins >= step.from ? step.art : pick), COIN_PACK_ART[0].art);
