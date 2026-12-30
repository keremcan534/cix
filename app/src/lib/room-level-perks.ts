// Oda seviyesi tablosu: what each room level gives, built from the rules the server really applies, so the table can't
// say one thing while the room does another (owners, 29 Nov 2026: the old hand-written list put Patron koltuğu at
// Lv.10 while it opens at Lv.3, and listed things no room has). The numbers that Canlı ayarlar can change (people per
// level, the levels Patron koltuğu and Mikrofon izni open at) come in `rules`, from the live catalog when the server
// sends them. The XP each level starts at comes in `table`: Seviye ayarları › Oda, as the server levels rooms by it
// (lib/levels-live-core roomTableOf), else the compiled one.
import { camerasAt } from '@/data/room-layouts';
import { LOCK_MIN_LEVEL, ROOM_BACKGROUNDS, ROOM_LIMITS, ROOM_XP_THRESHOLDS, djCapacity, micCapacity } from '@/data/catalog';

export type RoomLevelRules = {
  /** People a room of each level holds (15 values). */
  caps: number[];
  micMinLevel: number;
  bossMinLevel: number;
  /** The room level whose owner gets the Oda Efsanesi title. */
  titleLevel: number;
  /** Everyone who runs a room of each level, the owner and one Süper Yönetici included (15 values; absent: the app's). */
  staff?: number[];
  /** Görüntülü mikrofonlar is closed from the panel: the table says nothing about cameras. */
  noCameras?: boolean;
};

/** `staff`: everyone who may run the room, the owner and one Süper Yönetici included (owners, 15 Dec 2026). */
export type RoomLevelRow = { level: number; xp: number; people: number; staff: number; djs: number; mics: number; cams: number; opens: string[] };

/** One row per level: its XP threshold, its numbers and what opens at it (nothing new: an empty list). */
export function roomLevelRows(rules: RoomLevelRules, table: readonly number[] = ROOM_XP_THRESHOLDS): RoomLevelRow[] {
  return table.map((xp, i) => {
    const level = i + 1;
    const mics = micCapacity(false, level);
    const cams = rules.noCameras ? 0 : camerasAt(level);
    const camsWere = rules.noCameras || level === 1 ? 0 : camerasAt(level - 1);
    const opens: string[] = [];
    if (level === 1) opens.push('Oda açma');
    if (level > 1 && mics > micCapacity(false, level - 1)) opens.push(`${mics} mikrofon`);
    if (level === rules.bossMinLevel) opens.push('Patron koltuğu');
    if (level === LOCK_MIN_LEVEL) opens.push('Oda şifresi (VIP ve Rütbeliler her seviyede koyabilir)');
    if (level === rules.micMinLevel) opens.push('“Mikrofonu yalnız üyeler alsın” ayarı');
    if (cams && !camsWere) opens.push('Kameralı düzenler');
    for (const b of ROOM_BACKGROUNDS) if (b.minLevel === level) opens.push(`${b.name} arka planı`);
    if (level === rules.titleLevel) opens.push('Oda sahibine Oda Efsanesi unvanı');
    return { level, xp, people: rules.caps[i] ?? ROOM_LIMITS[i].members, staff: rules.staff?.[i] ?? ROOM_LIMITS[i].staff, djs: djCapacity(level), mics, cams, opens };
  });
}

/**
 * What grows at `row` against the level before it (people, admins, DJs, cameras; the mics are in `opens`), for the level screen:
 * "1.200 kişi (önce 800)". Level 1 has nothing before it.
 */
export function roomLevelGrows(rows: readonly RoomLevelRow[], level: number): string[] {
  const row = rows[level - 1];
  const was = rows[level - 2];
  if (!row || !was) return [];
  const fmt = (n: number) => n.toLocaleString('tr-TR');
  const of = (now: number, before: number, word: string) => (now > before ? [`${fmt(now)} ${word} (önce ${fmt(before)})`] : []);
  // The first camera comes with "Kameralı düzenler" in `opens`.
  return [...(was.cams && row.cams > was.cams ? [`${row.cams} kamera (önce ${was.cams})`] : []), ...of(row.people, was.people, 'kişi'), ...of(row.staff, was.staff, 'yetkili'), ...of(row.djs, was.djs, 'DJ')];
}

/** The room's line when it reaches `level`: what opened, and its new people limit. */
export function levelUpText(level: number, rules: RoomLevelRules): string {
  const row = roomLevelRows(rules)[level - 1];
  if (!row) return `🎉 Oda seviyesi Lv.${level} oldu!`;
  const more = [...row.opens, ...(row.cams ? [`en fazla ${row.cams} kamera`] : []), `${row.people.toLocaleString('tr-TR')} kişilik oda`];
  return `🎉 Oda seviyesi Lv.${level} oldu! Açılan: ${more.join(', ')}`;
}

/** How a room earns its level, as the server counts it (server/api/room-xp-add.mjs). */
export const ROOM_XP_HOWTO =
  'Odada gönderilen her hediyenin jetonu oda sahibine XP olur (1 jeton = 1 XP). Çanta’dan gönderilen hediyeler sayılmaz. Seviye düşmez; oda kapanıp yeniden açılınca da korunur.';

// --- Oda Seviyesi screen (app/oda-seviye) ---------------------------------------------------------------------------
// Each level's name, colour and badge: lib/room-level-theme.

/** Where a room stands: its next level (null at the top), the XP still needed, and how far it is between the two (0–1). */
export function roomLevelProgress(xp: number, level: number, table: readonly number[] = ROOM_XP_THRESHOLDS): { next: number | null; need: number; pct: number } {
  const from = table[level - 1] ?? 0;
  const to = table[level];
  if (to === undefined) return { next: null, need: 0, pct: 1 };
  return { next: level + 1, need: Math.max(0, to - xp), pct: Math.min(1, Math.max(0, (xp - from) / (to - from))) };
}

/**
 * Everything a room of `level` has gained along the way, with the level each came at. The mic counts are left out:
 * the card's numbers show how many mics the level has.
 */
export function roomPerksUpTo(rows: readonly RoomLevelRow[], level: number): { text: string; level: number }[] {
  return rows.filter((r) => r.level <= level).flatMap((r) => r.opens.filter((o) => !/^\d+ mikrofon$/.test(o)).map((text) => ({ text, level: r.level })));
}

/**
 * What the levels before `level` opened (the level screen's "Önceden açılanlar", so nothing shows twice beside "Lv.N
 * ile açılanlar"), with the level each came at; the mic counts are left out (the card's numbers show them).
 */
export function roomPerksBefore(rows: readonly RoomLevelRow[], level: number): { text: string; level: number }[] {
  return roomPerksUpTo(rows, level - 1);
}

/**
 * Where a room of `myLevel` with `xp` stands against level `level` (the level screen's card): a level below it is
 * done, its own level shows the way to the next, a level above shows how far the room is to it (0–1) and the XP left.
 * Someone else's room may not tell its XP (`xp` null): then no progress and no amount left is said (`pct` null).
 */
export function roomLevelStanding(level: number, myLevel: number, xp: number | null, table: readonly number[] = ROOM_XP_THRESHOLDS): { kind: 'open' | 'here' | 'locked'; pct: number | null; line: string } {
  const fmt = (n: number) => n.toLocaleString('tr-TR');
  if (level < myLevel) return { kind: 'open', pct: 1, line: 'Bu seviye açık' };
  if (xp === null && level === myLevel) return level >= table.length ? { kind: 'here', pct: 1, line: 'Oda en yüksek seviyede' } : { kind: 'here', pct: null, line: 'Oda bu seviyede' };
  if (xp === null) return { kind: 'locked', pct: null, line: 'Oda henüz bu seviyeye gelmedi' };
  if (level === myLevel) {
    const p = roomLevelProgress(xp, myLevel, table);
    return { kind: 'here', pct: p.pct, line: p.next === null ? 'Oda en yüksek seviyede' : `Sonraki seviye için: ${fmt(p.need)} XP` };
  }
  const need = table[level - 1] ?? 0;
  return { kind: 'locked', pct: need > 0 ? Math.min(1, Math.max(0, xp / need)) : 1, line: `Bu seviye için ${fmt(Math.max(0, need - xp))} XP daha` };
}
