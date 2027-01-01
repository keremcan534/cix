// What Hemen Tanış and a call's card say about money (components/match-lobby, call-stage, incoming-call). An approved
// streamer never reads "ücretsiz" there: free matches are the men's and mean nothing to her, she sees the diamonds
// (owners, 31 Dec 2026). Pure, so node --test can check it.
import type { MatchRing } from '@/lib/live/match-ring';
import { MODE_NAME, type CallMode, type CallView, type MatchRights } from '@/lib/live/one-on-one';

const fmt = (n: number) => n.toLocaleString('tr-TR');

/** What the pill on a start card says: a streamer's diamonds a minute, else my free match or its price. */
export function modePill(rights: MatchRights | null, mode: CallMode) {
  if (!rights) return '';
  if (rights.streamer) return `${fmt(rights.price[mode])} 💎/dk`;
  return rights.freeLeft > 0 ? `Ücretsiz · ${rights.seconds} sn` : `${fmt(rights.price[mode])} jeton/dk`;
}

type Priced = Pick<CallView, 'kind' | 'free' | 'maxSeconds' | 'iPay' | 'iEarn' | 'price'>;

/**
 * The call in one line while it rings: the payer saw its price before calling, so here it is only "paid"; the
 * earner sees what each minute brings, or how long a match that brings nothing lasts.
 */
export function priceLine(c: Priced) {
  if (c.free && c.iEarn) return c.maxSeconds ? `${c.maxSeconds} saniye` : '';
  if (c.free) return c.maxSeconds ? `Ücretsiz ${c.kind === 'match' ? 'eşleşme' : 'arama'} · ${c.maxSeconds} saniye` : 'Ücretsiz';
  if (c.iPay && c.price > 0) return 'Ücretli arama';
  if (c.iEarn && c.price > 0) return `Her dakika ${fmt(c.price)} elmas kazanırsın`;
  return 'Ücretsiz';
}
/** The free call's line in the call itself; none for a streamer, who sees only the time left. */
export const matchTimeLine = (c: Priced) => (c.free && !c.iEarn ? priceLine(c) : null);

/** Hemen Tanış's card: the kind, and what a minute brings her (a free one says nothing about it: owners, 27 Dec 2026) or costs him. */
export function ringLine(r: MatchRing) {
  if (r.cost) return `${MODE_NAME[r.mode]} · Dakikası ${fmt(r.cost.price)} jeton`;
  return r.earn > 0 ? `${MODE_NAME[r.mode]} · Her dakika ${fmt(r.earn)} elmas kazanırsın` : MODE_NAME[r.mode];
}

/** A man pressed "Katıl" without the coins for a minute (the server's answer). */
export const coinsShort = (price: number) => ({
  title: 'Jetonun yetmiyor',
  text: `Bu aramaya katılmak için jetonun olmalı. Dakikası ${fmt(price)} jeton. Jeton yükle, sen de görüş.`,
});
