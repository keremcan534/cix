// A profile's Anlar: the Anlar tab's own cards and comments, each on one of the profile's cards.
import { Fragment, type ReactNode } from 'react';

import { useDemoMomentCards, useDemoMoments } from '@/components/moments/demo-moments';
import { useLiveMomentCards } from '@/components/moments/live-moments';
import { PCard } from '@/components/profile-design';
import type { LiveMoment } from '@/lib/live/moments';
import { useApp } from '@/store';

/** `items`: the person's posts as the server has them; `userId`: their local id ('me' for mine). */
export function LiveProfileMoments({ items, userId, empty }: { items: LiveMoment[]; userId: string; empty: ReactNode }) {
  // Blocked from a card's menu: their posts go at once, as in the Anlar tab.
  const shown = useApp().blocked.has(userId) ? [] : items;
  const { card, sheets } = useLiveMomentCards(items, userId);
  return (
    <Fragment>
      {shown.length > 0 ? shown.map((m) => <PCard key={m.id}>{card(m)}</PCard>) : empty}
      {sheets}
    </Fragment>
  );
}

export function DemoProfileMoments({ userId, empty }: { userId: string; empty: ReactNode }) {
  const items = useDemoMoments().filter((m) => m.userId === userId);
  const { card, sheets } = useDemoMomentCards(userId);
  return (
    <Fragment>
      {items.length > 0 ? items.map((m) => <PCard key={m.id}>{card(m)}</PCard>) : empty}
      {sheets}
    </Fragment>
  );
}
