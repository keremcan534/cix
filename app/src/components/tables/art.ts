// What the game tables are made of (components/tables): each game's felt, the gold, and the drawn pieces
// (scripts/make-table-art.py). Pictures delivered later replace a piece here and nowhere else.
import type { ImageSourcePropType } from 'react-native';

import type { GameId } from '@/lib/tables/view';

export const ART = {
  /** Kupa, karo, sinek, maça: white, tinted where they are drawn. */
  suits: [
    require('../../../assets/images/tables/kupa.png'),
    require('../../../assets/images/tables/karo.png'),
    require('../../../assets/images/tables/sinek.png'),
    require('../../../assets/images/tables/maca.png'),
  ] as ImageSourcePropType[],
  back: require('../../../assets/images/tables/kart-arka.webp') as ImageSourcePropType,
  /** The lounge behind the table, and the rack's wood. */
  lounge: require('../../../assets/images/tables/salon.webp') as ImageSourcePropType,
  rack: require('../../../assets/images/tables/istaka.webp') as ImageSourcePropType,
  trophy: require('../../../assets/images/tables/odul-kupasi.webp') as ImageSourcePropType,
  rosette: require('../../../assets/images/tables/bayrak.webp') as ImageSourcePropType,
  chair: require('../../../assets/images/tables/koltuk.webp') as ImageSourcePropType,
  icon: require('../../../assets/images/tables/masa-ikon.webp') as ImageSourcePropType,
};
/** Each game's cloth, and its picture in the list. */
export const FELT: Record<GameId, ImageSourcePropType> = {
  okey: require('../../../assets/images/tables/kece-okey.webp'),
  pisti: require('../../../assets/images/tables/kece-pisti.webp'),
  batak: require('../../../assets/images/tables/kece-batak.webp'),
  ludo: require('../../../assets/images/tables/kece-ludo.webp'),
  // Never drawn: Ludo and Fiske lie on boards of their own.
  fiske: require('../../../assets/images/tables/kece-ludo.webp'),
};
export const COVER: Record<GameId, ImageSourcePropType> = {
  okey: require('../../../assets/images/tables/kart-okey.webp'),
  pisti: require('../../../assets/images/tables/kart-pisti.webp'),
  batak: require('../../../assets/images/tables/kart-batak.webp'),
  ludo: require('../../../assets/images/tables/kart-ludo.webp'),
  fiske: require('../../../assets/images/tables/kart-fiske.webp'),
};
/** Ludo's board (colour 0's base top-left) and its pieces by colour: a disc with our mark, and the rocket it turns into. */
export const LUDO = {
  board: require('../../../assets/images/tables/ludo-tahta.webp') as ImageSourcePropType,
  star: require('../../../assets/images/tables/ludo-yildiz.webp') as ImageSourcePropType,
  pad: require('../../../assets/images/tables/ludo-roket-kare.webp') as ImageSourcePropType,
  flame: require('../../../assets/images/tables/ludo-alev.webp') as ImageSourcePropType,
  smoke: require('../../../assets/images/tables/ludo-duman.webp'),
  light: require('../../../assets/images/tables/ludo-isik.webp'),
  /** 1–6 at rest, side by side. */
  die: require('../../../assets/images/tables/ludo-zar-yuz.webp'),
  /** Sixteen pictures a row: coming down on 1–6, then one endless tumble. */
  roll: require('../../../assets/images/tables/ludo-zar-yuvarlan.webp'),
  disc: [
    require('../../../assets/images/tables/ludo-pul-mavi.webp'),
    require('../../../assets/images/tables/ludo-pul-kirmizi.webp'),
    require('../../../assets/images/tables/ludo-pul-sari.webp'),
    require('../../../assets/images/tables/ludo-pul-yesil.webp'),
  ] as ImageSourcePropType[],
  rocket: [
    require('../../../assets/images/tables/ludo-roket-mavi.webp'),
    require('../../../assets/images/tables/ludo-roket-kirmizi.webp'),
    require('../../../assets/images/tables/ludo-roket-sari.webp'),
    require('../../../assets/images/tables/ludo-roket-yesil.webp'),
  ] as ImageSourcePropType[],
};
/** Fiske's board, the pieces (light, dark, red), the striker and the arrow of its power. */
export const FISKE = {
  board: require('../../../assets/images/tables/fiske-tahta.webp') as ImageSourcePropType,
  piece: [
    require('../../../assets/images/tables/fiske-pul-acik.webp'),
    require('../../../assets/images/tables/fiske-pul-koyu.webp'),
    require('../../../assets/images/tables/fiske-pul-kirmizi.webp'),
  ] as ImageSourcePropType[],
  disk: require('../../../assets/images/tables/fiske-disk.webp') as ImageSourcePropType,
  arrow: require('../../../assets/images/tables/fiske-ok.webp') as ImageSourcePropType,
};
/** The wooden rim in nine pieces (row by row): the corners keep their shape, the sides stretch with the table. */
export const RIM_PIECES: readonly ImageSourcePropType[] = [
  require('../../../assets/images/tables/cerceve-1.webp'),
  require('../../../assets/images/tables/cerceve-2.webp'),
  require('../../../assets/images/tables/cerceve-3.webp'),
  require('../../../assets/images/tables/cerceve-4.webp'),
  require('../../../assets/images/tables/cerceve-6.webp'),
  require('../../../assets/images/tables/cerceve-7.webp'),
  require('../../../assets/images/tables/cerceve-8.webp'),
  require('../../../assets/images/tables/cerceve-9.webp'),
];
/** A bot's face, by its seat. */
export const BOT_FACES: readonly ImageSourcePropType[] = [
  require('../../../assets/images/tables/bot-1.webp'),
  require('../../../assets/images/tables/bot-2.webp'),
  require('../../../assets/images/tables/bot-3.webp'),
  require('../../../assets/images/tables/bot-4.webp'),
];
/** Vale, Kız, Papaz: the red suits' and the black suits'. */
export const COURT: Record<'red' | 'black', Record<number, ImageSourcePropType>> = {
  red: {
    10: require('../../../assets/images/tables/vale-kirmizi.webp'),
    11: require('../../../assets/images/tables/kiz-kirmizi.webp'),
    12: require('../../../assets/images/tables/papaz-kirmizi.webp'),
  },
  black: {
    10: require('../../../assets/images/tables/vale-siyah.webp'),
    11: require('../../../assets/images/tables/kiz-siyah.webp'),
    12: require('../../../assets/images/tables/papaz-siyah.webp'),
  },
};

export type Tone = {
  felt: readonly [string, string, string];
  /** The game's light: turn glow, its card in the list. */
  light: string;
  emblem: number;
};
export const TONE: Record<GameId, Tone> = {
  okey: { felt: ['#8A1848', '#560C2E', '#2B0517'], light: '#FF6FA8', emblem: 0 },
  pisti: { felt: ['#12805C', '#0A5039', '#04291C'], light: '#4FE3AE', emblem: 2 },
  batak: { felt: ['#27509B', '#15305F', '#091A38'], light: '#6FA8FF', emblem: 3 },
  ludo: { felt: ['#0E5F58', '#083B38', '#03201F'], light: '#FFC96B', emblem: 1 },
  fiske: { felt: ['#5E2147', '#38102A', '#1D0715'], light: '#D9A0FF', emblem: 0 },
};
export const GOLD = { light: '#FFE9B0', base: '#F2C76E', mid: '#D9A441', deep: '#8A5A16', ink: '#2E1A04' } as const;
export const RIM = ['#FFF0C4', '#E2B04E', '#7A4F12', '#E8BE62'] as const;
export const WOOD = ['#5A2B1B', '#34150D', '#1B0A06'] as const;
export const NIGHT = ['#3A1025', '#1B0912', '#0A0407'] as const;
export const RED = '#D3123F';
export const BLACK = '#1C1A24';
