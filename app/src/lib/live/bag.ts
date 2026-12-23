// Live mode (lib/live): Çantam's items on the server (GET /api/economy, lib/bag-core): what I own, until when and where
// each came from. Read on signing in (lib/live/sync), each time Çantam or Çarşı comes to the front and when an item's
// term ends with the app open; reading it also gives me
// the level rewards I've reached (server/api/level-rewards.mjs). Every read hands the store the whole list (a reward, a
// staff gift, something bought on another phone comes; an ended or taken back one goes), so Çarşı and the rooms know too. Without a server
// address nothing here runs.
import * as api from '@/lib/api';
import { nextEndIn, parseBag, type Bag } from '@/lib/bag-core';
import { focusStore } from '@/lib/live/focus-store';

/** `readStarted`: when this read was asked, on the phone's clock (lib/owned-extras dropSettled). */
const takers = new Set<(bag: Bag, readStarted: number) => void>();
let lastRead = 0;
const store = focusStore(async () => {
  const started = Date.now();
  lastRead = started;
  const bag = parseBag(await api.economy());
  if (bag) {
    takers.forEach((t) => t(bag, started));
    watchEnds(bag);
  }
  return bag;
});

// An item's term ends while the app is open: the bag is read again then, so Çarşı sells it again and it comes off
// without a restart. A failed read is tried again every minute; a newer read has its own watch.
let watch: ReturnType<typeof setTimeout> | undefined;
function watchEnds(bag: Bag) {
  const arrived = Date.now();
  const arm = (ms: number) => {
    clearTimeout(watch);
    watch = setTimeout(() => {
      // Read again meanwhile, or signed in as someone else.
      if (store.current() !== bag) return;
      const left = nextEndIn(bag, Date.now() - arrived);
      if (left === null) return;
      if (left > 0) return arm(left);
      void store.refreshFresh().then(() => {
        if (store.current() === bag) arm(60_000);
      });
    }, ms);
  };
  clearTimeout(watch);
  const left = nextEndIn(bag, 0);
  // Never at once: a server that still lists an ended item is asked again a minute later, not in a loop.
  if (left !== null) arm(left || 60_000);
}

/** My items as the server has them; null until read (and always without a server). */
export const useBag = (on = true) => store.useData(on);
/** My items as last read, without reading them again (Ben's dot, lib/bag-seen). */
export const useBagHeld = store.useHeld;
/** The last read failed and nothing is held: Çantam says so with "Tekrar dene". */
export const useBagFailed = (on = true) => store.useFailed(on);
/** Reads it again now (signing in). */
export const refreshBag = store.refresh;
/** Reads it with a read asked now or after the one on its way, never only that one (a purchase's answer just came). */
export const refreshBagFresh = store.refreshFresh;
/**
 * Reads it again when the last read is older than `ms` (the emoji panel opening: a staff grant or a reward of a sticker
 * pack or mic effect opens there without a visit to Çantam, and a panel opened again and again reads once a minute).
 */
export function refreshBagIfOld(ms = 60_000) {
  if (Date.now() - lastRead >= ms) void refreshBag();
}
/** `fn` hears every bag read (the store adds the items it didn't have); returns the unsubscribe. */
export function onBag(fn: (bag: Bag, readStarted: number) => void) {
  takers.add(fn);
  return () => void takers.delete(fn);
}
