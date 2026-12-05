// Profile field rules. They mirror what the server must enforce on every profile update;
// the app runs them first only to show errors before sending. Contact details (lib/contact-filter, the same
// filter as the server's) are refused in the name, @username, bio and city. validateProfile only checks, so it
// can run as often as a screen likes; the save that it turns down is counted once, with noteProfileRefusal.
import { USERS } from '@/data/mock';
import { CONTACT_MESSAGE, checkText, contactRefusal, usernameText } from '@/lib/contact-filter';
import { trCalendar } from '@/lib/tr';

export const LIMITS = { name: 20, bio: 150, city: 30, interests: 5, photos: 6 } as const;
const RESERVED = ['admin', 'yonetici', 'moderator', 'destek', 'similarclub', 'similar', 'sistem', 'support', 'official', 'resmi'];
// Small demo list; production uses the moderation service's dictionary and image checks.
const BANNED = ['amk', 'aq', 'siktir', 'orospu', 'piç', 'yavşak', 'gerizekalı', 'şerefsiz', 'pezevenk'];

const words = (t: string) => t.toLocaleLowerCase('tr-TR').split(/[^a-zçğıöşü0-9]+/i);
export const hasProfanity = (t: string) => words(t).some((w) => BANNED.includes(w));

/**
 * The age on Türkiye's calendar, as the server counts it (core.mjs ageOf): an 18th birthday starts at 00:00 Türkiye,
 * wherever the phone is. On the phone's own calendar the form passed a date the server then refused with the 18+ error.
 */
export function ageFrom(birthDate: string, today: Date | number = new Date()) {
  const [y, m, d] = birthDate.split('-').map(Number);
  const now = trCalendar(today);
  let age = now.y - y;
  if (now.m + 1 < m || (now.m + 1 === m && now.d < d)) age -= 1;
  return age;
}

/** "14.03.2002" → "2002-03-14"; null when it isn't a real date. */
export function parseTrDate(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export const formatTrDate = (iso?: string) => (iso ? iso.split('-').reverse().join('.') : '');
/**
 * The birth date to show for my age: the one this phone has, only when it gives the age the server has. The server
 * never sends the date back, so a date the phone kept from elsewhere (the demo's sample date) with no age on the
 * server (null) or another age is not mine: it shows nothing (owners, 22 Nov 2026).
 */
export const birthShown = (birthDate: string | undefined, age: number | null | undefined): string =>
  birthDate && typeof age === 'number' && /^\d{4}-\d{2}-\d{2}$/.test(birthDate) && ageFrom(birthDate) === age ? birthDate : '';

export type ProfileDraft = { name: string; username: string; bio: string; city: string; birth: string };
export type ProfileErrors = Partial<Record<keyof ProfileDraft, string>>;

/** The fields other people read, in the order the server checks them (PATCH /api/me). */
const CONTACT_FIELDS = ['name', 'username', 'bio', 'city'] as const;
/** A field as the contact filter reads it: a username with its dots and underscores as spaces ('ig_ayse' is 'ig ayse'), as on the server. */
const contactText = (d: ProfileDraft, field: (typeof CONTACT_FIELDS)[number]) => (field === 'username' ? usernameText(d.username) : d[field].trim());
const hasContact = (d: ProfileDraft, field: (typeof CONTACT_FIELDS)[number]) => !checkText(contactText(d, field)).ok;

/** `today` is only passed by tests, so the 18+ check doesn't depend on the day they run. */
export function validateProfile(d: ProfileDraft, selfId = 'me', today = new Date()): ProfileErrors {
  const e: ProfileErrors = {};
  const name = d.name.trim();
  if (!name) e.name = 'Görünen ad boş olamaz.';
  else if (name.length > LIMITS.name) e.name = `En fazla ${LIMITS.name} karakter.`;
  else if (hasProfanity(name)) e.name = 'Bu ad topluluk kurallarına uymuyor.';
  else if (hasContact(d, 'name')) e.name = CONTACT_MESSAGE;

  const u = d.username.trim().toLowerCase();
  if (!/^[a-z][a-z0-9._]{2,19}$/.test(u)) e.username = '3–20 karakter; harfle başlamalı, yalnızca a-z, 0-9, nokta ve alt çizgi.';
  else if (/[._]{2}|[._]$/.test(u)) e.username = 'Nokta/alt çizgi art arda veya sonda olamaz.';
  else if (RESERVED.some((r) => u.includes(r))) e.username = 'Bu kullanıcı adı ayrılmış; başka bir tane seç.';
  else if (USERS.some((x) => x.id !== selfId && x.username === u)) e.username = 'Bu kullanıcı adı alınmış.';
  else if (hasProfanity(u)) e.username = 'Bu kullanıcı adı topluluk kurallarına uymuyor.';
  else if (hasContact(d, 'username')) e.username = CONTACT_MESSAGE;

  const bio = d.bio.trim();
  if (bio.length > LIMITS.bio) e.bio = `En fazla ${LIMITS.bio} karakter.`;
  else if (hasProfanity(bio)) e.bio = 'Biyografide uygunsuz ifade var.';
  else if (hasContact(d, 'bio')) e.bio = CONTACT_MESSAGE;

  const city = d.city.trim();
  if (city.length > LIMITS.city) e.city = `En fazla ${LIMITS.city} karakter.`;
  else if (hasContact(d, 'city')) e.city = CONTACT_MESSAGE;

  const iso = parseTrDate(d.birth);
  if (!iso) e.birth = 'Tarihi GG.AA.YYYY biçiminde yaz (ör. 14.03.2002).';
  else {
    const age = ageFrom(iso, today);
    if (age < 18) e.birth = 'Similar Club 18 yaş ve üzeri içindir.';
    else if (age > 100) e.birth = 'Geçerli bir doğum tarihi gir.';
  }
  return e;
}

/**
 * A save that validateProfile turned down for contact details is counted here, once (at the first such field,
 * 'profile.name' …), as the server counts one refusal per PATCH /api/me. Call it once per save attempt.
 */
export function noteProfileRefusal(d: ProfileDraft, e: ProfileErrors) {
  const field = CONTACT_FIELDS.find((k) => e[k] === CONTACT_MESSAGE);
  if (field) contactRefusal(contactText(d, field), `profile.${field}`);
}
