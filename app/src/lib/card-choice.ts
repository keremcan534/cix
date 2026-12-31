// Whether Jeton Yükle has its "Kredi kartı" tab (lib/live/billing-choice): the server's switch with the packs it sells
// by card, an Android phone, and Google Play allowing a card payment in the app for this person; or the iPhone build the
// owners sign themselves, with no store behind it (31 Dec 2026). Pure: the tests load it.
import type { CardShop } from '@/lib/card-pay';

/** What Google Play says of the card option on this phone (lib/live/play-store playChoice). */
export type PlayChoice = { inApp: boolean; image: string | null };
/** What Jeton Yükle shows: the card tab with its packs or not, and Play's own picture for the Play tab. */
export type CardStore = { on: true; shop: CardShop; playImage: string | null } | { on: false; shop: null; playImage: null };

/** 'play': through Google Play's billing choice. 'direct': no store to ask. */
export type CardWay = 'play' | 'direct';

/**
 * How this build may take a card. On the iPhone only the build given out on our own site (.github/workflows/ios.yml sets
 * EXPO_PUBLIC_IOS_DIRECT=1): the App Store refuses an app that sells coins by card, so TestFlight and App Store builds
 * never have it, whatever the server says.
 */
export function cardWayOf(os: string, direct: string | undefined = process.env.EXPO_PUBLIC_IOS_DIRECT): CardWay | null {
  if (os === 'android') return 'play';
  return os === 'ios' && direct === '1' ? 'direct' : null;
}

/** Who asks for the order, as the server wants it; null when Google Play's token is missing. */
export type CardFrom = { platform: 'android'; extToken: string } | { platform: 'ios'; build: 'direct' };
export function cardFrom(way: CardWay, token: string | null): CardFrom | null {
  if (way === 'direct') return { platform: 'ios', build: 'direct' };
  return token ? { platform: 'android', extToken: token } : null;
}

export const CARD_OFF: CardStore = { on: false, shop: null, playImage: null };

export function cardStoreOf(shop: CardShop | null, way: CardWay | null, play: PlayChoice | null): CardStore {
  if (shop && way === 'direct') return { on: true, shop, playImage: null };
  return shop && way === 'play' && play?.inApp ? { on: true, shop, playImage: play.image } : CARD_OFF;
}
