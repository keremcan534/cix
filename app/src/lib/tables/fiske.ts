// Fiske on this phone (server/api/tables/fiske.mjs has the rules and works out every shot): the numbers the board is drawn
// by, where the striker may stand, what it would hit first, and a shot's marks as the tracks the screen plays. Pure:
// tests/fiske.test.ts checks the numbers and the drawn way against the server's.
//
// The board is SIDE units a side, (0, 0) its top-left corner, and is turned in quarter turns so that my own side is at the
// bottom: everything here is as I see it, once `seen` has turned it.
import type { FiskeEvent, FiskePub, FiskeTable } from '@/lib/tables/view';

export const SIDE = 1000;
export const PIECE = 29;
export const STRIKER = 38;
/** A pocket's middle, that far from both edges. */
export const POCKET = 54;
export const EACH = 9;
export const RED = 18;
/** The striker's number among the discs. */
export const DISK = 19;
export const LINE = 838;
export const LINE_FROM = 216;
export const LINE_TO = 784;
/** How long each part of a shot is shown (ms), beside the discs' own way; the server waits as long before the next one. */
export const SHOW = { aim: 900, drop: 320, back: 520 } as const;
/** Weakest shot (of 100). */
export const SOFT = 6;
/** How much of its speed a disc keeps on the edge, that way. */
export const EDGE = 0.72;

export type Point = { x: number; y: number };
/** The four pockets by the server's number. */
export const HOLES: readonly Point[] = [{ x: POCKET, y: POCKET }, { x: SIDE - POCKET, y: POCKET }, { x: SIDE - POCKET, y: SIDE - POCKET }, { x: POCKET, y: SIDE - POCKET }];

/** A quarter turn takes one side of the board to the next: the bottom to the right. */
export function turned(p: Point, times: number): Point {
  let q = p;
  for (let i = ((times % 4) + 4) % 4; i > 0; i--) q = { x: q.y, y: SIDE - q.x };
  return q;
}
export const sideOf = (seat: number, seats: number) => (seats === 2 ? seat * 2 : seat);
/** The quarter turns that bring my side to the bottom (a watcher sees seat 0's there). */
export const turnsFor = (mySeat: number, seats: number) => (4 - sideOf(Math.max(0, mySeat), seats)) % 4;
/** The side `seat` shoots from on my screen: 0 bottom, 1 right, 2 top, 3 left. */
export const sideSeen = (seat: number, seats: number, turns: number) => (sideOf(seat, seats) + turns) % 4;

export const teamOf = (seat: number) => seat % 2;
/** 0 the light pieces, 1 the dark ones. */
export const kindOf = (team: number, pub: Pick<FiskePub, 'light'>) => (team === pub.light ? 0 : 1);
/** How many pieces of `team` are still on the board. */
export const leftOf = (pub: Pick<FiskePub, 'light' | 'at'>, team: number) => pub.at.slice(kindOf(team, pub) * EACH, (kindOf(team, pub) + 1) * EACH).filter(Boolean).length;

/** Where a turn of side 0 finds the striker lying on no piece, as [from, to] pairs. `at`: the pieces seen from that side. */
export function freeOn(at: readonly (Point | null)[]): [number, number][] {
  let free: [number, number][] = [[LINE_FROM, LINE_TO]];
  for (const p of at) {
    if (!p) continue;
    const reach = PIECE + STRIKER;
    const dy = Math.abs(p.y - LINE);
    if (dy >= reach) continue;
    const half = Math.sqrt(reach * reach - dy * dy);
    free = free.flatMap(([a, b]) => ([[a, Math.min(b, p.x - half)], [Math.max(a, p.x + half), b]] as [number, number][]).filter(([c, d]) => d >= c));
  }
  return free;
}
/** The free place nearest `x`; `x` itself when there is none at all (the server lets it lie on a piece then). */
export function nearestFree(free: readonly [number, number][], x: number): number {
  let best = Math.max(LINE_FROM, Math.min(LINE_TO, x));
  let far = Infinity;
  for (const [a, b] of free) {
    const at = Math.max(a, Math.min(b, x));
    if (Math.abs(at - x) < far) [best, far] = [at, Math.abs(at - x)];
  }
  // To a tenth, inside the free place: what is sent is what is shown.
  return Math.round(best * 10) / 10;
}

/** The direction `a` (degrees, 0 straight ahead, clockwise) as a step of one. */
export const headOf = (a: number): Point => ({ x: Math.sin((a * Math.PI) / 180), y: -Math.cos((a * Math.PI) / 180) });

export type Sight = {
  /** How far the striker goes to its first touch. */
  far: number;
  /** Where its middle is then. */
  at: Point;
  /** The piece it hits, and the direction that one leaves in; null: the edge. */
  piece: number | null;
  go: Point | null;
  /** How squarely it hits (0–1): how much of the push that piece gets. */
  full: number;
  /** The striker's own direction after the edge. */
  back: Point | null;
};
/** What a striker at `from` heading `a` touches first. */
export function sightOf(at: readonly (Point | null)[], from: Point, a: number): Sight {
  const d = headOf(a);
  const wall = (p: number, v: number) => (v > 1e-9 ? (SIDE - STRIKER - p) / v : v < -1e-9 ? (STRIKER - p) / v : Infinity);
  const wx = Math.max(0, wall(from.x, d.x));
  const wy = Math.max(0, wall(from.y, d.y));
  let far = Math.min(wx, wy);
  let piece: number | null = null;
  const reach = PIECE + STRIKER;
  at.forEach((p, i) => {
    if (!p) return;
    const dx = p.x - from.x;
    const dy = p.y - from.y;
    const along = dx * d.x + dy * d.y;
    if (along <= 0) return;
    const off = dx * dx + dy * dy - along * along;
    if (off >= reach * reach) return;
    const touch = Math.max(0, along - Math.sqrt(reach * reach - off));
    if (touch < far) [far, piece] = [touch, i];
  });
  const end = { x: from.x + d.x * far, y: from.y + d.y * far };
  const hit = piece === null ? null : at[piece];
  if (hit) {
    const go = { x: (hit.x - end.x) / reach, y: (hit.y - end.y) / reach };
    return { far, at: end, piece, go, full: Math.max(0, go.x * d.x + go.y * d.y), back: null };
  }
  const bx = wx <= wy ? -d.x * EDGE : d.x;
  const by = wy <= wx ? -d.y * EDGE : d.y;
  const all = Math.hypot(bx, by) || 1;
  return { far, at: end, piece: null, go: null, full: 0, back: { x: bx / all, y: by / all } };
}

/** The angle (−180…180) and the power (0: not pulled far enough) of a pull from `p` back to `q`, in pixels. `full`: how far the strongest is. */
export const DEAD = 12;
export function pullOf(dx: number, dy: number, full: number): { a: number; p: number } {
  const far = Math.hypot(dx, dy);
  if (far < DEAD) return { a: 0, p: 0 };
  // Pulled back: it goes the other way.
  const a = (Math.atan2(-dx, dy) * 180) / Math.PI;
  return { a: Math.round(a * 10) / 10 || 0, p: Math.round((SOFT + (100 - SOFT) * Math.min(1, (far - DEAD) / (full - DEAD))) * 10) / 10 };
}

// --- A shot as it is played ---------------------------------------------------------------------------------------------
/** A disc's way as steps of time and place, near enough together for straight lines between them. */
export type Way = { i: number; ms: number[]; x: number[]; y: number[] };
/** How far along a straight way of `far` units in `all` s a disc is after `s`, slowing by `slow` (as the server's `along`). */
export function along(far: number, all: number, s: number, slow: number): number {
  const first = far / all + (slow * all) / 2;
  return first - slow * all < -1 ? (far * s) / all : first * s - (slow * s * s) / 2;
}
const EVERY = 34;
export function waysOf(e: FiskeEvent, turns: number): Way[] {
  return e.ways.map(([i, m]) => {
    const w: Way = { i, ms: [], x: [], y: [] };
    const put = (ms: number, x: number, y: number) => {
      const p = turned({ x, y }, turns);
      // Times only go up: two marks in one millisecond are one.
      if (w.ms.length && ms <= w.ms[w.ms.length - 1]) ms = w.ms[w.ms.length - 1] + 0.01;
      w.ms.push(ms);
      w.x.push(p.x);
      w.y.push(p.y);
    };
    put(m[0], m[1], m[2]);
    for (let k = 3; k < m.length; k += 3) {
      const [t0, x0, y0, t1, x1, y1] = m.slice(k - 3, k + 3);
      const all = (t1 - t0) / 1000;
      const far = Math.hypot(x1 - x0, y1 - y0);
      const parts = far > 1 ? Math.ceil((t1 - t0) / EVERY) : 1;
      for (let j = 1; j < parts; j++) {
        const go = along(far, all, (all * j) / parts, e.slow) / far;
        put(t0 + ((t1 - t0) * j) / parts, x0 + (x1 - x0) * go, y0 + (y1 - y0) * go);
      }
      put(t1, x1, y1);
    }
    return w;
  });
}

/** The pieces before the first shot, for a table that hasn't started (server/api/tables/fiske.mjs `rack`). */
export const RACK: readonly Point[] = (() => {
  const near = 2 * PIECE + 0.6;
  const spot = (far: number, deg: number) => ({ x: SIDE / 2 + far * Math.cos((deg * Math.PI) / 180), y: SIDE / 2 + far * Math.sin((deg * Math.PI) / 180) });
  const kinds: [Point[], Point[]] = [[], []];
  for (let i = 0; i < 6; i++) kinds[i % 2].push(spot(near, i * 60));
  for (let i = 0; i < 6; i++) {
    kinds[0].push(spot(near * 2, i * 60));
    kinds[1].push(spot(near * Math.sqrt(3), i * 60 + 30));
  }
  return [...kinds[0], ...kinds[1], { x: SIDE / 2, y: SIDE / 2 }];
})();
const see = (at: FiskePub['at'], turns: number) => at.map((p) => (p ? turned({ x: p[0], y: p[1] }, turns) : null));
/** Every piece as I see the board now. */
export const seen = (pub: Pick<FiskePub, 'at'>, turns: number): (Point | null)[] => see(pub.at, turns);
/** The board before the last shot. A piece that came back was in a pocket, unless this shot put it there. */
export function before(pub: FiskePub, turns: number): (Point | null)[] {
  const e = pub.last;
  const at = see(pub.at, turns);
  if (!e) return at;
  for (const [i] of e.back) at[i] = null;
  for (const [i, m] of e.ways) if (i < DISK) at[i] = turned({ x: m[1], y: m[2] }, turns);
  return at;
}

/** Who held the red one before the last shot, or was yet to cover it: shown until the shot has been seen. */
export function redBefore(pub: FiskePub): { team: number | null; wait: boolean } {
  const e = pub.last;
  if (!e || e.sunk.some((s) => s[0] === RED)) return { team: null, wait: false };
  if (e.note === 'cover' || e.note === 'redBack') return { team: null, wait: true };
  return { team: pub.red.team, wait: false };
}

/** How long the phone shows a shot (ms). */
export const showMs = (e: FiskeEvent | null) => (e ? (e.auto ? SHOW.aim : 0) + e.ms + (e.sunk.length ? SHOW.drop : 0) + (e.back.length ? SHOW.back : 0) : 0);

/** Seat `seat`'s name as the lines say it. */
const nameOf = (t: FiskeTable, seat: number) => {
  const s = t.seats[seat];
  return (s?.bot ? s.name : s?.name.trim().split(/\s+/)[0]) || 'Oyuncu';
};
/** One short line about what the last shot did, for those it isn't plain to see; empty for a plain one. */
export function fiskeLine(t: FiskeTable): string {
  const e = t.pub?.last;
  if (!e) return '';
  const mine = e.seat === t.mySeat;
  const who = nameOf(t, e.seat);
  switch (e.note) {
    case 'red':
      return mine ? 'Kırmızı girdi! Şimdi kendi pulunu sok.' : `${who} kırmızıyı soktu, şimdi kendi pulunu sokmalı.`;
    case 'cover':
      return mine ? 'Kırmızı senin!' : `Kırmızı ${who} oyuncusunun!`;
    case 'redBack':
      return 'Kırmızı kapanmadı, ortaya döndü.';
    case 'foul':
      return e.back.length ? 'Disk deliğe düştü, bir pul geri döndü.' : 'Disk deliğe düştü, sıra geçti.';
    case 'early':
      return 'Son puldan önce kırmızı girmeli, pul geri döndü.';
    default:
      return e.run >= 2 ? `Üst üste ${e.run}!` : '';
  }
}
