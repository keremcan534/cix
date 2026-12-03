// Turkish numbers and letters in plain code. On the phones `n.toLocaleString('tr-TR')` and `toLocaleUpperCase('tr-TR')`
// go out to the system's language service every time: a millisecond or so for one price, and a gift sheet, a list of
// people or a room's counters write dozens of them on every draw (lib/fast-tr puts these in their place).

/** A whole number with its thousands apart ("1.999"), as 'tr-TR' writes it; null for what the system should write. */
export function wholeTr(n: number): string | null {
  if (!Number.isSafeInteger(n) || Object.is(n, -0)) return null;
  const digits = String(Math.abs(n));
  if (digits.length < 4) return n < 0 ? `-${digits}` : digits;
  let out = digits.slice(0, digits.length % 3);
  for (let i = digits.length % 3; i < digits.length; i += 3) out += (out ? '.' : '') + digits.slice(i, i + 3);
  return n < 0 ? `-${out}` : out;
}

/** Turkish has two i's: "i" is "İ" in capitals and "ı" is "I". */
export const upperTr = (s: string) => s.replace(/i/g, 'İ').toUpperCase();
export const lowerTr = (s: string) => s.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();

/** Letters written with their marks apart are left to the system (a dot over a capital I changes which i it is). */
export const plainLetters = (s: string) => !/[\u0300-\u036f]/.test(s);

const TR = new Set(['tr', 'tr-TR']);
export const isTr = (locale: unknown) => typeof locale === 'string' && TR.has(locale);
