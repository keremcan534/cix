// Sign-up rules for giris/profil and the step counter of the sign-up screens. Pure, so the node tests load it.
//
// The birth date is picked whole, day, month and year (owners, 4 Dec 2026; before, only the year was asked and kept as
// its 31 December): components/list-picker BirthDatePicker, lib/birth-date. The server keeps it once, 18+.
import { MIN_AGE, birthDateError, birthParts } from '@/lib/birth-date';
import { ageFrom, parseTrDate } from '@/lib/profile-rules';

export { MIN_AGE };

/** The picked date ("GG.AA.YYYY") as the server keeps it, YYYY-AA-GG; null until all three parts are chosen. */
export const birthIsoOf = (text: string) => parseTrDate(text);

/** The age a picked date gives today (0 while not chosen). */
export const ageOfBirth = (text: string, today = new Date()) => {
  const iso = parseTrDate(text);
  return iso ? ageFrom(iso, today) : 0;
};

/** What is wrong with the picked date, or null when it is fine or not complete yet. */
export const birthError = (text: string, today = new Date()) => birthDateError(birthParts(text), today);

/** Letters as a person sees them: an emoji counts once (a UTF-16 length counts it twice). */
export const nameLength = (name: string) => [...name.trim()].length;

export type SignupDraft = { name: string; gender: string | null; birth: string };

/** The first thing missing or wrong on the profile form, in screen order; null when Devam can go on. */
export function firstSignupProblem(d: SignupDraft, today = new Date()): string | null {
  const n = nameLength(d.name);
  if (n === 0) return 'Adını yaz.';
  if (n < 2) return 'Adın en az 2 karakter olmalı.';
  if (!d.gender) return 'Cinsiyet seç.';
  if (!parseTrDate(d.birth)) return 'Doğum tarihini gün, ay ve yıl olarak seç.';
  return birthError(d.birth, today);
}

/**
 * The text of the welcome alert at the end of sign-up. Test coins are mentioned only in a demo build. `coins`: the
 * welcome coins the server gave this new account (server/api/referrals.mjs; 0 when none, e.g. a phone that had an
 * account before).
 */
export function welcomeText(live: boolean, demo: boolean, coins = 0): string {
  if (!live) return 'Hoş geldin hediyesi olarak 100 jeton hesabına eklendi.';
  const gift = coins > 0 ? `Hoş geldin hediyesi olarak ${coins.toLocaleString('tr-TR')} jeton hesabına eklendi; Mağaza'da kullanabilirsin.` : '';
  if (demo) return gift ? `${gift} Jeton Yükle ekranından ücretsiz test jetonu da ekleyebilirsin.` : 'Hesabın açıldı. Jeton Yükle ekranından ücretsiz test jetonu ekleyebilirsin.';
  return gift || 'Hesabın açıldı.';
}

export type SignupScreen = 'telefon' | 'kod' | 'profil' | 'dogrulama';

/**
 * The sign-up screens a person actually goes through. A live build has no phone code and no selfie check
 * (giris-6, giris-10): the profile is the only step. The demo keeps the four-step prototype.
 */
export const signupScreens = (live: boolean): SignupScreen[] => (live ? ['profil'] : ['telefon', 'kod', 'profil', 'dogrulama']);

/** "step of total" for the header; total 1 means there is nothing to count (the header hides the counter). */
export function signupStep(screen: SignupScreen, live: boolean): { step: number; total: number } {
  const all = signupScreens(live);
  const i = all.indexOf(screen);
  return { step: i < 0 ? 1 : i + 1, total: all.length };
}
