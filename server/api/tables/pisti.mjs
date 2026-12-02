// Pişti as pure functions (tables/rules.mjs), for two, or four as partners (seats 0 and 2 against 1 and 3). Cards are
// numbers: suit × 13 + rank, suits kupa, karo, sinek, maça; ranks 0 = As, 1–9 = 2–10, 10 = Vale, 11 = Kız, 12 = Papaz.
//
// - Four cards lie in the middle, three face down; four are dealt to each, again and again until the deck is empty.
// - Playing the top card's rank, or a Vale, takes the pile. Taking a single card with its own rank is a pişti: 10
//   points, 20 with two Vale. The last one to take gets what is left in the middle.
// - Each As and Vale 1, sinek 2'lisi 2, karo 10'lusu 3, most cards 3 (none on a tie).
// - Match: to 51 or 101 points, or a single hand (to: 0).
import { shuffle } from './okey.mjs';

export const meta = { name: 'Pişti', sizes: [2, 4], turnMs: 20_000 };
const TO = [0, 51, 101];
export const options = (o) => {
  const seats = o.seats ?? 2;
  const to = o.to ?? 51;
  return meta.sizes.includes(seats) && TO.includes(to) ? { seats, to } : null;
};

export const suitOf = (c) => Math.floor(c / 13);
export const rankOf = (c) => c % 13;
const JACK = 10;
export const cardPoints = (c) => (rankOf(c) === 0 || rankOf(c) === JACK ? 1 : c === 2 * 13 + 1 ? 2 : c === 13 + 9 ? 3 : 0);
const sideOf = (seat) => seat % 2;

export function deal(t, rnd) {
  const n = t.opts.seats;
  let deck = shuffle(Array.from({ length: 52 }, (_, i) => i), rnd);
  // The open card is never a Vale: the first other card takes its place.
  const open = deck.findIndex((c, i) => i >= 3 && rankOf(c) !== JACK);
  [deck[3], deck[open]] = [deck[open], deck[3]];
  const pile = deck.splice(0, 4);
  const hands = Array.from({ length: n }, () => deck.splice(0, 4));
  return { turn: (t.hand - 1) % n, g: { deck, hands, pile, hidden: 3, taken: [[], []], pisti: [0, 0], taker: -1, last: null, round: 1, result: null } };
}

export function move(t, seat, m) {
  const g = t.g;
  const n = t.opts.seats;
  const card = m.card;
  if (!g.hands[seat].includes(card)) return 'Bu kart elinde değil';
  const hands = g.hands.map((h, i) => (i === seat ? h.filter((x) => x !== card) : h));
  const top = g.pile.at(-1);
  const side = sideOf(seat);
  const takes = top !== undefined && (rankOf(card) === rankOf(top) || rankOf(card) === JACK);
  // Only a lone card its own rank takes; the first pile has four.
  const points = takes && g.pile.length === 1 && rankOf(card) === rankOf(top) ? (rankOf(card) === JACK ? 20 : 10) : 0;
  let next = {
    ...g,
    hands,
    pile: takes ? [] : [...g.pile, card],
    hidden: takes ? 0 : g.hidden,
    taken: takes ? g.taken.map((x, i) => (i === side ? [...x, ...g.pile, card] : x)) : g.taken,
    pisti: g.pisti.map((x, i) => (i === side ? x + points : x)),
    taker: takes ? side : g.taker,
    last: { seat, card, took: takes ? g.pile.length + 1 : 0, pisti: points },
  };
  const out = { turn: (seat + 1) % n, pause: takes ? (points ? 1_800 : 900) : 0 };
  if (hands.every((h) => !h.length)) {
    if (!next.deck.length) return { ...out, ...finish(t, next) };
    const deck = [...next.deck];
    next = { ...next, hands: hands.map(() => deck.splice(0, 4)), deck, round: g.round + 1 };
  }
  return { ...out, g: next };
}

function finish(t, g) {
  const taken = g.taken.map((x, i) => (i === g.taker ? [...x, ...g.pile] : x));
  const cards = taken.map((x) => x.reduce((s, c) => s + cardPoints(c), 0));
  const most = taken[0].length === taken[1].length ? [0, 0] : taken.map((x, i) => (x.length > taken[1 - i].length ? 3 : 0));
  const total = [0, 1].map((i) => cards[i] + most[i] + g.pisti[i]);
  const scores = t.scores.map((s, i) => s + total[sideOf(i)]);
  const best = Math.max(scores[0], scores[1]);
  // A tie at the target plays one more hand.
  const done = t.opts.to === 0 || (best >= t.opts.to && scores[0] !== scores[1]);
  const by = done ? scores : total;
  const winners = by[0] === by[1] ? [] : t.scores.flatMap((_, i) => (sideOf(i) === (by[0] > by[1] ? 0 : 1) ? [i] : []));
  return { status: 'over', scores, done, winners, g: { ...g, taken, pile: [], hidden: 0, result: { cards, most, pisti: g.pisti, count: taken.map((x) => x.length), total } } };
}

/** Takes what it can when it is worth it; else lays the rank it has seen most, keeping Vale and points. */
export function bot(t, seat, rnd) {
  const g = t.g;
  const hand = g.hands[seat];
  const top = g.pile.at(-1);
  const same = top === undefined ? undefined : hand.find((c) => rankOf(c) === rankOf(top));
  if (same !== undefined) return { card: same };
  const open = g.pile.slice(g.hidden);
  const jack = hand.find((c) => rankOf(c) === JACK);
  if (jack !== undefined && g.pile.length && (g.pile.length >= 4 || open.some((c) => cardPoints(c) > 0))) return { card: jack };
  const seen = [...open, ...hand].map(rankOf);
  const cost = (c) => (rankOf(c) === JACK ? 50 : 0) + cardPoints(c) * 5 - seen.filter((r) => r === rankOf(c)).length * 2;
  const low = Math.min(...hand.map(cost));
  const pick = hand.filter((c) => cost(c) === low);
  return { card: pick[rnd(pick.length)] };
}

export function view(t, seat) {
  const g = t.g;
  return {
    pub: {
      // The pile's open part (its last four), how many cards it has and how many of them are face down.
      pile: g.pile.slice(Math.max(g.hidden, g.pile.length - 4)),
      pileCount: g.pile.length,
      hidden: g.hidden,
      deck: g.deck.length,
      counts: g.hands.map((h) => h.length),
      taken: g.taken.map((x) => x.length),
      pisti: g.pisti,
      last: g.last,
      round: g.round,
      result: g.result,
    },
    mine: seat < 0 ? null : { hand: g.hands[seat] },
  };
}
