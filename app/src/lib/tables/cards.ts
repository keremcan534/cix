// The 52 cards of Pişti and Batak (server/api/tables/pisti.mjs, batak.mjs): suit × 13 + rank.

export const SUITS = ['Kupa', 'Karo', 'Sinek', 'Maça'] as const;
const RANKS = ['As', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Vale', 'Kız', 'Papaz'] as const;
const SHORT = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export const suitOf = (c: number) => Math.floor(c / 13);
export const rankOf = (c: number) => c % 13;
export const isRedSuit = (suit: number) => suit < 2;
/** 'A', '10', 'K' as printed in the corner. */
export const rankText = (c: number) => SHORT[rankOf(c)];
/** "Kupa Papaz" for a screen reader. */
export const cardName = (c: number) => `${SUITS[suitOf(c)]} ${RANKS[rankOf(c)]}`;
/** As 14 … 2, as Batak counts them. */
export const high = (c: number) => (rankOf(c) === 0 ? 14 : rankOf(c) + 1);

// Black and red in turns, so two suits next to each other never look alike.
const SHOW = [3, 0, 2, 1];
/** A hand by suit (the trump first) and from high to low. */
export function sortHand(hand: readonly number[], trump = -1): number[] {
  const place = (c: number) => (suitOf(c) === trump ? -1 : SHOW.indexOf(suitOf(c)));
  return [...hand].sort((a, b) => place(a) - place(b) || high(b) - high(a));
}
/** A small steady turn for a card lying in a pile (degrees), the same on every draw. */
export const tiltOf = (c: number) => ((c * 37) % 21) - 10;
