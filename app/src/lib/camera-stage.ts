// A stage with camera seats (the Video layouts; owners, 1 Jan 2027: "kamera boyutları mümkün oldukça büyük olsun"): the
// pictures lie edge to edge right under the header, touching, with no frame or gap, and take every pixel the chat can
// spare; the mics under or beside them are smaller than a voice room's. Where each tile and each mic goes and how big it
// is, in px from the stage's top left. Pure numbers, unit tested; components/room/camera-stage draws them.
import type { LayoutSchema } from '@/data/room-layouts';
import { CELL_GAP, FACE_MIN, PK_LINE, STAGE_HEADROOM, bossHeight, hostFaceOf, seatHeight, type FitOpts, type Fitted } from '@/lib/seat-fit';

/** A mic's face here: smaller than a voice room's (FACE_STD), its name and the place a finger finds as big as there. */
const CAM_FACE = 38;
const CAM_FACE_NARROW = 34;
/** Under a picture one person was enlarged to. */
const BIG_FACE = 30;
/** Under this a tile is small: the chat then gives way from its two whole messages down to its least height. */
const TILE_GOOD = 130;
/** The least height of a tile: the seat of someone whose camera is off still fits it whole (lib/stage-rows tileSeat). */
export const TILE_LEAST = 86;
/** The room over a mic's face for its frame's crown (Seat roomTop), the same in every row: none of the shop's is cut. */
export const MIC_ROOM = 12;
const MIC_TOP = MIC_ROOM + CELL_GAP;
/** Between two rows of mics, and between two mics beside the picture (a points line more is over each face). */
const MIC_GAP = 6;
const SIDE_GAP = 2;
/** The width of a mic beside the picture. */
const SIDE_W = 60;
const MIC_MAX = 136;

export type TeamSide = 'red' | 'blue';
/** What stands on the stage: rows of camera seats, rows of mics, mics beside the picture; in a Takım PK each team's own. */
export type CamShape = {
  cams: number[][];
  mics: number[][];
  side: number[];
  /** The mics' face, where it isn't the usual one. */
  face?: number;
  teams?: Record<TeamSide, { cams: number[]; mics: number[] }>;
};
export type CamTile = { index: number; x: number; y: number; w: number; h: number };
/** A mic's cell: its face stands at the cell's top, `top` px of room over it. */
export type CamMic = { index: number; x: number; y: number; w: number; top: number; layer: number };
export type CamPlaces = { tiles: CamTile[]; mics: CamMic[]; /** The height the tiles fill. */ block: number; height: number };

export const isCameraStage = (s: LayoutSchema) => s.slots.some((x) => x.kind === 'video');

export function cameraShape(s: LayoutSchema): CamShape {
  const rows = (camera: boolean) =>
    [...Array(s.rows).keys()].map((r) => s.slots.filter((x) => x.area === 'stage' && x.row === r && (x.kind === 'video') === camera).map((x) => x.index)).filter((r) => r.length);
  return { cams: rows(true), mics: rows(false), side: s.slots.filter((x) => x.area === 'side').map((x) => x.index) };
}

/** One person enlarged on this phone: their seat is the whole stage, every mic keeps a place under it. */
export function bigShape(s: CamShape, index: number): CamShape {
  const side = Array.from({ length: Math.ceil(s.side.length / 5) }, (_, r) => s.side.slice(r * 5, r * 5 + 5));
  return { cams: [[index]], mics: [...s.mics, ...side], side: [], face: BIG_FACE };
}

/** A Takım PK: red on the left, blue on the right; an empty seat or someone in no team goes where fewer are. */
export function teamShape(s: CamShape, teamAt: (TeamSide | null | undefined)[]): CamShape {
  const split = (seats: number[]) => {
    const red = seats.filter((i) => teamAt[i] === 'red');
    const blue = seats.filter((i) => teamAt[i] === 'blue');
    for (const i of seats) if (!teamAt[i]) (blue.length < red.length ? blue : red).push(i);
    return { red, blue };
  };
  const cams = split(s.cams.flat());
  const mics = split([...s.mics.flat(), ...s.side]);
  return { ...s, teams: { red: { cams: cams.red, mics: mics.red }, blue: { cams: cams.blue, mics: mics.blue } } };
}

const widthOf = (width: number) => Math.min(width, 640);
/** Three cameras: the first full height on the left, the two others over each other on the right. */
const stacked = (s: CamShape) => s.cams.length === 2 && s.cams[0].length === 1 && s.cams[1].length === 2;
const sideCols = (s: CamShape) => (s.side.length > 5 ? 2 : 1);
const micsHeight = (rows: number, face: number) => (rows ? MIC_TOP + rows * seatHeight(face) + (rows - 1) * MIC_GAP : 0);
const sideHeight = (s: CamShape, face: number) => {
  const rows = Math.ceil(s.side.length / sideCols(s));
  return rows ? rows * seatHeight(face) + (rows - 1) * SIDE_GAP : 0;
};
const teamCols = (cams: number) => (cams > 3 ? 2 : 1);
const teamMicCols = (width: number) => Math.min(3, Math.floor(widthOf(width) / 2 / 58));
const teamMicRows = (mics: number[], width: number) => Math.ceil(mics.length / teamMicCols(width));
const sidesOf = (s: CamShape) => (s.teams ? [s.teams.red, s.teams.blue] : []);

const tileRows = (s: CamShape) => (s.teams ? Math.max(...sidesOf(s).map((t) => Math.ceil(t.cams.length / teamCols(t.cams.length)))) : s.cams.length);
/** The mics under the tiles. A team with no camera seat has its mics in its own empty half instead. */
const underHeight = (s: CamShape, width: number, face: number) => micsHeight(s.teams ? Math.max(...sidesOf(s).map((t) => (t.cams.length ? teamMicRows(t.mics, width) : 0))) : s.mics.length, face);

/**
 * The biggest tiles for `height`, then smaller mics when even the least tiles don't fit. `like`: the stage without its
 * boards, never grown past. `spare`: what the chat gives beyond `height` rather than leave the tiles small.
 */
export function fitCameras(s: CamShape, width: number, height: number, o: FitOpts = {}, like?: Fitted, spare = 0): Fitted {
  const boss = o.boss ? bossHeight() + 6 : 0;
  const rows = tileRows(s);
  const most = Math.min(s.face ?? (width < 340 ? CAM_FACE_NARROW : CAM_FACE), like?.face ?? CAM_FACE);
  let face = most;
  let tile = 0;
  for (; ; face--) {
    const under = underHeight(s, width, face);
    const beside = Math.max(s.teams ? 0 : sideHeight(s, face), ...sidesOf(s).map((t) => (t.cams.length ? 0 : micsHeight(teamMicRows(t.mics, width), face) - under)));
    const least = Math.max(TILE_LEAST, Math.ceil(beside / rows));
    const good = Math.max(TILE_GOOD, least);
    const room = height - boss - under;
    tile = Math.floor(room / rows);
    if (tile < good) tile = Math.min(good, Math.floor((room + spare) / rows));
    if (like?.tile) tile = Math.min(tile, like.tile);
    const fits = tile >= least;
    // Once the faces give way the tiles stay at their least, so a taller phone never has smaller ones.
    if (!fits || face < most) tile = least;
    if (fits || face <= FACE_MIN) break;
  }
  return { face, host: hostFaceOf(face), slot: micWidth(s, width), cols: 0, tile, height: boss + tile * rows + underHeight(s, width, face) };
}

const micWidth = (s: CamShape, width: number) => Math.max(40, Math.min(MIC_MAX, Math.floor((widthOf(width) - 8) / Math.max(3, ...s.mics.map((r) => r.length)))));

/** `rows` of tiles over a `w` × `h` box at `x`, edge to edge. */
function fill(rows: number[][], x: number, w: number, h: number): CamTile[] {
  const cut = (k: number, n: number, size: number) => Math.round((size * k) / n);
  return rows.flatMap((row, r) =>
    row.map((index, c) => {
      const left = cut(c, row.length, w);
      const top = cut(r, rows.length, h);
      return { index, x: x + left, y: top, w: cut(c + 1, row.length, w) - left, h: cut(r + 1, rows.length, h) - top };
    }),
  );
}
const chunks = (list: number[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, r) => list.slice(r * n, r * n + n));
/** Rows of mics from `y` down, each row in the middle of a `w` wide box at `x`. */
const micRows = (rows: number[][], x: number, w: number, y: number, cell: number, face: number, gap = MIC_GAP, top = MIC_ROOM): CamMic[] =>
  rows.flatMap((row, r) =>
    row.map((index, c) => ({ index, x: x + Math.floor((w - cell * row.length) / 2) + c * cell, y: y + r * (seatHeight(face) + gap), w: cell, top, layer: rows.length - r })),
  );

/** Where everything goes for the sizes fitCameras gave (the Patron seat's row over the stage isn't in it). */
export function placeCameras(s: CamShape, width: number, fit: Pick<Fitted, 'face' | 'tile'>): CamPlaces {
  const w = widthOf(width);
  const { face } = fit;
  const block = (fit.tile ?? TILE_LEAST) * tileRows(s);
  const height = block + underHeight(s, width, face);
  if (s.teams) {
    const half = Math.floor(w / 2);
    const cols = teamMicCols(width);
    const cell = Math.floor(half / cols);
    const at = sidesOf(s).map((t, k) => {
      const x = k * half;
      const wide = k ? w - half : half;
      const mine = chunks(t.mics, cols);
      // No camera seat: the mics stand in the middle of the team's half.
      const y = t.cams.length ? block + MIC_TOP : Math.max(MIC_TOP, Math.floor((height - micsHeight(mine.length, face)) / 2) + MIC_TOP);
      return { tiles: fill(chunks(t.cams, teamCols(t.cams.length)), x, wide, block), mics: micRows(mine, x, wide, y, cell, face) };
    });
    return { tiles: at.flatMap((a) => a.tiles), mics: at.flatMap((a) => a.mics), block, height };
  }
  const cols = sideCols(s);
  const sideW = s.side.length ? SIDE_W * cols : 0;
  const tiles = stacked(s) ? [...fill([s.cams[0]], 0, Math.floor(w / 2), block), ...fill(s.cams[1].map((i) => [i]), Math.floor(w / 2), w - Math.floor(w / 2), block)] : fill(s.cams, 0, w - sideW, block);
  const sideY = Math.max(0, Math.floor((block - sideHeight(s, face)) / 2));
  const sideTop = Math.min(MIC_ROOM, sideY + STAGE_HEADROOM - CELL_GAP, SIDE_GAP + PK_LINE - CELL_GAP);
  return {
    tiles,
    mics: [...micRows(s.mics, 0, w, block + MIC_TOP, micWidth(s, width), face), ...micRows(chunks(s.side, cols), w - sideW, sideW, sideY, SIDE_W, face, SIDE_GAP, sideTop)],
    block,
    height,
  };
}
