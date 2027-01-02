// What each room level gives as the owners set it in the finance panel (Oda seviyeleri; server/api/room-level-rules.mjs,
// the catalog's `rooms`), for everything that looks a level's value up: the DJ and classic mic counts and the password's
// level (data/catalog), the stage layouts (lib/room-modes), the level names (lib/room-level-theme), the free seat colors
// and the room card's frame. Until the catalog came, from an older server and in the demo each field is absent and its
// reader's compiled value stands. lib/live/catalog-live sets it. Pure: no React, no network.

/** A level (1–15), or null: closed, no room has it. */
export type OpenLevel = number | null;
/** A room's frames in the room list: around its picture, and around its whole card (`satir-`). */
export const COVER_FRAMES = ['altin', 'yakut', 'efsane'] as const;
export const ROW_FRAMES = ['satir-kristal', 'satir-zirve', 'satir-kraliyet', 'satir-anka'] as const;
export type CoverFrame = (typeof COVER_FRAMES)[number];
export type RowFrame = (typeof ROW_FRAMES)[number];
export type RoomFrame = CoverFrame | RowFrame;
const ROOM_FRAMES: readonly string[] = [...COVER_FRAMES, ...ROW_FRAMES];
export type RoomRight = 'boss' | 'mic' | 'lock' | 'title' | 'ownbg' | 'cover' | 'celebrate';
export type RoomLevelValues = {
  /** One per level (15 each). */
  names?: string[];
  djs?: number[];
  supers?: number[];
  mics?: number[];
  seatColors?: number[];
  agencyMics?: number;
  /** By id: the level a stage layout or an event theme opens at. */
  layouts?: Record<string, OpenLevel>;
  themes?: Record<string, OpenLevel>;
  rights?: Partial<Record<RoomRight, OpenLevel>>;
  frames?: { id: RoomFrame; level: OpenLevel }[];
};

const LEVELS = 15;
const RIGHTS: RoomRight[] = ['boss', 'mic', 'lock', 'title', 'ownbg', 'cover', 'celebrate'];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const whole = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : null);
const perLevel = (v: unknown, min: number, max: number): number[] | undefined =>
  Array.isArray(v) && v.length === LEVELS && v.every((n) => whole(n, min, max) !== null) ? (v as number[]) : undefined;
const isOpenLevel = (v: unknown): v is OpenLevel => v === null || whole(v, 1, LEVELS) !== null;
const opensOf = (v: unknown): Record<string, OpenLevel> | undefined => {
  const out = Object.fromEntries(Object.entries(obj(v)).filter((e): e is [string, OpenLevel] => /^[a-z0-9-]{1,40}$/.test(e[0]) && isOpenLevel(e[1])));
  return Object.keys(out).length ? out : undefined;
};

/** The catalog's `rooms`, each field only when sound; an older server's has none of them. */
export function parseRoomLevelValues(x: unknown): RoomLevelValues {
  const r = obj(x);
  const names = Array.isArray(r.names) && r.names.length === LEVELS && r.names.every((n) => typeof n === 'string' && !!n.trim() && n.length <= 40) ? (r.names as string[]) : undefined;
  const rights = obj(r.rights);
  const frames = Array.isArray(r.frames)
    ? r.frames.map(obj).filter((f): f is { id: RoomFrame; level: OpenLevel } => ROOM_FRAMES.includes(f.id as RoomFrame) && isOpenLevel(f.level)).map((f) => ({ id: f.id, level: f.level }))
    : undefined;
  const given = Object.fromEntries(RIGHTS.filter((k) => Object.hasOwn(rights, k) && isOpenLevel(rights[k])).map((k) => [k, rights[k]]));
  const all: RoomLevelValues = {
    names,
    djs: perLevel(r.djs, 1, 1_000),
    supers: perLevel(r.supers, 1, 1_000),
    mics: perLevel(r.mics, 1, 15),
    seatColors: perLevel(r.seatColors, 0, 1_000),
    agencyMics: whole(r.agencyMics, 1, 15) ?? undefined,
    layouts: opensOf(r.layouts),
    themes: opensOf(r.themes),
    rights: Object.keys(given).length ? given : undefined,
    frames,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined));
}

let values: RoomLevelValues = {};
const listeners = new Set<(v: RoomLevelValues) => void>();
export const roomLevelValues = () => values;
export function setRoomLevelValues(next: RoomLevelValues | null) {
  values = next ?? {};
  listeners.forEach((l) => l(values));
}
/** Hears every change (lib/room-modes: the layouts' levels). */
export const onRoomLevelValues = (fn: (v: RoomLevelValues) => void) => void listeners.add(fn);

const at = (list: number[] | undefined, level: number) => list?.[Math.min(Math.max(Math.floor(level) || 1, 1), LEVELS) - 1];
export const djsAt = (level: number) => at(values.djs, level);
/** Süper Yönetici a room of `level` may have; undefined while the server hasn't said. */
export const supersAt = (level: number) => at(values.supers, level);
export const micsAt = (level: number) => at(values.mics, level);
/** Seat colors a room of `level` may have free at a time (0: none). */
export const freeSeatColorsAt = (level: number) => at(values.seatColors, level) ?? 0;
/** The level a right opens at: null closed; `compiled` while the server hasn't said. */
export const rightLevel = (right: RoomRight, compiled: OpenLevel): OpenLevel => {
  const v = values.rights?.[right];
  return v === undefined ? compiled : v;
};
export const rightOpen = (right: RoomRight, compiled: OpenLevel, level: number) => {
  const from = rightLevel(right, compiled);
  return from !== null && level >= from;
};
/** The frame of `kinds` a room of `level` wears: the one that opens last of those it has; null: none. */
function frameAt<F extends RoomFrame>(kinds: readonly F[], level: number): F | null {
  const open = (values.frames ?? []).filter((f): f is { id: F; level: OpenLevel } => (kinds as readonly string[]).includes(f.id) && f.level !== null && level >= f.level);
  return open.reduce<(typeof open)[number] | null>((best, f) => (!best || (f.level as number) >= (best.level as number) ? f : best), null)?.id ?? null;
}
export const coverFrameAt = (level: number) => frameAt(COVER_FRAMES, level);
export const rowFrameAt = (level: number) => frameAt(ROW_FRAMES, level);
