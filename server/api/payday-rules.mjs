// Haftalık ödeme kontrolü (owners, 28 Dec 2026; docs/HAFTALIK_ODEME_KONTROLU.md): the parts that need no database.
import { addDays, weekStartOf } from './host-bonus-rules.mjs';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const bad = (msg) => {
  throw Object.assign(new Error(msg), { code: 400 });
};

/** The Monday of the week asked for ('YYYY-MM-DD'); without one, the week that closed last. A week still running may be asked. */
export function askedWeek(v, now = Date.now()) {
  if (v === null || v === undefined || v === '') return addDays(weekStartOf(now), -7);
  const t = DAY.test(v) ? Date.parse(`${v}T12:00:00+03:00`) : NaN;
  if (Number.isNaN(t) || weekStartOf(t) !== v) bad('Hafta bir Pazartesi tarihi olmalı (YYYY-AA-GG)');
  if (v > weekStartOf(now)) bad('Bu hafta daha başlamadı');
  return v;
}

/**
 * Where one payment stands. `due` what a separate calculation gives, `paid` what reached the account, `rows` how many
 * rows it came in where only one may be, `ready` whether the week's closing has finished. 'none': nothing was due.
 */
export function statusOf({ due, paid, rows = 1, ready }) {
  if (rows > 1 && paid > due) return 'double';
  if (due === 0 && paid === 0) return 'none';
  if (!ready) return 'waiting';
  if (paid < due) return 'missing';
  return paid > due ? 'differs' : 'paid';
}

/** The checks, in the order staff read them. */
export const CHECKS = [
  { key: 'bonus', title: 'Bareme ulaşıp bonus almayan', unit: 'kişi' },
  { key: 'double', title: 'Aynı kaynaktan iki kayıt', unit: 'kayıt' },
  { key: 'books', title: 'Kayıt ile hesap defteri aynı mı', unit: 'kayıt' },
  { key: 'amount', title: 'Yeniden hesaplanan tutar farkı', unit: 'kayıt' },
  { key: 'income', title: 'Komisyonu yazılmamış gelir', unit: 'gelir' },
  { key: 'week', title: 'Yanlış haftaya yazılmış ödül', unit: 'kayıt' },
  { key: 'balance', title: 'Bakiye ile defter farkı', unit: 'hesap' },
];
