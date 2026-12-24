// Kadın yüz doğrulaması (owners, 30 Nov 2026; docs/YUZ_DOGRULAMA.md): from Canlı ayarlar › Kimlik doğrulama ›
// woman_verify_from (a day, 00:00 Istanbul; empty = off) a "Kadın" account counts as a woman only once its face check
// passed (users.woman_verified_at, verify.mjs) or while one waits for staff (users.woman_check_open). Until then
// others see no gender and the women-only rules (streamer-rule.mjs, agencies, Hemen Tanış, auto messages, …) treat it
// as an account that hasn't said its gender. Before the day, or with no day, everything is as it was: the SQL is the
// very expression it replaced.
// No imports: core.mjs uses it for every profile. live-settings.mjs tells it the day (setWomanDay) whenever Canlı
// ayarlar change; every function takes the day as an argument too, so the tests call them directly.

/** 00:00 in Istanbul (UTC+3, no summer time) of 'YYYY-MM-DD', as live-registry.mjs dayStartMs. */
const dayStartMs = (d) => Date.parse(`${d}T00:00:00+03:00`);

let currentDay = null;
/** The day as Canlı ayarlar have it now (live-settings.mjs calls this on every change). */
export function setWomanDay(day) {
  currentDay = typeof day === 'string' && day ? day : null;
}
/** woman_verify_from now ('YYYY-MM-DD') or null. */
export const womanDay = () => currentDay;

let currentEarnDay = null;
/** woman_earn_from (owners, 24 Dec 2026; earning-rule.mjs) as Canlı ayarlar have it now. */
export function setEarnDay(day) {
  currentEarnDay = typeof day === 'string' && day ? day : null;
}
/** The day an unverified "Kadın" account's earnings stop being written ('YYYY-MM-DD'), or null: the rule is off. */
export const earnDay = () => currentEarnDay;
/** Whether that day has begun at `now`. */
export const earnRuleOn = (now = Date.now()) => womanRuleOn(currentEarnDay, now);
/** The day the centre's own streamers need the check: the earning day when one is set (till then they earn as before). */
export const heldDay = () => currentEarnDay ?? currentDay;

/** Whether the rule is on at `now`: a day is set and has begun in Istanbul. */
export function womanRuleOn(day = currentDay, now = Date.now()) {
  return typeof day === 'string' && day !== '' && now >= dayStartMs(day);
}

/** Whether account row `u` (gender, woman_verified_at, woman_check_open) counts as a woman at `now`. */
export function womanOk(u, day = currentDay, now = Date.now()) {
  if (u?.gender !== 'Kadın') return false;
  return !womanRuleOn(day, now) || !!u.woman_verified_at || !!u.woman_check_open;
}

/** The same as SQL over table alias `a` (a users row). */
export function womanSql(a, day = currentDay, now = Date.now()) {
  if (!womanRuleOn(day, now)) return `(${a}.gender = 'Kadın')`;
  return `(${a}.gender = 'Kadın' AND (${a}.woman_verified_at IS NOT NULL OR ${a}.woman_check_open))`;
}

/** The gender others see on row `u`: none when hidden, Erkek, Kadın only when womanOk, else none. */
export function shownGender(u, day = currentDay, now = Date.now()) {
  if (!u || u.gender_hidden) return null;
  if (u.gender === 'Erkek') return 'Erkek';
  return womanOk(u, day, now) ? 'Kadın' : null;
}

/** shownGender as SQL over alias `a`; with the rule off, the CASE every view used before. */
export function shownGenderSql(a, day = currentDay, now = Date.now()) {
  if (!womanRuleOn(day, now)) return `CASE WHEN ${a}.gender_hidden THEN NULL ELSE ${a}.gender END`;
  return `CASE WHEN ${a}.gender_hidden THEN NULL WHEN ${a}.gender = 'Erkek' THEN 'Erkek' WHEN ${womanSql(a, day, now)} THEN 'Kadın' END`;
}

/** What an unverified "Kadın" account hears when a women-only feature refuses it (older apps show it as it is). */
export const WOMAN_WHY = 'Profilinde kadın görünmek ve bu özelliği kullanmak için yüzünü doğrula: Ben › Kimlik Doğrulamam. Bu bölümü göremiyorsan uygulamanı güncelle.';
export const WOMAN_CODE = 'woman_verify_needed';
