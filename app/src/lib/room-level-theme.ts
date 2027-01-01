// Oda seviyesi renk ve rozet sistemi (owners, 29 Nov 2026: "SimilarClub Oda Seviyesi Rozetleri", their 15 badges, and
// the v2.0 rules): every room level has its own name, colour and badge, kept here and nowhere else, so the level
// screen (app/oda-seviye), the room's badge (components/RoomArt) and anything else that shows a level read the same
// thing. The names and colours are the owners' sheet's, as they asked ("farklılık olmasın"). `backgroundColor` is the
// dark ground the level's page and cards stand on; `accent`, `onPrimary` and `locked` are the colours made readable
// on it (WCAG AA: tests/room-level-theme.test.ts). Pure: no pictures here, `badgeAsset` names the file RoomArt draws.

import { roomLevelValues } from '@/data/room-level-values';

export type RoomLevelTheme = {
  level: number;
  name: string;
  /** The level's own colour (the owners' sheet). */
  primaryColor: string;
  /** The dark ground behind the level's page and cards. */
  backgroundColor: string;
  /** components/RoomArt's key for the badge (assets/room/levels/<key>.png) and its ribbon (<key>-tabela.png). */
  badgeAsset: string;
  /** What the badge shows. */
  badgeSymbol: string;
  /** The primary colour where it has to read on the ground (lines, arrows, the selected mark): at least 3:1. */
  accent: string;
  /** The level name pill's fill: its colour, deepened only where no text colour reads 4.5:1 on it (Seçkin's violet). */
  pill: string;
  /** Text on the pill: at least 4.5:1. */
  onPrimary: string;
  /** A locked perk's grey, at least 4.5:1 on the ground (the v2.0 grey, lighter where the ground needs it). */
  locked: string;
  /**
   * The level's colour as vivid as it can be under text: the page's top, the cards and the headings' ribbons are this
   * (its own colour where it is deep enough, else moved toward the ground just so far that the light grey text reads
   * 4.5:1 on it, so a bright yellow becomes a rich amber, never a muddy brown).
   */
  heading: string;
};

/** The v2.0 sheet's shared colours. */
export const LEVEL_TEXT = { primary: '#FFFFFF', secondary: '#E0DCE7', unlocked: '#34D399', locked: '#8B8295' } as const;

const ROWS: readonly [name: string, primary: string, ground: string, symbol: string][] = [
  ['Başlangıç', '#CD8B54', '#24160D', 'Yıldızlı kalkan'],
  ['Gelişim', '#9CA3AF', '#181B21', 'Üç yıldızlı kalkan'],
  ['Samimiyet', '#FF6B9E', '#2A0F1C', 'Mücevher kalp'],
  ['Birlik', '#00B386', '#06221B', 'Filiz'],
  ['Yükseliş', '#FFD34D', '#241D08', 'Kanatlı yükseliş oku'],
  ['Keşif', '#00D4E6', '#052226', 'Dalga'],
  ['Öncü', '#3B82F6', '#0A1730', 'Yelkenli'],
  ['Seçkin', '#7B61FF', '#15103A', 'Kristal'],
  ['İtibar', '#A855F7', '#1E0D33', 'Anka kuşu'],
  ['Kudret', '#FF4D4D', '#2C0B0B', 'Aslan'],
  ['Zirve', '#FF8A00', '#2A1704', 'Dağ zirvesi'],
  ['Işıltı', '#FF2DAA', '#2C0820', 'Kelebek'],
  ['Asalet', '#C62828', '#260707', 'Taç'],
  ['Destan', '#1E3A8A', '#0A1229', 'Galaksi'],
  ['Efsane', '#FFD700', '#262004', 'Taçlı anka kuşu'],
];

// --- Colour arithmetic (sRGB, WCAG 2.x) -------------------------------------------------------------------------
const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const hex = ([r, g, b]: [number, number, number]) => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
/** `a` moved toward `b` by `t` (0: a, 1: b). */
export const mix = (a: string, b: string, t: number) => {
  const x = rgb(a);
  const y = rgb(b);
  return hex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as [number, number, number]);
};
const lum = (c: string) => {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The WCAG contrast ratio of two colours (1–21). */
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** `color`, lightened toward white in small steps until it reads `min`:1 on `ground`. */
const readable = (color: string, ground: string, min: number) => {
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = mix(color, '#FFFFFF', t);
    if (contrast(c, ground) >= min) return c;
  }
  return '#FFFFFF';
};
/** `color`, moved toward `ground` in small steps until `text` reads 4.5:1 on it. */
const under = (color: string, ground: string, text: string = '#FFFFFF') => {
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = mix(color, ground, t);
    if (contrast(text, c) >= 4.5) return c;
  }
  return ground;
};

export const ROOM_LEVEL_THEMES: readonly RoomLevelTheme[] = Object.freeze(
  ROWS.map(([name, primaryColor, backgroundColor, badgeSymbol], i) => {
    const dark = '#1A1022';
    const pill = contrast('#FFFFFF', primaryColor) >= 4.5 || contrast(dark, primaryColor) >= 4.5 ? primaryColor : under(primaryColor, backgroundColor);
    const onPrimary = contrast('#FFFFFF', pill) >= 4.5 ? '#FFFFFF' : dark;
    return Object.freeze({
      level: i + 1,
      name,
      primaryColor,
      backgroundColor,
      badgeAsset: `oda-seviye-${i + 1}`,
      badgeSymbol,
      accent: readable(primaryColor, backgroundColor, 3),
      pill,
      onPrimary,
      locked: readable(LEVEL_TEXT.locked, backgroundColor, 4.5),
      heading: under(primaryColor, backgroundColor, LEVEL_TEXT.secondary),
    });
  }),
);

/** A level's theme; a level out of range gets the nearest one. Its name as the panel has it (Oda seviyeleri). */
export const roomLevelTheme = (level: number): RoomLevelTheme => {
  const i = Math.min(ROOM_LEVEL_THEMES.length, Math.max(1, Math.round(level) || 1)) - 1;
  const name = roomLevelValues().names?.[i];
  const th = ROOM_LEVEL_THEMES[i];
  return !name || name === th.name ? th : { ...th, name };
};
/** Whether the level still has the name its ribbon picture was drawn with. */
export const ribbonNameHolds = (level: number) => roomLevelTheme(level).name === ROOM_LEVEL_THEMES[roomLevelTheme(level).level - 1].name;

/**
 * The colours a level's page is drawn with, all from its theme so a level picked repaints the whole page in its colour:
 * the page's gradient (the level's colour on top, its ground below), a card's fill and line, a soft wash (the stats'
 * boxes, the chips, the selected badge), a panel's fill and the progress bar (the level's own colour).
 */
export function levelPalette(t: RoomLevelTheme) {
  return {
    page: [t.heading, mix(t.heading, t.backgroundColor, 0.55), t.backgroundColor] as [string, string, string],
    card: [t.heading, mix(t.heading, t.backgroundColor, 0.45)] as [string, string],
    line: `${t.accent}B3`,
    wash: `${t.accent}29`,
    panel: mix(t.heading, t.backgroundColor, 0.6),
    bar: [t.primaryColor, t.accent] as [string, string],
  };
}
