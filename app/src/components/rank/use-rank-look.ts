// Someone's Rütbe as the screens draw it (lib/rank-core RankLook): the server's look of them (GET /api/looks `rank`;
// mine too, so I see myself as others do), and in the demo my own local tier with every built right on.
import { useMemo } from 'react';

import { liveMode, myServerId } from '@/lib/live';
import { lookOf, useLooks } from '@/lib/live/looks';
import { rankLookOf, type RankLook } from '@/lib/rank-core';
import { useApp } from '@/store';

/**
 * My own Rütbe as others see it (read with my look; the demo's from my local tier). The same object while nothing in it
 * changes, so a room's chat list doesn't redraw every line for it.
 */
export function useMyRankLook(): RankLook | null {
  const { nobleTier } = useApp();
  const me = liveMode() ? myServerId() : null;
  useLooks(me ? [me] : [], !!me);
  // The demo: every built right its tier opens (data/rank's matrix: bubble, theme and profile band from Vikont, the
  // profile's light from Kont).
  const now = me
    ? rankLookOf(lookOf(me)?.rank)
    : nobleTier > 0
      ? { tier: nobleTier, badge: true, style: null, listed: true, card: true, entry: true, entryWait: 60, bubble: nobleTier >= 2, chatTheme: nobleTier >= 2, profileBg: nobleTier >= 2, profileAnim: nobleTier >= 3, music: null, musicWait: 300 }
      : null;
  const key = now ? JSON.stringify(now) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => now, [key]);
}

/** A server account's Rütbe from the looks already read (null: none, unread, or the demo). */
export const rankOfServer = (serverId: string | null | undefined): RankLook | null => (serverId ? rankLookOf(lookOf(serverId)?.rank) : null);
