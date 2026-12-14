// Coins Bank ödeme bilgileri (owners, 14 Dec 2026): the rules for a bank's WhatsApp number and IBANs, and the words a
// sent card carries for older apps. Pure, no database: coins-bank-pay.mjs uses them, and the app's lib/pay-info.ts
// holds the same rules (app/tests/pay-info.test.ts checks both give the same answers).

/** At most this many IBANs per Coins Bank. */
export const IBAN_MAX = 5;
export const HOLDER_MAX = 60;
export const BANK_MAX = 60;
export const NOTE_MAX = 120;

/** IBAN lengths by country (ISO 13616 registry, the common ones); another country is checked by mod 97 alone. */
const IBAN_LENGTHS = {
  TR: 26, AZ: 28, DE: 22, GB: 22, FR: 27, NL: 18, BE: 16, AT: 20, CH: 21, IT: 27, ES: 24, PT: 25, IE: 22, LU: 20,
  DK: 18, SE: 24, NO: 15, FI: 18, PL: 28, CZ: 24, SK: 24, HU: 28, RO: 24, BG: 22, GR: 27, CY: 28, MT: 31, HR: 21,
  SI: 19, EE: 20, LV: 21, LT: 20, GE: 22, UA: 29, KZ: 20, AE: 23, SA: 24, QA: 29, KW: 30, BH: 22, JO: 30, LB: 28,
  IL: 23, EG: 29, AL: 28, BA: 20, MK: 19, RS: 22, ME: 22, XK: 20, MD: 24, BY: 28, IS: 26, LI: 21, MC: 27, SM: 27,
};

/** Turkish bank codes (the 5 digits after TRkk): the name filled in when the bank leaves it empty. */
const TR_BANKS = {
  '00010': 'Ziraat Bankası',
  '00012': 'Halkbank',
  '00015': 'VakıfBank',
  '00032': 'TEB',
  '00046': 'Akbank',
  '00059': 'Şekerbank',
  '00062': 'Garanti BBVA',
  '00064': 'İş Bankası',
  '00067': 'Yapı Kredi',
  '00099': 'ING',
  '00103': 'Fibabanka',
  '00111': 'QNB',
  '00123': 'HSBC',
  '00124': 'Alternatif Bank',
  '00125': 'Burgan Bank',
  '00134': 'DenizBank',
  '00135': 'Anadolubank',
  '00146': 'Odeabank',
  '00203': 'Albaraka Türk',
  '00205': 'Kuveyt Türk',
  '00206': 'Türkiye Finans',
  '00209': 'Ziraat Katılım',
  '00210': 'Vakıf Katılım',
};

/** An IBAN as typed (spaces, dashes, lower case) in its stored form: upper case, letters and digits only. */
export const normalizeIban = (v) => String(v ?? '').toUpperCase().replace(/[\s.-]/g, '');

/** The ISO 7064 mod 97 check: 1 for a good IBAN. */
function mod97(iban) {
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const n = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of n) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest;
}

/** Why an IBAN can't be saved, in Turkish, or null when it is good. Takes it as typed. */
export function ibanError(v) {
  const iban = normalizeIban(v);
  if (!iban) return 'IBAN yaz.';
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]*$/.test(iban)) return 'IBAN iki harfle (ör. TR) ve iki rakamla başlar; yalnız harf ve rakam içerir.';
  const want = IBAN_LENGTHS[iban.slice(0, 2)];
  if (want ? iban.length !== want : iban.length < 15 || iban.length > 34)
    return want ? `${iban.slice(0, 2)} IBAN'ı ${want} karakterdir; yazdığın ${iban.length} karakter.` : 'IBAN 15 ile 34 karakter arasıdır.';
  if (iban.startsWith('TR') && iban[9] !== '0') return 'Bu IBAN geçerli değil; harflerini ve rakamlarını kontrol et.';
  if (mod97(iban) !== 1) return 'Bu IBAN geçerli değil; harflerini ve rakamlarını kontrol et.';
  return null;
}

/** The IBAN in groups of four (TR33 0006 1005 …), as people read and type it. */
export const formatIban = (v) => normalizeIban(v).replace(/(.{4})(?=.)/g, '$1 ');

/** The bank a Turkish IBAN belongs to, from its bank code; '' when unknown or not Turkish. */
export function bankOfIban(v) {
  const iban = normalizeIban(v);
  return iban.startsWith('TR') && iban.length >= 9 ? (TR_BANKS[iban.slice(4, 9)] ?? '') : '';
}

/**
 * A WhatsApp number as typed in its stored form (+905550000000), or null when it can't be one. A Turkish mobile may be
 * typed without the country code (0555…, 555…); others need theirs (+49…, 0049…).
 */
export function normalizeWhatsapp(v) {
  if (typeof v !== 'string') return null;
  let d = v.replace(/[\s().-]/g, '');
  if (/^00[1-9]\d{7,14}$/.test(d)) d = `+${d.slice(2)}`;
  if (/^0?5\d{9}$/.test(d)) d = `+90${d.replace(/^0/, '')}`;
  else if (/^90[1-9]\d{9}$/.test(d)) d = `+${d}`;
  d = d.replace(/^\+900(?=[1-9]\d{9}$)/, '+90');
  if (d.startsWith('+90') && !/^\+90[1-9]\d{9}$/.test(d)) return null;
  return /^\+[1-9]\d{7,14}$/.test(d) ? d : null;
}

/** A stored number as people read it: +90 555 000 00 00 for Turkey, else the country code apart. */
export function formatPhone(p) {
  const m = /^\+90(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(p);
  if (m) return `+90 ${m[1]} ${m[2]} ${m[3]} ${m[4]}`;
  return p;
}

/** The link that opens a chat with the number in WhatsApp (the app, else WhatsApp's web page). */
export const waLink = (p) => `https://wa.me/${String(p).replace(/\D/g, '')}`;

/** A name typed for the account holder or the bank: one line, spaces tidied. */
export const cleanLine = (v) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Why an account holder's name (Ad Soyad) can't be saved, or null. Letters, spaces and . ' - only. */
export function holderError(v) {
  const s = cleanLine(v);
  if (s.length < 3) return 'Hesap sahibinin adını ve soyadını yaz.';
  if (s.length > HOLDER_MAX) return `Ad soyad en fazla ${HOLDER_MAX} karakter olabilir.`;
  if (!/^[\p{L}][\p{L} .'’-]*$/u.test(s)) return 'Ad soyad yalnız harf içerebilir.';
  return null;
}

/**
 * The words a card message carries for older apps, which show only text (and for the chat list and the notification):
 * everything the card shows, so nothing is lost on an older phone.
 */
export function cardText(card) {
  if (card.kind === 'whatsapp') return `📱 WhatsApp numaram: ${formatPhone(card.phone)}\n${waLink(card.phone)}`;
  return [
    '🏦 Ödeme bilgileri',
    `Ad Soyad: ${card.holder}`,
    ...(card.bank ? [`Banka: ${card.bank}`] : []),
    `IBAN: ${formatIban(card.iban)}`,
    ...(card.note ? [`Not: ${card.note}`] : []),
  ].join('\n');
}
