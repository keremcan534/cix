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
  const now = me ? rankLookOf(lookOf(me)?.rank) : nobleTier > 0 ? { tier: nobleTier, badge: true, style: null, listed: true, card: true, entry: true, entryWait: 60 } : null;
  const key = now ? `${now.tier}:${now.badge}:${now.style}:${now.listed}:${now.card}:${now.entry}:${now.entryWait}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => now, [key]);
}

/** A server account's Rütbe from the looks already read (null: none, unread, or the demo). */
export const rankOfServer = (serverId: string | null | undefined): RankLook | null => (serverId ? rankLookOf(lookOf(serverId)?.rank) : null);
