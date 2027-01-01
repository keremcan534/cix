// The check of a room level document before it is kept (levels.mjs, room-levels-admin.mjs): its shape and limits are in
// room-level-rules.mjs, which stays free of core.mjs.
import { HttpError, int, text } from './core.mjs';
import { LIMITS, OPEN_KEYS, ROOM_LEVELS, openDef } from './room-level-rules.mjs';

const bad = (message) => new HttpError(400, message);
const fmt = (n) => Number(n).toLocaleString('tr-TR');
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
/** `doc` checked, each missing field from `base` (the defaults, or the document now). Throws a 400 in Turkish. */
export function checkRoomDoc(doc, base) {
  const d = obj(doc) ?? {};
  if (!Array.isArray(d.levels) || d.levels.length !== ROOM_LEVELS) throw bad(`Oda Lv.1–${ROOM_LEVELS} olmak üzere ${ROOM_LEVELS} seviyedir`);
  const numberOf = (v, [min, max], what) => {
    const n = int(v, min, max);
    if (n === null) throw bad(`${what} ${fmt(min)} ile ${fmt(max)} arasında tam sayı olmalı`);
    return n;
  };
  let prev = -1;
  const levels = d.levels.map((raw, i) => {
    const l = { ...base.levels[i], ...(obj(raw) ?? { points: null }) };
    const at = `Oda Lv.${i + 1}`;
    const points = numberOf(l.points, [0, LIMITS.points], `${at}: XP`);
    if (i === 0 && points !== 0) throw bad("Oda Lv.1 0 XP'dir (her oda en az Lv.1)");
    if (points <= prev) throw bad(`Oda Lv.${i + 1} XP'si bir öncekinden büyük olmalı`);
    prev = points;
    const staff = numberOf(l.staff, LIMITS.staff, `${at}: yetkili sayısı`);
    const supers = numberOf(l.supers, LIMITS.supers, `${at}: Süper Yönetici sayısı`);
    if (supers > staff - 1) throw bad(`${at}: Süper Yönetici sayısı, oda sahibi dışındaki yetkililerden (${staff - 1}) çok olamaz`);
    return {
      level: i + 1,
      points,
      name: text(l.name, LIMITS.name[0], LIMITS.name[1], `${at} adı`).replace(/\s+/g, ' '),
      staff,
      supers,
      dj: numberOf(l.dj, LIMITS.dj, `${at}: DJ sayısı`),
      mics: numberOf(l.mics, LIMITS.mics, `${at}: klasik mikrofon sayısı`),
      seatColors: numberOf(l.seatColors, LIMITS.seatColors, `${at}: ücretsiz koltuk rengi`),
    };
  });
  const given = obj(d.opens) ?? {};
  const opens = {};
  // A key this server doesn't know (a newer one's, before a rollback) is left out.
  for (const [key, def] of OPEN_KEYS.map((k) => [k, openDef(k)])) {
    const v = Object.hasOwn(given, key) ? given[key] : base.opens[key];
    if (v !== null && int(v, 1, ROOM_LEVELS) === null) throw bad(`${def.name}: seviye 1–${ROOM_LEVELS} olmalı ya da kapalı`);
    opens[key] = v;
  }
  const off = {};
  for (const k of Object.keys(base.off)) {
    off[k] = obj(d.off)?.[k] ?? base.off[k];
    if (typeof off[k] !== 'boolean') throw bad('Açık / kapalı seçimi geçersiz');
  }
  return { levels, opens, off, agencyMics: numberOf(d.agencyMics ?? base.agencyMics, LIMITS.agencyMics, 'Ajans odasının mikrofon sayısı') };
}
