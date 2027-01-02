// Live mode (lib/live): Çantam on the server (server/api/backpack.mjs). The gift panel's Çantam shelf reads it each
// time the panel opens, Görevler when it comes to the front (what the call task puts in). A send from it goes to
// the server, which costs no coins, takes the gifts out and answers with what is left. Without a server address
// none of this runs: the gift panel keeps the demo's sample backpack.
import * as api from '@/lib/api';
import { noteMeasure } from '@/lib/google-measure-core';
import type { GiftBatch } from '@/lib/gift-batch';
import { applyServerUser, once, toServer } from '@/lib/live';
import { focusStore } from '@/lib/live/focus-store';

let lastRead = 0;
const store = focusStore(() => {
  lastRead = Date.now();
  return api.backpack();
});

/** My backpack and its sources as the server has them; null until read (and always without a server). */
export const useBackpack = (on = true) => store.useData(on);
/** My backpack as last read, without reading it again (Ben's dot, lib/bag-seen). */
export const useBackpackHeld = store.useHeld;
/** Reads it again when the last read is older than `ms` (Ben coming to the front, as lib/live/bag refreshBagIfOld). */
export function refreshBackpackIfOld(ms = 60_000) {
  if (Date.now() - lastRead >= ms) void refreshBackpack();
}
/** The last read failed and nothing is held. */
export const useBackpackFailed = (on = true) => store.useFailed(on);
/** Reads it again now (the gift panel opening). */
export const refreshBackpack = store.refresh;

/** One free gift from the backpack to `to` in server room `room` (`batch`: lib/gift-batch); the answer's backpack replaces the one held. */
export async function liveBackpackGift(to: string, giftId: string, count: number, room: string, batch?: GiftBatch) {
  const id = toServer(to);
  if (!id) throw new Error('Bu kişiye şu an ulaşılamıyor');
  const r = await once(`bag:${id}:${giftId}:${count}:${room}`, (ref) => api.backpackSend(id, giftId, count, room, ref, batch));
  applyServerUser(r, 'Çantadan hediye gönderildi');
  if (!r.replay) noteMeasure('gift_sent', 'free');
  store.put({ items: r.items, sources: store.current()?.sources ?? [] });
  return r;
}
