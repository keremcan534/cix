// Ludo with rocket squares as pure functions (tables/rules.mjs), for two or four. The app keeps a copy of the numbers it
// draws by (app/src/lib/tables/ludo.ts); app/tests/tables.test.ts fails when they differ.
//
// The board: a loop of 52 squares round a cross and four colours clockwise (0…3), each with a base, a start square (loop
// square 13 × colour), a home column of five squares and home. A piece's place is its `step`: −1 in base, 0…50 on the
// loop (0 is its start square), 51…55 in its home column, 56 home. Two players sit on opposite colours (0 and 2).
//
// - A turn is a throw, then a piece to move when there is a choice; with a single choice the table moves it at once.
// - Only a 6 takes a piece out of base, onto its start square. Home needs the exact number. Whoever could move nothing twice
//   in a row throws a number they can play the third time (owners, 23 Dec 2026: "sürekli aynı döngü geliyor").
// - A 6, a capture and a piece reaching home throw again; the third 6 in a row is not played and the turn passes.
// - A piece that ends its move on a square where an opponent has one piece alone sends it back to base. Two or more of one
//   colour hold their square, and nothing is captured on the eight safe squares, which pieces share.
// - Rocket squares (owners, 22 Dec 2026): a piece whose throw ends on one flies, mostly 1–6 squares on, sometimes 1–3 back
//   (never behind its start square). It is captured or captures only where it lands, and a rocket square it lands on by
//   rocket does not fly it again. There are four; eight and as often back as on was too many (owners, 23 Dec 2026).
// - The first with every piece home wins; that is the whole match.
export const meta = { name: 'Ludo', sizes: [2, 4], turnMs: 15_000, botMs: 500 };
/** Pieces each: Klasik 4 (the usual, owners 22 Dec 2026), Hızlı 2. */
const PIECES = [4, 2];
export const options = (o) => {
  const seats = o.seats ?? 4;
  const pieces = o.pieces ?? 4;
  const rockets = o.rockets ?? 8;
  return meta.sizes.includes(seats) && PIECES.includes(pieces) && [4, 8].includes(rockets) ? { seats, pieces, ...(rockets === 4 && { rockets }) } : null;
};

export const LOOP = 52;
/** The last step on the loop; then the five squares of the home column, then home. */
export const LAST = 50;
export const HOME = 56;
export const BASE = -1;
/** Loop squares where nothing is captured: the four start squares and, eight squares on, the four stars. */
export const SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
const ROCKETS = [10, 23, 36, 49];
/** App 1.2.9 draws these eight whatever the server says: a table it opens (without `rockets: 4`) flies from all of them. */
const ROCKETS_8 = [4, 10, 17, 23, 30, 36, 43, 49];
export const rocketsOf = (opts) => (opts.rockets === 4 ? ROCKETS : ROCKETS_8);
/** `on` flights in a hundred go on, 1…`far` squares; the others back, 1…`back`. */
export const ROCKET = { on: 70, far: 6, back: 3 };
/** After this many throws in a row that moved nothing, the next one can be played. */
export const DRY = 2;
/** How long the phones take to show each part of a move (ms): the next one waits for it. */
export const SHOW = { roll: 940, out: 360, hop: 165, rocket: 2_000, capture: 500 };

/** Seat → colour: two players face each other across the board. */
export const seatColors = (n) => (n === 2 ? [0, 2] : Array.from({ length: n }, (_, i) => i));
/** The loop square under a piece of `color` at `step`; null in base, in the home column and home. */
export const squareOf = (color, step) => (step >= 0 && step <= LAST ? (color * 13 + step) % LOOP : null);
const isRocket = (opts, color, step) => rocketsOf(opts).includes(squareOf(color, step));

export function deal(t, rnd) {
  const n = t.opts.seats;
  const g = { colors: seatColors(n), pieces: Array.from({ length: n }, () => Array(t.opts.pieces).fill(BASE)), phase: 'roll', die: null, sixes: 0, dry: Array(n).fill(0), movable: [], n: 0, last: null };
  return { turn: rnd(n), g };
}

/** The pieces `seat` may move with `die`. */
export const legal = (g, seat, die) => g.pieces[seat].flatMap((step, i) => ((step === BASE ? die === 6 : step + die <= HOME) ? [i] : []));

/** `{ roll: 1 }` throws the die; `{ piece }` moves that one when there was a choice. */
export function move(t, seat, m, rnd) {
  const g = t.g;
  if (g.phase === 'roll') return m.roll === 1 ? roll(t, seat, rnd) : 'Önce zar at';
  return g.movable.includes(m.piece) ? advance(t, seat, m.piece, g, false, rnd) : 'Oynayacağın pulu seç';
}

function roll(t, seat, rnd) {
  // Throws in a row that moved nothing, per seat; a match an older version dealt has no count yet.
  const dry = t.g.dry ?? t.g.pieces.map(() => 0);
  let die = rnd(6) + 1;
  if (dry[seat] >= DRY && !legal(t.g, seat, die).length) {
    const some = [1, 2, 3, 4, 5, 6].filter((d) => legal(t.g, seat, d).length);
    die = some[rnd(some.length)];
  }
  const can = legal(t.g, seat, die);
  const sixes = die === 6 ? t.g.sixes + 1 : 0;
  const n = t.g.n + 1;
  const g = { ...t.g, die, sixes, dry: dry.map((x, i) => (i !== seat ? x : can.length ? 0 : x + 1)), movable: [], n, last: { n, seat, die, rolled: true, piece: null, from: null, via: null, to: null, captured: [], note: null } };
  const pass = (note, again) => ({ turn: again ? seat : (seat + 1) % t.opts.seats, pause: SHOW.roll, g: { ...g, sixes: again ? sixes : 0, last: { ...g.last, note } } });
  if (sixes === 3) return pass('sixes', false);
  // A 6 throws again even with nothing to move.
  if (!can.length) return pass('none', die === 6);
  // Pieces standing together move alike: there is no choice between them.
  if (new Set(can.map((i) => g.pieces[seat][i])).size === 1) return advance(t, seat, can[0], g, true, rnd);
  return { pause: SHOW.roll, g: { ...g, phase: 'move', movable: can } };
}

/** Moves `piece` by the die in `g`. `rolled`: in the same event as the throw (nobody chose). */
function advance(t, seat, piece, g, rolled, rnd) {
  const color = g.colors[seat];
  const from = g.pieces[seat][piece];
  let to = from === BASE ? 0 : from + g.die;
  let via = null;
  if (isRocket(t.opts, color, to)) {
    via = to;
    const on = rnd(100) < ROCKET.on;
    const far = rnd(on ? ROCKET.far : ROCKET.back) + 1;
    to = on ? via + far : Math.max(0, via - far);
  }
  const pieces = g.pieces.map((x) => [...x]);
  pieces[seat][piece] = to;
  const captured = [];
  const square = squareOf(color, to);
  if (square !== null && !SAFE.includes(square)) {
    pieces.forEach((xs, s) => {
      if (s === seat) return;
      const there = xs.flatMap((step, i) => (squareOf(g.colors[s], step) === square ? [i] : []));
      if (there.length !== 1) return;
      captured.push({ seat: s, piece: there[0], from: xs[there[0]] });
      xs[there[0]] = BASE;
    });
  }
  const n = rolled ? g.n : g.n + 1;
  const next = { ...g, pieces, phase: 'roll', movable: [], n, last: { n, seat, die: g.die, rolled, piece, from, via, to, captured, note: null } };
  const pause = (rolled ? SHOW.roll : 0) + (from === BASE ? SHOW.out : g.die * SHOW.hop) + (via === null ? 0 : SHOW.rocket) + (captured.length ? SHOW.capture : 0);
  const scores = pieces.map((xs) => xs.filter((step) => step === HOME).length);
  if (scores[seat] === t.opts.pieces) return { status: 'over', done: true, winners: [seat], scores, pause, g: next };
  if (g.die === 6 || captured.length || to === HOME) return { scores, pause, g: next };
  return { scores, pause, turn: (seat + 1) % t.opts.seats, g: { ...next, sixes: 0 } };
}

/** A run-out turn goes on by itself to its end (throws again, the piece): only a new turn gets a new clock. */
export const sameClock = (_t, auto) => auto;

/** How many opponents' pieces stand 1…6 squares behind loop square `square` and could still land on it. */
function threats(g, seat, square) {
  let n = 0;
  g.pieces.forEach((xs, s) => {
    if (s === seat) return;
    for (const step of xs) {
      const at = squareOf(g.colors[s], step);
      if (at === null) continue;
      const gap = (square - at + LOOP) % LOOP;
      if (gap >= 1 && gap <= 6 && step + gap <= LAST) n++;
    }
  });
  return n;
}

function worth(opts, g, seat, piece) {
  const color = g.colors[seat];
  const from = g.pieces[seat][piece];
  const to = from === BASE ? 0 : from + g.die;
  if (from === BASE) return 3_000;
  if (to === HOME) return 2_000;
  const here = squareOf(color, from);
  const fleeing = here !== null && !SAFE.includes(here) ? 150 * Math.min(3, threats(g, seat, here)) : 0;
  // Nobody knows where a rocket goes: worth it for a piece that is chased, not for one that stands well.
  if (isRocket(opts, color, to)) return 900 + fleeing + to;
  const square = squareOf(color, to);
  const open = square !== null && !SAFE.includes(square);
  if (open) {
    // A capture; the further the piece sent back had come, the better.
    let undone = -1;
    g.pieces.forEach((xs, s) => {
      const there = s === seat ? [] : xs.filter((step) => squareOf(g.colors[s], step) === square);
      if (there.length === 1) undone = Math.max(undone, 0) + there[0];
    });
    if (undone >= 0) return 4_000 + undone;
  }
  const held = open && g.pieces[seat].some((step, i) => i !== piece && step === to);
  return 1_000 + (open && !held ? -200 * threats(g, seat, square) : 300) + fleeing + to;
}

/** Throws; then captures first, leaves base, reaches home, or takes the safest step. */
export function bot(t, seat) {
  const g = t.g;
  if (g.phase === 'roll') return { roll: 1 };
  return { piece: g.movable.reduce((best, i) => (worth(t.opts, g, seat, i) > worth(t.opts, g, seat, best) ? i : best)) };
}

/** Everything lies open on the board. */
export function view(t) {
  const { colors, pieces, phase, die, movable, n, last } = t.g;
  return { pub: { colors, pieces, phase, die, movable, n, last }, mine: null };
}
