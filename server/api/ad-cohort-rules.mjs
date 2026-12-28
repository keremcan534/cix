// What GET /api/admin/ads/cohort may be asked (ad-cohort.mjs), checked. Pure: the tests read it without a server.
export const MAX_TARGETS = 20;
export const MAX_WINDOWS = 200;
export const MAX_WEEKS = 8;

const bad = (m) => Object.assign(new Error(m), { code: 400 });

/** The query's values, checked; throws 400. */
export function askedCohort(params) {
  let targets;
  try {
    targets = JSON.parse(params.get('targets') ?? '');
  } catch {
    throw bad('Geçersiz hedef');
  }
  if (!Array.isArray(targets) || !targets.length || targets.length > MAX_TARGETS) throw bad('Geçersiz hedef');
  targets = targets.map((t, i) => {
    const { gender = null, ages = null, countries = null, platform = null } = t && typeof t === 'object' ? t : { gender: 0 };
    if (gender !== null && gender !== 'Erkek' && gender !== 'Kadın') throw bad('Geçersiz cinsiyet');
    if (platform !== null && platform !== 'android' && platform !== 'ios') throw bad('Geçersiz telefon türü');
    if (countries !== null && !(Array.isArray(countries) && countries.length && countries.length <= 50 && countries.every((c) => /^[A-Z]{2}$/.test(c)))) throw bad('Geçersiz ülke');
    if (ages !== null && !(Array.isArray(ages) && ages.length && ages.length <= 10 && ages.every((a) => Array.isArray(a) && a.length === 2 && a.every((n) => Number.isInteger(n) && n >= 0 && n <= 200) && a[0] <= a[1]))) throw bad('Geçersiz yaş');
    return { i, gender, ages, countries, platform };
  });
  const windows = (params.get('windows') ?? '').split(',').map((w) => {
    const m = /^(\d{1,2})\.(\d{4}-\d\d-\d\d)\.(\d{9,10})\.(\d{9,10})$/.exec(w);
    if (!m || !targets[m[1]] || Number.isNaN(Date.parse(m[2])) || Number(m[4]) <= Number(m[3]) || Number(m[4]) - Number(m[3]) > 90_000) throw bad('Geçersiz zaman aralığı');
    return { target: Number(m[1]), day: m[2], from: Number(m[3]), to: Number(m[4]) };
  });
  if (windows.length > MAX_WINDOWS) throw bad('Çok uzun aralık');
  const weeks = Number(params.get('weeks'));
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) throw bad('Geçersiz hafta');
  return { targets, windows, weeks };
}
