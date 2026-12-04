// Okey's tiles on this phone (server/api/tables/okey.mjs): what a tile is, and the player's own rack, which only they
// see and only this phone keeps. Tiles are numbers 0–105: two sets of four colours × 1–13, 104 and 105 the false okeys.

export const TILE_COLORS = ['Sarı', 'Mavi', 'Siyah', 'Kırmızı'] as const;
export const isFake = (t: number) => t >= 104;
export const tileColor = (t: number) => Math.floor((t % 52) / 13);
export const tileNumber = (t: number) => ((t % 52) % 13) + 1;
/** The okey's face (colour × 14 + number) from the indicator. */
export const okeyFace = (indicator: number) => tileColor(indicator) * 14 + (tileNumber(indicator) === 13 ? 1 : tileNumber(indicator) + 1);
export const faceOf = (t: number, okey: number) => (isFake(t) ? okey : tileColor(t) * 14 + tileNumber(t));
export const isOkey = (t: number, okey: number) => !isFake(t) && faceOf(t, okey) === okey;
export const tileName = (t: number, okey?: number) =>
  isFake(t) ? 'Sahte okey' : `${TILE_COLORS[tileColor(t)]} ${tileNumber(t)}${okey !== undefined && isOkey(t, okey) ? ', okey' : ''}`;

/** The rack: two rows of eleven (wide enough to take a tile with a finger; fifteen tiles and the gaps fit). */
export const RACK_ROW = 11;
export const RACK_SLOTS = RACK_ROW * 2;
export type Rack = (number | null)[];
const empty = (): Rack => Array<number | null>(RACK_SLOTS).fill(null);

const order = (okey: number) => (a: number, b: number) =>
  Number(isOkey(a, okey)) - Number(isOkey(b, okey)) || faceOf(a, okey) - faceOf(b, okey) || a - b;

/** Lays the groups one after another with a gap between them; `wrap`: one that doesn't fit in the first row starts the second. Null when they don't fit. */
function place(groups: number[][], wrap: boolean): Rack | null {
  const slots = empty();
  let i = 0;
  for (const g of groups) {
    if (wrap && i < RACK_ROW && i > 0 && i + g.length > RACK_ROW) i = RACK_ROW;
    for (const t of g) {
      if (i >= RACK_SLOTS) return null;
      slots[i++] = t;
    }
    if (i % RACK_ROW !== 0) i++;
  }
  return slots;
}
/**
 * Groups with a gap between them; one that doesn't fit in the first row starts the second. When that doesn't fit (a long
 * group of loose tiles), the groups still keep their gaps and run on into the second row: the runs used to lose their
 * gaps then, and "Seri diz" looked as if it had found nothing.
 */
function layout(groups: number[][]): Rack {
  const full = groups.filter((g) => g.length);
  return place(full, true) ?? place(full, false) ?? [...full.flat(), ...empty()].slice(0, RACK_SLOTS);
}

/** Runs first, then groups, then what is left by colour; the okeys last. */
export function arrangeRuns(hand: readonly number[], okey: number): Rack {
  const sorted = [...hand].sort(order(okey));
  const wilds = sorted.filter((t) => isOkey(t, okey));
  let rest = sorted.filter((t) => !isOkey(t, okey));
  const sets: number[][] = [];
  const drop = (xs: number[]) => {
    sets.push(xs);
    rest = rest.filter((t) => !xs.includes(t));
  };
  for (let c = 0; c < 4; c++) {
    let seq: number[] = [];
    for (let n = 1; n <= 14; n++) {
      const face = c * 14 + (n === 14 ? 1 : n);
      // The 1 after 13 only closes a run, it doesn't start one.
      const taken = seq;
      const t = n === 14 && !seq.length ? undefined : rest.find((x) => faceOf(x, okey) === face && !taken.includes(x));
      if (t !== undefined) seq.push(t);
      if (t === undefined || n === 14) {
        if (seq.length >= 3) drop(seq);
        seq = [];
      }
    }
  }
  for (let n = 1; n <= 13; n++) {
    const group = [0, 1, 2, 3].flatMap((c) => rest.find((t) => faceOf(t, okey) === c * 14 + n) ?? []);
    if (group.length >= 3) drop(group);
  }
  return layout([...sets, rest, wilds]);
}

/** The same tiles side by side, pairs first; the okeys last. */
export function arrangePairs(hand: readonly number[], okey: number): Rack {
  const sorted = [...hand].sort(order(okey));
  const wilds = sorted.filter((t) => isOkey(t, okey));
  const rest = sorted.filter((t) => !isOkey(t, okey));
  const pairs: number[] = [];
  const single: number[] = [];
  for (let i = 0; i < rest.length; i++) {
    if (i + 1 < rest.length && faceOf(rest[i], okey) === faceOf(rest[i + 1], okey)) pairs.push(rest[i], rest[++i]);
    else single.push(rest[i]);
  }
  return [...pairs, ...single, ...wilds, ...empty()].slice(0, RACK_SLOTS);
}

/** Keeps my arrangement in step with the hand: what left goes, what came goes after the first row's tiles, else anywhere free. */
export function syncRack(rack: Rack, hand: readonly number[]): Rack {
  const next = empty().map((_, i) => {
    const t = rack[i] ?? null;
    return t !== null && hand.includes(t) ? t : null;
  });
  for (const t of hand) {
    if (next.includes(t)) continue;
    const lastInRow = next.slice(0, RACK_ROW).reduce<number>((m, x, i) => (x !== null ? i : m), -1);
    const at = lastInRow + 1 < RACK_ROW ? lastInRow + 1 : next.indexOf(null);
    if (at >= 0) next[at] = t;
  }
  return next;
}

/** Puts the tile of slot `from` in slot `to`: what is there moves aside in its row when it can, else they change places. */
export function moveOnRack(rack: Rack, from: number, to: number): Rack {
  if (from === to || to < 0 || to >= rack.length || rack[from] === null) return rack;
  const next = [...rack];
  const tile = next[from];
  next[from] = null;
  if (next[to] !== null) {
    const row = Math.floor(to / RACK_ROW) * RACK_ROW;
    let free = to + 1;
    while (free < row + RACK_ROW && next[free] !== null) free++;
    if (free < row + RACK_ROW) {
      for (let i = free; i > to; i--) next[i] = next[i - 1];
    } else {
      free = to - 1;
      while (free >= row && next[free] !== null) free--;
      if (free >= row) for (let i = free; i < to; i++) next[i] = next[i + 1];
      else next[from] = next[to];
    }
  }
  next[to] = tile;
  return next;
}
