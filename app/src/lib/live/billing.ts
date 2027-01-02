// Real coin packs through Google Play in a live build (the steps: lib/live/billing-core). The wallet screen
// reads useShop() and calls openShop() / buyCoins(); LiveSync calls resumePurchases() once signed in, so a
// purchase whose server answer was lost is verified again on the next app start. The catalog is read through
// lib/live/catalog-live, so opening the wallet also refreshes a campaign and the hidden packs for every screen.
//
// The obfuscated account id sent to Play is sha256 hex of the server user id (expo-crypto: Hermes has no
// WebCrypto); the server checks it against the signed-in account (server/api/purchases.mjs).
//
// On an iPhone the same flow runs with the App Store (play-store appStore): the proof is the StoreKit transaction id
// ({ platform: 'ios', transactionId }), and the account goes as the App Store's appAccountToken, the server user id
// itself (StoreKit wants a UUID; the server compares it with the signed-in account).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import * as api from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { googleMeasure } from '@/lib/google-measure';
import { noteMeasure } from '@/lib/google-measure-core';
import { applyServerUser, liveMode, myServerId, refreshWallet } from '@/lib/live';
import { createBilling, outcomeAlert, parseCatalog, parseSaved, shopPacks, shopStatus, type Outcome, type ShopCatalog, type ShopPack, type ShopStatus, type StoreName } from '@/lib/live/billing-core';
import { fetchLiveCatalog } from '@/lib/live/catalog-live';
import { appStore, playStore } from '@/lib/live/play-store';

const SAVED_KEY = 'similarclub:iap-unverified';

const android = Platform.OS === 'android';
const ios = Platform.OS === 'ios';
/** The store that takes the payment on this phone (its name in the words). */
export const STORE: StoreName = ios ? 'apple' : 'play';

type Billing = ReturnType<typeof createBilling<api.ServerUser>>;
let made: Billing | null | undefined;
/** The billing flow, made on first use (not at app start): null without the phone's store in this build. */
function getBilling(): Billing | null {
  if (made !== undefined) return made;
  const store = ios ? appStore() : playStore();
  made = store
    ? createBilling<api.ServerUser>({
        store,
        storeName: STORE,
        verify: (productId, token) => (ios ? api.verifyPurchase({ platform: 'ios', productId, transactionId: token }) : api.verifyPurchase({ platform: 'android', productId, token })),
        apply: (r, reason) => {
          applyServerUser(r, reason);
          void googleMeasure.checkTopup();
        },
        async accountId() {
          if (!myServerId()) await refreshWallet();
          const id = myServerId();
          if (!id) return null;
          return ios ? id.toLowerCase() : (await digestStringAsync(CryptoDigestAlgorithm.SHA256, id)).toLowerCase();
        },
        asking: () => {
          api.noteShopStep('checkout');
          noteMeasure('begin_checkout');
        },
        load: async () => parseSaved(await AsyncStorage.getItem(SAVED_KEY), Date.now()),
        save: (list) => AsyncStorage.setItem(SAVED_KEY, JSON.stringify(list)),
        // A pending payment that completed, or a purchase verified on a later try.
        onLate: (o) => {
          const a = o.kind === 'done' ? outcomeAlert(o, STORE) : null;
          if (a) showAlert(a.title, a.body);
        },
      })
    : null;
  return made;
}

// --- What the wallet shows --------------------------------------------------------------------------------
export type Shop = { status: ShopStatus; packs: ShopPack[]; testTopup: boolean };
let catalog: ShopCatalog | null | 'failed' = null;
let storeReady: boolean | null = null;
let packs: ShopPack[] | null = null;
let shop: Shop = { status: shopStatus({ android, ios, catalog, storeReady, packs }), packs: [], testTopup: false };
const listeners = new Set<() => void>();
const publish = () => {
  shop = {
    status: shopStatus({ android, ios, catalog, storeReady, packs }),
    packs: packs ?? [],
    // Free test packs only when the server allows them (ALLOW_TEST_TOPUP=1); unknown until the catalog answers.
    testTopup: !!catalog && catalog !== 'failed' && catalog.testTopup,
  };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useShop = () => useSyncExternalStore(subscribe, () => shop, () => shop);

let opening: Promise<void> | null = null;
/** Called when the wallet opens: the server's packs, the store's prices, and anything left to verify. */
export function openShop(): Promise<void> {
  if (!liveMode()) return Promise.resolve();
  opening ??= (async () => {
    let c: ShopCatalog;
    try {
      c = parseCatalog(await fetchLiveCatalog());
    } catch {
      // Offline: what an earlier visit loaded stays on screen.
      if (!catalog || catalog === 'failed') catalog = 'failed';
      return publish();
    }
    catalog = c;
    publish();
    if (!android && !ios) return;
    // The server can't verify App Store payments yet: no store connection, the wallet says it opens soon.
    if (ios && c.ios === false) return;
    const billing = getBilling();
    // No native module in this build (Expo Go, an old dev build): the store can't be reached from here.
    if (!billing) return void ((storeReady = false), publish());
    const wasReady = billing.ready;
    storeReady = await billing.start();
    publish();
    if (!storeReady) return;
    // A first start verifies what is left by itself; a later visit asks again.
    if (wasReady) void billing.reconcile();
    const priced = await billing.prices(c.packs.map((p) => p.productId));
    // Prices that couldn't be read: the packs an earlier visit loaded stay; with none, the retry line, not "çok yakında".
    if (priced) packs = shopPacks(c.packs, priced);
    else if (!packs?.length) catalog = 'failed';
    publish();
  })().finally(() => (opening = null));
  return opening;
}

/**
 * Once signed in, and when the connection or the app is back (LiveSync): verifies purchases that never got the
 * server's answer ("bağlantı kurulur kurulmaz eklenecek", billing-core outcomeAlert).
 */
export function resumePurchases() {
  const billing = (android || ios) && liveMode() ? getBilling() : null;
  if (!billing) return;
  if (billing.ready) return void billing.retrySaved();
  void billing.start().then((ok) => {
    if (ok && storeReady !== true) {
      storeReady = true;
      publish();
    }
  });
}

/** Buys one pack; the coins arrive only with the server's answer. Returns what to tell the person. */
export async function buyCoins(productId: string): Promise<Outcome> {
  const billing = android || ios ? getBilling() : null;
  if (!billing) return { kind: 'unavailable' };
  if (!billing.ready && !(await billing.start())) return { kind: 'unavailable' };
  return billing.buy(productId);
}
