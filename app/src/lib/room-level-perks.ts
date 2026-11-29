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

// --- Oda Seviyesi screen (app/oda-seviye) ---------------------------------------------------------------------------
/** The level groups as the badges draw them (components/RoomArt ROOM_LEVEL_ART): a name and the card's colours. */
export type RoomTier = { name: string; from: number; to: number; colors: [string, string]; accent: string };
export const ROOM_TIERS: readonly RoomTier[] = [
  { name: 'Bronz', from: 1, to: 2, colors: ['#6B3F22', '#2A160D'], accent: '#E6A86E' },
  { name: 'Gümüş', from: 3, to: 4, colors: ['#4A5568', '#1A202C'], accent: '#DDE3EA' },
  { name: 'Altın', from: 5, to: 6, colors: ['#7A5A12', '#2E2106'], accent: '#F5C878' },
  { name: 'Madalya', from: 7, to: 8, colors: ['#7C2D12', '#2D0F05'], accent: '#FDBA74' },
  { name: 'Nişan', from: 9, to: 9, colors: ['#1E3A8A', '#0D1530'], accent: '#A5C8FF' },
  { name: 'Kalp', from: 10, to: 11, colors: ['#8A1650', '#33071F'], accent: '#F9A8D4' },
  { name: 'Elmas', from: 12, to: 13, colors: ['#0E6378', '#062530'], accent: '#7EE8FA' },
  { name: 'Taç', from: 14, to: 14, colors: ['#6B21A8', '#250A45'], accent: '#E9D5FF' },
  { name: 'Efsane', from: 15, to: 15, colors: ['#A3123A', '#2A0814'], accent: '#FDE68A' },
];
export const roomTierOf = (level: number): RoomTier => ROOM_TIERS.find((t) => level >= t.from && level <= t.to) ?? ROOM_TIERS[0];

/** Where a room stands: its next level (null at the top), the XP still needed, and how far it is between the two (0–1). */
export function roomLevelProgress(xp: number, level: number): { next: number | null; need: number; pct: number } {
  const from = ROOM_XP_THRESHOLDS[level - 1] ?? 0;
  const to = ROOM_XP_THRESHOLDS[level];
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
