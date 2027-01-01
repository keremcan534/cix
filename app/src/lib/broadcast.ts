// Platform-wide banners: a global gift (Global hediye, lib/live/global-gift) and a big win or a rocket launch
// (Kazanç duyurusu, lib/live/win-news; back on 14 Dec 2026) go out to every room; rooms show the waiting ones one at a
// time near the top (components/fx/news-banner). Never two at once: the first in line shows, the rest wait. A global
// gift (paid to be seen everywhere) goes ahead of the waiting wins, never ahead of the banner showing. At most
// MAX_QUEUE wait (a full line drops its oldest waiting win, then its oldest waiting gift); one older than NEWS_TTL_MS is
// skipped when its turn comes (components/fx/*-banner). One person's wins of one gift merge while they wait.
import { useSyncExternalStore } from 'react';

import type { GlobalGift } from '@/lib/global-gift-core';
import type { RoomLevelNews } from '@/lib/room-level-news-core';
import { mergeWins, winKey, type WinItem } from '@/lib/win-news-core';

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
  /** A win or a rocket launch (components/fx/win-banner). */
  win?: WinItem;
  /** A room that reached a high level (components/fx/room-level-banner). */
  roomLevel?: RoomLevelNews;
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
/** The line kept to MAX_QUEUE: the banner showing stays; the oldest waiting win goes first, then the oldest gift. */
function trim(q: WinNews[]) {
  const out = [...q];
  while (out.length > MAX_QUEUE) {
    const i = out.findIndex((n, k) => k > 0 && !!n.win);
    out.splice(i > 0 ? i : 1, 1);
  }
  return out;
}
/** A global gift (lib/live/global-gift) in the banner line: after the one showing and the gifts waiting, before the wins. */
export function announceGlobal(g: GlobalGift) {
  const item: WinNews = { id: rid(), at: Date.now(), userName: g.from.name, source: 'Global hediye', amount: 0, global: g };
  const firstWin = queue.findIndex((n, k) => k > 0 && !!n.win);
  queue = trim(firstWin > 0 ? [...queue.slice(0, firstWin), item, ...queue.slice(firstWin)] : [...queue, item]);
  emit();
}
/**
 * A win or a launch (lib/live/win-news) at the end of the banner line; a waiting one of the same person and gift takes
 * it in instead (coins added, the biggest multiple kept, its time renewed so the run isn't skipped as old).
 */
export function announceWin(w: WinItem) {
  const key = winKey(w);
  const same = key ? queue.findIndex((n, k) => k > 0 && n.key === key) : -1;
  if (same > 0) {
    const was = queue[same];
    const win = mergeWins(was.win!, w);
    queue = queue.map((n, k) => (k === same ? { ...n, at: Date.now(), amount: win.coins, win } : n));
  } else {
    const item: WinNews = { id: rid(), at: Date.now(), userName: w.from?.name ?? '', source: w.gift?.name ?? w.game?.name ?? 'Oda roketi', amount: w.coins, win: w, ...(key ? { key } : {}), ...(w.from?.id ? { uid: w.from.id } : {}) };
    queue = trim([...queue, item]);
  }
  emit();
}
/** A room's new high level (lib/live/room-level-news), at the end of the banner line. */
export function announceRoomLevel(n: RoomLevelNews) {
  queue = trim([...queue, { id: rid(), at: Date.now(), userName: '', source: 'Seviye kutlaması', amount: 0, roomLevel: n }]);
  emit();
}
/** Tests: an empty line. */
export const clearWinNews = () => {
  queue = [];
  emit();
};
