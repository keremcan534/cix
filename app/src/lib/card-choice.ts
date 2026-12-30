// Whether Jeton Yükle has its "Kredi kartı" tab (lib/live/billing-choice): the server's switch with the packs it sells
// by card, an Android phone, and Google Play allowing a card payment in the app for this person. Pure: the tests load it.
import type { CardShop } from '@/lib/card-pay';

/** What Google Play says of the card option on this phone (lib/live/play-store playChoice). */
export type PlayChoice = { inApp: boolean; image: string | null };
/** What Jeton Yükle shows: the card tab with its packs or not, and Play's own picture for the Play tab. */
export type CardStore = { on: true; shop: CardShop; playImage: string | null } | { on: false; shop: null; playImage: null };

export const CARD_OFF: CardStore = { on: false, shop: null, playImage: null };

export function cardStoreOf(shop: CardShop | null, android: boolean, play: PlayChoice | null): CardStore {
  return shop && android && play?.inApp ? { on: true, shop, playImage: play.image } : CARD_OFF;
}
