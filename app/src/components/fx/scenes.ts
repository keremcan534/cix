// Each screen's backdrop, drawn by <Backdrop scene>: a sea photo of its own (Unsplash, free Unsplash License,
// cropped to 900x1600) under a navy veil, lit from the top by the screen's accent. The home screen's is a night sky
// instead (the Milky Way over an alpine lake, Pascal Debrunner on Unsplash) that lives (`motion: 'sky'`, fx/sky-motion). Accents follow the color
// meanings in docs/TASARIM_YONU.md: turquoise for live/social spaces, gold for money and status, coral for
// people. `veil` darkens bright photos more so text on them stays readable (dark theme). The light theme draws `day`,
// the same photo in daylight: a night photo under a white veil is only grey.
import type { ImageSourcePropType } from 'react-native';

import { semantic } from '@/theme';

export type Scene = {
  photo: ImageSourcePropType;
  /** The same photo in daylight, for the light theme (made by scripts/gunduz-sahne.py). */
  day: ImageSourcePropType;
  light: string;
  veil?: number;
  /** How dark the veil is at the very top (behind the header); 0.7 when not given. */
  veilTop?: number;
  /** 'sky': the photo drifts slowly, stars twinkle, a shooting star now and then (fx/sky-motion). */
  motion?: 'sky';
};

export const SCENES = {
  home: { photo: require('../../../assets/bg/sahne-ana-sayfa.jpg'), day: require('../../../assets/bg/sahne-ana-sayfa-gunduz.webp'), light: semantic.action, veilTop: 0.5, motion: 'sky' },
  // Profil › Oyun merkezi (owners, 12 Dec 2026: the old look back); the same photo as the music room's stage.
  games: { photo: require('../../../assets/bg/sahne-deniz-feneri.jpg'), day: require('../../../assets/bg/sahne-deniz-feneri-gunduz.webp'), light: semantic.action },
  store: { photo: require('../../../assets/bg/sahne-magaza.jpg'), day: require('../../../assets/bg/sahne-magaza-gunduz.webp'), light: semantic.money, veil: 0.5 },
  discover: { photo: require('../../../assets/bg/sahne-kesfet.jpg'), day: require('../../../assets/bg/sahne-kesfet-gunduz.webp'), light: semantic.social },
  messages: { photo: require('../../../assets/bg/sahne-mesajlar.jpg'), day: require('../../../assets/bg/sahne-mesajlar-gunduz.webp'), light: semantic.action },
  wallet: { photo: require('../../../assets/bg/sahne-cuzdan.jpg'), day: require('../../../assets/bg/sahne-cuzdan-gunduz.webp'), light: semantic.money, veil: 0.3 },
  vip: { photo: require('../../../assets/bg/sahne-vip.jpg'), day: require('../../../assets/bg/sahne-vip-gunduz.webp'), light: semantic.money, veil: 0.3 },
  family: { photo: require('../../../assets/bg/sahne-aile.jpg'), day: require('../../../assets/bg/sahne-aile-gunduz.webp'), light: semantic.social },
  level: { photo: require('../../../assets/bg/sahne-seviye.jpg'), day: require('../../../assets/bg/sahne-seviye-gunduz.webp'), light: semantic.money },
  login: { photo: require('../../../assets/bg/sahne-giris.jpg'), day: require('../../../assets/bg/sahne-giris-gunduz.webp'), light: semantic.action, veil: 0.3 },
} as const satisfies Record<string, Scene>;
