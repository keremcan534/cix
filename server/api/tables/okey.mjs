// Okey (klasik) as pure functions (tables/rules.mjs). Tiles are numbers: 0–103 = two sets of four colours × 1–13
// (sarı, mavi, siyah, kırmızı), 104 and 105 the false jokers.
//
// - An indicator is turned up (never a false joker); the okey is the next number of its colour (13 → 1). Both okey
//   tiles are wild. A false joker is not wild: it stands for the okey's own value.
// - The starter gets 15 tiles, the others 14. A turn: draw (the pile, or the previous player's last discard), then
//   discard one. The starter only discards first.
// - Discarding the 15th tile when the other 14 are all in runs (3+, 12-13-1 allowed, 13-1-2 not) and groups (3–4 of a
//   number in different colours), or are seven pairs, finishes the hand: 2 points, 4 with pairs or an okey discarded.
// - The pile running out ends the hand with no winner.
export const meta = { name: 'Okey', sizes: [4], turnMs: 30_000 };
const SEATS = 4;
const HANDS = [3, 5, 10];
export const options = (o) => {
  const hands = o.hands ?? 5;
  return HANDS.includes(hands) ? { seats: SEATS, hands } : null;
};

export const isFake = (t) => t >= 104;
export const colorOf = (t) => Math.floor((t % 52) / 13);
export const numberOf = (t) => ((t % 52) % 13) + 1;
/** The okey's face (colour × 14 + number) from the indicator tile. */
export const okeyOf = (indicator) => colorOf(indicator) * 14 + (numberOf(indicator) === 13 ? 1 : numberOf(indicator) + 1);
export const faceOf = (t, okey) => (isFake(t) ? okey : colorOf(t) * 14 + numberOf(t));
export const isWild = (t, okey) => !isFake(t) && colorOf(t) * 14 + numberOf(t) === okey;

export function shuffle(xs, rnd) {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// --- Does a hand finish? ----------------------------------------------------------------------------------------
function tally(tiles, okey) {
  const cnt = Array(56).fill(0);
  let wild = 0;
  for (const t of tiles) {
    if (isWild(t, okey)) wild++;
    else cnt[faceOf(t, okey)]++;
  }
  return { cnt, wild };
}

/**
 * Can every tile go into runs and groups? Backtracks on the lowest one left; `out` gets the sets (faces, −1: a wild).
 * `dead` remembers what can't be solved: two wilds otherwise make a hopeless hand cost a quarter of a second.
 */
function solveSets(cnt, wild, out, dead) {
  const first = cnt.findIndex((x) => x > 0);
  if (first < 0) return wild === 0;
  const key = `${cnt.join('')}${wild}`;
  if (dead.has(key)) return false;
  const c = Math.floor(first / 14);
  const n = first % 14;
  const others = [0, 1, 2, 3].filter((k) => k !== c && cnt[k * 14 + n] > 0);
  for (let mask = 0; mask < 1 << others.length; mask++) {
    const picked = others.filter((_, i) => mask & (1 << i));
    for (let w = 0; w <= wild; w++) {
      const size = 1 + picked.length + w;
      if (size < 3 || size > 4) continue;
      cnt[first]--;
      picked.forEach((k) => cnt[k * 14 + n]--);
      const ok = solveSets(cnt, wild - w, out, dead);
      cnt[first]++;
      picked.forEach((k) => cnt[k * 14 + n]++);
      if (ok) {
        out?.unshift([first, ...picked.map((k) => k * 14 + n), ...Array(w).fill(-1)]);
        return true;
      }
    }
  }
  // Runs: no real tile of this colour is below n, so what is below it in the run is a wild. 14 is the 1 after 13.
  const run = (from, to, anchor, wilds) => {
    const path = [];
    const walk = (pos, wl) => {
      if (pos > to) {
        if (!solveSets(cnt, wl, out, dead)) return false;
        out?.unshift([...path]);
        return true;
      }
      const step = (idx, left) => {
        path.push(idx);
        const ok = walk(pos + 1, left);
        path.pop();
        return ok;
      };
      if (pos === anchor) return step(first, wl);
      const idx = c * 14 + (pos === 14 ? 1 : pos);
      if (pos > n && cnt[idx] > 0) {
        cnt[idx]--;
        const ok = step(idx, wl);
        cnt[idx]++;
        if (ok) return true;
      }
      return wl > 0 && step(-1, wl - 1);
    };
    cnt[first]--;
    const ok = walk(from, wilds);
    cnt[first]++;
    return ok;
  };
  for (let pre = 0; pre <= wild && n - pre >= 1; pre++) for (let to = n; to <= 14; to++) if (to - (n - pre) + 1 >= 3 && run(n - pre, to, n, wild)) return true;
  // A 1 can also close a run after 13 (…12-13-1).
  if (n === 1) for (let from = 12; from >= 2; from--) if (run(from, 14, 14, wild)) return true;
  dead.add(key);
  return false;
}
const solvePairs = (cnt, wild) => cnt.reduce((s, x) => s + (x % 2), 0) <= wild;

/** How 14 tiles finish: 'sets', 'pairs' or null. */
export function finishOf(tiles, okey, dead = new Set()) {
  if (tiles.length !== 14) return null;
  const { cnt, wild } = tally(tiles, okey);
  if (solveSets([...cnt], wild, null, dead)) return 'sets';
  return solvePairs(cnt, wild) ? 'pairs' : null;
}

/** A finished hand as its sets (or pairs), for showing it. */
export function meldsOf(tiles, okey) {
  const kind = finishOf(tiles, okey);
  if (!kind) return null;
  const wilds = tiles.filter((t) => isWild(t, okey));
  const pool = tiles.filter((t) => !isWild(t, okey));
  const take = (face) => (face < 0 ? wilds.pop() : pool.splice(pool.findIndex((t) => faceOf(t, okey) === face), 1)[0]);
  if (kind === 'pairs') {
    const sorted = [...pool].sort((a, b) => faceOf(a, okey) - faceOf(b, okey));
    const out = [];
    for (let i = 0; i < sorted.length; i++) {
      const same = i + 1 < sorted.length && faceOf(sorted[i], okey) === faceOf(sorted[i + 1], okey);
      out.push(same ? [sorted[i], sorted[++i]] : [sorted[i], wilds.pop()]);
    }
    if (wilds.length) out.push(wilds.splice(0));
    return out;
  }
  const { cnt, wild } = tally(tiles, okey);
  const sets = [];
  solveSets(cnt, wild, sets, new Set());
  return sets.map((s) => s.map(take));
}

/** A tile of 15 whose discard finishes the hand (an okey first: double points), or null. */
export function winningDiscard(hand, okey) {
  if (hand.length !== 15) return null;
  const seen = new Set();
  const dead = new Set();
  for (const t of [...hand].sort((a, b) => Number(isWild(b, okey)) - Number(isWild(a, okey)))) {
    const key = isFake(t) ? 'f' : faceOf(t, okey);
    if (seen.has(key)) continue;
    seen.add(key);
    if (finishOf(hand.filter((x) => x !== t), okey, dead)) return t;
  }
  return null;
}

// --- The hand ------------------------------------------------------------------------------------------------------
const prev = (s) => (s + SEATS - 1) % SEATS;
const next = (s) => (s + 1) % SEATS;

export function deal(t, rnd) {
  const deck = shuffle(Array.from({ length: 106 }, (_, i) => i), rnd);
  const indicator = deck.splice(deck.findIndex((x) => !isFake(x)), 1)[0];
  const turn = (t.hand - 1) % SEATS;
  const hands = [];
  for (let s = 0; s < SEATS; s++) {
    const seat = (turn + s) % SEATS;
    hands[seat] = deck.splice(0, seat === turn ? 15 : 14);
  }
  return { turn, g: { pile: deck, indicator, hands, discards: [[], [], [], []], phase: 'discard', drew: null, last: null, finish: null } };
}

export function move(t, seat, m) {
  const g = t.g;
  const okey = okeyOf(g.indicator);
  if (m.draw !== undefined) {
    if (m.draw !== 'pile' && m.draw !== 'side') return 'Geçersiz hamle';
    if (g.phase !== 'draw') return 'Önce bir taş at';
    const hands = g.hands.map((h) => [...h]);
    if (m.draw === 'side') {
      const discards = g.discards.map((d) => [...d]);
      const tile = discards[prev(seat)].pop();
      if (tile === undefined) return 'Yerde alınacak taş yok';
      hands[seat].push(tile);
      return { g: { ...g, hands, discards, phase: 'discard', drew: { tile, side: true }, last: { seat, draw: 'side', tile } } };
    }
    const pile = [...g.pile];
    const tile = pile.pop();
    hands[seat].push(tile);
    return { g: { ...g, hands, pile, phase: 'discard', drew: { tile, side: false }, last: { seat, draw: 'pile' } } };
  }
  if (g.phase !== 'discard') return 'Önce taş çek';
  const tile = m.discard;
  if (!g.hands[seat].includes(tile)) return 'Bu taş elinde değil';
  const rest = g.hands[seat].filter((x) => x !== tile);
  const hands = g.hands.map((h, i) => (i === seat ? rest : h));
  const discards = g.discards.map((d, i) => (i === seat ? [...d, tile] : d));
  const after = { ...g, hands, discards, drew: null, last: { seat, discard: tile } };
  const kind = finishOf(rest, okey);
  if (kind) {
    const points = 2 * (kind === 'pairs' || isWild(tile, okey) ? 2 : 1);
    return over(t, { ...after, finish: { seat, kind, okey: isWild(tile, okey), points } }, seat, points);
  }
  if (!g.pile.length) return over(t, after, -1, 0);
  return { g: { ...after, phase: 'draw' }, turn: next(seat) };
}

function over(t, g, seat, points) {
  const scores = t.scores.map((s, i) => (i === seat ? s + points : s));
  const done = t.hand >= t.opts.hands;
  const best = Math.max(...scores);
  const top = best > 0 ? scores.flatMap((s, i) => (s === best ? [i] : [])) : [];
  return { g, scores, status: 'over', done, winners: done ? top : seat >= 0 ? [seat] : [] };
}

// --- The bot: plays from its own tiles and what lies open ------------------------------------------------------------
function usefulness(tile, hand, okey) {
  if (isWild(tile, okey)) return 1_000;
  const f = faceOf(tile, okey);
  let score = 0;
  for (const o of hand) {
    if (o === tile || isWild(o, okey)) continue;
    const x = faceOf(o, okey);
    if (x === f) score += 2;
    else if (Math.floor(x / 14) === Math.floor(f / 14)) {
      const d = Math.min(Math.abs((x % 14) - (f % 14)), 13 - Math.abs((x % 14) - (f % 14)));
      score += d === 1 ? 4 : d === 2 ? 2 : 0;
    } else if (x % 14 === f % 14) score += 3;
  }
  return score;
}
const handValue = (hand, okey) => hand.reduce((s, x) => s + Math.min(usefulness(x, hand, okey), 12), 0);
function worst(hand, okey) {
  let at = hand[0];
  let low = Infinity;
  for (const x of hand) {
    const s = usefulness(x, hand, okey);
    if (s < low) [at, low] = [x, s];
  }
  return at;
}

export function bot(t, seat) {
  const g = t.g;
  const okey = okeyOf(g.indicator);
  const hand = g.hands[seat];
  if (g.phase === 'discard') return { discard: winningDiscard(hand, okey) ?? worst(hand, okey) };
  const side = g.discards[prev(seat)].at(-1);
  if (side === undefined) return { draw: 'pile' };
  const withIt = [...hand, side];
  if (isWild(side, okey) || winningDiscard(withIt, okey) !== null) return { draw: 'side' };
  const drop = worst(withIt, okey);
  const gain = handValue(withIt.filter((x) => x !== drop), okey) - handValue(hand, okey);
  return { draw: drop !== side && gain >= 6 ? 'side' : 'pile' };
}

/** Drawing and discarding are one turn, with one clock. */
export const sameClock = () => true;

export function view(t, seat) {
  const g = t.g;
  const okey = okeyOf(g.indicator);
  return {
    pub: {
      indicator: g.indicator,
      pile: g.pile.length,
      phase: t.status === 'over' ? 'over' : g.phase,
      counts: g.hands.map((h) => h.length),
      // The last three each seat discarded (the newest is what the next seat may take).
      discards: g.discards.map((d) => d.slice(-3)),
      last: g.last,
      finish: g.finish && { ...g.finish, melds: meldsOf(g.hands[g.finish.seat], okey) },
    },
    // win: the tile whose discard finishes the hand, so nobody misses it (a friendly game).
    mine:
      seat < 0
        ? null
        : {
            hand: g.hands[seat],
            drew: t.turn === seat && g.drew ? g.drew.tile : null,
            win: t.status === 'playing' && t.turn === seat && g.phase === 'discard' ? winningDiscard(g.hands[seat], okey) : null,
          },
  };
}
