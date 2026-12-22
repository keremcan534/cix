// How discs slide and hit on Fiske's board (tables/fiske.mjs has the rules): round discs on a square board with four corner
// pockets, seen from above. Pure and exact enough to aim by: the same shot from the same board always ends the same.
//
// The board is SIDE units a side, (0, 0) its top-left corner. A disc loses SLOW units/s of speed every second whatever its
// size, so between two hits it runs straight on and its place follows from where and when it was hit last. That is all a
// phone needs to draw it: `shoot` answers each disc's marks [ms, x, y, ms, x, y, …], and between two marks it
// slows by SLOW.
export const SIDE = 1000;
/** A piece's and the striker's radius; the striker weighs more, so it goes on after a hit. */
export const PIECE = 29;
export const STRIKER = 38;
const HEAVY = 2;
/** A pocket's middle, that far from both edges (it is drawn as a circle 50 wide), and how near a disc's middle must come to fall in. */
export const POCKET = 54;
const FALL = 46;
export const HOLES = [[POCKET, POCKET], [SIDE - POCKET, POCKET], [SIDE - POCKET, SIDE - POCKET], [POCKET, SIDE - POCKET]];
export const SLOW = 1300;
/** Units/s at the strongest shot. */
export const FASTEST = 3500;
/** How much speed is left after a hit between two discs, and on the edge. */
const BOUNCE = 0.92;
const EDGE = 0.72;
/** One step (s): the fastest disc moves a third of a piece in it. */
const STEP = 1 / 360;
/** Every shot is over long before this many steps (the fastest disc stops after 2.7 s). */
const STEPS = 1_300;
/** The striker's number among the discs. */
export const DISK = 19;

/** `at`: each disc's [x, y] or null (in a pocket); `vx`, `vy`: the striker's speed, from `from`. `marks`: also say how each disc went (not needed to try a shot out). */
export function shoot(at, from, vx, vy, marks = true) {
  const n = DISK + 1;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const u = new Float64Array(n);
  const v = new Float64Array(n);
  const on = new Uint8Array(n);
  at.forEach((p, i) => {
    if (!p) return;
    on[i] = 1;
    [x[i], y[i]] = p;
  });
  on[DISK] = 1;
  [x[DISK], y[DISK]] = from;
  u[DISK] = vx;
  v[DISK] = vy;
  const trail = marks ? Array.from({ length: n }, () => []) : null;
  // Two hits of one step may be found in the other order: a disc's times still only go up.
  const mark = (i, t) => trail?.[i].push(Math.max(t * 1000, trail[i].at(-3) ?? 0), x[i], y[i]);
  const sunk = [];
  const hits = [];
  mark(DISK, 0);
  let t = 0;
  let moving = true;
  for (let step = 0; moving && step < STEPS; step++) {
    moving = false;
    t += STEP;
    for (let i = 0; i < n; i++) {
      const speed = on[i] ? Math.hypot(u[i], v[i]) : 0;
      if (!speed) continue;
      const left = speed - SLOW * STEP;
      // Its last bit of way, exactly: it stops where its speed is gone.
      const way = left > 0 ? ((speed + left) / 2) * STEP : (speed * speed) / (2 * SLOW);
      x[i] += (u[i] / speed) * way;
      y[i] += (v[i] / speed) * way;
      if (left > 0) {
        u[i] *= left / speed;
        v[i] *= left / speed;
        moving = true;
      } else {
        u[i] = v[i] = 0;
        mark(i, t - STEP + speed / SLOW);
      }
    }
    for (let i = 0; i < n; i++) {
      if (!on[i]) continue;
      for (let j = i + 1; j < n; j++) {
        if (!on[j] || (!u[i] && !v[i] && !u[j] && !v[j])) continue;
        const reach = j === DISK ? PIECE + STRIKER : 2 * PIECE;
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        if (Math.abs(dx) >= reach || Math.abs(dy) >= reach || dx * dx + dy * dy >= reach * reach) continue;
        if (hit(i, j, reach, dx, dy)) moving = true;
      }
    }
    for (let i = 0; i < n; i++) {
      if (!on[i]) continue;
      // Over a pocket before the edge can turn it back.
      const hole = u[i] || v[i] ? HOLES.findIndex(([a, b]) => (x[i] - a) ** 2 + (y[i] - b) ** 2 < FALL * FALL) : -1;
      if (hole >= 0) {
        mark(i, t);
        on[i] = 0;
        u[i] = v[i] = 0;
        sunk.push({ i, ms: Math.round(t * 1000), hole });
        continue;
      }
      const r = i === DISK ? STRIKER : PIECE;
      if (x[i] < r || x[i] > SIDE - r) edge(i, x, u, r);
      if (y[i] < r || y[i] > SIDE - r) edge(i, y, v, r);
    }
  }

  /** Turned back by the edge along one direction (`p` its places, `w` its speeds that way). */
  function edge(i, p, w, r) {
    const low = p[i] < r;
    const out = low ? r - p[i] : p[i] - (SIDE - r);
    const into = low ? -w[i] : w[i];
    p[i] = low ? r : SIDE - r;
    if (into <= 0) return;
    hits.push([t * 1000, 1, into]);
    w[i] *= -EDGE;
    mark(i, t);
    p[i] += (low ? 1 : -1) * out * EDGE;
  }
  /** Two discs that overlap by now: put back to where they touched, hit, and on from there. */
  function hit(i, j, reach, dx, dy) {
    const du = u[j] - u[i];
    const dv = v[j] - v[i];
    const near = dx * du + dy * dv;
    const wi = i === DISK ? HEAVY : 1;
    const wj = j === DISK ? HEAVY : 1;
    if (near >= 0) return apart(i, j, reach, wi, wj);
    // When, up to a step ago, they were `reach` apart.
    const a = du * du + dv * dv;
    const c = dx * dx + dy * dy - reach * reach;
    const back = Math.min(STEP, (near + Math.sqrt(near * near - a * c)) / a);
    x[i] -= u[i] * back;
    y[i] -= v[i] * back;
    x[j] -= u[j] * back;
    y[j] -= v[j] * back;
    const gx = x[j] - x[i];
    const gy = y[j] - y[i];
    const gap = Math.hypot(gx, gy) || 1;
    const nx = gx / gap;
    const ny = gy / gap;
    const into = -(du * nx + dv * ny);
    // A soft touch doesn't bounce: discs lying together would tremble.
    const push = into > 0 ? ((1 + (into > 30 ? BOUNCE : 0)) * into) / (1 / wi + 1 / wj) : 0;
    mark(i, t - back);
    mark(j, t - back);
    u[i] -= (push / wi) * nx;
    v[i] -= (push / wi) * ny;
    u[j] += (push / wj) * nx;
    v[j] += (push / wj) * ny;
    x[i] += u[i] * back;
    y[i] += v[i] * back;
    x[j] += u[j] * back;
    y[j] += v[j] * back;
    if (into > 60) hits.push([t * 1000, 0, into]);
    return true;
  }
  /** Overlapping but already parting (three at once): only moved out of each other. */
  function apart(i, j, reach, wi, wj) {
    const dx = x[j] - x[i];
    const dy = y[j] - y[i];
    const gap = Math.hypot(dx, dy) || 1;
    const over = reach - gap;
    if (over < 0.01) return false;
    const share = wj / (wi + wj);
    x[i] -= (dx / gap) * over * share;
    y[i] -= (dy / gap) * over * share;
    x[j] += (dx / gap) * over * (1 - share);
    y[j] += (dy / gap) * over * (1 - share);
    mark(i, t);
    mark(j, t);
    return false;
  }

  const end = Array.from({ length: DISK }, (_, i) => (on[i] ? [round(x[i]), round(y[i])] : null));
  return { at: end, disk: on[DISK] ? [round(x[DISK]), round(y[DISK])] : null, sunk, ms: Math.round(t * 1000), hits, ...(trail && { ways: ways(trail, at, end) }) };
}

const round = (v) => Math.round(v * 10) / 10;

/**
 * How far along a straight way of `far` units in `all` s a disc is after `s`, slowing by SLOW. A disc that could not have
 * come so far in time (it was pushed) or would have stood before (it is not hit again) runs evenly.
 */
export function along(far, all, s) {
  const first = far / all + (SLOW * all) / 2;
  return first - SLOW * all < -1 ? (far * s) / all : first * s - (SLOW * s * s) / 2;
}

/** The marks that matter: those between which the disc's way is as the drawing makes it, within `NEAR` units. */
const NEAR = 1.6;
function ways(trail, at, end) {
  const out = [];
  trail.forEach((m, i) => {
    const marks = m.length / 3;
    if (!marks || (i < DISK && marks === 1 && Math.hypot(m[1] - at[i][0], m[2] - at[i][1]) < 0.3)) return;
    const pts = Array.from({ length: marks }, (_, k) => [m[3 * k], m[3 * k + 1], m[3 * k + 2]]);
    // Pushed aside by two at once before it was hit: it still starts where it lay.
    if (i < DISK && Math.hypot(pts[0][1] - at[i][0], pts[0][2] - at[i][1]) > 0.05) pts.unshift([pts[0][0], ...at[i]]);
    const count = pts.length;
    const keep = [pts[0]];
    for (let k = 0; k < count - 1; ) {
      let far = k + 1;
      while (far + 1 < count && fits(pts, k, far + 1)) far++;
      keep.push(pts[far]);
      k = far;
    }
    // Where it ends is what the board says, to the last digit.
    if (i < DISK && end[i]) keep[keep.length - 1] = [keep.at(-1)[0], ...end[i]];
    out.push([i, keep.flatMap(([ms, a, b]) => [Math.round(ms), Math.round(a * 10) / 10, Math.round(b * 10) / 10])]);
  });
  return out;
}
function fits(p, a, b) {
  const [t0, x0, y0] = p[a];
  const [t1, x1, y1] = p[b];
  const all = (t1 - t0) / 1000;
  const far = Math.hypot(x1 - x0, y1 - y0);
  for (let k = a + 1; k < b; k++) {
    const go = all > 0 && far > 0 ? along(far, all, (p[k][0] - t0) / 1000) / far : 0;
    if (Math.hypot(x0 + (x1 - x0) * go - p[k][1], y0 + (y1 - y0) * go - p[k][2]) > NEAR) return false;
  }
  return true;
}
