// Batak (ihaleli) as pure functions (tables/rules.mjs), four players each for themselves. Cards as in pisti.mjs.
//
// - 13 cards each. From the dealer's next seat each bids once: 5–13, above the last bid, or passes. Nobody: the dealer
//   plays 5. The winner names the trump (koz) and leads.
// - Follow the suit led, beating it when you can (not once it was trumped); none of it: a trump, over the trumps on
//   the table when you can; neither: anything. A trump is not led before one was played, unless nothing else is left.
// - The bidder gets the tricks taken, or loses the bid when they took fewer; the others get theirs, and one who took
//   none loses the bid.
import { shuffle } from './okey.mjs';
import { rankOf, suitOf } from './pisti.mjs';

export const meta = { name: 'Batak', sizes: [4], turnMs: 20_000 };
const SEATS = 4;
export const MIN_BID = 5;
const HANDS = [3, 5, 11];
export const options = (o) => {
  const hands = o.hands ?? 5;
  return HANDS.includes(hands) ? { seats: SEATS, hands } : null;
};
/** As 14, Papaz 13, Kız 12, Vale 11, 10 … 2. */
export const high = (c) => (rankOf(c) === 0 ? 14 : rankOf(c) + 1);
const nextSeat = (s) => (s + 1) % SEATS;

export function deal(t, rnd) {
  const deck = shuffle(Array.from({ length: 52 }, (_, i) => i), rnd);
  const dealer = (t.hand + SEATS - 2) % SEATS;
  const hands = Array.from({ length: SEATS }, (_, s) => deck.slice(s * 13, s * 13 + 13));
  return { turn: nextSeat(dealer), g: { hands, dealer, phase: 'bid', bids: [null, null, null, null], bidder: -1, bid: 0, trump: -1, trick: [], tricks: [0, 0, 0, 0], broken: false, last: null, result: null } };
}

/** The card winning a trick so far: the highest trump, else the highest of the suit led. */
export function winning(trick, trump) {
  let best = trick[0];
  for (const x of trick.slice(1)) {
    const beats = suitOf(x.card) === suitOf(best.card) ? high(x.card) > high(best.card) : suitOf(x.card) === trump;
    if (beats) best = x;
  }
  return best;
}

/** The cards a seat may play now. */
export function legal(g, seat) {
  const hand = g.hands[seat];
  if (!g.trick.length) {
    const plain = hand.filter((c) => suitOf(c) !== g.trump);
    return g.broken || !plain.length ? hand : plain;
  }
  const led = suitOf(g.trick[0].card);
  const best = winning(g.trick, g.trump);
  const over = (cards) => {
    const more = cards.filter((c) => high(c) > high(best.card));
    return more.length ? more : cards;
  };
  const same = hand.filter((c) => suitOf(c) === led);
  if (same.length) return suitOf(best.card) === led ? over(same) : same;
  const trumps = hand.filter((c) => suitOf(c) === g.trump);
  if (trumps.length) return suitOf(best.card) === g.trump ? over(trumps) : trumps;
  return hand;
}

export function move(t, seat, m) {
  const g = t.g;
  if (g.phase === 'bid') {
    const n = m.bid;
    if (!Number.isInteger(n) || n < 0 || n > 13 || (n > 0 && (n < MIN_BID || n <= g.bid))) return g.bid ? `Ya pas geç ya da ${g.bid} üstü söyle` : `Ya pas geç ya da ${MIN_BID}–13 arası söyle`;
    const bids = g.bids.map((x, i) => (i === seat ? n : x));
    let { bid, bidder } = n > g.bid ? { bid: n, bidder: seat } : g;
    const all = bids.every((x) => x !== null);
    if (bid < 13 && !all) return { g: { ...g, bids, bid, bidder }, turn: nextSeat(seat) };
    if (bidder < 0) [bid, bidder] = [MIN_BID, g.dealer];
    return { g: { ...g, bids, bid, bidder, phase: 'trump' }, turn: bidder };
  }
  if (g.phase === 'trump') {
    if (![0, 1, 2, 3].includes(m.trump)) return 'Önce koz seç';
    return { g: { ...g, trump: m.trump, phase: 'play' }, turn: seat };
  }
  const card = m.card;
  if (!g.hands[seat].includes(card)) return 'Bu kart elinde değil';
  if (!legal(g, seat).includes(card)) return whyNot(g, seat);
  const hands = g.hands.map((h, i) => (i === seat ? h.filter((c) => c !== card) : h));
  const trick = [...g.trick, { seat, card }];
  const broken = g.broken || suitOf(card) === g.trump;
  if (trick.length < SEATS) return { g: { ...g, hands, trick, broken }, turn: nextSeat(seat) };
  const winner = winning(trick, g.trump).seat;
  const tricks = g.tricks.map((x, i) => (i === winner ? x + 1 : x));
  const next = { ...g, hands, trick: [], broken, tricks, last: { no: (g.last?.no ?? 0) + 1, trick, winner } };
  return hands.some((h) => h.length) ? { g: next, turn: winner, pause: 1_400 } : { ...finish(t, next), pause: 1_400 };
}

function whyNot(g, seat) {
  if (!g.trick.length) return 'Koz daha çıkmadı; önce başka renk oyna';
  const led = suitOf(g.trick[0].card);
  const has = (s) => g.hands[seat].some((c) => suitOf(c) === s);
  if (has(led)) return 'Yerdeki renkten, varsa daha büyüğünü oynamalısın';
  return has(g.trump) ? 'Bu renkten yok: koz, varsa daha büyüğünü oynamalısın' : 'Bu kart oynanamaz';
}

function finish(t, g) {
  const points = g.tricks.map((n, i) => (i === g.bidder ? (n >= g.bid ? n : -g.bid) : n ? n : -g.bid));
  const scores = t.scores.map((s, i) => s + points[i]);
  const done = t.hand >= t.opts.hands;
  const best = Math.max(...scores);
  return { status: 'over', scores, done, turn: g.bidder, winners: done ? scores.flatMap((s, i) => (s === best ? [i] : [])) : [], g: { ...g, result: { points, made: g.tricks[g.bidder] >= g.bid } } };
}

// --- The bot ------------------------------------------------------------------------------------------------------
const bySuit = (hand) => [0, 1, 2, 3].map((s) => hand.filter((c) => suitOf(c) === s));
/** Tricks a hand should take with its best suit as trump, and that suit. */
export function estimate(hand) {
  const suits = bySuit(hand);
  const strength = (cs) => cs.length * 2 + cs.reduce((s, c) => s + Math.max(0, high(c) - 10), 0);
  const trump = suits.reduce((b, cs, s) => (strength(cs) > strength(suits[b]) ? s : b), 0);
  let n = 0;
  suits.forEach((cs, s) => {
    const has = (v) => cs.some((c) => high(c) === v);
    if (has(14)) n += 1;
    if (has(13)) n += cs.length >= 2 ? 0.75 : 0.3;
    if (has(12)) n += cs.length >= 3 ? 0.4 : 0.1;
    if (s === trump) n += Math.max(0, cs.length - 3) * 0.9;
    else if (cs.length <= 1 && suits[trump].length >= 4) n += 0.5;
  });
  return { n, trump };
}

export function bot(t, seat) {
  const g = t.g;
  const hand = g.hands[seat];
  if (g.phase === 'bid') {
    const n = Math.floor(estimate(hand).n);
    return { bid: n >= MIN_BID && n > g.bid ? Math.max(MIN_BID, Math.min(n, g.bid + 1)) : 0 };
  }
  if (g.phase === 'trump') return { trump: estimate(hand).trump };
  const cards = legal(g, seat);
  const cost = (c) => high(c) + (suitOf(c) === g.trump ? 20 : 0);
  const low = (cs) => cs.reduce((b, c) => (cost(c) < cost(b) ? c : b));
  if (!g.trick.length) return { card: cards.find((c) => high(c) === 14 && suitOf(c) !== g.trump) ?? low(cards) };
  const best = winning(g.trick, g.trump);
  const wins = cards.filter((c) => winning([...g.trick, { seat, card: c }], g.trump).seat === seat);
  if (!wins.length) return { card: low(cards) };
  // Last to play: the cheapest card that takes it. Otherwise only a strong one is worth it.
  if (g.trick.length === SEATS - 1) return { card: low(wins) };
  const top = wins.reduce((b, c) => (high(c) > high(b) ? c : b));
  return { card: high(top) >= 13 || suitOf(top) === g.trump || suitOf(best.card) !== suitOf(top) ? top : low(cards) };
}

export function view(t, seat) {
  const g = t.g;
  return {
    pub: {
      phase: t.status === 'over' ? 'over' : g.phase,
      dealer: g.dealer,
      bids: g.bids,
      bid: g.bid,
      bidder: g.bidder,
      trump: g.trump,
      trick: g.trick,
      tricks: g.tricks,
      broken: g.broken,
      last: g.last,
      counts: g.hands.map((h) => h.length),
      result: g.result,
    },
    mine: seat < 0 ? null : { hand: g.hands[seat], legal: t.status === 'playing' && t.turn === seat && g.phase === 'play' ? legal(g, seat) : [] },
  };
}
