// The birth date picked from three lists, day, month and year (owners, 4 Dec 2026: "gün ay yıl listeden seçilir
// yapalım"), for sign-up (giris/profil) and Profili düzenle. Pure, so the node tests load it. The picked date is the
// same "GG.AA.YYYY" text the edit form checked before (lib/profile-rules parseTrDate, validateProfile), and the same
// YYYY-AA-GG the server keeps (PATCH /api/me birthDate, set once, 18+).
import { ageFrom, parseTrDate } from '@/lib/profile-rules';
import { trCalendar } from '@/lib/tr';

export const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'] as const;

/** The oldest age the year list goes back to. */
export const OLDEST = 100;
export const MIN_AGE = 18;

/** A date being picked: each part null until chosen. */
export type BirthParts = { d: number | null; m: number | null; y: number | null };
export const NO_BIRTH: BirthParts = { d: null, m: null, y: null };

/** Days in a month (1–12) of a year; February 29 when the year isn't chosen yet. */
export function daysIn(m: number | null, y: number | null): number {
  if (!m) return 31;
  if (m === 2) return y === null || (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** The years offered, newest first: from the year someone turns 18 this year (in Türkiye, as ageFrom) back 100 years. */
export function birthYears(today: Date | number = new Date()): number[] {
  const newest = trCalendar(today).y - MIN_AGE;
  return Array.from({ length: OLDEST - MIN_AGE + 1 }, (_, i) => newest - i);
}

/** A month or year changed: a day past the new month's end comes down to its last day (31 Mart → Şubat: 28/29). */
export function setPart(p: BirthParts, part: keyof BirthParts, v: number): BirthParts {
  const next = { ...p, [part]: v };
  if (next.d !== null && next.d > daysIn(next.m, next.y)) next.d = daysIn(next.m, next.y);
  return next;
}

/** "14.03.2002" once all three parts are chosen, else ''. */
export function birthText(p: BirthParts): string {
  if (p.d === null || p.m === null || p.y === null) return '';
  return `${String(p.d).padStart(2, '0')}.${String(p.m).padStart(2, '0')}.${p.y}`;
}

/** The parts of a "GG.AA.YYYY" text (a date picked before, or the demo's sample date); none for anything else. */
export function birthParts(text: string): BirthParts {
  const iso = parseTrDate(text);
  if (!iso) return NO_BIRTH;
  const [y, m, d] = iso.split('-').map(Number);
  return { d, m, y };
}

/** What is wrong with a picked date, or null when it is fine (a date not chosen yet is not judged here). */
export function birthDateError(p: BirthParts, today = new Date()): string | null {
  const iso = parseTrDate(birthText(p));
  if (!iso) return null;
  const age = ageFrom(iso, today);
  if (age < 0) return 'Doğum tarihi gelecekte olamaz.';
  if (age < MIN_AGE) return `Uygulamayı kullanmak için en az ${MIN_AGE} yaşında olmalısın.`;
  if (age > OLDEST) return 'Geçerli bir doğum tarihi seç.';
  return null;
}
