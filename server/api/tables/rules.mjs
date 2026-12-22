// Oyun masası (tables.mjs): what every game's table shares, as pure functions over its state. No database, no network,
// no clock. Okey, Pişti, Batak, Ludo and Fiske are files of their own beside this one. Nothing here is money: the games are free,
// the points stay on the table and go with it.
//
// State: { game, opts, seats: [user id or null], status: 'waiting' | 'playing' | 'over', turn (seat), hand (which one),
// scores (per seat), misses (turns in a row the table played for that person), held ({ user id: seat } of this hand),
// done (the match is over, not only the hand), winners (seats, of the hand or the match), pause (ms the phones need to
// show the last move), g: the game's own state }. An empty seat is played by a bot while a hand goes on.
//
// A game's file exports:
//   meta          { name, sizes, turnMs, botMs? }     botMs: a bot quicker than the table's usual one
//   options(o)    the opener's choices, checked and completed, with `seats`; null when wrong
//   deal(t, rnd)  → { g, turn }                       a new hand for t.hand
//   move(t, seat, m, rnd) → the changed fields of t, or a string: why not (called for the seat on turn)
//   bot(t, seat, rnd)     → a move that is valid now, from what that seat may see
//   view(t, seat)         → { pub, mine }             mine only for a seat (seat −1: null)
//   sameClock?(t, auto)   → true when the seat on turn, still on turn after a move, goes on with the clock it had
//                           (`auto`: the table made that move for them)
import * as batak from './batak.mjs';
import * as fiske from './fiske.mjs';
import * as ludo from './ludo.mjs';
import * as okey from './okey.mjs';
import * as pisti from './pisti.mjs';

const GAMES = { okey, pisti, batak, ludo, fiske };
export const TABLE_GAMES = Object.fromEntries(Object.entries(GAMES).map(([id, g]) => [id, g.meta]));
/** A person who runs out of time this many turns in a row gets a bot in their seat. */
export const MISSES = 2;

export const tableOptions = (game, o) => GAMES[game].options(o && typeof o === 'object' && !Array.isArray(o) ? o : {});
/** False for a state another version left that this one can't play. */
export const knownTable = (t) => !!t && Object.hasOwn(GAMES, t.game ?? '') && Array.isArray(t.seats) && (t.status === 'waiting' || !!t.g);

export function openTable(game, opts, opener) {
  const n = opts.seats;
  return { game, opts, seats: [opener, ...Array(n - 1).fill(null)], status: 'waiting', turn: 0, hand: 0, scores: Array(n).fill(0), misses: Array(n).fill(0), held: {}, done: false, winners: [], pause: 0, g: null };
}

/** Sits `uid` down: on `seat` when it is free, else on the first free one. Returns the table, or why not. */
export function sit(t, uid, seat) {
  if (t.seats.includes(uid)) return t;
  // Someone who held a seat in this hand saw its cards: they may only come back to it.
  const own = t.status === 'playing' ? t.held[uid] : undefined;
  const at = own ?? (Number.isInteger(seat) && t.seats[seat] === null ? seat : t.seats.indexOf(null));
  if (at < 0 || at >= t.seats.length) return 'Masa dolu';
  if (t.seats[at] !== null) return 'Koltuğuna başkası oturdu; el bitince katılabilirsin';
  return { ...t, seats: t.seats.map((s, i) => (i === at ? uid : s)), misses: t.misses.map((m, i) => (i === at ? 0 : m)), held: t.status === 'playing' ? { ...t.held, [uid]: at } : t.held };
}

/** `uid` gets up; in a hand a bot plays on. */
export function leave(t, uid) {
  const at = t.seats.indexOf(uid);
  return at < 0 ? t : { ...t, seats: t.seats.map((s, i) => (i === at ? null : s)), misses: t.misses.map((m, i) => (i === at ? 0 : m)) };
}

/** Deals the first or the next hand; after a finished match the points start again. */
export function start(t, rnd) {
  if (t.status === 'playing') return 'El zaten sürüyor';
  const fresh = t.done || t.hand === 0;
  const next = {
    ...t,
    hand: fresh ? 1 : t.hand + 1,
    scores: fresh ? t.scores.map(() => 0) : t.scores,
    done: false,
    winners: [],
    status: 'playing',
    pause: 0,
    misses: t.misses.map(() => 0),
    held: Object.fromEntries(t.seats.flatMap((s, i) => (s ? [[s, i]] : []))),
  };
  return { ...next, ...GAMES[t.game].deal(next, rnd) };
}

/** A person's move. Returns the table, or why not. */
export function play(t, uid, m, rnd) {
  const seat = t.seats.indexOf(uid);
  if (seat < 0) return 'Bu masada oturmuyorsun';
  if (t.status !== 'playing') return 'El başlamadı';
  if (t.turn !== seat) return 'Sıra sende değil';
  const r = GAMES[t.game].move(t, seat, m && typeof m === 'object' ? m : {}, rnd);
  return typeof r === 'string' ? r : { ...t, pause: 0, ...r, misses: t.misses.map((x, i) => (i === seat ? 0 : x)) };
}

/** The table plays the seat on turn: a bot's, or a person's whose time ran out (MISSES of those: a bot sits down). */
export function autoPlay(t, rnd) {
  const seat = t.turn;
  const r = GAMES[t.game].move(t, seat, GAMES[t.game].bot(t, seat, rnd), rnd);
  if (typeof r === 'string') throw new Error(`${t.game} bot: ${r}`);
  const next = { ...t, pause: 0, ...r };
  if (t.seats[seat] === null || (next.status === 'playing' && next.turn === seat)) return next;
  const misses = next.misses.map((x, i) => (i === seat ? x + 1 : x));
  return misses[seat] >= MISSES ? leave({ ...next, misses }, t.seats[seat]) : { ...next, misses };
}

export const turnMs = (t) => GAMES[t.game].meta.turnMs;
/** How long a bot takes, where the game asks for less than `usual`. */
export const botMs = (t, usual) => Math.min(usual, GAMES[t.game].meta.botMs ?? usual);
/** Is `after` still the same turn of the same seat, on the clock it started with? */
export const sameClock = (before, after, auto) => after.status === 'playing' && after.turn === before.turn && !!GAMES[after.game].sameClock?.(after, auto);
export const people = (t) => t.seats.filter(Boolean);
/** Seat `seat`'s view of the game (−1: someone watching). */
export const viewOf = (t, seat) => (t.g ? GAMES[t.game].view(t, seat) : { pub: null, mine: null });
