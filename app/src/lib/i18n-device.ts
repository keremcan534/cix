// The language at launch on the phone: the one chosen in Ayarlar, kept in a small file that can be read at once (the
// first module already writes words, and the saved state comes later), else the phone's own.
import { File, Paths } from 'expo-file-system';
import { getCalendars, getLocales } from 'expo-localization';

import { isLang, langOf, phoneZone, type Lang } from '@/lib/i18n-core';

const file = () => new File(Paths.document, 'dil.txt');

/** The language chosen in Ayarlar; null while the app follows the phone. */
export function chosenLang(): Lang | null {
  try {
    const f = file();
    const v = f.exists ? f.textSync().trim() : '';
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
}

/** Keeps the choice; null goes back to the phone's own language. Throws when it can't be written. */
export function keepLang(lang: Lang | null) {
  const f = file();
  if (lang) f.writeSync(lang);
  else if (f.exists) f.delete();
}

export function startLang(): Lang {
  const chosen = chosenLang();
  if (chosen) return chosen;
  try {
    return langOf(getLocales().map((l) => (l.regionCode ? `${l.languageCode}-${l.regionCode}` : l.languageTag)), getCalendars()[0]?.timeZone ?? phoneZone());
  } catch {
    return 'en';
  }
}
