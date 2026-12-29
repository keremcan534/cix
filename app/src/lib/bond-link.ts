// The bond line between two bonded people sitting side by side on the mics (components/room/room-bonds,
// docs/BAGLAR.md), from Lv1, drawn in two parts so it passes BEHIND both their frames with its mark IN FRONT of both
// (Güncelleme 7, madde 13: it ran over the left frame and under the right one). A row's seats are siblings drawn left
// to right, so:
//  - the LEFT seat draws the line first, before its own face: its frame covers the line's left end, and the right
//    seat, drawn later, covers its right end;
//  - the RIGHT seat draws the mark last, after its own face: nothing drawn later reaches it, so it is over both frames.
// The mark (components/bond-mark) is the bond kind's picture in a ring that grows with the level; the level itself is not written.
// A relationship's Çift mikrofon bağlantısı (Faz 5, from Kalp Lv4: the server says which seated people are such a
// couple) is this same line in its level's look, so it too is drawn ONLY between two partners side by side on one row:
// seats 3 and 4, never 1 and 30, nor across rows, nor from a row's end to the next row's start (the owners, 30 Nov
// 2026: with six or seven couples in a room, lines across the stage were a tangle). The row is the one the seats are
// really drawn in (the classic grid's columns, a layout's rows), which is where `next` / `prev` come from.
// Pure, so the tests check which seat draws what.
import { bondBetween, micLinkOf, type RoomBond } from '@/data/bonds';

/** The mark's size (px) between two faces `size` px across: half a face, 24–34 px (the old knot was 16). */
export const markSize = (size: number) => Math.max(24, Math.min(34, Math.round(size * 0.5)));

/**
 * What each Kalp Seviyesi shows between two partners on the mics (components/room/mic-heart): never less than the level
 * under it. `scale`: the heart's size (of markSize); `glow`: its light's reach; the rest, how many of each.
 */
export type HeartTier = { scale: number; glow: number; floats: number; beads: number; voiceBeads: number; rings: number; orbit: number; rays: number; burst: number };
const TIERS: readonly HeartTier[] = [
  { scale: 1, glow: 0.3, floats: 0, beads: 0, voiceBeads: 1, rings: 0, orbit: 0, rays: 0, burst: 4 },
  { scale: 1.02, glow: 0.36, floats: 1, beads: 0, voiceBeads: 1, rings: 0, orbit: 0, rays: 0, burst: 4 },
  { scale: 1.05, glow: 0.42, floats: 2, beads: 0, voiceBeads: 2, rings: 0, orbit: 0, rays: 0, burst: 5 },
  { scale: 1.08, glow: 0.48, floats: 2, beads: 1, voiceBeads: 2, rings: 0, orbit: 0, rays: 0, burst: 5 },
  { scale: 1.11, glow: 0.54, floats: 3, beads: 1, voiceBeads: 2, rings: 1, orbit: 0, rays: 0, burst: 6 },
  { scale: 1.14, glow: 0.6, floats: 3, beads: 1, voiceBeads: 3, rings: 1, orbit: 2, rays: 0, burst: 6 },
  { scale: 1.18, glow: 0.66, floats: 3, beads: 2, voiceBeads: 3, rings: 1, orbit: 3, rays: 0, burst: 7 },
  { scale: 1.22, glow: 0.72, floats: 4, beads: 2, voiceBeads: 3, rings: 2, orbit: 4, rays: 0, burst: 8 },
  { scale: 1.26, glow: 0.8, floats: 4, beads: 2, voiceBeads: 4, rings: 2, orbit: 5, rays: 3, burst: 9 },
  { scale: 1.32, glow: 0.9, floats: 5, beads: 3, voiceBeads: 4, rings: 2, orbit: 6, rays: 4, burst: 10 },
];
export const heartTier = (level: number): HeartTier => TIERS[Math.min(10, Math.max(1, Math.floor(level) || 1)) - 1];

/** A bond's stage, 1 to 10: a new emblem (bond-art) and a richer mic effect every two levels, Lv1–2 … Lv19–20. */
export const bondStage = (level: number) => Math.min(10, Math.max(1, Math.ceil((Number.isFinite(level) ? level : 1) / 2)));

/** The seat beside this one on the same mic row, and the gap between the two. */
export type Beside = { index: number; gap: number };
/**
 * `couple`: the relationship's mic link level (4–10) when the two are a linked couple (the server's list): the line is
 * drawn in that level's look; absent, the bond's own line.
 */
export type BondPart = { bond: RoomBond; gap: number; couple?: number };
/** Two partners the server says get the mic link, with its level (lib/live/relationships loadRoomCouples). */
export type SeatCouple = { a: string; b: string; level: number };

/** The couple of these two people, if they are one. */
export const coupleBetween = (couples: readonly SeatCouple[], x: string | null | undefined, y: string | null | undefined) =>
  x && y && x !== y ? (couples.find((c) => (c.a === x && c.b === y) || (c.a === y && c.b === x)) ?? null) : null;

/**
 * The line between two neighbouring seats: a couple's mic link (their relationship's bond, or one standing in for it
 * when the room's bond list leaves it out: the level then stays hidden), else the bond's own line (Lv1 on).
 */
function linkOf(list: readonly RoomBond[], couples: readonly SeatCouple[], x: string | null | undefined, y: string | null | undefined): { bond: RoomBond; couple?: number } | null {
  const c = coupleBetween(couples, x, y);
  if (c && x && y) return { bond: bondBetween(list, x, y) ?? { a: x, b: y, kind: 'cift', level: 0, rel: true, heart: null }, couple: c.level };
  const b = micLinkOf([...list], x, y);
  return b ? { bond: b } : null;
}

/**
 * What seat `i` draws of its neighbours' bond lines: `line`, the line to the seat after it (`next`), and `knot`, the mark
 * of the line from the seat before it (`prev`). Both need a bond with the mic reward (Lv1 on), or a linked couple
 * (`couples`), between the two seated people. With no `next` / `prev` (not side by side on a row) nothing is drawn.
 */
export function bondParts(
  list: readonly RoomBond[],
  seats: readonly (string | null)[],
  i: number,
  next?: Beside,
  prev?: Beside,
  couples: readonly SeatCouple[] = [],
): { line: BondPart | null; knot: BondPart | null } {
  const line = next ? linkOf(list, couples, seats[i], seats[next.index]) : null;
  const knot = prev ? linkOf(list, couples, seats[prev.index], seats[i]) : null;
  return { line: line && next ? { ...line, gap: next.gap } : null, knot: knot && prev ? { ...knot, gap: prev.gap } : null };
}

/** The classic grid's neighbours of seat `i` (`count` seats, `cols` to a row, the host's first): same row only. */
export const gridBeside = (i: number, count: number, cols: number): { next?: Beside; prev?: Beside } => ({
  next: cols > 1 && i + 1 < count && i % cols !== cols - 1 ? { index: i + 1, gap: 0 } : undefined,
  prev: cols > 1 && i > 0 && i < count && i % cols !== 0 ? { index: i - 1, gap: 0 } : undefined,
});

/** The room a couple room's own heart takes between its two main seats (components/room/stage-layout). */
export const PAIR_HEART = 30;

/**
 * A layout row's neighbours (the row's slots in drawing order, left to right): two mics side by side, the host's among
 * them when it stands in the row (mics 1 and 2: the owners, 30 Dec 2026), or a couple room's two main seats, with that
 * room's heart between them. A video tile has none: it cuts what passes its edge. `gap`: the row's gap between seats.
 */
export function rowBeside(row: readonly { index: number; kind: string }[], k: number, gap: number): { next?: Beside; prev?: Beside } {
  const beside = (x: (typeof row)[number] | undefined, y: (typeof row)[number] | undefined): Beside | undefined => {
    if (!x || !y || x.kind !== y.kind) return undefined;
    if (x.kind === 'mic') return { index: y.index, gap };
    return x.kind === 'main' ? { index: y.index, gap: PAIR_HEART + 2 * gap } : undefined;
  };
  return { next: beside(row[k], row[k + 1]), prev: beside(row[k], row[k - 1]) };
}

/**
 * The line's box inside the left seat (a face `size` px, row `gap`): from the edge of its face to the edge of the next
 * seat's face, through the faces' middle. `left` / `right` are shares of the seat's width (the next seat is as wide).
 */
export const lineBox = (size: number, gap: number) => ({ left: '50%' as const, right: '-50%' as const, top: size / 2 - 1.5, height: 3, marginLeft: size / 2 - 1, marginRight: size / 2 - 1 - gap });

/** The mark's box inside the right seat: in the middle of the gap between the two seats, on the faces' middle line. */
export const knotBox = (size: number, gap: number) => {
  const m = markSize(size);
  return { left: -gap / 2 - m / 2, top: size / 2 - m / 2, width: m, height: m };
};
