// Rütbe rozeti (the owners' şartname §7): the tier's emblem, small, beside a name: profile, person card, room lists,
// seats, room chat, messages, rankings. Drawn only when the server's look says the badge shows (their tier, the right
// on, not hidden by them); a suspended or ended Rütbe sends none. Sized to sit after the VIP mark without crowding it.
import { View } from 'react-native';

import { Art } from '@/components/Art';
import { Text } from '@/components/text';
import { nobleInfo } from '@/data/status';
import { useLevels } from '@/lib/live/levels-live';
import { nobleTiersOf } from '@/lib/levels-live-core';
import type { RankLook } from '@/lib/rank-core';

/** A tier's name as Seviye ayarları give it (the compiled one without the server). */
export function useTierName(tier: number) {
  const levels = useLevels();
  return nobleTiersOf(levels).find((t) => t.tier === tier)?.name ?? nobleInfo(tier)?.name ?? '';
}

export function RankBadge({ tier, size = 18 }: { tier: number; size?: number }) {
  const name = useTierName(tier);
  const t = nobleInfo(tier);
  if (!t) return null;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`Rütbe: ${name}`} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {t.art ? <Art name={t.art} size={size} /> : <Text style={{ fontSize: size * 0.8 }}>{t.emoji}</Text>}
    </View>
  );
}

/** The badge of a look's `rank`, when it shows; nothing otherwise. */
export const LookRankBadge = ({ rank, size }: { rank: RankLook | null | undefined; size?: number }) => (rank?.badge ? <RankBadge tier={rank.tier} size={size} /> : null);
