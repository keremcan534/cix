// The language at launch on the web (lib/i18n-device is the phone's).
import { isLang, langOf, phoneZone, type Lang } from '@/lib/i18n-core';

const KEY = 'similarclub:lang';

export function chosenLang(): Lang | null {
  try {
    const v = localStorage.getItem(KEY);
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
}

export function keepLang(lang: Lang | null) {
  if (lang) localStorage.setItem(KEY, lang);
  else localStorage.removeItem(KEY);
}

export const startLang = (): Lang => chosenLang() ?? langOf(typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]), phoneZone());
