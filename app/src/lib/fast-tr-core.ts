// Turkish numbers and letters in plain code. On the phones `n.toLocaleString('tr-TR')` and `toLocaleUpperCase('tr-TR')`
// go out to the system's language service every time: a millisecond or so for one price, and a gift sheet, a list of
// people or a room's counters write dozens of them on every draw (lib/fast-tr puts these in their place).

let thousand = '.';
let comma = ',';
/** English writes the two marks the other way round; set once, at launch (lib/fast-tr). Azerbaijani writes as Turkish. */
export function writeEnglish(on: boolean) {
  [thousand, comma] = on ? [',', '.'] : ['.', ','];
}

/** A whole number with its thousands apart ("1.999"), as 'tr-TR' writes it; null for what the system should write. */
export function wholeTr(n: number): string | null {
  if (!Number.isSafeInteger(n) || Object.is(n, -0)) return null;
  const digits = String(Math.abs(n));
  if (digits.length < 4) return n < 0 ? `-${digits}` : digits;
  let out = digits.slice(0, digits.length % 3);
  for (let i = digits.length % 3; i < digits.length; i += 3) out += (out ? thousand : '') + digits.slice(i, i + 3);
  return n < 0 ? `-${out}` : out;
}

/**
 * A number with a decimal comma ("1.234,5"), as `n.toLocaleString('tr-TR', { minimumFractionDigits: min,
 * maximumFractionDigits: max })` writes it; null for what the system should write. lib/fast-tr only takes over calls
 * without options, so screens that write decimals (the agency panels' diamonds and USD) call this themselves.
 */
export function decimalTr(n: number, max: number, min = 0): string | null {
  if (!Number.isFinite(n) || Object.is(n, -0) || Math.abs(n) >= 1e15) return null;
  if (!Number.isInteger(max) || !Number.isInteger(min) || min < 0 || max < min || max > 20) return null;
  // The system rounds the shortest decimal that reads back as n (1.005 is "1,01", where toFixed says 1.00), half away
  // from zero; a negative that rounds to 0 keeps its "-", as there.
  let s = String(Math.abs(n));
  if (s.includes('e')) {
    // Below a millionth (written "1e-7"): no digit shows with up to 5 decimals; the system writes the rest.
    if (max > 5) return null;
    s = '0';
  }
  const [w, f = ''] = s.split('.');
  let digits = w + f.slice(0, max).padEnd(max, '0');
  if (f.length > max && f[max] >= '5') {
    let i = digits.length - 1;
    while (i >= 0 && digits[i] === '9') i--;
    digits = i < 0 ? `1${'0'.repeat(digits.length)}` : `${digits.slice(0, i)}${Number(digits[i]) + 1}${'0'.repeat(digits.length - i - 1)}`;
  }
  const whole = wholeTr(Number(digits.slice(0, digits.length - max) || '0'));
  if (whole === null) return null;
  let frac = digits.slice(digits.length - max);
  while (frac.length > min && frac.endsWith('0')) frac = frac.slice(0, -1);
  return `${n < 0 ? '-' : ''}${whole}${frac ? `${comma}${frac}` : ''}`;
}

/** Turkish has two i's: "i" is "İ" in capitals and "ı" is "I". */
export const upperTr = (s: string) => s.replace(/i/g, 'İ').toUpperCase();
export const lowerTr = (s: string) => s.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();

/** Letters written with their marks apart are left to the system (a dot over a capital I changes which i it is). */
export const plainLetters = (s: string) => !/[\u0300-\u036f]/.test(s);

const TR = new Set(['tr', 'tr-TR']);
export const isTr = (locale: unknown) => typeof locale === 'string' && TR.has(locale);
