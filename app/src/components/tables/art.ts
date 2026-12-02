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
  /** Vale, Kız, Papaz by rank (10–12): white, tinted. */
  court: {
    10: require('../../../assets/images/tables/vale.png'),
    11: require('../../../assets/images/tables/kiz.png'),
    12: require('../../../assets/images/tables/papaz.png'),
  } as Record<number, ImageSourcePropType>,
  back: require('../../../assets/images/tables/kart-arka.png') as ImageSourcePropType,
  felt: require('../../../assets/images/tables/kece.png') as ImageSourcePropType,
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
};
export const GOLD = { light: '#FFE9B0', base: '#F2C76E', mid: '#D9A441', deep: '#8A5A16', ink: '#2E1A04' } as const;
export const RIM = ['#FFF0C4', '#E2B04E', '#7A4F12', '#E8BE62'] as const;
export const WOOD = ['#5A2B1B', '#34150D', '#1B0A06'] as const;
export const NIGHT = ['#3A1025', '#1B0912', '#0A0407'] as const;
export const RED = '#D3123F';
export const BLACK = '#1C1A24';
