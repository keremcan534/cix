// Ludo on this phone (server/api/tables/ludo.mjs has the rules and throws every die): the numbers the board is drawn by,
// where each piece stands on the 15 × 15 board, and what a move looked like, for the screen to play it. Pure: tests/tables.test.ts
// checks the numbers against the server's.
//
// Colour 0's base is in the top-left corner and the colours go clockwise from it, as play does. The screen turns the board in
// quarter turns so that my own colour is bottom-left.
import type { LudoEvent, LudoPub, LudoTable } from '@/lib/tables/view';

export const LOOP = 52;
export const LAST = 50;
export const HOME = 56;
export const BASE = -1;
/** Loop squares where nothing is captured. */
export const SAFE: readonly number[] = [0, 8, 13, 21, 26, 34, 39, 47];
/** The rocket squares of a table opened with four, or by app 1.2.9 with eight. */
export const ROCKETS: Readonly<Record<LudoTable['rockets'], readonly number[]>> = { 4: [10, 23, 36, 49], 8: [4, 10, 17, 23, 30, 36, 43, 49] };
/** How long each part of a move is shown (ms); the server waits as long before the next one. */
export const SHOW = { roll: 940, out: 360, hop: 165, rocket: 2_000, capture: 500 } as const;
export const seatColors = (n: number) => (n === 2 ? [0, 2] : Array.from({ length: n }, (_, i) => i));

export const GRID = 15;
/** A point in squares: (0, 0) is the board's top-left corner; a square's centre is its column and row + 0.5. */
export type Point = { x: number; y: number };
const quarter = (n: number) => ((n % 4) + 4) % 4;
/** `p` after `turns` quarter turns clockwise about the board's centre. */
export function turned(p: Point, turns: number): Point {
  let q = p;
  for (let i = quarter(turns); i > 0; i--) q = { x: GRID - q.y, y: q.x };
  return q;
}
/** The corner a colour's base is in after `turns`: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left. */
export const cornerOf = (color: number, turns: number) => quarter(color + turns);
/** The quarter turns that put `color`'s base bottom-left. */
export const turnsFor = (color: number) => quarter(3 - color);

// The thirteen loop squares from colour 0's start square to the one before colour 1's, as [column, row]; the other three
// quarters are this one turned.
const QUARTER: readonly [number, number][] = [[1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0], [7, 0], [8, 0]];
const LOOP_POINTS: readonly Point[] = Array.from({ length: LOOP }, (_, i) => turned({ x: QUARTER[i % 13][0] + 0.5, y: QUARTER[i % 13][1] + 0.5 }, Math.floor(i / 13)));
/** The centre of loop square `square` on a board turned `turns`. */
export const loopPoint = (square: number, turns: number) => turned(LOOP_POINTS[square], turns);

/** The top-left corner of the base in `corner`; a base is six squares wide. */
export const yardAt = (corner: number): Point => ({ x: corner === 1 || corner === 2 ? 9 : 0, y: corner >= 2 ? 9 : 0 });
/** The row of waiting pieces inside a base: under the player's face in the upper bases, over it in the lower ones. */
const rowIn = (corner: number) => (corner >= 2 ? 1.2 : 4.8);

/** Where piece `index` (of `count`) of `color` stands at `step`: waiting in its base, on its square, or in its colour's triangle at home. */
export function piecePoint(color: number, step: number, index: number, count: number, turns: number): Point {
  if (step <= BASE) {
    const corner = cornerOf(color, turns);
    const at = yardAt(corner);
    return { x: at.x + 3 + (index - (count - 1) / 2) * 1.28, y: at.y + rowIn(corner) };
  }
  if (step >= HOME) return turned({ x: 6.45, y: 7.5 + (index - (count - 1) / 2) * 0.56 }, color + turns);
  if (step > LAST) return turned({ x: step - LAST + 0.5, y: 7.5 }, color + turns);
  return loopPoint((color * 13 + step) % LOOP, turns);
}
/** The steps a piece stands on one after the other from `from` to `to`; out of base it is one leap onto the start square. */
export const hopSteps = (from: number, to: number) => (from <= BASE ? [to] : Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i + 1));

/** Pieces sharing a square: each one's offset from its centre (in squares) and the size they are drawn at. */
export function stackSpots(n: number): { spots: Point[]; scale: number } {
  if (n <= 1) return { spots: [{ x: 0, y: 0 }], scale: 1 };
  if (n === 2) return { spots: [{ x: -0.2, y: 0 }, { x: 0.2, y: 0 }], scale: 0.8 };
  if (n === 3) return { spots: [{ x: -0.2, y: -0.17 }, { x: 0.2, y: -0.17 }, { x: 0, y: 0.19 }], scale: 0.72 };
  if (n === 4) return { spots: [{ x: -0.2, y: -0.2 }, { x: 0.2, y: -0.2 }, { x: -0.2, y: 0.2 }, { x: 0.2, y: 0.2 }], scale: 0.68 };
  return { spots: Array.from({ length: n }, (_, i) => ({ x: 0.25 * Math.cos((2 * Math.PI * i) / n), y: 0.25 * Math.sin((2 * Math.PI * i) / n) })), scale: 0.56 };
}

export type Piece = { seat: number; index: number; color: number; step: number };
/** The pieces of `p` (`before`: as they stood before its last event). Before the first throw everyone is in base. */
export function piecesOf(p: LudoPub | null, seats: number, count: number, before = false): Piece[] {
  const colors = p?.colors ?? seatColors(seats);
  const e = before ? p?.last : null;
  return colors.flatMap((color, seat) =>
    Array.from({ length: count }, (_, index) => {
      let step = p?.pieces[seat][index] ?? BASE;
      if (e?.seat === seat && e.piece === index && e.from !== null) step = e.from;
      const taken = e?.captured.find((c) => c.seat === seat && c.piece === index);
      if (taken) step = taken.from;
      return { seat, index, color, step };
    }),
  );
}

export type Rest = Point & { scale: number };
const BASE_SCALE = 1.16;
const HOME_SCALE = 0.62;
export const sizeAt = (step: number) => (step <= BASE ? BASE_SCALE : step >= HOME ? HOME_SCALE : 1);
export const pieceKey = (p: { seat: number; index: number }) => `${p.seat}:${p.index}`;
/** Where every piece rests: alone in the middle of its square, or sharing it side by side. */
export function restSpots(pieces: readonly Piece[], count: number, turns: number): Map<string, Rest> {
  const out = new Map<string, Rest>();
  const shared = new Map<string, Piece[]>();
  for (const p of pieces) {
    const at = piecePoint(p.color, p.step, p.index, count, turns);
    if (p.step <= BASE || p.step >= HOME) out.set(pieceKey(p), { ...at, scale: sizeAt(p.step) });
    else shared.set(`${at.x},${at.y}`, [...(shared.get(`${at.x},${at.y}`) ?? []), p]);
  }
  for (const group of shared.values()) {
    const { spots, scale } = stackSpots(group.length);
    group.forEach((p, i) => {
      const at = piecePoint(p.color, p.step, p.index, count, turns);
      out.set(pieceKey(p), { x: at.x + spots[i].x, y: at.y + spots[i].y, scale });
    });
  }
  return out;
}

/** One thing's way through a move: at each moment of `ms` a number, for the screen to run through on one clock. */
export type Track = { ms: number[]; v: number[] };
const track = (from: number, until: number, step: number, f: (ms: number) => number): Track => {
  const n = Math.max(1, Math.ceil((until - from) / step));
  const ms = Array.from({ length: n + 1 }, (_, i) => from + ((until - from) * i) / n);
  return { ms, v: ms.map(f) };
};
const between = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
/** Overshoots its place a little and settles into it. */
const spring = (u: number) => (u >= 1 ? 1 : 1 - Math.exp(-5.2 * u) * Math.cos(8.6 * u));

/** The piece hopping square by square from `points[0]`, `each` ms a hop: its place, how high it is (0–1) and its size. */
export function hops(points: readonly Point[], sizes: readonly number[], each: number): { x: Track; y: Track; lift: Track; scale: Track } {
  const end = each * (points.length - 1);
  const along = (of: (i: number) => number) =>
    track(0, end, each / 6, (ms) => {
      const i = Math.min(points.length - 2, Math.floor(ms / each + 1e-6));
      const u = ms / each - i;
      return of(i) + (of(i + 1) - of(i)) * u;
    });
  return {
    x: along((i) => points[i].x),
    y: along((i) => points[i].y),
    scale: along((i) => sizes[i]),
    lift: track(0, end, each / 6, (ms) => {
      const u = ms / each - Math.min(points.length - 2, Math.floor(ms / each + 1e-6));
      return 4 * u * (1 - u);
    }),
  };
}

/** The parts of a rocket's flight (ms from its start): the piece becomes a rocket, lifts off, comes down, is a piece again. */
export const FLIGHT = { turn: 200, lift: 660, hit: 1_620, end: SHOW.rocket } as const;
/**
 * The rocket's flight from `a` to `b`: straight up from its square, over the board, and down onto the other one, its nose
 * always the way it flies (degrees, 0 = up). `puffs`: where and when it leaves its smoke.
 */
export function rocketFlight(a: Point, b: Point) {
  const far = Math.hypot(b.x - a.x, b.y - a.y);
  const high = Math.min(5, 2.6 + far * 0.45);
  // Two squares over one another: it swings out towards the board's middle, so its way up isn't its way down.
  const wide = Math.max(0, 1.7 - Math.abs(b.x - a.x)) * ((a.x + b.x) / 2 > GRID / 2 ? -1 : 1);
  const p = [a, { x: a.x + wide * 0.5, y: a.y - high }, { x: b.x + wide * 1.9, y: b.y - high * 0.9 }, b];
  /** Slow off the ground, and still fast when it hits. */
  const pace = (ms: number) => {
    const u = between(ms, FLIGHT.lift, FLIGHT.hit);
    return u * u * (1.8 - 0.8 * u);
  };
  const on = (s: number, k: 'x' | 'y') => (1 - s) ** 3 * p[0][k] + 3 * (1 - s) ** 2 * s * p[1][k] + 3 * (1 - s) * s * s * p[2][k] + s ** 3 * p[3][k];
  const way = (s: number, k: 'x' | 'y') => 3 * (1 - s) ** 2 * (p[1][k] - p[0][k]) + 6 * (1 - s) * s * (p[2][k] - p[1][k]) + 3 * s * s * (p[3][k] - p[2][k]);
  /** It trembles on the square before it goes, more and more. */
  const shake = (ms: number) => (ms < FLIGHT.lift ? 0.07 * between(ms, FLIGHT.turn + 120, FLIGHT.lift) * Math.sin(ms / 13) : 0);
  const step = 24;
  const x = track(0, FLIGHT.hit, step, (ms) => on(pace(ms), 'x') + shake(ms));
  const y = track(0, FLIGHT.hit, step, (ms) => on(pace(ms), 'y'));
  let last = 0;
  const nose = track(0, FLIGHT.hit, step, (ms) => {
    const s = pace(ms);
    // Its first moment up is straight up, whatever the curve's own start.
    let deg = (Math.atan2(way(s, 'x'), -way(s, 'y')) * 180) / Math.PI;
    while (deg - last > 180) deg -= 360;
    while (deg - last < -180) deg += 360;
    if (ms <= FLIGHT.lift) return 0;
    last = deg;
    return deg * between(ms, FLIGHT.lift, FLIGHT.lift + 160);
  });
  const size = track(0, FLIGHT.hit, step, (ms) => (0.35 + 0.65 * spring(between(ms, FLIGHT.turn, FLIGHT.turn + 380))) * (1 + 0.4 * Math.sin(Math.PI * pace(ms))));
  const PUFFS = 13;
  const puffs = Array.from({ length: PUFFS }, (_, i) => {
    const ms = FLIGHT.lift + 30 + ((FLIGHT.hit - FLIGHT.lift - 90) * i) / PUFFS;
    const s = pace(ms);
    const l = Math.hypot(way(s, 'x'), way(s, 'y')) || 1;
    // Behind the tail, a little to one side and the other.
    const off = (i % 2 ? 1 : -1) * 0.12;
    return { ms, x: on(s, 'x') - (way(s, 'x') / l) * 0.95 + (way(s, 'y') / l) * off, y: on(s, 'y') - (way(s, 'y') / l) * 0.95 - (way(s, 'x') / l) * off };
  });
  // What it throws on the board below: straight from the one square to the other.
  const ground = { x: track(0, FLIGHT.hit, 60, (ms) => a.x + (b.x - a.x) * pace(ms)), y: track(0, FLIGHT.hit, 60, (ms) => a.y + (b.y - a.y) * pace(ms)) };
  return { x, y, nose, size, ground, puffs };
}
/** The piece dropping out of its rocket onto the square: its size over the last part of the flight. */
export const dropSize = () => track(FLIGHT.hit, FLIGHT.end, 20, (ms) => 0.5 + 0.5 * spring(between(ms, FLIGHT.hit, FLIGHT.end)));

/** A thrown die coming down (0–1 of its fall): how high it is, 1 where it was held; it bounces twice. */
export function dieHeight(u: number): number {
  const arc = (a: number, b: number, h: number) => 4 * h * ((u - a) / (b - a)) * (1 - (u - a) / (b - a));
  if (u < 0.36) return 1 - (u / 0.36) ** 2;
  if (u < 0.66) return arc(0.36, 0.66, 0.34);
  if (u < 0.84) return arc(0.66, 0.84, 0.1);
  return 0;
}

/** How long an event takes to show, as the server reckons it (ms). */
export function showMs(e: LudoEvent | null): number {
  if (!e) return 0;
  const moved = e.piece === null || e.from === null ? 0 : e.from === BASE ? SHOW.out : e.die * SHOW.hop;
  return (e.rolled ? SHOW.roll : 0) + moved + (e.via === null ? 0 : SHOW.rocket) + (e.captured.length ? SHOW.capture : 0);
}

/** Seat `seat`'s name as the lines say it. */
const nameOf = (t: LudoTable, seat: number) => {
  const s = t.seats[seat];
  return (s?.bot ? s.name : s?.name.trim().split(/\s+/)[0]) || 'Oyuncu';
};
/** One short line about what just happened; what I did is said to me. Empty for a plain move: the die and the piece show it. */
export function ludoLine(t: LudoTable): string {
  const e = t.pub?.last;
  if (!e) return '6 atan pulunu yola çıkarır.';
  if (e.note === null && e.piece === null) return '';
  const mine = e.seat === t.mySeat;
  const who = nameOf(t, e.seat);
  if (e.note === 'sixes') return mine ? 'Üst üste üçüncü 6: sıra geçti.' : `${who} üçüncü kez 6 attı, sıra geçti.`;
  if (e.note === 'none') return mine ? 'Oynayacak pulun yok, sıra geçti.' : `${who} oynayamadı, sıra geçti.`;
  if (e.captured.length) return mine ? 'Rakibin pulunu kırdın! Tekrar at.' : e.captured.some((c) => c.seat === t.mySeat) ? `${who} pulunu kırdı!` : `${who} pul kırdı!`;
  if (e.via !== null && e.to !== null) {
    const far = Math.abs(e.to - e.via);
    if (mine) return e.to > e.via ? `Roket seni ${far} kare ileri uçurdu!` : `Tuzak! Roket seni ${far} kare geri attı.`;
    return e.to > e.via ? `Roket: ${who} ${far} kare ileri uçtu.` : `Tuzak! ${who} ${far} kare geri gitti.`;
  }
  if (e.to === HOME) return mine ? 'Bir pulun evde! Tekrar at.' : `${who} bir pulunu eve soktu.`;
  if (e.from === BASE) return mine ? 'Pulun yola çıktı! Tekrar at.' : `${who} pulunu yola çıkardı.`;
  return '';
}
