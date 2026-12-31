// The app's language: Türkçe, English or Azerbaycan Türkçesi. The source is written in Turkish; when the app is built every
// word people read goes through `t` here or `tx` (lib/i18n-jsx) (i18n/plugin.js) and comes out in the phone's language. A word with no
// translation stays in Turkish. The language is known before the first module runs and holds until the app starts again:
// choosing another one in Ayarlar restarts it (lib/language). docs/DIL.md.
import { fill, type Lang } from '@/lib/i18n-core';
import { startLang } from '@/lib/i18n-device';

export const LANG: Lang = startLang();

type Words = Record<string, string>;
// Only the language in use is read.
const words: Words | null = LANG === 'en' ? (require('../../i18n/en.json') as Words) : LANG === 'az' ? (require('../../i18n/az.json') as Words) : null;

/** The words of `key` in the app's language; `{0}`, `{1}`… take the values. Written in by the build, not by hand. */
export const t = (key: string, ...args: unknown[]): string => fill(textOf(key), args);

/** The sentence with its holes still in it. */
export const textOf = (key: string) => words?.[key] ?? plainKey(key);

/** A key that means something else in one file carries the file's name ("Açık@@app/ayarlar.tsx"). */
const plainKey = (key: string) => {
  const i = key.indexOf('@@');
  return i < 0 ? key : key.slice(0, i);
};

/**
 * The words of a value the program keeps in Turkish because it compares or stores it (a status, a gender, a city):
 * for where it is drawn. Not for what people wrote.
 */
export const shown = <T extends string | null | undefined>(value: T): T => (value && words && Object.hasOwn(words, value) ? (words[value] as T) : value);

/**
 * Words the program sends, saves or compares (a report's reason, a city, a purchase's name): they stay in Turkish in
 * every language, as the server and the other phones know them. Draw them with `shown`.
 */
export const raw = <T>(words: T): T => words;

/** The Turkish of one of the app's own names already in the phone's language, for what the server reads (a shop item in a purchase). */
export function turkish(name: string): string {
  if (words) for (const k in words) if (words[k] === name) return plainKey(k);
  return name;
}

/** A label in capitals, by the language's own letters (Turkish and Azerbaijani: i → İ). */
export const upperWords = (s: string) => (LANG === 'en' ? s.toUpperCase() : s.toLocaleUpperCase('tr-TR'));
/** A name in the middle of a sentence. */
export const lowerWords = (s: string) => (LANG === 'en' ? s.toLowerCase() : s.toLocaleLowerCase('tr-TR'));

export type { Lang };
