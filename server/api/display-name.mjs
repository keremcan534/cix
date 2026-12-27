// A person's display name (PATCH /api/me, the name given at sign-in, auth.mjs). Other phones show it on profiles,
// in rooms and as the title of a DM's push, the same title the company's own notices use (system-notices.mjs
// 'SimilarClub Sistem', Similar Ekibi, Destek). So:
//   - cleanDisplayName: format characters (zero-width, direction overrides and isolates, tags) and fillers that
//     render as blank are taken out, a zero-width joiner inside an emoji kept; at most two combining marks in a row.
//   - colorLetters: the letter emoji people tag their names with (🅰 🅱 🅾 🅿) always carries the colour mark; phones
//     draw it as black text without. Plain letters aren't touched. Names saved before: migrations/333.
//   - reservedName: whether the name reads as one of the company's senders: the brand anywhere ('Similar', 'S1milar',
//     'Simi lar'), or an official word on its own ('Sistem', 'Destek Ekibi', 'D e s t e k', 'Admin'), read through
//     the contact filter's normalisation (look-alike letters, styled letters, Turkish letters folded). A word that
//     only starts like one stays ('Destekçi', 'Badminton').
import { normalizeText } from './contact-filter.mjs';

const BLANK = /(?!(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}️])‍(?=\p{Extended_Pictographic}))[\p{Cf}ᅟᅠㅤﾠ⠀]/gu;

const NAME_MAX = 40;
/** `name` with every letter emoji in colour; as it is when the marks don't fit a name's 40 characters. */
export function colorLetters(name) {
  const out = name.replace(/([\u{1F170}\u{1F171}\u{1F17E}\u{1F17F}])[\uFE0E\uFE0F]?/gu, '$1\uFE0F');
  return out.length > NAME_MAX ? name : out;
}

/** The name without invisible characters, one space between words, trimmed (a non-string is returned as is). */
export function cleanDisplayName(text) {
  if (typeof text !== 'string') return text;
  const name = text
    .normalize('NFC')
    // NUL stays: Postgres refuses it and the request answers 400 'Geçersiz metin' as before (qa-money.test.mjs).
    .replace(/(?!\u0000)\p{Cc}/gu, ' ')
    .replace(BLANK, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return colorLetters(name);
}

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };
// Not 'Yönetici' or 'Moderatör': rooms have their own (room_admins), and people use those names for that.
const OFFICIAL = new Set(['sistem', 'system', 'destek', 'support', 'ekibi', 'admin', 'administrator', 'resmi', 'official']);

/** Whether `text` reads as the company's own sender (only staff may use such a name). */
export function reservedName(text) {
  const words = normalizeText(text)
    .replace(/[013457]/g, (d) => LEET[d])
    .split(/[^a-z]+/)
    .filter(Boolean);
  const flat = words.join('');
  return flat.includes('similar') || OFFICIAL.has(flat) || words.some((w) => OFFICIAL.has(w));
}
