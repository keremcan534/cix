// Where the stage's seats sit and how much room each face has above it for its frame's crown (lib/seat-cell seatRoom):
// the classic grid's rows, a chosen layout's rows (data/room-layouts; components/room/stage-layout draws them) and the
// seat on a camera tile whose camera is off (the other places of a stage with cameras: lib/camera-stage). The rule: every row of seats, the first one included, has a row's
// room above its faces (lib/seat-fit SEAT_TOP), so the same frame is as big on every row and nothing is cut under a
// board; a row higher on the screen is drawn over the rows under it (its names and points pills over a
// lower crown's tip). Pure numbers, unit tested; live-room and stage-layout draw with them.
import type { LayoutSchema } from '@/data/room-layouts';
import { BOARD_GAP, PK_LINE, ROW_GAP, SEAT_TOP, STAGE_HEADROOM, STAGE_PAD_TOP, drawnRows, seatHeight } from '@/lib/seat-fit';

/** What is over the stage's first row: the Patron seat's row, a board or banner (FitStage measures them), a layout. */
export type StageTopOpts = { boss?: boolean; boards?: boolean; layout?: boolean };

/**
 * The px really free above the stage's first row of faces as the room lays it out: under the Patron seat its points
 * line and the gap under it (the classic grid's row gap; a layout's top padding); under a board the gap under the
 * boards and the stage's top padding; else that padding and the stage's headroom over it (components/room/fit-stage).
 */
export function firstRowRoom({ boss, boards, layout }: StageTopOpts): number {
  if (boss) return PK_LINE + (layout ? STAGE_PAD_TOP : ROW_GAP);
  return STAGE_PAD_TOP + (boards ? BOARD_GAP : STAGE_HEADROOM);
}

/** What the first row's seats are told (Seat roomTop): a row's room, or less where the stage really has less. */
export const stageTop = (o: StageTopOpts) => Math.min(SEAT_TOP, firstRowRoom(o));

/** A seat's or a row's place: the px free above its faces (Seat roomTop) and its stacking (zIndex; higher is over). */
export type RowPlace = { top: number; layer: number };

/** Seat `i` of the classic grid's `count` mics, `cols` to a row, under a stage whose first row has `first` above it. */
export function gridPlace(i: number, cols: number, count: number, first: number): RowPlace {
  const row = Math.floor(i / cols);
  return { top: row === 0 ? first : SEAT_TOP, layer: Math.ceil(count / cols) - row };
}

/** A layout's stage row as drawn: its number and its place. */
export type LayoutRow = RowPlace & { row: number };

/** A layout's rows that hold seats, top to bottom, under a stage whose first row has `first` above its faces. */
export function layoutRows(s: LayoutSchema, first: number): LayoutRow[] {
  const drawn = drawnRows(s);
  return drawn.map((row, k) => ({ row, top: k === 0 ? first : SEAT_TOP, layer: drawn.length - k }));
}

/** The least room above a camera-off tile's face, should a tile be too short for a row's (SEAT_TOP). */
export const TILE_TOP_MIN = 16;
/** The camera-off tile's face: at most as big as a host's, at least this. */
const TILE_FACE = { min: 32, max: 72 } as const;

/** Where a seat goes on a video tile: its slot's width, its face, the room above its face and its top in the tile. */
export type TileSeat = { width: number; size: number; top: number; y: number };

/**
 * The seat on a `w` × `h` video tile with the camera off: the biggest face (from 72 down to 32, and 40 px narrower than
 * the tile) that leaves a row's room above it (SEAT_TOP; TILE_TOP_MIN on a tile too short for that) inside the tile,
 * so its frame is as big as on a row and the tile cuts nothing of it. The room over the face and the seat under it
 * stand in the tile's middle: `y` is the seat's top in the tile, `top` all the room over its face.
 */
export function tileSeat(w: number, h: number): TileSeat {
  const inner = h;
  const most = Math.max(TILE_FACE.min, Math.min(TILE_FACE.max, Math.floor(Math.min(w, h) - 40)));
  const face = (top: number) => {
    for (let size = most; size >= TILE_FACE.min; size--) if (top + seatHeight(size) <= inner) return size;
    return 0;
  };
  const want = face(SEAT_TOP) ? SEAT_TOP : TILE_TOP_MIN;
  const size = face(want) || TILE_FACE.min;
  const y = Math.max(0, Math.floor((inner - want - seatHeight(size)) / 2) + want);
  return { width: w - 8, size, top: y, y };
}
