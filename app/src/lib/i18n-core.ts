// The pure part of the app's languages (lib/i18n), for the unit tests.

export type Lang = 'tr' | 'en' | 'az';
/** Each language by its own name, in the order Ayarlar › Dil shows them. */
export const LANGS: { code: Lang; name: string }[] = [
  { code: 'tr', name: 'Türkçe' },
  { code: 'en', name: 'English' },
  { code: 'az', name: 'Azerbaycan Türkçesi' },
];
export const isLang = (v: unknown): v is Lang => v === 'tr' || v === 'en' || v === 'az';

/** How dates and numbers are written in each. */
export const LOCALE_OF: Record<Lang, string> = { tr: 'tr-TR', en: 'en-GB', az: 'az-AZ' };

/**
 * The language the app opens in (owners, 20 Dec 2026: each country in its own language, English where the app has none;
 * in Türkiye always Turkish, whatever language the phone is in). The country first: a phone on Türkiye's clock or set to
 * Türkiye opens in Turkish, one of Azerbaijan in Azerbaijani. Elsewhere the first of the phone's languages the app has
 * (a Turkish phone in Germany opens in Turkish), else English. Another one only opens when chosen in Ayarlar › Dil.
 * `locales`: the phone's languages in its owner's order ("az-Latn-AZ", "en-US"); `zone`: its time zone.
 * Android's own copy is RoomWords.kt, the Live Activity's RoomActivityWidget.swift.
 */
export function langOf(locales: readonly (string | null | undefined)[], zone?: string | null): Lang {
  const countries = locales.map((l) => /[-_](az|tr)\b/i.exec(l ?? '')?.[1].toLowerCase());
  if (/^(Europe\/Istanbul|Asia\/Istanbul|Turkey)$/.test(zone ?? '') || countries.includes('tr')) return 'tr';
  if (zone === 'Asia/Baku' || countries.includes('az')) return 'az';
  for (const l of locales) {
    const code = (l ?? '').toLowerCase().split(/[-_]/)[0];
    if (isLang(code)) return code;
  }
  return 'en';
}

/** The phone's time zone; null where it can't be read. */
export function phoneZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}

/**
 * Puts values in "{0}"; "{0|day|days}" writes the first word when value 0 is one, else the second (English counts;
 * Turkish and Azerbaijani use one form after a number).
 */
export function fill(text: string, args: readonly unknown[]): string {
  if (!args.length) return text;
  return text.replace(/\{(\d+)(?:\|([^|}]*)\|([^}]*))?\}/g, (whole, i: string, one?: string, many?: string) => {
    if (Number(i) >= args.length) return whole;
    const a = args[Number(i)];
    return one === undefined ? String(a) : String(a) === '1' ? one : (many as string);
  });
}
