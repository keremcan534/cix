// Platform-wide banners: a global gift (Global hediye, lib/live/global-gift) goes out to every room; rooms show the
// waiting ones one at a time near the top (components/fx/global-gift-banner). The games' win announcements left with
// the games (Kasım 2026): only global gifts use this line now.
import { useSyncExternalStore } from 'react';

import type { GlobalGift } from '@/lib/global-gift-core';

export type WinNews = {
  id: string;
  /** Another phone's win with its name shown: the winner's server id, so someone I blocked is skipped. */
  uid?: string;
  /** Wins with the same key (one person, one gift) merge while they wait, so a run of sends is one banner. */
  key?: string;
  userName: string;
  avatar?: string;
  /** "Global hediye". */
  source: string;
  roomTitle?: string;
  mult?: number;
  amount: number;
  /** Several wins in one send, shown as a count. */
  wins?: number;
  /** When it was announced (ms); old news is skipped instead of shown late. */
  at: number;
  /** A global gift, not a win (components/fx/global-gift-banner): who sent what to whom, and in which room. */
  global?: GlobalGift;
};
export const NEWS_TTL_MS = 30_000;

const MAX_QUEUE = 6;
let queue: WinNews[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export function useWinNews() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => queue,
    () => queue,
  );
}
/** The waiting banners, outside React (tests). */
export const getWinNews = () => queue;
/** Remove the banner that has finished showing. */
export const shiftWinNews = (id: string) => {
  queue = queue.filter((n) => n.id !== id);
  emit();
};
const rid = () => Math.random().toString(36).slice(2, 9);
/** A global gift (lib/live/global-gift) in the banner line, after the ones waiting. */
export function announceGlobal(g: GlobalGift) {
  queue = [...queue, { id: rid(), at: Date.now(), userName: g.from.name, source: 'Global hediye', amount: 0, global: g }].slice(-MAX_QUEUE);
  emit();
}
