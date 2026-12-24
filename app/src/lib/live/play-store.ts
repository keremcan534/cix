// Google Play Billing on the phone through expo-iap (config plugin in app.json, store pinned to Play), as the
// small stores the billing flows use: coin packs (lib/live/billing-core StoreAdapter) and the Abonelik's
// subscriptions (lib/live/vip-core SubsStore). On an iPhone the coin packs go through the App Store the same way
// (appStore below), and so does the Abonelik (appSubs below, the App Store's auto-renewable group "VIP"); Play's
// billing choice stays Android only. Null elsewhere.
// expo-iap is required lazily: a build without its native module (Expo Go, an old dev build) gets null here
// and the wallet says Google Play isn't reachable, instead of crashing on start. The web build has its own
// file (play-store.web.ts) so the SDK is never bundled there.
import { Platform } from 'react-native';
import type * as ExpoIap from 'expo-iap';

import type { PlayChoice } from '@/lib/card-choice';
import type { StoreAdapter, StorePurchase } from '@/lib/live/billing-core';
import { baseOfferToken, type SubPurchase, type SubsStore } from '@/lib/live/vip-core';

let lib: typeof ExpoIap | null | undefined;
/** expo-iap on Android or an iPhone. */
function anyIap(): typeof ExpoIap | null {
  if (lib === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      lib = Platform.OS === 'android' || Platform.OS === 'ios' ? (require('expo-iap') as typeof ExpoIap) : null;
    } catch {
      lib = null;
    }
  }
  return lib;
}
/** expo-iap for Google Play only: the subscriptions and the billing choice. */
const iap = (): typeof ExpoIap | null => (Platform.OS === 'android' ? anyIap() : null);

// --- One connection for coins and subscriptions -------------------------------------------------------------------
// Google Play's billing choice program (Türkiye from 31 Dec 2026; lib/live/billing-choice) is switched on when the
// connection is made, never later: it is off until the server says Jeton Yükle offers the card (the panel's switch),
// then the connection is made again with it, Play Console's developer-rendered choice screen (our two options).
const CHOICE: ExpoIap.InitConnectionConfig = { enableBillingProgramAndroid: 'billing-choice', billingChoiceScreenTypeAndroid: 'developer-rendered' };
let wantChoice = false;
let withChoice = false;
let connecting: Promise<boolean> | null = null;
function connect(m: typeof ExpoIap): Promise<boolean> {
  connecting ??= (async () => {
    if (wantChoice && !withChoice) {
      // Made before without the program: made again (the purchase listeners stay; they are the module's).
      await m.endConnection().catch(() => {});
      withChoice = !!(await m.initConnection(CHOICE));
      return withChoice;
    }
    return !!(await m.initConnection(withChoice ? CHOICE : undefined));
  })().finally(() => (connecting = null));
  return connecting;
}

const toPurchase = (p: ExpoIap.Purchase): StorePurchase => ({
  productId: p.productId,
  token: p.purchaseToken ?? '',
  state: p.purchaseState === 'purchased' ? 'purchased' : p.purchaseState === 'pending' ? 'pending' : 'unknown',
  raw: p,
});

function adapter(m: typeof ExpoIap): StoreAdapter {
  return {
    connect: () => connect(m),
    async products(ids) {
      const list = ((await m.fetchProducts({ skus: ids, type: 'in-app' })) ?? []) as ExpoIap.Product[];
      return list.map((p) => ({ id: p.id, price: p.displayPrice }));
    },
    async buy(productId, accountId) {
      await m.requestPurchase({ request: { google: { skus: [productId], obfuscatedAccountId: accountId } }, type: 'in-app' });
    },
    owned: async () => (await m.getAvailablePurchases()).map(toPurchase),
    async finish(p) {
      if (p.raw) await m.finishTransaction({ purchase: p.raw as ExpoIap.Purchase, isConsumable: true });
    },
    listen(onPurchase, onError) {
      const a = m.purchaseUpdatedListener((p) => onPurchase(toPurchase(p)));
      const b = m.purchaseErrorListener((e) => onError({ code: String(e.code ?? 'purchase-error'), productId: e.productId, message: e.message }));
      return () => {
        a.remove();
        b.remove();
      };
    },
  };
}

// --- The App Store (iPhone) ---------------------------------------------------------------------------------------
// The proof the server checks is the StoreKit transaction id (POST /api/wallet/purchase { platform: 'ios',
// transactionId }). appAccountToken is the server user id itself (a UUID, as StoreKit requires): the server compares
// the transaction's appAccountToken with the signed-in account. Unfinished transactions (paid, the server's answer
// lost) are what StoreKit still holds: getPendingTransactionsIOS, asked again at every start.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toApplePurchase = (p: ExpoIap.Purchase): StorePurchase => ({
  productId: p.productId,
  token: ('transactionId' in p ? p.transactionId : null) || p.id || '',
  state: p.purchaseState === 'purchased' ? 'purchased' : p.purchaseState === 'pending' ? 'pending' : 'unknown',
  raw: p,
});

/**
 * What requestPurchase answers on an iPhone. A purchase StoreKit still holds unfinished (the server couldn't check it
 * yet) comes back with the same transaction id when it is bought again, and expo-iap tells its listeners each id once:
 * without this answer the screen would wait for an event that never comes.
 */
const appleAnswer = <T>(r: ExpoIap.Purchase | ExpoIap.Purchase[] | null | undefined, to: (p: ExpoIap.Purchase) => T): T | null => {
  const p = Array.isArray(r) ? r[0] : r;
  return p ? to(p) : null;
};

function appleAdapter(m: typeof ExpoIap): StoreAdapter {
  return {
    connect: async () => !!(await m.initConnection()),
    async products(ids) {
      const list = ((await m.fetchProducts({ skus: ids, type: 'in-app' })) ?? []) as ExpoIap.Product[];
      return list.map((p) => ({ id: p.id, price: p.displayPrice }));
    },
    async buy(productId, accountId) {
      return appleAnswer(await m.requestPurchase({ request: { apple: { sku: productId, ...(UUID.test(accountId) && { appAccountToken: accountId.toLowerCase() }) } }, type: 'in-app' }), toApplePurchase);
    },
    owned: async () => (await m.getPendingTransactionsIOS()).map(toApplePurchase),
    async finish(p) {
      if (p.raw) await m.finishTransaction({ purchase: p.raw as ExpoIap.Purchase, isConsumable: true });
    },
    listen(onPurchase, onError) {
      const a = m.purchaseUpdatedListener((p) => onPurchase(toApplePurchase(p)));
      const b = m.purchaseErrorListener((e) => onError({ code: String(e.code ?? 'purchase-error'), productId: e.productId, message: e.message }));
      return () => {
        a.remove();
        b.remove();
      };
    },
  };
}

/** A renewal of an App Store subscription (StoreKit's transaction reason), not a purchase the person just made. */
const isRenewal = (p: ExpoIap.Purchase) => {
  const x = p as { reasonIOS?: string | null; transactionReasonIOS?: string | null; reasonStringRepresentationIOS?: string | null };
  return [x.reasonIOS, x.transactionReasonIOS, x.reasonStringRepresentationIOS].some((r) => typeof r === 'string' && /renew/i.test(r));
};
const toAppleSub = (p: ExpoIap.Purchase): SubPurchase => ({ ...toApplePurchase(p), acknowledged: false, renewal: isRenewal(p) });

/** The Abonelik plans as App Store subscriptions (lib/live/vip-core SubsStore), the same product ids as Play's. */
function appleSubsAdapter(m: typeof ExpoIap): SubsStore {
  return {
    connect: async () => !!(await m.initConnection()),
    async products(ids) {
      const list = ((await m.fetchProducts({ skus: ids, type: 'subs' })) ?? []) as ExpoIap.ProductSubscription[];
      return list.map((p) => ({ id: p.id, price: p.displayPrice }));
    },
    async buy(productId, accountId) {
      return appleAnswer(await m.requestPurchase({ request: { apple: { sku: productId, ...(UUID.test(accountId) && { appAccountToken: accountId.toLowerCase() }) } }, type: 'subs' }), toAppleSub);
    },
    // Unfinished transactions only: a subscription finished before is the server's already.
    owned: async () => (await m.getPendingTransactionsIOS()).map(toAppleSub),
    async finish(p) {
      if (p.raw) await m.finishTransaction({ purchase: p.raw as ExpoIap.Purchase, isConsumable: false });
    },
    listen(onPurchase, onError) {
      const a = m.purchaseUpdatedListener((p) => onPurchase(toAppleSub(p)));
      const b = m.purchaseErrorListener((e) => onError({ code: String(e.code ?? 'purchase-error'), productId: e.productId, message: e.message }));
      return () => {
        a.remove();
        b.remove();
      };
    },
  };
}

/** Google Play on this phone, or null (not Android, or the native module isn't in this build). */
export function playStore(): StoreAdapter | null {
  const m = iap();
  return m ? adapter(m) : null;
}

/** The App Store on this iPhone, or null (not an iPhone, or the native module isn't in this build). */
export function appStore(): StoreAdapter | null {
  const m = Platform.OS === 'ios' ? anyIap() : null;
  return m ? appleAdapter(m) : null;
}

const toSub = (p: ExpoIap.Purchase): SubPurchase => ({ ...toPurchase(p), acknowledged: (p as { isAcknowledgedAndroid?: boolean | null }).isAcknowledgedAndroid === true });

/** The Abonelik plans as Play subscriptions (lib/live/vip-core SubsStore): each plan's base plan, bought by its offer token. */
function subsAdapter(m: typeof ExpoIap): SubsStore {
  const offers = new Map<string, string>();
  async function load(ids: string[]) {
    const list = ((await m.fetchProducts({ skus: ids, type: 'subs' })) ?? []) as ExpoIap.ProductSubscription[];
    return list.flatMap((p) => {
      const token = baseOfferToken(p.platform === 'android' ? p.subscriptionOffers : []);
      if (!token) return [];
      offers.set(p.id, token);
      const offer = p.platform === 'android' ? p.subscriptionOffers.find((o) => o.offerTokenAndroid === token) : undefined;
      return [{ id: p.id, price: offer?.displayPrice || p.displayPrice }];
    });
  }
  return {
    connect: () => connect(m),
    products: load,
    async buy(productId, accountId) {
      if (!offers.has(productId)) await load([productId]);
      const offerToken = offers.get(productId);
      if (!offerToken) throw Object.assign(new Error('Plan Google Play’de yok'), { code: 'sku-not-found', productId });
      await m.requestPurchase({ request: { google: { skus: [productId], subscriptionOffers: [{ sku: productId, offerToken }], obfuscatedAccountId: accountId } }, type: 'subs' });
    },
    owned: async () => (await m.getAvailablePurchases()).map(toSub),
    async finish(p) {
      if (p.raw) await m.finishTransaction({ purchase: p.raw as ExpoIap.Purchase, isConsumable: false });
    },
    listen(onPurchase, onError) {
      const a = m.purchaseUpdatedListener((p) => onPurchase(toSub(p)));
      const b = m.purchaseErrorListener((e) => onError({ code: String(e.code ?? 'purchase-error'), productId: e.productId, message: e.message }));
      return () => {
        a.remove();
        b.remove();
      };
    },
  };
}

/** Google Play's subscriptions on this phone, or null (as playStore). */
export function playSubs(): SubsStore | null {
  const m = iap();
  return m ? subsAdapter(m) : null;
}

/** The App Store's subscriptions on this iPhone, or null (as appStore). */
export function appSubs(): SubsStore | null {
  const m = Platform.OS === 'ios' ? anyIap() : null;
  return m ? appleSubsAdapter(m) : null;
}

// --- Google Play's billing choice (lib/live/billing-choice) ------------------------------------------------------

/**
 * Play's billing choice on this phone, the program switched on first: null without Play (or this build's billing
 * library), linkOut false while Play doesn't allow the link (the app isn't enrolled in Play Console, the person isn't
 * in Türkiye, the console's choice screen isn't the developer-rendered one).
 */
export async function playChoice(): Promise<PlayChoice | null> {
  const m = iap();
  if (!m) return null;
  wantChoice = true;
  let ok = await connect(m).catch(() => false);
  // A connection under way when the switch came on was made without the program: once more.
  if (ok && !withChoice) ok = await connect(m).catch(() => false);
  if (!ok || !withChoice) return null;
  const a = await m.isBillingProgramAvailableAndroid('billing-choice').catch(() => null);
  const linkOut = !!a?.isAvailable && a.isExternalLinkAvailable === true && a.choiceScreenType === 'developer-rendered';
  if (!linkOut) return { linkOut, image: null };
  const info = await m.getBillingChoiceInfoAndroid({ billingProgram: 'billing-choice', playBillingChoiceImageLayout: 'rectangular-three-by-one' }).catch(() => null);
  return { linkOut, image: info?.playBillingChoiceImageUrl || null };
}

/**
 * Before the link out: Play's token for this one (reported with every order it leads to, server
 * web-store-google.mjs) and Google's information screen, which Play shows the first time only. Null when the person
 * closed that screen or Play refused.
 */
export async function playLinkToken(): Promise<string | null> {
  const m = iap();
  if (!m || !withChoice) return null;
  const d = await m.createBillingProgramReportingDetailsAndroid({ program: 'billing-choice', developerBillingType: 'external-link' });
  const token = d?.externalTransactionToken;
  if (!token) return null;
  const r = await m.showBillingProgramInformationDialogAndroid({ billingProgram: 'billing-choice', externalTransactionToken: token });
  return r?.responseCode === 0 ? token : null;
}

/** Opens the server's one-time link in the browser through Play (as the program requires): true when opened. */
export async function playLinkOut(token: string, url: string): Promise<boolean> {
  const m = iap();
  if (!m) return false;
  return !!(await m.launchExternalLinkAndroid({
    billingProgram: 'billing-choice',
    externalTransactionToken: token,
    launchMode: 'launch-in-external-browser-or-app',
    linkType: 'link-to-digital-content-offer',
    linkUri: url,
  }));
}
