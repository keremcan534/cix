// The platform banner line in every room (lib/broadcast): today only global gifts (Global hediye), each with a banner
// of its own that can be tapped (components/fx/global-gift-banner). One at a time, under the room's bar. The games'
// win pills left with the games (Kasım 2026). Someone I blocked is skipped, never shown.
import { useEffect } from 'react';

import { GlobalGiftBanner } from '@/components/fx/global-gift-banner';
import { shiftWinNews, useWinNews } from '@/lib/broadcast';
import { globalGiftBlocked } from '@/lib/global-gift-core';
import { useApp } from '@/store';

export function NewsBanner({ top = 96, still }: { top?: number; /** reduce motion: no sweep or sparkle */ still?: boolean }) {
  const queue = useWinNews();
  const { blocked } = useApp();
  const news = queue[0];
  const hidden = !!news && (!news.global || (!!news.uid && blocked.has(news.uid)) || globalGiftBlocked(news.global, blocked));
  useEffect(() => {
    if (news && hidden) shiftWinNews(news.id);
  }, [news, hidden]);
  if (!news || hidden || !news.global) return null;
  return <GlobalGiftBanner key={news.id} news={news} gift={news.global} top={top} still={still} />;
}
