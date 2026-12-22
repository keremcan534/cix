// Fiske as pure functions (tables/rules.mjs), for two, or four as partners (seats 0 and 2 against 1 and 3): discs flicked over
// a square board into its four corner pockets. The slides and hits are fiske-shot.mjs; a phone sends only where the striker
// stands, its direction and its power, and draws what came out. The app keeps a copy of the numbers it draws by
// (app/src/lib/tables/fiske.ts); app/tests/fiske.test.ts fails when they differ.
//
// Pieces 0–8 are light (açık), 9–17 dark (koyu), 18 the red one. Everybody shoots from their own side: side 0 is the board's
// bottom, 1 its right, 2 its top, 3 its left (the next one to play sits on one's right); two players face each other.
//
// - A shot that sinks a piece of one's own goes on with another; one that doesn't passes the turn. An opponent's piece sunk
//   counts for them.
// - The striker in a pocket: one piece of one's own comes back to the middle and the turn passes.
// - The red one must be in before a side's last piece, and whoever sinks it covers it by sinking one of their own in the same
//   shot or the next; else it comes back to the middle. After it came back RED_BACK times it stays with whoever sinks it
//   (owners, 22 Dec 2026: a game must end).
// - A side's last piece sunk before the red one is anybody's comes back, and the turn passes.
// - The side that first has all its pieces in wins; that is the whole match.
import { DISK, FASTEST, HOLES, PIECE, SIDE, SLOW, STRIKER, shoot } from './fiske-shot.mjs';

export const meta = { name: 'Fiske', sizes: [2, 4], turnMs: 20_000, botMs: 700 };
export const options = (o) => {
  const seats = o.seats ?? 2;
  return meta.sizes.includes(seats) ? { seats } : null;
};

export const EACH = 9;
export const RED = 18;
export const RED_BACK = 2;
/** Where the striker stands on one's own side: this far down, its middle anywhere between the two circles. */
export const LINE = 838;
export const LINE_FROM = 216;
export const LINE_TO = 784;
/** How long the phones take to show each part of a shot (ms), beside the discs' own way: the next one waits for it. */
export const SHOW = { aim: 900, drop: 320, back: 520 };
/** Weakest shot (of 100). */
const SOFT = 6;

/** A quarter turn takes one side of the board to the next: the bottom to the right. */
export function turned([x, y], times) {
  let p = [x, y];
  for (let i = ((times % 4) + 4) % 4; i > 0; i--) p = [p[1], SIDE - p[0]];
  return p;
}
export const sideOf = (seat, seats) => (seats === 2 ? seat * 2 : seat);
const teamOf = (seat) => seat % 2;
/** The pieces of `team`. */
const own = (g, team) => Array.from({ length: EACH }, (_, i) => i + (team === g.light ? 0 : EACH));
const left = (g, at, team) => own(g, team).filter((i) => at[i]).length;

/** The red one in the middle, six pieces round it, twelve round those; light and dark by turns, all of it turned by `turn` rad. */
export function rack(turn) {
  const near = 2 * PIECE + 0.6;
  const spot = (far, deg) => [SIDE / 2 + far * Math.cos(turn + (deg * Math.PI) / 180), SIDE / 2 + far * Math.sin(turn + (deg * Math.PI) / 180)].map((v) => Math.round(v * 10) / 10);
  const at = Array(RED + 1).fill(null);
  const next = [0, EACH];
  const put = (kind, p) => (at[next[kind]++] = p);
  at[RED] = [SIDE / 2, SIDE / 2];
  for (let i = 0; i < 6; i++) put(i % 2, spot(near, i * 60));
  for (let i = 0; i < 6; i++) {
    put(0, spot(near * 2, i * 60));
    put(1, spot(near * Math.sqrt(3), i * 60 + 30));
  }
  return at;
}

export function deal(t, rnd) {
  const first = rnd(t.opts.seats);
  // Whoever starts has the light ones.
  return { turn: first, g: { light: teamOf(first), at: rack((rnd(600) / 600) * (Math.PI / 3)), red: { team: null, wait: false, back: 0 }, run: 0, n: 0, last: null } };
}

/** The places on `side`'s line where the striker lies on no piece, as [from, to] pairs. */
export function freeOn(at, side) {
  let free = [[LINE_FROM, LINE_TO]];
  for (const p of at) {
    if (!p) continue;
    const [x, y] = turned(p, -side);
    const reach = PIECE + STRIKER;
    const dy = Math.abs(y - LINE);
    if (dy >= reach) continue;
    const half = Math.sqrt(reach * reach - dy * dy);
    free = free.flatMap(([a, b]) => [[a, Math.min(b, x - half)], [Math.max(a, x + half), b]].filter(([c, d]) => d >= c));
  }
  return free;
}

/** `{ x, a, p }`: the striker's place on one's own line (as one sees it, left to right), its direction (degrees, 0 straight ahead, clockwise), its power (of 100). */
export function move(t, seat, m) {
  const { x, a, p } = m;
  if (![x, a, p].every((v) => typeof v === 'number' && Number.isFinite(v)) || x < LINE_FROM || x > LINE_TO || Math.abs(a) > 360 || p < SOFT || p > 100) return 'Diski çek ve bırak';
  const g = t.g;
  const side = sideOf(seat, t.opts.seats);
  const free = freeOn(g.at, side);
  if (free.length && !free.some(([from, to]) => x >= from - 1 && x <= to + 1)) return 'Diskin yerinde pul var, biraz kaydır';
  return settle(t, seat, m, flick(g.at, side, m, true));
}
function flick(at, side, { x, a, p }, marks) {
  const rad = (a * Math.PI) / 180;
  const speed = (FASTEST * p) / 100;
  const [ox, oy] = turned([0, 0], side);
  const [dx, dy] = turned([Math.sin(rad), -Math.cos(rad)], side);
  return shoot(at, turned([x, LINE], side), (dx - ox) * speed, (dy - oy) * speed, marks);
}

/** What the shot did to the game. */
function settle(t, seat, m, shot) {
  const g = t.g;
  const team = teamOf(seat);
  const at = shot.at.map((p) => p && [...p]);
  const sunk = shot.sunk.map((s) => s.i);
  const foul = sunk.includes(DISK);
  const red = { ...g.red };
  const back = [];
  const ret = (i) => {
    at[i] = middle(at);
    back.push([i, ...at[i]]);
  };
  let note = null;
  const mine = own(g, team).filter((i) => sunk.includes(i));
  const redBack = () => {
    ret(RED);
    red.wait = false;
    red.back++;
    note = 'redBack';
  };
  if (sunk.includes(RED)) {
    if (foul) redBack();
    else if (mine.length || red.back >= RED_BACK) {
      red.team = team;
      note = 'cover';
    } else {
      red.wait = true;
      note = 'red';
    }
  } else if (red.wait) {
    red.wait = false;
    if (mine.length && !foul) {
      red.team = team;
      note = 'cover';
    } else redBack();
  }
  if (foul) {
    // One already in, or one of this very shot.
    const one = mine.at(-1) ?? own(g, team).findLast((i) => !at[i]);
    if (one !== undefined) ret(one);
    note = 'foul';
  }
  // Nobody finishes before the red one is somebody's.
  let early = false;
  if (red.team === null) {
    for (const side of [team, 1 - team]) {
      if (left(g, at, side)) continue;
      ret(own(g, side).findLast((i) => sunk.includes(i)) ?? own(g, side)[0]);
      if (side !== team) continue;
      early = true;
      note = 'early';
    }
  }
  const again = !foul && !early && (mine.length > 0 || red.wait || (note === 'cover' && sunk.includes(RED)));
  const run = again ? g.run + mine.length : 0;
  const n = g.n + 1;
  const auto = t.seats[seat] === null;
  const last = { n, seat, x: tenth(m.x), a: tenth(m.a), p: tenth(m.p), auto, ms: shot.ms, slow: SLOW, ways: shot.ways, sunk: shot.sunk.map((s) => [s.i, s.ms, s.hole]), hits: heard(shot.hits), back, note, run };
  const pause = (auto ? SHOW.aim : 0) + shot.ms + (sunk.length ? SHOW.drop : 0) + (back.length ? SHOW.back : 0);
  const next = { ...g, at, red, run, n, last };
  const scores = t.seats.map((_, s) => EACH - left(g, at, teamOf(s)));
  const won = [team, 1 - team].find((side) => !left(g, at, side));
  if (won !== undefined) return { status: 'over', done: true, winners: t.seats.flatMap((_, s) => (teamOf(s) === won ? [s] : [])), scores, pause, g: next };
  return { scores, pause, turn: again ? seat : (seat + 1) % t.opts.seats, g: next };
}
const tenth = (v) => Math.round(v * 10) / 10;

/** The free spot nearest the middle. */
function middle(at) {
  for (let far = 0; ; far += 6) {
    const spots = Math.max(1, Math.round(far / 4));
    for (let i = 0; i < spots; i++) {
      const rad = (i * 2 * Math.PI) / spots;
      const p = [tenth(SIDE / 2 + far * Math.sin(rad)), tenth(SIDE / 2 - far * Math.cos(rad))];
      if (at.every((q) => !q || Math.hypot(q[0] - p[0], q[1] - p[1]) >= 2 * PIECE + 0.5)) return p;
    }
  }
}

/** The hits worth hearing, [ms, 0 piece | 1 edge, 1–9 how loud]: the loudest, not two in one breath. */
function heard(hits) {
  const out = [];
  for (const [ms, kind, into] of [...hits].sort((a, b) => b[2] - a[2])) {
    if (out.length === 14) break;
    if (out.every((h) => Math.abs(h[0] - ms) >= 45)) out.push([Math.round(ms), kind, Math.max(1, Math.min(9, Math.ceil(into / 260)))]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

// --- The bot -----------------------------------------------------------------------------------------------------------
/** Shots it tries out before it takes one. */
const TRIES = 7;
/** Its hand: how far off (degrees, of 100 power) a shot may go. */
const SHAKE = { a: 7, p: 10 };

/** How far `p` lies from the way `a` → `b`. */
function off(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const all = dx * dx + dy * dy || 1;
  const k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / all));
  return Math.hypot(a[0] + dx * k - p[0], a[1] + dy * k - p[1]);
}
/** Straight shots at `targets`, the easiest first, seen from side 0. */
function straight(at, xs, targets) {
  const out = [];
  for (const i of targets) {
    for (const hole of HOLES) {
      const far = Math.hypot(hole[0] - at[i][0], hole[1] - at[i][1]);
      const nx = (hole[0] - at[i][0]) / far;
      const ny = (hole[1] - at[i][1]) / far;
      const reach = PIECE + STRIKER;
      const touch = [at[i][0] - nx * reach, at[i][1] - ny * reach];
      if (touch.some((v) => v < STRIKER || v > SIDE - STRIKER)) continue;
      if (at.some((p, j) => p && j !== i && off(p, at[i], hole) < 2 * PIECE - 3)) continue;
      let best = null;
      for (const x of xs) {
        const from = [x, LINE];
        const way = Math.hypot(touch[0] - x, touch[1] - LINE);
        if (way < 1) continue;
        const full = ((touch[0] - x) * nx + (touch[1] - LINE) * ny) / way;
        if (full < 0.3 || at.some((p, j) => p && j !== i && off(p, from, touch) < reach - 2)) continue;
        const good = full * 1_000 - way * 0.2 - far * 0.45;
        if (best && best.good >= good) continue;
        // Fast enough for the piece to reach the pocket, and a little more.
        const need = Math.sqrt(2 * SLOW * (far + 90)) / (1.28 * full);
        const speed = Math.sqrt(need * need + 2 * SLOW * way);
        best = { good, x, a: (Math.atan2(touch[0] - x, LINE - touch[1]) * 180) / Math.PI, p: Math.max(SOFT, Math.min(100, (speed / FASTEST) * 108)) };
      }
      if (best) out.push(best);
    }
  }
  return out.sort((a, b) => b.good - a.good);
}

export function bot(t, seat, rnd) {
  const g = t.g;
  const side = sideOf(seat, t.opts.seats);
  const team = teamOf(seat);
  const at = g.at.map((p) => p && turned(p, -side));
  const free = freeOn(g.at, side);
  const some = () => rnd(2_001) / 1_000 - 1;
  const xs = Array.from({ length: 13 }, (_, i) => LINE_FROM + (i * (LINE_TO - LINE_FROM)) / 12).filter((x) => !free.length || free.some(([a, b]) => x >= a && x <= b));
  if (!xs.length) xs.push((free[0][0] + free[0][1]) / 2);
  const mine = own(g, team).filter((i) => at[i]);
  const wantRed = g.red.team === null && !g.red.wait;
  const targets = wantRed && at[RED] ? (mine.length === 1 ? [RED] : [...mine, RED]) : mine;
  const tries = straight(at, xs, targets).slice(0, TRIES);
  // Nothing straight: hard into the pieces, somewhere.
  while (tries.length < 4) {
    const x = xs[rnd(xs.length)];
    const p = at[targets[rnd(targets.length)]];
    tries.push({ x, a: (Math.atan2(p[0] - x, LINE - p[1]) * 180) / Math.PI + some() * 3, p: 70 + rnd(31) });
  }
  const worth = (shot) => {
    const sunk = shot.sunk.map((s) => s.i);
    const got = mine.filter((i) => sunk.includes(i)).length;
    const theirs = sunk.filter((i) => i < RED && !mine.includes(i)).length;
    const red = sunk.includes(RED);
    const early = wantRed && !red && got === mine.length;
    return got * 100 - theirs * 70 + (red ? 90 : 0) - (sunk.includes(DISK) ? 260 : 0) - (early ? 200 : 0);
  };
  let best = tries[0];
  let most = -Infinity;
  for (const s of tries) {
    const w = worth(flick(at, 0, s, false));
    if (w > most) [best, most] = [s, w];
  }
  return { x: tenth(best.x), a: tenth(best.a + ((some() + some()) / 2) * SHAKE.a), p: tenth(Math.max(SOFT, Math.min(100, best.p + some() * SHAKE.p))) };
}

/** Everything lies open on the board. */
export function view(t) {
  const { light, at, red, n, last } = t.g;
  return { pub: { light, at, red, n, last }, mine: null };
}
