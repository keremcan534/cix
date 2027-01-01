// The platform banner line in every room (lib/broadcast): global gifts (Global hediye) and big wins and rocket
// launches (Kazanç duyurusu), each with a banner of its own (components/fx/global-gift-banner, components/fx/win-banner).
// One at a time, under the room's bar. Someone I blocked is skipped, never shown.
import { useEffect } from 'react';

import { GlobalGiftBanner } from '@/components/fx/global-gift-banner';
import { RoomLevelBanner } from '@/components/fx/room-level-banner';
import { RocketBanner, WinBanner } from '@/components/fx/win-banner';
import { shiftWinNews, useWinNews } from '@/lib/broadcast';
import { globalGiftBlocked } from '@/lib/global-gift-core';
import { winBlocked } from '@/lib/win-news-core';
import { useApp } from '@/store';

/** Where the line stands in every room: right under its bar, an open game or game table under it or not (owners, 27 Dec 2026). */
export const newsTop = (inset: number) => inset + 50;

/** `onGo`: a tap leaves for another room (a window over the room closes first). */
export function NewsBanner({ top = 96, still, onGo }: { top?: number; /** reduce motion: no sweep or sparkle */ still?: boolean; onGo?: () => void }) {
  const queue = useWinNews();
  const { blocked } = useApp();
  const news = queue[0];
  const hidden =
    !!news &&
    ((!news.global && !news.win && !news.roomLevel) || (!!news.uid && blocked.has(news.uid)) || (!!news.global && globalGiftBlocked(news.global, blocked)) || (!!news.win && winBlocked(news.win, blocked)));
  useEffect(() => {
    if (news && hidden) shiftWinNews(news.id);
  }, [news, hidden]);
  if (!news || hidden) return null;
  if (news.global) return <GlobalGiftBanner key={news.id} news={news} gift={news.global} top={top} still={still} onGo={onGo} />;
  if (news.win?.kind === 'rocket') return <RocketBanner key={news.id} news={news} win={news.win} top={top} still={still} onGo={onGo} />;
  if (news.win) return <WinBanner key={news.id} news={news} win={news.win} top={top} still={still} />;
  if (news.roomLevel) return <RoomLevelBanner key={news.id} news={news} item={news.roomLevel} top={top} still={still} onGo={onGo} />;
  return null;
}
