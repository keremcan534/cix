// What each room level (Lv.1–15) gives, as the owners set it in the finance panel (Oda seviyeleri, 1 Jan 2027;
// docs/SEVIYE_AYARLARI.md › Oda seviyeleri). Pure: the defaults, the checks and the small readers; levels.mjs keeps the
// document (level_settings system 'room') and room-levels-admin.mjs is the panel's screen.
//
// The document: levels [{ level, points, name, staff, supers, dj, mics, seatColors }] · opens { key: level | null } (null: closed,
// nobody picks it) · off { boss, mic, title } (the three whose level is a Canlı ayar: closed though they have one) ·
// agencyMics. The people per level, those three levels, the event minimum and the Cömertlik to open a room stay Canlı
// ayarlar; the free backgrounds' levels stay in room_bgs: each value has one store.
//
// No document, or one from before a field: the defaults here, which are what the app and the server had compiled until
// 1 Jan 2027, so a deploy changes nothing. What is new since then starts closed.
import { HttpError, int, text } from './core.mjs';
import { THEMES } from './event-rules.mjs';

export const ROOM_LEVELS = 15;
/** The first app version that draws the layouts marked `isNew`; an older one shows the plain grid instead of them. */
export const NEW_LAYOUTS_SINCE = '1.2.14';

const old = (group, id, level, name) => ({ group, id, level, name });
const fresh = (group, id, suggest, name) => ({ group, id, level: null, suggest, name, isNew: true });
/** Every stage layout (app data/room-layouts; app tests/room-level-settings.test.ts fails when they drift). */
export const LAYOUTS = Object.freeze([
  old('audio', 'audio-2', 1, '2 mikrofon'),
  fresh('audio', 'audio-4', 1, '4 mikrofon'),
  old('audio', 'audio-6', 1, '6 mikrofon'),
  old('audio', 'audio-6-grid', 1, '6 mikrofon, ızgara'),
  fresh('audio', 'audio-8', 1, '8 mikrofon'),
  old('audio', 'audio-11', 1, '11 mikrofon'),
  fresh('audio', 'audio-12', 2, '12 mikrofon'),
  fresh('audio', 'audio-14', 3, '14 mikrofon'),
  { ...old('audio', 'audio-15', 5, '15 mikrofon'), suggest: 4 },
  fresh('audio', 'audio-18', 5, '18 mikrofon'),
  { ...old('audio', 'audio-20', 7, '20 mikrofon'), suggest: 6 },
  fresh('audio', 'audio-21', 6, '21 mikrofon'),
  { ...old('audio', 'audio-24', 8, '24 mikrofon'), suggest: 7 },
  fresh('audio', 'audio-27', 8, '27 mikrofon'),
  old('audio', 'audio-30', 9, '30 mikrofon'),
  fresh('audio', 'audio-32', 10, '32 mikrofon'),
  fresh('audio', 'audio-35', 12, '35 mikrofon'),
  fresh('audio', 'audio-40', 14, '40 mikrofon'),
  old('pk', 'audio-5-pk', 1, '5 mikrofon'),
  old('pk', 'audio-6-team', 1, "3'e 3"),
  old('pk', 'audio-9-pk', 1, '9 mikrofon'),
  old('pk', 'audio-9-team', 1, "4'e 4"),
  fresh('pk', 'audio-11-team', 3, "5'e 5"),
  old('pk', 'audio-12-team', 1, "6'ya 6"),
  old('pk', 'audio-15-team', 1, "7'ye 7"),
  old('pk', 'audio-13-pk', 4, '13 mikrofon'),
  fresh('pk', 'audio-17-team', 5, "8'e 8"),
  old('pk', 'audio-16-pk', 6, '16 mikrofon'),
  fresh('pk', 'audio-21-team', 6, "10'a 10"),
  fresh('pk', 'audio-25-team', 8, "12'ye 12"),
  old('video', 'video-1-full', 4, 'Tam ekran, 1 kamera'),
  old('video', 'video-3-big', 4, 'Büyük kamera, 1 kamera 2 mikrofon'),
  old('video', 'video-5', 4, '1 kamera 4 mikrofon'),
  old('video', 'video-6-side', 4, '1 kamera 5 mikrofon'),
  old('video', 'video-8', 4, '1 kamera 7 mikrofon'),
  old('video', 'video-10-side', 4, '1 kamera 9 mikrofon'),
  old('video', 'video-4-big', 5, 'Büyük kamera, 2 kamera 2 mikrofon'),
  old('video', 'video-6-duo', 5, '2 kamera 4 mikrofon'),
  old('video', 'video-11', 5, '2 kamera 9 mikrofon'),
  old('video', 'video-3-tiles', 6, 'Büyük kamera, 3 kamera'),
  old('video', 'video-7', 6, '3 kamera 4 mikrofon'),
  old('video', 'video-12', 6, '3 kamera 9 mikrofon'),
  old('video', 'video-4-tiles', 7, 'Büyük kamera, 4 kamera'),
  old('video', 'video-8-quad', 7, '4 kamera 4 mikrofon'),
  old('video', 'video-13', 7, '4 kamera 9 mikrofon'),
  old('video', 'video-9-five', 8, '5 kamera 4 mikrofon'),
  old('video', 'video-10-six', 9, '6 kamera 4 mikrofon'),
  old('video', 'video-15', 9, '6 kamera 9 mikrofon'),
  old('video', 'video-12-seven', 10, '7 kamera 5 mikrofon'),
  old('video', 'video-13-eight', 11, '8 kamera 5 mikrofon'),
  old('video', 'video-14-nine', 12, '9 kamera 5 mikrofon'),
  old('video', 'video-15-ten', 13, '10 kamera 5 mikrofon'),
  old('video', 'video-15-eleven', 14, '11 kamera 4 mikrofon'),
  old('video', 'video-15-twelve', 15, '12 kamera 3 mikrofon'),
  old('cinema', 'cinema-2', 2, '2 mikrofon'),
  old('cinema', 'cinema-3', 2, '3 mikrofon'),
  old('cinema', 'cinema-4', 2, '4 mikrofon'),
  fresh('cinema', 'cinema-5', 4, '5 mikrofon'),
  old('cinema', 'cinema-7', 5, '7 mikrofon'),
  fresh('cinema', 'cinema-10', 6, '10 mikrofon'),
  fresh('cinema', 'cinema-12', 8, '12 mikrofon'),
  old('couple', 'couple-date', 1, 'Randevu'),
  old('couple', 'couple-wedding', 3, 'Düğün'),
  fresh('couple', 'couple-engagement', 6, 'Nişan'),
  fresh('couple', 'couple-ball', 9, 'Balo'),
].map(Object.freeze));

/** A room's rights and what its card wears; `live`: its level is that Canlı ayar, only its closing is kept here (off). */
export const RIGHTS = Object.freeze([
  { key: 'right:boss', off: 'boss', live: 'room_boss_min_level', level: 3, name: 'Patron koltuğu' },
  { key: 'right:mic', off: 'mic', live: 'room_mic_min_level', level: 4, name: 'Mikrofonu yalnız üyeler alsın' },
  { key: 'right:lock', level: 4, name: 'Oda şifresi' },
  { key: 'right:title', off: 'title', live: 'title_room_level', level: 10, name: 'Oda Efsanesi unvanı' },
  { key: 'right:ownbg', level: null, suggest: 8, name: 'Kendi resmi ücretsiz arka plan', isNew: true },
  { key: 'right:cover', level: null, suggest: 10, name: 'Hareketli oda kapağı', isNew: true },
  { key: 'right:celebrate', level: null, suggest: 10, name: 'Seviye kutlaması (bu seviyeden itibaren)', isNew: true },
  { key: 'frame:altin', level: null, suggest: 5, name: 'Oda resminde altın çerçeve', isNew: true },
  { key: 'frame:yakut', level: null, suggest: 10, name: 'Oda resminde yakut çerçeve', isNew: true },
  { key: 'frame:efsane', level: null, suggest: 15, name: 'Oda resminde efsane çerçeve', isNew: true },
  // Around the whole card in the room list (owners, 1 Jan 2027), beside the ones around its picture.
  { key: 'frame:satir-kristal', level: null, suggest: 8, name: 'Oda kartını saran kristal çerçeve', isNew: true },
  { key: 'frame:satir-zirve', level: null, suggest: 11, name: 'Oda kartını saran zirve çerçevesi', isNew: true },
  { key: 'frame:satir-kraliyet', level: null, suggest: 13, name: 'Oda kartını saran kraliyet çerçevesi', isNew: true },
  { key: 'frame:satir-anka', level: null, suggest: 15, name: 'Oda kartını saran anka çerçevesi', isNew: true },
].map(Object.freeze));
export const FRAMES = Object.freeze(RIGHTS.filter((r) => r.key.startsWith('frame:')).map((r) => r.key.slice(6)));

/** Everything that opens at a level and is kept in the document: key → its definition. */
const DEFS = new Map([
  ...LAYOUTS.map((l) => [`layout:${l.id}`, l]),
  // 'sade' is the room's own look: always Lv.1, so an event always has a theme.
  ...THEMES.filter((t) => t.id !== 'sade').map((t) => [`theme:${t.id}`, { group: 'theme', id: t.id, level: t.minLevel, name: t.name }]),
  ...RIGHTS.filter((r) => !r.live).map((r) => [r.key, r]),
]);
export const OPEN_KEYS = Object.freeze([...DEFS.keys()]);
export const openDef = (key) => DEFS.get(key);

export const LIMITS = Object.freeze({
  points: 1_000_000_000_000,
  name: [2, 20],
  staff: [2, 100],
  supers: [1, 20],
  dj: [1, 100],
  mics: [4, 15],
  seatColors: [0, 50],
  agencyMics: [4, 15],
});
const NAMES = ['Başlangıç', 'Gelişim', 'Samimiyet', 'Birlik', 'Yükseliş', 'Keşif', 'Öncü', 'Seçkin', 'İtibar', 'Kudret', 'Zirve', 'Işıltı', 'Asalet', 'Destan', 'Efsane'];
const STAFF = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20];
/** Süper Yönetici inside the staff, until the panel changes it: one at every level (owners, 15 Dec 2026). */
const SUPERS = Array(ROOM_LEVELS).fill(1);
/** What the owners want from 1 Jan 2027: one more at each level from Lv.10, up to the five of Lv.15. */
const SUPERS_NEW = [1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 4, 5, 5, 5];
const DJS = [3, 3, 3, 3, 3, 4, 5, 7, 8, 9, 10, 12, 14, 16, 18];
/** The classic grid's mics, and every agency room's. */
const MICS = [10, 10, 10, 10, 10, 10, 10, 12, 12, 12, 12, 12, 12, 12, 15];
/** Free seat colors at a time the owners want: Lv.8 one, Lv.9 two, then one more each level. */
const SEAT_COLORS = [0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];

/** The document as the app and the server were compiled, for these XP thresholds. */
export const roomDefaults = (points) => ({
  levels: points.map((p, i) => ({ level: i + 1, points: p, name: NAMES[i], staff: STAFF[i], supers: SUPERS[i], dj: DJS[i], mics: MICS[i], seatColors: 0 })),
  opens: Object.fromEntries([...DEFS].map(([k, d]) => [k, d.level])),
  off: { boss: false, mic: false, title: false },
  agencyMics: 15,
});
/** The table the owners approved on 1 Jan 2027, on top of `doc` (the panel's "Onaylanan tabloyu doldur"). */
export const roomSuggested = (doc) => ({
  ...doc,
  levels: doc.levels.map((l, i) => ({ ...l, supers: SUPERS_NEW[i], seatColors: SEAT_COLORS[i] })),
  opens: { ...doc.opens, ...Object.fromEntries([...DEFS].filter(([, d]) => d.suggest).map(([k, d]) => [k, d.suggest])) },
});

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
  for (const [key, def] of DEFS) {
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

/** Where `key` opens for a room of `level`: true when it is open there (a closed one never). */
export const opensAt = (doc, key, level) => doc.opens[key] !== null && doc.opens[key] !== undefined && level >= doc.opens[key];
/** a.b.c against x.y.z: whether version `v` (null: none required) is at least `need`. */
export function versionAtLeast(v, need) {
  const p = (s) => String(s ?? '').split('.').map((x) => Number(x) || 0);
  const [a, b] = [p(v), p(need)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}
