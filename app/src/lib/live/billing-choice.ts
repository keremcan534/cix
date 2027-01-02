// Jeton Yükle's "Kredi kartı" tab (app/cuzdan.tsx): the web store's packs paid by card in a window of the app itself
// (components/card-pay-window), next to Google Play. Nobody is sent out to a browser (owners, 30 Dec 2026). Allowed in
// the Play version only through Google Play's billing choice program (Türkiye from 31 Dec 2026; docs/WEB_MAGAZA.md
// §Uygulamadan), which takes a card payment in the app too: the app must be enrolled in Play Console with the
// developer-rendered choice screen, Play must allow it for this person, Google's information screen comes before the
// payment, and every order is reported to Google with Play's token (the server does that, web-store-google.mjs). So the
// tab shows only when all of these hold:
//   - the server offers it (the panel's switch "Uygulamada kredi kartı", off by default; GET /api/wallet/card-store),
//   - this is the Android app with Google Play, and Play allows it (lib/live/play-store playChoice).
// No address is in the app: the server gives the payment page with the order. iPhone: only the build the owners sign
// themselves (lib/card-choice cardWayOf), where there is no store to ask; never in the App Store's or TestFlight's (the
// App Store has no such program in Türkiye).
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import * as api from '@/lib/api';
import { googleMeasure } from '@/lib/google-measure';
import { noteMeasure } from '@/lib/google-measure-core';
import { liveMode, message, refreshWallet } from '@/lib/live';
import { CARD_OFF, cardFrom, cardStoreOf, cardWayOf, type CardStore } from '@/lib/card-choice';
import { payOutcome, type CardOrder, type CardPick, type PayOutcome } from '@/lib/card-pay';
import { playChoice, playPayToken } from '@/lib/live/play-store';

/** An order whose payment page is open in the app's window. */
export type CardPayment = { no: string; checkoutUrl: string; returnPath: string };
/** What "Kartla öde" ends in: the page to show, given up at Google's screen (nothing to say), or a sentence to show. */
export type CardStart = { kind: 'pay'; payment: CardPayment } | { kind: 'closed' } | { kind: 'failed'; message: string };

/** How this build takes a card, null when it never does. */
export const CARD_WAY = cardWayOf(Platform.OS);

let state: CardStore = CARD_OFF;
const listeners = new Set<() => void>();
const set = (next: CardStore) => {
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useCardStore = () => useSyncExternalStore(subscribe, () => state, () => state);

let reading: Promise<void> | null = null;
/** Asks the server and Play again (when Jeton Yükle opens). Off on any doubt. */
export function refreshCardStore(): Promise<void> {
  if (!liveMode() || !CARD_WAY) return Promise.resolve(set(CARD_OFF));
  reading ??= (async () => {
    const shop = await api.cardShop().catch(() => null);
    // Play's program is switched on only once the server offers the option.
    set(cardStoreOf(shop, CARD_WAY, shop && CARD_WAY === 'play' ? await playChoice().catch(() => null) : null));
  })().finally(() => (reading = null));
  return reading;
}

/** The order left unpaid, so closing the window and paying the same thing again goes on with it instead of a new one. */
let left: { key: string; payment: CardPayment } | null = null;
const keyOf = (p: CardPick) => [p.code, p.coins, p.bonusCoins, p.priceKurus].join(':');
const still = (o: CardOrder | null) => o?.status === 'pending' || o?.status === 'created';

let starting = false;
/** "Kartla öde": Play's token and information screen (not on our own iPhone build), then the server's order and its payment page. */
export async function startCardPayment(pick: CardPick): Promise<CardStart> {
  if (!state.on || !CARD_WAY || starting) return { kind: 'closed' };
  starting = true;
  try {
    const key = keyOf(pick);
    if (left?.key === key && still(await api.cardOrderNow(left.payment.no).catch(() => null))) return { kind: 'pay', payment: left.payment };
    left = null;
    const from = cardFrom(CARD_WAY, CARD_WAY === 'play' ? await playPayToken() : null);
    if (!from) return { kind: 'closed' };
    const payment = await api.cardOrder(from, pick, state.shop.legal.version, api.newRef());
    left = { key, payment };
    // A new order alone: going on with the one left unpaid is the same try.
    noteMeasure('begin_checkout');
    return { kind: 'pay', payment };
  } catch (e) {
    if (e instanceof api.ApiError) {
      // The server turned it off meanwhile: the tab goes away. A moved price or new terms: read again, shown again.
      if (e.data.code === 'card_store_off') set(CARD_OFF);
      else if (e.status === 409) void refreshCardStore();
    }
    return { kind: 'failed', message: message(e) };
  } finally {
    starting = false;
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The server asks the payment provider at most every 5 seconds an order. */
const ASK_EVERY_MS = 5_200;

/**
 * After the window closed: how the order went, and the balance read again. Brought back by the provider, it is asked for
 * up to about 20 seconds; closed by the person, twice (they may have paid and closed before the page moved on).
 */
export async function finishCardPayment(p: CardPayment, returned: boolean): Promise<PayOutcome> {
  let order: CardOrder | null = null;
  for (let i = 0; i < (returned ? 5 : 2); i++) {
    if (i) await wait(ASK_EVERY_MS);
    order = await api.cardOrderNow(p.no).catch(() => order);
    if (order && !still(order)) break;
  }
  if (order && !still(order) && left?.payment.no === p.no) left = null;
  await refreshWallet().catch(() => {});
  void googleMeasure.checkTopup();
  return payOutcome(order, returned);
}
