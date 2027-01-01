// The Abonelik's badge (owners, 31 Dec 2026): whoever looks at a subscriber sees it beside their levels, on the profile
// and on the room's person card, while the Abonelik runs (the server says so: lib/live/looks `sub`). It stands in a row
// with the Cömertlik and Yankı stones, so it is one of them (owners: "aynı büyüklükte değiller … göze hoş görünmüyor"):
// their gold frame at their height, the Abonelik's rose in the field and only its crown on it ("bence taç yeterli"); the
// plate is cut narrower than theirs, round the crown ("sağdan soldan daha daralt").
import { Image, View } from 'react-native';

import { STONE_BLEED } from '@/components/wealth-art';
import { SUB_ART } from './assets';

const STONE = require('../../../assets/levels/tas-abone.webp');
/** The plate's width over its height. */
const RATIO = 105 / 72;
const CROWN_H = 13;

/** `height`: the row's, as WealthStone's. */
export function SubBadge({ height = 20 }: { height?: number }) {
  const h = height + 2 * STONE_BLEED;
  const w = Math.round(h * RATIO);
  const crown = SUB_ART.buyCrown;
  return (
    <View style={{ width: w, height, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityRole="image" accessibilityLabel="Abone">
      <Image source={STONE} style={{ position: 'absolute', left: 0, top: -STONE_BLEED, width: w, height: h }} resizeMode="contain" accessibilityIgnoresInvertColors />
      <Image source={crown.source} style={{ width: (crown.w / crown.h) * CROWN_H, height: CROWN_H }} resizeMode="contain" accessibilityIgnoresInvertColors />
    </View>
  );
}
