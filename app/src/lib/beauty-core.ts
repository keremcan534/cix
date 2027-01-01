// Güzellik ve filtre (docs/GUZELLIK.md), the pure part: every setting with its place in the native engine's list
// (modules/similar-beauty/cpp/sb_params.h, kept equal by tests/beauty.test.ts), the colour looks, the ready sets and what
// is kept on this phone. No React and no native code here.

/** The rows of the Güzellik tab, in their order. */
export const GROUPS = ['Cilt', 'Yüz', 'Göz', 'Burun', 'Ağız', 'Görüntü'] as const;
export type Group = (typeof GROUPS)[number];

type Item = { id: string; name: string; group: Group; /** From -100 to 100, 0 in the middle; else 0 to 100. */ both?: true };
/** The order is the native engine's: a new one goes to the end of ENGINE_ORDER (and of sb_params.h). */
const LIST = [
  { id: 'smooth', name: 'Cilt yumuşatma', group: 'Cilt' },
  { id: 'whiten', name: 'Beyazlatma', group: 'Cilt' },
  { id: 'glow', name: 'Parlatma', group: 'Cilt' },
  { id: 'darkCircles', name: 'Göz altı', group: 'Cilt' },
  { id: 'smileLines', name: 'Gülüş çizgileri', group: 'Cilt' },
  { id: 'slimFace', name: 'İnce yüz', group: 'Yüz' },
  { id: 'graceful', name: 'Zarif yüz', group: 'Yüz' },
  { id: 'smallFace', name: 'Küçük yüz', group: 'Yüz' },
  { id: 'narrowFace', name: 'Dar yüz', group: 'Yüz' },
  { id: 'smallHead', name: 'Küçük kafa', group: 'Yüz' },
  { id: 'cheekbones', name: 'Elmacık kemiği', group: 'Yüz' },
  { id: 'cheeks', name: 'Yanaklar', group: 'Yüz' },
  { id: 'jaw', name: 'Alt çene', group: 'Yüz' },
  { id: 'chin', name: 'Çene ucu', group: 'Yüz', both: true },
  { id: 'forehead', name: 'Alın', group: 'Yüz', both: true },
  { id: 'hairline', name: 'Saç çizgisi', group: 'Yüz', both: true },
  { id: 'midface', name: 'Orta yüz', group: 'Yüz', both: true },
  { id: 'bigEyes', name: 'Büyük gözler', group: 'Göz' },
  { id: 'roundEyes', name: 'Yuvarlak gözler', group: 'Göz' },
  { id: 'brightEyes', name: 'Parlak bakış', group: 'Göz' },
  { id: 'eyeDistance', name: 'Göz aralığı', group: 'Göz', both: true },
  { id: 'eyeLift', name: 'Göz yüksekliği', group: 'Göz', both: true },
  { id: 'eyeTilt', name: 'Göz eğimi', group: 'Göz', both: true },
  { id: 'innerCorner', name: 'İç köşe', group: 'Göz' },
  { id: 'outerCorner', name: 'Dış köşe', group: 'Göz' },
  { id: 'noseSlim', name: 'İnce burun', group: 'Burun' },
  { id: 'noseLength', name: 'Burun boyu', group: 'Burun', both: true },
  { id: 'noseLift', name: 'Burun kaldırma', group: 'Burun' },
  { id: 'lips', name: 'Dudak dolgunluğu', group: 'Ağız', both: true },
  { id: 'smile', name: 'Gülümseme', group: 'Ağız' },
  { id: 'teeth', name: 'Beyaz diş', group: 'Ağız' },
  { id: 'brightness', name: 'Aydınlık', group: 'Görüntü', both: true },
  { id: 'contrast', name: 'Kontrast', group: 'Görüntü', both: true },
  { id: 'saturation', name: 'Doygunluk', group: 'Görüntü', both: true },
  { id: 'sharpness', name: 'Keskinlik', group: 'Görüntü' },
  { id: 'clarity', name: 'Netlik', group: 'Görüntü' },
  { id: 'denoise', name: 'Kumlanma giderme', group: 'Görüntü' },
  { id: 'tint', name: 'Renk düzeltme', group: 'Görüntü', both: true },
  { id: 'temperature', name: 'Sıcak / soğuk', group: 'Görüntü', both: true },
  { id: 'bgBlur', name: 'Arka plan bulanıklığı', group: 'Görüntü' },
] as const satisfies readonly Item[];

export type BeautyId = (typeof LIST)[number]['id'];
export type BeautyItem = Item & { id: BeautyId };
export const ITEMS: readonly BeautyItem[] = LIST;
export const itemOf = (id: BeautyId) => ITEMS.find((i) => i.id === id)!;

// --- Filtre: the colour looks --------------------------------------------------------------------------------------

export const LOOK_GROUPS = ['Doğal', 'Sıcak', 'Pembe', 'Soğuk', 'Sinema', 'Siyah beyaz'] as const;
export type LookGroup = (typeof LOOK_GROUPS)[number];

/** A look's numbers in the order the native engine reads them (cpp/sb_look.cpp): 0 everywhere changes nothing. */
export const GRADE = ['light', 'contrast', 'saturation', 'warm', 'tint', 'fade', 'soft', 'shadowR', 'shadowG', 'shadowB', 'highR', 'highG', 'highB', 'mono', 'gamma', 'greens', 'blues', 'reds'] as const;
type Grade = Partial<Record<(typeof GRADE)[number], number>>;
type LookRow = { id: string; name: string; group: LookGroup; grade: Grade };

const LOOK_LIST = [
  { id: 'berrak', name: 'Berrak', group: 'Doğal', grade: { light: 0.06, contrast: 0.12, saturation: 0.08, gamma: 0.05 } },
  { id: 'canli', name: 'Capcanlı', group: 'Doğal', grade: { contrast: 0.16, saturation: 0.32, light: 0.03 } },
  { id: 'sakin', name: 'Sakin', group: 'Doğal', grade: { contrast: -0.12, saturation: -0.18, fade: 0.18, soft: 0.2 } },
  { id: 'aydinlik', name: 'Gün ışığı', group: 'Doğal', grade: { light: 0.14, gamma: 0.14, contrast: 0.04, soft: 0.3 } },
  { id: 'porselen', name: 'Porselen', group: 'Doğal', grade: { gamma: 0.18, saturation: -0.1, tint: 0.05, warm: -0.06, soft: 0.35, reds: 0.12 } },
  { id: 'havadar', name: 'Havadar', group: 'Doğal', grade: { gamma: 0.12, fade: 0.22, saturation: -0.06, warm: -0.08, highB: 0.12, soft: 0.25 } },

  { id: 'bal', name: 'Bal', group: 'Sıcak', grade: { warm: 0.3, saturation: 0.08, gamma: 0.06, highR: 0.12, highG: 0.06 } },
  { id: 'gun-batimi', name: 'Gün batımı', group: 'Sıcak', grade: { warm: 0.34, contrast: 0.08, shadowR: 0.16, shadowB: 0.1, highR: 0.2, highG: 0.08, saturation: 0.1 } },
  { id: 'kehribar', name: 'Kehribar', group: 'Sıcak', grade: { warm: 0.46, tint: -0.04, contrast: 0.12, shadowR: 0.14, shadowG: 0.05, saturation: -0.05, blues: -0.3 } },
  { id: 'seftali', name: 'Şeftali', group: 'Sıcak', grade: { warm: 0.16, tint: 0.1, gamma: 0.12, soft: 0.25, fade: 0.1, highR: 0.14, highG: 0.05 } },
  { id: 'col', name: 'Çöl', group: 'Sıcak', grade: { warm: 0.24, saturation: -0.22, contrast: 0.1, fade: 0.16, greens: -0.4, shadowR: 0.08 } },
  { id: 'kahve', name: 'Kahve', group: 'Sıcak', grade: { warm: 0.2, saturation: -0.3, contrast: 0.14, shadowR: 0.2, shadowG: 0.08, light: -0.03, gamma: 0.04 } },

  { id: 'gul', name: 'Gül', group: 'Pembe', grade: { tint: 0.2, gamma: 0.08, highR: 0.12, highB: 0.06, soft: 0.2 } },
  { id: 'kiraz', name: 'Kiraz', group: 'Pembe', grade: { tint: 0.22, contrast: 0.14, saturation: 0.16, reds: 0.25, shadowR: 0.1 } },
  { id: 'pamuk-seker', name: 'Pamuk şeker', group: 'Pembe', grade: { tint: 0.2, gamma: 0.16, fade: 0.24, highR: 0.12, highB: 0.16, shadowB: 0.14, soft: 0.3, saturation: 0.05 } },
  { id: 'dut', name: 'Dut', group: 'Pembe', grade: { tint: 0.26, warm: -0.1, contrast: 0.16, shadowR: 0.16, shadowB: 0.2, saturation: 0.05 } },
  { id: 'allik', name: 'Allık', group: 'Pembe', grade: { tint: 0.12, warm: 0.08, gamma: 0.1, reds: 0.3, soft: 0.25 } },
  { id: 'leylak', name: 'Leylak', group: 'Pembe', grade: { tint: 0.2, warm: -0.2, gamma: 0.08, highB: 0.16, highR: 0.06, shadowB: 0.12, fade: 0.1 } },

  { id: 'buz', name: 'Buz', group: 'Soğuk', grade: { warm: -0.28, gamma: 0.12, saturation: -0.12, highB: 0.14, soft: 0.2 } },
  { id: 'deniz', name: 'Deniz', group: 'Soğuk', grade: { warm: -0.2, tint: -0.12, contrast: 0.1, shadowG: 0.1, shadowB: 0.16, blues: 0.3 } },
  { id: 'kutup', name: 'Kutup', group: 'Soğuk', grade: { warm: -0.36, contrast: 0.16, saturation: -0.24, light: 0.04, highB: 0.1 } },
  { id: 'bulutlu', name: 'Bulutlu', group: 'Soğuk', grade: { warm: -0.12, contrast: -0.1, saturation: -0.28, fade: 0.2, soft: 0.2 } },
  { id: 'gece-mavisi', name: 'Gece mavisi', group: 'Soğuk', grade: { warm: -0.22, contrast: 0.22, light: -0.04, shadowB: 0.26, shadowG: 0.04, highR: 0.06, saturation: -0.05 } },
  { id: 'nane', name: 'Nane', group: 'Soğuk', grade: { tint: -0.18, warm: -0.06, gamma: 0.1, fade: 0.18, shadowG: 0.12, shadowB: 0.08, saturation: -0.08 } },

  { id: 'sinema', name: 'Sinema', group: 'Sinema', grade: { contrast: 0.18, shadowG: 0.08, shadowB: 0.18, highR: 0.18, highG: 0.07, saturation: 0.02, greens: -0.3, blues: 0.3 } },
  { id: 'sehir', name: 'Şehir', group: 'Sinema', grade: { contrast: 0.24, saturation: -0.26, shadowB: 0.1, highR: 0.08, fade: 0.06 } },
  { id: 'retro', name: 'Retro', group: 'Sinema', grade: { fade: 0.3, warm: 0.18, saturation: -0.14, shadowB: 0.24, highR: 0.14, highG: 0.1, contrast: 0.06 } },
  { id: 'film', name: 'Analog', group: 'Sinema', grade: { fade: 0.14, contrast: 0.16, soft: 0.35, shadowG: 0.06, highR: 0.08, highG: 0.04, saturation: -0.08, greens: -0.2 } },
  { id: 'kaset', name: 'Kaset', group: 'Sinema', grade: { fade: 0.26, saturation: 0.18, tint: 0.1, shadowR: 0.12, shadowB: 0.16, highG: 0.08, contrast: 0.04 } },
  { id: 'neon', name: 'Neon', group: 'Sinema', grade: { contrast: 0.24, saturation: 0.28, shadowB: 0.28, shadowR: 0.12, highR: 0.12, highB: 0.12, tint: 0.08 } },

  { id: 'siyah-beyaz', name: 'Siyah beyaz', group: 'Siyah beyaz', grade: { mono: 1, contrast: 0.12, gamma: 0.05 } },
  { id: 'komur', name: 'Kömür', group: 'Siyah beyaz', grade: { mono: 1, contrast: 0.42, light: -0.02 } },
  { id: 'gumus', name: 'Gümüş', group: 'Siyah beyaz', grade: { mono: 1, gamma: 0.18, soft: 0.3, shadowB: 0.06, fade: 0.08 } },
  { id: 'duman', name: 'Duman', group: 'Siyah beyaz', grade: { mono: 1, fade: 0.34, contrast: -0.08 } },
  { id: 'sepya', name: 'Sepya', group: 'Siyah beyaz', grade: { mono: 1, shadowR: 0.5, shadowG: 0.2, highR: 0.5, highG: 0.26, contrast: 0.06, fade: 0.08 } },
  { id: 'ay-isigi', name: 'Mehtap', group: 'Siyah beyaz', grade: { mono: 0.86, warm: -0.24, contrast: 0.18, shadowB: 0.22, gamma: 0.06 } },
] as const satisfies readonly LookRow[];

export type LookId = (typeof LOOK_LIST)[number]['id'];
export type Look = LookRow & { id: LookId };
export const LOOKS: readonly Look[] = LOOK_LIST;
export const lookOf = (id: string | null): Look | null => LOOKS.find((l) => l.id === id) ?? null;
export const gradeNumbers = (g: Grade): number[] => GRADE.map((k) => g[k] ?? 0);
/** A look put on the first time comes at this strength; each one keeps its own after that. */
export const LOOK_STRENGTH = 60;

// --- What is kept --------------------------------------------------------------------------------------------------

export type BeautyState = {
  /** Only what isn't 0. */
  values: Partial<Record<BeautyId, number>>;
  look: LookId | null;
  /** The strength each look was left at. */
  strengths: Partial<Record<LookId, number>>;
  /** The strength each ready set was left at, once its slider was moved. */
  sets?: Partial<Record<SetId, number>>;
  /** Yakınlaştır: how many times nearer, when it isn't 1. */
  zoom?: number;
};
export const EMPTY: BeautyState = { values: {}, look: null, strengths: {} };

export const clampValue = (id: BeautyId, v: number) => {
  const n = Number.isFinite(v) ? Math.round(v) : 0;
  return Math.max(itemOf(id).both ? -100 : 0, Math.min(100, n));
};
export function withValue(s: BeautyState, id: BeautyId, v: number): BeautyState {
  const n = clampValue(id, v);
  const { [id]: _was, ...rest } = s.values;
  return { ...s, values: n === 0 ? (rest as BeautyState['values']) : { ...rest, [id]: n } };
}
export const withLook = (s: BeautyState, look: LookId | null): BeautyState => ({ ...s, look });
export const withLookStrength = (s: BeautyState, look: LookId, v: number): BeautyState => ({ ...s, strengths: { ...s.strengths, [look]: Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? v : LOOK_STRENGTH))) } });
export const lookStrength = (s: BeautyState, look: LookId) => s.strengths[look] ?? LOOK_STRENGTH;

/** One-tap sets: they change the Güzellik tab only; the filter stays as it is. */
export const SETS = [
  { id: 'dogal', name: 'Doğal', values: { smooth: 38, whiten: 10, glow: 10, darkCircles: 22, brightEyes: 12 } },
  { id: 'taze', name: 'Taze', values: { smooth: 50, whiten: 20, glow: 18, darkCircles: 40, smileLines: 22, slimFace: 14, bigEyes: 12, brightEyes: 22, teeth: 20 } },
  { id: 'isiltili', name: 'Işıltılı', values: { smooth: 62, whiten: 27, glow: 34, darkCircles: 52, smileLines: 35, slimFace: 24, graceful: 16, bigEyes: 22, noseSlim: 16, brightEyes: 34, teeth: 32, clarity: 12 } },
  { id: 'sahne', name: 'Sahne', values: { smooth: 72, whiten: 32, glow: 30, darkCircles: 62, smileLines: 48, slimFace: 34, graceful: 24, jaw: 22, bigEyes: 32, noseSlim: 26, lips: 14, brightEyes: 44, teeth: 42, contrast: 10, saturation: 10, bgBlur: 35 } },
] as const satisfies readonly { id: string; name: string; values: BeautyState['values'] }[];
export type SetId = (typeof SETS)[number]['id'];
/** A ready set at `strength` (100: as it is listed), in place of whatever the Güzellik tab was at. */
export function withSet(s: BeautyState, id: SetId, strength = 100): BeautyState {
  const listed: BeautyState['values'] = SETS.find((x) => x.id === id)!.values;
  const values: BeautyState['values'] = {};
  for (const i of ITEMS) {
    const v = clampValue(i.id, ((listed[i.id] ?? 0) * strength) / 100);
    if (v !== 0) values[i.id] = v;
  }
  return { ...s, values };
}

/** Yakınlaştır: from the whole picture (1) to three times, in tenths. */
export const ZOOM_MOST = 3;
export function withZoom(s: BeautyState, v: number): BeautyState {
  const { zoom: _was, ...rest } = s;
  const n = Math.round(Math.max(1, Math.min(ZOOM_MOST, Number.isFinite(v) ? v : 1)) * 10) / 10;
  return n === 1 ? rest : { ...rest, zoom: n };
}
export const zoomOf = (s: BeautyState) => s.zoom ?? 1;

const sameValues = (a: BeautyState['values'], b: BeautyState['values']) => ITEMS.every((i) => (a[i.id] ?? 0) === (b[i.id] ?? 0));
/** The set the values are exactly at now, for its mark in the row, and how strong. */
export function setOf(s: BeautyState): { id: SetId; strength: number } | null {
  const smooth = s.values.smooth ?? 0;
  if (!smooth) return null;
  for (const x of SETS)
    for (let k = 100; k > 0; k--)
      if (Math.round((x.values.smooth * k) / 100) === smooth && sameValues(withSet(s, x.id, k).values, s.values)) return { id: x.id, strength: k };
  return null;
}
/** A ready set from its slider: the strength stays the set's own. At 0 it is forgotten, or a tap on the set would show nothing. */
export function withSetStrength(s: BeautyState, id: SetId, v: number): BeautyState {
  const n = Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? v : 100)));
  const { [id]: _was, ...rest } = s.sets ?? {};
  return { ...withSet(s, id, n), sets: n === 0 ? rest : { ...rest, [id]: n } };
}
/** How strong a tap puts a set on: as it was left (one kept before `sets` was: as it is on now), else as it is listed. */
export const setStrength = (s: BeautyState, id: SetId): number => {
  const on = setOf(s);
  return s.sets?.[id] ?? (on?.id === id ? on.strength : 100);
};
export const nothingOn = (s: BeautyState) => Object.keys(s.values).length === 0 && !s.look;

/** Before the first choice: women keep a light, natural touch (they had "Hafif" on by default), everyone else has none. */
export const firstState = (woman: boolean): BeautyState => (woman ? withSet(EMPTY, 'dogal') : EMPTY);
/** What the old one-button filter was left at (Kapalı, Hafif, Orta, Güçlü), as a set; null: no old choice. */
export function fromOldLevel(raw: string | null): BeautyState | null {
  const sets = [null, 'dogal', 'taze', 'isiltili'] as const;
  const n = raw !== null && /^[0-3]$/.test(raw) ? Number(raw) : -1;
  return n < 0 ? null : n === 0 ? EMPTY : withSet(EMPTY, sets[n]!);
}

/** The saved text back; anything it can't be is left out, an unreadable one is null. */
export function parseState(raw: string | null): BeautyState | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { values?: Record<string, unknown>; look?: unknown; strengths?: Record<string, unknown>; sets?: Record<string, unknown>; zoom?: unknown } | null;
    if (!o || typeof o !== 'object') return null;
    let s = EMPTY;
    for (const i of ITEMS) {
      const v = o.values?.[i.id];
      if (typeof v === 'number') s = withValue(s, i.id, v);
    }
    if (typeof o.zoom === 'number') s = withZoom(s, o.zoom);
    for (const l of LOOKS) {
      const v = o.strengths?.[l.id];
      if (typeof v === 'number') s = withLookStrength(s, l.id, v);
    }
    for (const x of SETS) {
      const v = o.sets?.[x.id];
      if (typeof v === 'number' && v >= 1 && v <= 100) s = { ...s, sets: { ...s.sets, [x.id]: Math.round(v) } };
    }
    return withLook(s, typeof o.look === 'string' ? (lookOf(o.look)?.id ?? null) : null);
  } catch {
    return null;
  }
}

// --- To the camera -------------------------------------------------------------------------------------------------

/** The engine's order (cpp/sb_params.h SB_...): the first is number 0. Only ever added to at the end. */
export const ENGINE_ORDER: readonly BeautyId[] = [
  'smooth', 'whiten', 'glow', 'darkCircles', 'smileLines',
  'slimFace', 'graceful', 'smallFace', 'narrowFace', 'smallHead', 'cheekbones', 'cheeks', 'jaw', 'chin', 'forehead', 'hairline', 'midface',
  'bigEyes', 'roundEyes', 'brightEyes', 'eyeDistance', 'eyeLift', 'eyeTilt', 'innerCorner', 'outerCorner',
  'noseSlim', 'noseLength', 'noseLift', 'lips', 'smile', 'teeth',
  'contrast', 'saturation', 'sharpness', 'clarity', 'denoise', 'tint', 'temperature', 'bgBlur',
  'brightness',
];
/** What the native engine takes: the settings from -1 to 1 in its order, the look's numbers and its strength. */
export function toEngine(s: BeautyState): { values: number[]; look: number[]; lookStrength: number } {
  const look = lookOf(s.look);
  return {
    values: ENGINE_ORDER.map((id) => (s.values[id] ?? 0) / 100),
    look: look ? gradeNumbers(look.grade) : [],
    lookStrength: look ? lookStrength(s, look.id) / 100 : 0,
  };
}
