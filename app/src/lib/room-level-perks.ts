// Oda seviyesi tablosu: what each room level gives, built from the rules the server really applies, so the table can't
// say one thing while the room does another (owners, 29 Nov 2026: the old hand-written list put Patron koltuğu at
// Lv.10 while it opens at Lv.3, and listed things no room has). The numbers that Canlı ayarlar can change (people per
// level, the levels Patron koltuğu and Mikrofon izni open at) come in `rules`, from the live catalog when the server
// sends them.
import { LOCK_MIN_LEVEL, ROOM_BACKGROUNDS, ROOM_LIMITS, ROOM_XP_THRESHOLDS, djCapacity, micCapacity } from '@/data/catalog';

export type RoomLevelRules = {
  /** People a room of each level holds (15 values). */
  caps: number[];
  micMinLevel: number;
  bossMinLevel: number;
  /** The room level whose owner gets the Oda Efsanesi title. */
  titleLevel: number;
};

export type RoomLevelRow = { level: number; xp: number; people: number; admins: number; djs: number; mics: number; opens: string[] };

/** One row per level: its XP threshold, its numbers and what opens at it (nothing new: an empty list). */
export function roomLevelRows(rules: RoomLevelRules): RoomLevelRow[] {
  return ROOM_XP_THRESHOLDS.map((xp, i) => {
    const level = i + 1;
    const mics = micCapacity(false, level);
    const opens: string[] = [];
    if (level === 1) opens.push('Oda açma');
    if (level > 1 && mics > micCapacity(false, level - 1)) opens.push(`${mics} mikrofon`);
    if (level === rules.bossMinLevel) opens.push('Patron koltuğu');
    if (level === LOCK_MIN_LEVEL) opens.push('Oda şifresi (VIP’ler her seviyede koyabilir)');
    if (level === rules.micMinLevel) opens.push('“Mikrofonu yalnız üyeler alsın” ayarı');
    for (const b of ROOM_BACKGROUNDS) if (b.minLevel === level) opens.push(`${b.name} arka planı`);
    if (level === rules.titleLevel) opens.push('Oda sahibine Oda Efsanesi unvanı');
    return { level, xp, people: rules.caps[i] ?? ROOM_LIMITS[i].members, admins: ROOM_LIMITS[i].admins, djs: djCapacity(level), mics, opens };
  });
}

/** The room's line when it reaches `level`: what opened, and its new people limit. */
export function levelUpText(level: number, rules: RoomLevelRules): string {
  const row = roomLevelRows(rules)[level - 1];
  if (!row) return `🎉 Oda seviyesi Lv.${level} oldu!`;
  const more = [...row.opens, `${row.people.toLocaleString('tr-TR')} kişilik oda`];
  return `🎉 Oda seviyesi Lv.${level} oldu! Açılan: ${more.join(', ')}`;
}

/** How a room earns its level, as the server counts it (server/api/room-xp-add.mjs). */
export const ROOM_XP_HOWTO =
  'Odada gönderilen her hediyenin jetonu oda sahibine XP olur (1 jeton = 1 XP). Çanta’dan gönderilen hediyeler sayılmaz. Seviye düşmez; oda kapanıp yeniden açılınca da korunur.';
