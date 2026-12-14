// Coins Bank ödeme bilgileri (owners, 14 Dec 2026): a bank's WhatsApp number and IBANs, checked here as the server
// checks them (server/api/pay-info-rules.mjs; tests/pay-info.test.ts compares both), and the card a chat message
// carries. Pure: no React, no API client.

export const IBAN_MAX = 5;
export const HOLDER_MAX = 60;
export const BANK_MAX = 60;
export const NOTE_MAX = 120;

const IBAN_LENGTHS: Record<string, number> = {
  TR: 26, AZ: 28, DE: 22, GB: 22, FR: 27, NL: 18, BE: 16, AT: 20, CH: 21, IT: 27, ES: 24, PT: 25, IE: 22, LU: 20,
  DK: 18, SE: 24, NO: 15, FI: 18, PL: 28, CZ: 24, SK: 24, HU: 28, RO: 24, BG: 22, GR: 27, CY: 28, MT: 31, HR: 21,
  SI: 19, EE: 20, LV: 21, LT: 20, GE: 22, UA: 29, KZ: 20, AE: 23, SA: 24, QA: 29, KW: 30, BH: 22, JO: 30, LB: 28,
  IL: 23, EG: 29, AL: 28, BA: 20, MK: 19, RS: 22, ME: 22, XK: 20, MD: 24, BY: 28, IS: 26, LI: 21, MC: 27, SM: 27,
};

const TR_BANKS: Record<string, string> = {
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

export const normalizeIban = (v: unknown) => String(v ?? '').toUpperCase().replace(/[\s.-]/g, '');

function mod97(iban: string) {
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const n = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of n) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest;
}

/** Why an IBAN can't be saved, or null when it is good. */
export function ibanError(v: unknown): string | null {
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

export const formatIban = (v: unknown) => normalizeIban(v).replace(/(.{4})(?=.)/g, '$1 ');

export function bankOfIban(v: unknown) {
  const iban = normalizeIban(v);
  return iban.startsWith('TR') && iban.length >= 9 ? (TR_BANKS[iban.slice(4, 9)] ?? '') : '';
}

/** +905550000000 from what was typed (0555…, 555…, +90…, 0049…), or null. */
export function normalizeWhatsapp(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  let d = v.replace(/[\s().-]/g, '');
  if (/^00[1-9]\d{7,14}$/.test(d)) d = `+${d.slice(2)}`;
  if (/^0?5\d{9}$/.test(d)) d = `+90${d.replace(/^0/, '')}`;
  else if (/^90[1-9]\d{9}$/.test(d)) d = `+${d}`;
  d = d.replace(/^\+900(?=[1-9]\d{9}$)/, '+90');
  if (d.startsWith('+90') && !/^\+90[1-9]\d{9}$/.test(d)) return null;
  return /^\+[1-9]\d{7,14}$/.test(d) ? d : null;
}

export function formatPhone(p: string) {
  const m = /^\+90(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(p);
  return m ? `+90 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : p;
}

/** Opens a chat with the number in WhatsApp: the app when installed, else WhatsApp's web page. */
export const waLink = (p: string) => `https://wa.me/${String(p).replace(/\D/g, '')}`;

export const cleanLine = (v: unknown) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function holderError(v: unknown): string | null {
  const s = cleanLine(v);
  if (s.length < 3) return 'Hesap sahibinin adını ve soyadını yaz.';
  if (s.length > HOLDER_MAX) return `Ad soyad en fazla ${HOLDER_MAX} karakter olabilir.`;
  if (!/^[\p{L}][\p{L} .'’-]*$/u.test(s)) return 'Ad soyad yalnız harf içerebilir.';
  return null;
}

/** A chat card (the server's messages.card): what a Coins Bank sent, as it was at that moment. */
export type PayCard = { kind: 'whatsapp'; phone: string } | { kind: 'iban'; holder: string; iban: string; bank: string; note: string };

/** The card of a server message, or null (none, an older server, or malformed: the bubble then shows the text). */
export function parsePayCard(v: unknown): PayCard | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  if (c.kind === 'whatsapp') {
    const phone = typeof c.phone === 'string' ? normalizeWhatsapp(c.phone) : null;
    return phone ? { kind: 'whatsapp', phone } : null;
  }
  if (c.kind === 'iban') {
    if (typeof c.holder !== 'string' || typeof c.iban !== 'string' || !c.holder.trim() || ibanError(c.iban)) return null;
    return { kind: 'iban', holder: c.holder, iban: normalizeIban(c.iban), bank: typeof c.bank === 'string' ? c.bank : '', note: typeof c.note === 'string' ? c.note : '' };
  }
  return null;
}

/** One saved IBAN (GET /api/coins-bank/pay). */
export type SavedIban = { id: string; holder: string; iban: string; bank: string; note: string };
export type PayInfo = { whatsapp: string | null; ibans: SavedIban[]; updatedAt: string | null };

/** The server's answer read defensively: anything malformed is left out. */
export function parsePayInfo(v: unknown): PayInfo {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const ibans = Array.isArray(o.ibans)
    ? o.ibans.flatMap((x): SavedIban[] => {
        const i = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
        if (typeof i.id !== 'string' || typeof i.holder !== 'string' || typeof i.iban !== 'string') return [];
        return [{ id: i.id, holder: i.holder, iban: i.iban, bank: typeof i.bank === 'string' ? i.bank : '', note: typeof i.note === 'string' ? i.note : '' }];
      })
    : [];
  return { whatsapp: typeof o.whatsapp === 'string' ? o.whatsapp : null, ibans, updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : null };
}

/** What a Coins Bank's "Ödeme bilgisi gönder" offers: the number, each IBAN, or to add them first. */
export function sendChoices(info: PayInfo | null): { kind: 'whatsapp' | 'iban' | 'setup'; iban?: string; label: string }[] {
  const out: { kind: 'whatsapp' | 'iban' | 'setup'; iban?: string; label: string }[] = [];
  if (info?.whatsapp) out.push({ kind: 'whatsapp', label: 'WhatsApp numaramı gönder' });
  for (const x of info?.ibans ?? [])
    out.push({ kind: 'iban', iban: x.id, label: info!.ibans.length > 1 ? `Ödeme bilgilerini gönder · ${x.bank || x.holder} ${normalizeIban(x.iban).slice(-4)}` : 'Ödeme bilgilerini gönder' });
  if (!out.length) out.push({ kind: 'setup', label: 'Önce ödeme bilgilerini ekle' });
  return out;
}

/**
 * What a card shows (components/pay-card draws it): its title, its rows and its buttons, in order. Kept here so the
 * tests check what a buyer reads without drawing it.
 */
export function payCardView(card: PayCard): { title: string; rows: { label: string; value: string }[]; actions: { key: 'whatsapp' | 'copy_phone' | 'copy_iban'; label: string; value: string }[] } {
  if (card.kind === 'whatsapp')
    return {
      title: 'WhatsApp',
      rows: [{ label: 'Numara', value: formatPhone(card.phone) }],
      actions: [
        { key: 'whatsapp', label: "WhatsApp'tan yaz", value: waLink(card.phone) },
        { key: 'copy_phone', label: 'Numarayı kopyala', value: card.phone },
      ],
    };
  return {
    title: 'Ödeme bilgileri',
    rows: [
      { label: 'Ad Soyad', value: card.holder },
      ...(card.bank ? [{ label: 'Banka', value: card.bank }] : []),
      { label: 'IBAN', value: formatIban(card.iban) },
      ...(card.note ? [{ label: 'Not', value: card.note }] : []),
    ],
    // The IBAN is copied without spaces: banking apps take it as one string.
    actions: [{ key: 'copy_iban', label: "IBAN'ı kopyala", value: normalizeIban(card.iban) }],
  };
}
