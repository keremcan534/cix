// Room visuals (docs/GORSEL_URETIM_LISTESI.md §5, 3D delivery, items 1–40): 192 px PNGs for room types,
// themes, level badges and the room's own tools. Emoji inside chat lines and system messages stay text.
// Not delivered or not approved yet (Ailem, speaker queue, room bot, hidden entry) keep their emoji; the
// camera button keeps its Ionicons on/off glyph. Seats and the contribution board's laurels and podium are below; the
// stage backgrounds (themes and paid decorations) are in components/room/stage-backdrop.
import { Image, View, type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/components/text';
import type { RoomTheme, RoomType } from '@/data/catalog';

export const ROOM_TYPE_ART: Record<RoomType, number> = {
  free: require('../../assets/room/oda-turu-serbest-sohbet.webp'),
  stage: require('../../assets/room/oda-turu-sahne.webp'),
  qa: require('../../assets/room/oda-turu-soru-cevap.webp'),
  music: require('../../assets/room/oda-turu-muzik-odasi.webp'),
  event: require('../../assets/room/oda-turu-etkinlik-odasi.webp'),
  private: require('../../assets/room/oda-turu-ozel-oda.webp'),
};

export const ROOM_THEME_ART: Record<RoomTheme, number> = {
  chat: require('../../assets/room/oda-tema-sohbet.webp'),
  pk: require('../../assets/room/oda-tema-pk.webp'),
  music: require('../../assets/room/oda-tema-muzik.webp'),
  party: require('../../assets/room/oda-tema-parti.webp'),
  friends: require('../../assets/room/oda-tema-arkadaslik.webp'),
};

// One badge per room level (the owners' 15, 29 Nov 2026), in level order; lib/room-level-theme names each level and
// its badgeAsset (oda-seviye-N). Square, transparent, 288 px.
const ROOM_LEVEL_ART: number[] = [
  require('../../assets/room/levels/oda-seviye-1.webp'),
  require('../../assets/room/levels/oda-seviye-2.webp'),
  require('../../assets/room/levels/oda-seviye-3.webp'),
  require('../../assets/room/levels/oda-seviye-4.webp'),
  require('../../assets/room/levels/oda-seviye-5.webp'),
  require('../../assets/room/levels/oda-seviye-6.webp'),
  require('../../assets/room/levels/oda-seviye-7.webp'),
  require('../../assets/room/levels/oda-seviye-8.webp'),
  require('../../assets/room/levels/oda-seviye-9.webp'),
  require('../../assets/room/levels/oda-seviye-10.webp'),
  require('../../assets/room/levels/oda-seviye-11.webp'),
  require('../../assets/room/levels/oda-seviye-12.webp'),
  require('../../assets/room/levels/oda-seviye-13.webp'),
  require('../../assets/room/levels/oda-seviye-14.webp'),
  require('../../assets/room/levels/oda-seviye-15.webp'),
];
export const roomLevelArt = (level: number) => ROOM_LEVEL_ART[Math.min(Math.max(level, 1), ROOM_LEVEL_ART.length) - 1];
/**
 * Each level's ribbon ("Lv.N Name", cut from the owners' badge sheet): drawn under the badge where a level is shown
 * large (app/oda-seviye). About 5.5:1, transparent around its rounded ends.
 */
const ROOM_LEVEL_RIBBON: number[] = [
  require('../../assets/room/levels/oda-seviye-1-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-2-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-3-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-4-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-5-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-6-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-7-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-8-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-9-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-10-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-11-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-12-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-13-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-14-tabela.webp'),
  require('../../assets/room/levels/oda-seviye-15-tabela.webp'),
];
export const roomLevelRibbon = (level: number) => ROOM_LEVEL_RIBBON[Math.min(Math.max(level, 1), ROOM_LEVEL_RIBBON.length) - 1];

export const ROOM_ICON_ART = {
  activity: require('../../assets/room/oda-aktivite.webp'),
  poll: require('../../assets/room/oda-anket.webp'),
  goal: require('../../assets/room/oda-topluluk-hedefi.webp'),
  questions: require('../../assets/room/oda-sorular.webp'),
  music: require('../../assets/room/oda-muzik.webp'),
  // DJ modu (components/room/dj-live): the owners' picture, 24 Nov 2026.
  dj: require('../../assets/room/oda-dj-modu.webp'),
  // Oyun masası (components/tables), drawn by scripts/make-table-art.py.
  table: require('../../assets/images/tables/masa.png'),
  agency: require('../../assets/room/oda-ajans-odasi.webp'),
  bossSeat: require('../../assets/room/oda-patron-koltugu.webp'),
  slowMode: require('../../assets/room/oda-yavas-mod.webp'),
  moderation: require('../../assets/room/oda-moderasyon.webp'),
  sound: require('../../assets/room/oda-ses-ve-efekt-ayarlari.webp'),
  soundOff: require('../../assets/room/oda-oda-sesi-kapali.webp'),
  join: require('../../assets/room/oda-oda-uyesi-ol.webp'),
} as const;

// Mic seats (docs/ODA_GORSEL_LISTESI.md "Koltuk görselleri"): the empty and the locked seat, each in three layers
// that components/room/seat-pouf stacks in the room's seat color (data/seat-colors): the cushion in white (tinted),
// its light and shade, and its gold as it is (the code adds the "+"); and the host's gold frame with its small crown.
export const SEAT_LAYERS: Record<'empty' | 'locked', { color: number; light: number; gold: number }> = {
  empty: {
    color: require('../../assets/room/koltuk-bos-renk.png'),
    light: require('../../assets/room/koltuk-bos-isik.png'),
    gold: require('../../assets/room/koltuk-bos-altin.png'),
  },
  locked: {
    color: require('../../assets/room/koltuk-kilitli-renk.png'),
    light: require('../../assets/room/koltuk-kilitli-isik.png'),
    gold: require('../../assets/room/koltuk-kilitli-altin.png'),
  },
};
export const SEAT_ART: { hostFrame: number } = { hostFrame: require('../../assets/room/koltuk-ev-sahibi-cercevesi.png') };
/** The host frame's square picture is this many times the avatar: its ring sits on the photo's edge, the crown above. */
export const HOST_FRAME_SCALE = 1.64;

// Oda katkı sıralaması (docs/GORSEL_URETIM_LISTESI.md §22, components/room/contrib-board): a laurel around each of
// the first three photos and the three-step podium under them. Without a picture the board draws its metal ring and
// gradient steps.
export const CONTRIB_WREATH_ART: Partial<Record<1 | 2 | 3, number>> = {
  1: require('../../assets/room/katki-cerceve-1.webp'),
  2: require('../../assets/room/katki-cerceve-2.webp'),
  3: require('../../assets/room/katki-cerceve-3.webp'),
};
/** The frame's square picture is this many times the photo: its hole, in the middle, just covers the photo's edge. */
export const CONTRIB_WREATH_SCALE = 1.66;
/** What the sheet stands in front of: gold light for Cömertlik, rose for Yankı. */
export const CONTRIB_STAGE_ART = { sent: require('../../assets/room/katki-sahne-altin.webp'), received: require('../../assets/room/katki-sahne-gul.webp') } as const;
export const CONTRIB_PODIUM_ART: number | undefined = require('../../assets/room/katki-kursu.webp');
/** The podium picture's width / height, and where each step's top surface is, from the picture's top (0–1). */
export const CONTRIB_PODIUM = { aspect: 1080 / 362, top: { 1: 0.05, 2: 0.25, 3: 0.44 } } as const;

/** A picture followed by text on one line, e.g. a level badge and "Lv.5". */
export function ArtText({ art, size, children, style }: { art: number; size: number; children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
      <Image source={art} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
      <Text style={[style, { flexShrink: 1 }]}>{children}</Text>
    </View>
  );
}
