// Mic layout catalog ("Sahne Düzeni"). Modes and layouts are DATA: a new layout is one more line in
// LAYOUT_SPECS (or one more RoomLayout object from a panel) — no screen code changes. The renderer
// (components/room/stage-layout) draws any schema; the domain (lib/room-modes) validates every change.
//
// Similar Club stage layouts. Room levels are the starting values and use the room's own
// level (1–15, data/catalog roomLevel); "locked" is not stored, it is the room level being below
// minimumRoomLevel (or a feature the room doesn't have).

export type ModeId = 'audio' | 'video' | 'cinema' | 'couple';
export type TeamZone = 'red' | 'blue';
/** Features a layout can need; rooms list what they have (lib/room-modes StageInfo.features). */
export type RoomFeature = 'youtube' | 'camera';

export type RoomMode = {
  id: ModeId;
  name: string;
  /** Ionicons name for the tab. */
  icon: string;
  desc: string;
  /** Layouts of this mode have a shared content area (YouTube) — always shown, or only once a video is set. */
  content: 'none' | 'optional' | 'always';
  isEnabled: boolean;
  sortOrder: number;
};

/** A room camera's height in lines. */
export type CameraSize = 360 | 540 | 720;
/**
 * One mic slot. `index` is the presence seat index (lib/room-presence seats[index]); seat 0 is the room's
 * host seat as before. `area` 'side' puts the slot in a column next to the first stage row (big video + side mics).
 */
export type LayoutSlot = {
  index: number;
  area: 'stage' | 'side';
  row: number;
  col: number;
  /** mic = voice seat · video = camera tile (görüntülü yuva) · main = couple-room main participant. */
  kind: 'mic' | 'video' | 'main';
  host?: boolean;
  team?: TeamZone;
};
export type LayoutSchema = {
  /** Shared YouTube screen above the slots (Video: optional, Sinema Salonu: always). */
  content: { placement: 'top' } | null;
  slots: LayoutSlot[];
  /** Stage rows and the widest row (for sizing). */
  rows: number;
  columns: number;
  /** Couple pairs drawn linked (slot indexes). */
  pairs: [number, number][];
  /**
   * 'full' (Tam ekran; owners, 1 Jan 2027): the one camera is behind the whole room (components/room/full-camera). Every
   * other layout's cameras are tiles as big as the stage can give them (lib/camera-stage).
   */
  tile?: 'full';
};
export type RoomLayout = {
  id: string;
  modeId: ModeId;
  name: string;
  microphoneCapacity: number;
  minimumRoomLevel: number;
  layoutSchema: LayoutSchema;
  isPkLayout: boolean;
  requiresFeature?: RoomFeature;
  isEnabled: boolean;
  sortOrder: number;
};

export const ROOM_MODES: RoomMode[] = [
  { id: 'audio', name: 'Ses', icon: 'mic', desc: 'Yalnızca sesli mikrofonlar', content: 'none', isEnabled: true, sortOrder: 1 },
  // No shared YouTube screen here (the customer's note, 18 Nov): that is Sinema Salonu's.
  { id: 'video', name: 'Video', icon: 'videocam', desc: 'Görüntülü yuvalar ve mikrofonlar', content: 'none', isEnabled: true, sortOrder: 2 },
  { id: 'cinema', name: 'Sinema Salonu', icon: 'film', desc: 'Büyük ortak ekran (YouTube), altta mikrofonlar', content: 'always', isEnabled: true, sortOrder: 3 },
  { id: 'couple', name: 'Çift Odası', icon: 'heart', desc: 'İki ana katılımcı öne çıkar', content: 'none', isEnabled: true, sortOrder: 4 },
];

/**
 * Compact layout notation, compiled below into LayoutSchema. One string per stage row, one letter per slot:
 *   h host mic · m mic · H host video tile · v video tile · M main (couple) · r / b red / blue team mic
 * `side` lists slots shown in a column next to the first row. `pairs` links couple slots by index.
 */
type Spec = {
  id: string;
  mode: ModeId;
  level: number;
  rows: string[];
  side?: string;
  name?: string;
  pk?: boolean;
  pairs?: [number, number][];
  feature?: RoomFeature;
  tile?: LayoutSchema['tile'];
  enabled?: boolean;
};
const LAYOUT_SPECS: Spec[] = [
  // Ses
  { id: 'audio-2', mode: 'audio', level: 1, rows: ['hm'] },
  // The ones with `enabled: false` came with the app after 1.2.13 (owners, 1 Jan 2027): each opens once the panel's Oda
  // seviyeleri gives it a level (layoutsAt), its `level` here the one the owners approved.
  { id: 'audio-4', mode: 'audio', level: 1, rows: ['hmmm'], enabled: false },
  { id: 'audio-5-pk', mode: 'audio', level: 1, rows: ['h', 'mmmm'], pk: true },
  { id: 'audio-6', mode: 'audio', level: 1, rows: ['h', 'mmmmm'] },
  { id: 'audio-6-grid', mode: 'audio', level: 1, rows: ['hmm', 'mmm'] },
  { id: 'audio-6-team', mode: 'audio', level: 1, rows: ['rrr', 'bbb'], pk: true },
  { id: 'audio-8', mode: 'audio', level: 1, rows: ['hmmm', 'mmmm'], enabled: false },
  { id: 'audio-9-pk', mode: 'audio', level: 1, rows: ['h', 'mmmm', 'mmmm'], pk: true },
  { id: 'audio-9-team', mode: 'audio', level: 1, rows: ['h', 'rrrr', 'bbbb'], pk: true },
  { id: 'audio-11', mode: 'audio', level: 1, rows: ['h', 'mmmmm', 'mmmmm'] },
  { id: 'audio-11-team', mode: 'audio', level: 3, rows: ['h', 'rrrrr', 'bbbbb'], pk: true, enabled: false },
  { id: 'audio-12', mode: 'audio', level: 2, rows: ['hmmm', 'mmmm', 'mmmm'], enabled: false },
  { id: 'audio-12-team', mode: 'audio', level: 1, rows: ['rrrrrr', 'bbbbbb'], pk: true },
  { id: 'audio-13-pk', mode: 'audio', level: 4, rows: ['h', 'mmmm', 'mmmm', 'mmmm'], pk: true },
  { id: 'audio-14', mode: 'audio', level: 3, rows: ['hmmmm', 'mmmmm', 'mmmm'], enabled: false },
  { id: 'audio-15-team', mode: 'audio', level: 1, rows: ['h', 'rrrrrrr', 'bbbbbbb'], pk: true },
  { id: 'audio-15', mode: 'audio', level: 5, rows: ['hmmmm', 'mmmmm', 'mmmmm'] },
  { id: 'audio-16-pk', mode: 'audio', level: 6, rows: ['hmmm', 'mmmm', 'mmmm', 'mmmm'], pk: true },
  { id: 'audio-17-team', mode: 'audio', level: 5, rows: ['h', 'rrrr', 'rrrr', 'bbbb', 'bbbb'], pk: true, enabled: false },
  { id: 'audio-18', mode: 'audio', level: 5, rows: ['hmmmmm', 'mmmmmm', 'mmmmmm'], enabled: false },
  { id: 'audio-20', mode: 'audio', level: 7, rows: ['hmmmm', 'mmmmm', 'mmmmm', 'mmmmm'] },
  { id: 'audio-21', mode: 'audio', level: 6, rows: ['hmmmmmm', 'mmmmmmm', 'mmmmmmm'], enabled: false },
  { id: 'audio-21-team', mode: 'audio', level: 6, rows: ['h', 'rrrrr', 'rrrrr', 'bbbbb', 'bbbbb'], pk: true, enabled: false },
  { id: 'audio-24', mode: 'audio', level: 8, rows: ['hmmmmm', 'mmmmmm', 'mmmmmm', 'mmmmmm'] },
  { id: 'audio-25-team', mode: 'audio', level: 8, rows: ['h', 'rrrrrr', 'rrrrrr', 'bbbbbb', 'bbbbbb'], pk: true, enabled: false },
  { id: 'audio-27', mode: 'audio', level: 8, rows: ['hmmmmmm', 'mmmmmmm', 'mmmmmmm', 'mmmmmm'], enabled: false },
  { id: 'audio-30', mode: 'audio', level: 9, rows: ['hmmmmm', 'mmmmmm', 'mmmmmm', 'mmmmmm', 'mmmmmm'] },
  { id: 'audio-32', mode: 'audio', level: 10, rows: ['hmmmmmmm', 'mmmmmmmm', 'mmmmmmmm', 'mmmmmmmm'], enabled: false },
  { id: 'audio-35', mode: 'audio', level: 12, rows: ['hmmmmmm', 'mmmmmmm', 'mmmmmmm', 'mmmmmmm', 'mmmmmmm'], enabled: false },
  { id: 'audio-40', mode: 'audio', level: 14, rows: ['hmmmmmmm', 'mmmmmmmm', 'mmmmmmmm', 'mmmmmmmm', 'mmmmmmmm'], enabled: false },
  // Video: camera tiles are mic slots too (their holders speak), so they count in the capacity. From Lv.4 every room
  // level brings one more camera (owners, 30 Dec 2026): Lv.4 one … Lv.15 twelve (camerasAt).
  // Fewer mics, bigger cameras (owners, 1 Jan 2027). An app before 1.2.13 doesn't know them and shows the classic grid.
  { id: 'video-1-full', mode: 'video', level: 4, name: 'Tam ekran', rows: ['H'], feature: 'camera', tile: 'full' },
  { id: 'video-3-big', mode: 'video', level: 4, name: 'Büyük kamera', rows: ['H', 'mm'], feature: 'camera' },
  { id: 'video-4-big', mode: 'video', level: 5, name: 'Büyük kamera', rows: ['Hv', 'mm'], feature: 'camera' },
  { id: 'video-3-tiles', mode: 'video', level: 6, name: 'Büyük kamera', rows: ['H', 'vv'], feature: 'camera' },
  { id: 'video-4-tiles', mode: 'video', level: 7, name: 'Büyük kamera', rows: ['Hv', 'vv'], feature: 'camera' },
  { id: 'video-5', mode: 'video', level: 4, rows: ['H', 'mmmm'], feature: 'camera' },
  { id: 'video-6-side', mode: 'video', level: 4, rows: ['H'], side: 'mmmmm', feature: 'camera' },
  { id: 'video-8', mode: 'video', level: 4, rows: ['H', 'mmmm', 'mmm'], feature: 'camera' },
  { id: 'video-10-side', mode: 'video', level: 4, rows: ['H'], side: 'mmmmmmmmm', feature: 'camera' },
  { id: 'video-6-duo', mode: 'video', level: 5, rows: ['Hv', 'mmmm'], feature: 'camera' },
  { id: 'video-11', mode: 'video', level: 5, rows: ['Hv', 'mmmmm', 'mmmm'], feature: 'camera' },
  { id: 'video-7', mode: 'video', level: 6, rows: ['H', 'vv', 'mmmm'], feature: 'camera' },
  { id: 'video-12', mode: 'video', level: 6, rows: ['H', 'vv', 'mmmmm', 'mmmm'], feature: 'camera' },
  { id: 'video-8-quad', mode: 'video', level: 7, rows: ['Hv', 'vv', 'mmmm'], feature: 'camera' },
  { id: 'video-13', mode: 'video', level: 7, rows: ['Hv', 'vv', 'mmmmm', 'mmmm'], feature: 'camera' },
  { id: 'video-9-five', mode: 'video', level: 8, rows: ['Hv', 'vvv', 'mmmm'], feature: 'camera' },
  { id: 'video-10-six', mode: 'video', level: 9, rows: ['Hvv', 'vvv', 'mmmm'], feature: 'camera' },
  { id: 'video-15', mode: 'video', level: 9, rows: ['Hvv', 'vvv', 'mmmmm', 'mmmm'], feature: 'camera' },
  { id: 'video-12-seven', mode: 'video', level: 10, rows: ['Hvv', 'vvvv', 'mmmmm'], feature: 'camera' },
  { id: 'video-13-eight', mode: 'video', level: 11, rows: ['Hvvv', 'vvvv', 'mmmmm'], feature: 'camera' },
  { id: 'video-14-nine', mode: 'video', level: 12, rows: ['Hvv', 'vvv', 'vvv', 'mmmmm'], feature: 'camera' },
  { id: 'video-15-ten', mode: 'video', level: 13, rows: ['Hvv', 'vvv', 'vvvv', 'mmmmm'], feature: 'camera' },
  { id: 'video-15-eleven', mode: 'video', level: 14, rows: ['Hvv', 'vvvv', 'vvvv', 'mmmm'], feature: 'camera' },
  { id: 'video-15-twelve', mode: 'video', level: 15, rows: ['Hvvv', 'vvvv', 'vvvv', 'mmm'], feature: 'camera' },
  // Sinema Salonu: the screen is the content area; mics below.
  { id: 'cinema-2', mode: 'cinema', level: 2, rows: ['hm'], feature: 'youtube' },
  { id: 'cinema-3', mode: 'cinema', level: 2, rows: ['hmm'], feature: 'youtube' },
  { id: 'cinema-4', mode: 'cinema', level: 2, rows: ['hmmm'], feature: 'youtube' },
  { id: 'cinema-5', mode: 'cinema', level: 4, rows: ['hmmmm'], feature: 'youtube', enabled: false },
  { id: 'cinema-7', mode: 'cinema', level: 5, rows: ['hmmm', 'mmm'], feature: 'youtube' },
  { id: 'cinema-10', mode: 'cinema', level: 6, rows: ['hmmmm', 'mmmmm'], feature: 'youtube', enabled: false },
  { id: 'cinema-12', mode: 'cinema', level: 8, rows: ['hmmmmm', 'mmmmmm'], feature: 'youtube', enabled: false },
  // Çift Odası
  { id: 'couple-date', mode: 'couple', level: 1, name: 'Randevu', rows: ['h', 'MM', 'mm'], pairs: [[1, 2]] },
  { id: 'couple-wedding', mode: 'couple', level: 3, name: 'Düğün', rows: ['MM', 'mmmm', 'mmmm'], pairs: [[0, 1]] },
  { id: 'couple-engagement', mode: 'couple', level: 6, name: 'Nişan', rows: ['MM', 'mmmm', 'mmmm', 'mmmm'], pairs: [[0, 1]], enabled: false },
  { id: 'couple-ball', mode: 'couple', level: 9, name: 'Balo', rows: ['MM', 'mmmmmm', 'mmmmmm', 'mmmmmm'], pairs: [[0, 1]], enabled: false },
];

const KIND: Record<string, Pick<LayoutSlot, 'kind' | 'host' | 'team'>> = {
  h: { kind: 'mic', host: true },
  m: { kind: 'mic' },
  H: { kind: 'video', host: true },
  v: { kind: 'video' },
  M: { kind: 'main' },
  r: { kind: 'mic', team: 'red' },
  b: { kind: 'mic', team: 'blue' },
};

/** Compiles the notation into a schema: stage rows first (left to right, top to bottom), then the side column. */
export function compileSchema(rows: string[], side = '', mode: ModeId, pairs: [number, number][] = []): LayoutSchema {
  const slots: LayoutSlot[] = [];
  const add = (ch: string, area: LayoutSlot['area'], row: number, col: number) => {
    const k = KIND[ch];
    if (!k) throw new Error(`Bilinmeyen yuva harfi: ${ch}`);
    slots.push({ index: slots.length, area, row, col, ...k });
  };
  rows.forEach((r, row) => [...r].forEach((ch, col) => add(ch, 'stage', row, col)));
  [...side].forEach((ch, row) => add(ch, 'side', row, 0));
  const content = ROOM_MODES.find((m) => m.id === mode)!.content === 'none' ? null : ({ placement: 'top' } as const);
  return { content, slots, rows: rows.length, columns: Math.max(...rows.map((r) => r.length)), pairs };
}

const MODE_ORDER = Object.fromEntries(ROOM_MODES.map((m) => [m.id, m.sortOrder]));
export const ROOM_LAYOUTS: RoomLayout[] = LAYOUT_SPECS.map((s, i) => {
  const layoutSchema = { ...compileSchema(s.rows, s.side, s.mode, s.pairs), ...(s.tile && { tile: s.tile }) };
  return {
    id: s.id,
    modeId: s.mode,
    name: s.name ?? `${layoutSchema.slots.length} mikrofon`,
    microphoneCapacity: layoutSchema.slots.length,
    minimumRoomLevel: s.level,
    layoutSchema,
    isPkLayout: !!s.pk,
    requiresFeature: s.feature,
    isEnabled: s.enabled ?? true,
    sortOrder: MODE_ORDER[s.mode] * 1000 + i,
  };
});

/** The layouts with the levels the server says (data/room-level-values `layouts`; null: closed); one it doesn't name stays as compiled. */
export const layoutsAt = (levels: Record<string, number | null> | undefined): RoomLayout[] =>
  !levels
    ? ROOM_LAYOUTS
    : ROOM_LAYOUTS.map((l) => {
        const at = levels[l.id];
        return at === undefined ? l : at === null ? { ...l, isEnabled: false } : { ...l, isEnabled: true, minimumRoomLevel: at };
      });

/** A layout's camera tiles (görüntülü yuva). */
export const cameraCount = (l: RoomLayout) => l.layoutSchema.slots.filter((x) => x.kind === 'video').length;
/**
 * The lines a camera sends in this layout: what its tile can show. One fills the stage; two to six are half a screen wide
 * or a third; from seven on the others take the small picture anyway (lib/live/room-cams).
 */
export const cameraSize = (l: RoomLayout | undefined): CameraSize => {
  const cameras = l ? cameraCount(l) : 0;
  return cameras === 1 ? 720 : cameras >= 2 && cameras <= 6 ? 540 : 360;
};
/** The most cameras a room of `level` can have on its stage (0: none yet). */
export const camerasAt = (level: number, layouts: readonly RoomLayout[] = ROOM_LAYOUTS) => Math.max(0, ...layouts.filter((l) => l.isEnabled && l.minimumRoomLevel <= level).map(cameraCount));

/** Short description of a layout's shape, for cards and screen readers. */
export function layoutSummary(l: RoomLayout) {
  const s = l.layoutSchema.slots;
  const video = cameraCount(l);
  const red = s.filter((x) => x.team === 'red').length;
  const parts = [`${l.microphoneCapacity} mikrofon`];
  if (video) parts.push(`${video} görüntülü yuva`);
  if (s.some((x) => x.area === 'side')) parts.push('yan sütunda mikrofonlar');
  if (red) parts.push(`${red}'e ${s.filter((x) => x.team === 'blue').length} kırmızı-mavi takım bölgesi`);
  if (l.layoutSchema.pairs.length) parts.push('iki ana katılımcı yuvası');
  if (l.layoutSchema.content) parts.push('ortak YouTube ekranı');
  return parts.join(', ');
}
