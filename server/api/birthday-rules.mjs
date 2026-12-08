// Doğum günü (owners, 6 Dec 2026; docs/DOGUM_GUNU.md): on the day of the birth date in someone's profile (Türkiye's
// calendar), SimilarClub Sistem sends them a celebration message and puts a birthday frame and chat bubble in Çantam,
// each in a design for women or for men, for that day only (gone at the next 00:00), once a year. Pure: the day's sums,
// the items and the Canlı ayarlar entries (live-registry.mjs, group "Doğum günü"); birthday.mjs gives them.

const GROUP = 'Doğum günü';
/** Türkiye is UTC+3 all year (core.mjs ageOf): its day starts at 21:00 UTC the evening before. */
const TR_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;

/** The items for women ('Kadın') and for everyone else (men, and a gender not given). */
export const BIRTHDAY_ITEMS = Object.freeze({
  kadin: Object.freeze({ frame: 'fr-dogum-kadin', bubble: 'bb-dogum-kadin' }),
  erkek: Object.freeze({ frame: 'fr-dogum-erkek', bubble: 'bb-dogum-erkek' }),
});
/** Every birthday item: never sold (economy.mjs sellable), off the shelf in every app's shop. */
export const BIRTHDAY_SKUS = Object.freeze(Object.values(BIRTHDAY_ITEMS).flatMap((x) => [x.frame, x.bubble]));
export const itemsFor = (gender) => (gender === 'Kadın' ? BIRTHDAY_ITEMS.kadin : BIRTHDAY_ITEMS.erkek);
/** The bag's "where it came from" (entitlements.origin, at most 60). */
export const BIRTHDAY_ORIGIN = 'Doğum günü hediyesi';
/** The person's name in the texts. */
export const NAME_VAR = '{ad}';

/** Today on Türkiye's calendar at `now`: { year, month (1–12), day, start, end } (start/end: that day's 00:00 and the next, as Dates). */
export function trDay(now = new Date()) {
  const t = new Date(+now + TR_MS);
  const year = t.getUTCFullYear();
  const month = t.getUTCMonth() + 1;
  const day = t.getUTCDate();
  const start = new Date(Date.UTC(year, month - 1, day) - TR_MS);
  return { year, month, day, start, end: new Date(+start + DAY_MS), iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` };
}
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/**
 * The (month, day) pairs whose birthday is today: today's, and on 28 February of a year without a 29th, 29 February's
 * too (their day is celebrated on the 28th).
 */
export function birthdaysOn(d) {
  const out = [[d.month, d.day]];
  if (d.month === 2 && d.day === 28 && !leap(d.year)) out.push([2, 29]);
  return out;
}
/** Whether a birth date ('YYYY-MM-DD' or a Date at UTC midnight, as pg reads a date) has its birthday on day `d`. */
export function isBirthday(birth, d) {
  if (!birth) return false;
  const b = birth instanceof Date ? birth : new Date(`${String(birth).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(+b)) return false;
  return birthdaysOn(d).some(([m, day]) => b.getUTCMonth() + 1 === m && b.getUTCDate() === day);
}

/** `{ad}` (any case) as `name`. */
export const fillName = (text, name) => String(text).replace(/\{ad\}/gi, () => name);

export const DEFAULT_TITLE = 'İyi ki doğdun {ad}! 🎂';
export const DEFAULT_BODY =
  'Doğum günün kutlu olsun! Bugün senin günün 🎉\n' +
  'SimilarClub ailesi olarak sana bir doğum günü çerçevesi ve sohbet balonu hediye ettik; Çantam’da seni bekliyor. ' +
  'Bugün odalara girdiğinde herkes doğum günün olduğunu görecek. Nice mutlu, sağlıklı ve sesli yıllara! 🎈';

/** Canlı ayarlar numbers (live-registry.mjs roomEntries). */
export const BIRTHDAY_AMOUNTS = {
  birthday_on: {
    group: GROUP,
    field: 'birthdayOn',
    label: 'Doğum günü kutlaması',
    default: 0,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: '1: profilinde doğum tarihi olan herkese doğum günü geldiğinde (Türkiye saatiyle 00.00’dan sonra) kutlama mesajı gider, Çantam’a o güne özel çerçeve ve sohbet balonu konur; odalara girişi renkli “bugün doğum günü” satırıyla görünür. Hediyeler ertesi gün 00.00’da Çantam’dan kalkar. Herkese yılda bir kez verilir. 0: kapalı.',
    text: (a, b) => `Doğum günü kutlaması: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.`,
  },
};
/** Canlı ayarlar texts (live-registry.mjs birthdayEntries): key → { field, label, help, max, lines, default }. */
export const BIRTHDAY_TEXTS = {
  birthday_title: {
    field: 'birthdayTitle',
    label: 'Doğum günü mesajı: başlık',
    help: 'SimilarClub Sistem’den gelen kutlamanın başlığı ve telefona düşen bildirim, en çok 80 karakter. {ad} kişinin adı olur.',
    max: 80,
    lines: 1,
    default: DEFAULT_TITLE,
  },
  birthday_body: {
    field: 'birthdayBody',
    label: 'Doğum günü mesajı: metin',
    help: 'Kutlamanın metni, en çok 800 karakter ve 6 satır. {ad} kişinin adı olur.',
    max: 800,
    lines: 6,
    default: DEFAULT_BODY,
  },
};
