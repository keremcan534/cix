// The brand's two colors are the logo's: coral-pink and cyan (the opening animation, lib/intro-timeline WORD_CYAN).
// The app is drawn in pink; a man's own app is drawn in the logo's blue instead (owners, 13 Dec 2026: "Profilinde
// Erkek seçili kişi için kendi rengimiz olan mavi gelsin; kadınlar için şimdiki hali kalsın. Yalnızca renk.").
//
// Only the pink family turns (hues 300°–345°: the brand pinks, the plum glass and the pink-tinted surfaces). Coral
// (social signals, ~350°), red, gold, green and the diamond's sky-blue keep their colors. Each pink becomes the blue
// of the same relative luminance, so every contrast ratio in the theme stays what it was; the bright hero pink takes
// the logo's cyan itself.

export type Tone = 'pink' | 'blue';

/** The logo's cyan ("Similar" in the opening). */
export const BRAND_BLUE = '#13D9DF';
/** Hue of the blue grades: the logo's cyan (182°) nudged toward blue so deep grades read blue, not teal. */
const BLUE_HUE = 192;

/** The tone of my own app: blue when my profile says Erkek (hidden or not), pink otherwise and before sign-in. */
export function toneFor(loggedIn: boolean, gender: string | null | undefined): Tone {
  return loggedIn && gender === 'Erkek' ? 'blue' : 'pink';
}

/** Fixed pairs: the hero pink and its gradient end take the logo's cyan, as in the opening. */
const ANCHORS: Record<string, string> = {
  FF5FA2: '13D9DF',
  F0468E: '0EBFD0',
};

type RGB = [number, number, number];

const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
/** WCAG relative luminance. */
export function luminance([r, g, b]: RGB): number {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function hsl([r, g, b]: RGB): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}

function rgbOf(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/** A pink of the theme: hue 300°–345° with some color in it. */
function isPink(c: RGB): boolean {
  const [h, s] = hsl(c);
  return s > 0.04 && h >= 300 && h <= 345;
}

/** The blue of the same luminance (and HSL saturation) as a pink. */
function blueOfRgb(c: RGB): RGB {
  const [, s] = hsl(c);
  const want = luminance(c);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (luminance(rgbOf(BLUE_HUE, s, mid)) < want) lo = mid;
    else hi = mid;
  }
  return rgbOf(BLUE_HUE, s, (lo + hi) / 2);
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;
const RGBA = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[\d.]+\s*)?\)$/i;
const TRIPLE = /^(\d+),(\d+),(\d+)$/;
const RGBA_IN = /rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*[\d.]+\s*)?\)/gi;

/**
 * The blue counterpart of one theme color: `#RRGGBB(AA)`, `rgb(a)(…)`, an `r,g,b` triple (the photo veil) or a CSS
 * shadow that carries rgba colors. Anything that is not of the pink family comes back as it was.
 */
export function toBlue(color: string): string {
  const hex = HEX.exec(color);
  if (hex) {
    const key = hex[1].toUpperCase();
    const alpha = hex[2] ?? '';
    if (ANCHORS[key]) return `#${ANCHORS[key]}${alpha}`;
    const c: RGB = [parseInt(key.slice(0, 2), 16), parseInt(key.slice(2, 4), 16), parseInt(key.slice(4, 6), 16)];
    if (!isPink(c)) return color;
    return `#${blueOfRgb(c).map(hex2).join('')}${alpha}`;
  }
  const rgba = RGBA.exec(color);
  if (rgba) {
    const c: RGB = [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])];
    if (!isPink(c)) return color;
    const [r, g, b] = blueOfRgb(c);
    return rgba[4] ? `rgba(${r},${g},${b}${rgba[4].replace(/\s/g, '')})` : `rgb(${r},${g},${b})`;
  }
  const triple = TRIPLE.exec(color);
  if (triple) {
    const c: RGB = [Number(triple[1]), Number(triple[2]), Number(triple[3])];
    return isPink(c) ? blueOfRgb(c).join(',') : color;
  }
  if (/rgba?\(/i.test(color)) return color.replace(RGBA_IN, (m) => toBlue(m));
  return color;
}

/** The color in a tone: itself for pink, its blue for blue. */
export const inTone = (tone: Tone, color: string): string => (tone === 'blue' ? toBlue(color) : color);

/** Every color string in a plain object (a theme, a glass, a style), turned blue; numbers and functions stay. */
export function toBlueDeep<T>(value: T): T {
  if (typeof value === 'string') return toBlue(value) as T;
  if (Array.isArray(value)) return value.map((v) => toBlueDeep(v)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = typeof v === 'function' ? v : toBlueDeep(v);
    return out as T;
  }
  return value;
}
