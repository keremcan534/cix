// UI-only mock data for the rooms tab (Odalar): ranking cards, room badge chips, weekly TOP ranks,
// joined rooms, events, countries and the promo banner. Room records themselves live in mock.ts.
import type { ArtName } from '@/components/Art';
import { AGENCIES } from '@/data/agency';
import { FAMILIES, LEADERBOARDS } from '@/data/economy';
import { ROOMS, userById, type Room } from '@/data/mock';
import { ROOM_LAYOUTS } from '@/data/room-layouts';

// --- Top-level ranking cards (horizontal row under the tabs) ----------------------------------
export type RankCard = { key: string; title: string; board: string; colors: readonly [string, string]; avatars: string[] };
const topRoomCovers = [...ROOMS].sort((a, b) => b.listeners - a.listeners).slice(0, 3).map((r) => r.cover);
export const RANK_CARDS: RankCard[] = [
  { key: 'cazibe', title: 'Yankı Listesi', board: 'yayinci', colors: ['#5A2232', '#2A1A24'], avatars: LEADERBOARDS.yayinci.daily.slice(0, 3).map((r) => r.user.avatar) },
  { key: 'zengin', title: 'Cömertler', board: 'zengin', colors: ['#5C4012', '#2E2414'], avatars: LEADERBOARDS.zengin.daily.slice(0, 3).map((r) => r.user.avatar) },
  { key: 'oda', title: 'Haftanın Odaları', board: 'oda', colors: ['#5A1A3A', '#3A1A2A'], avatars: topRoomCovers },
  { key: 'dost', title: 'Dost Listesi', board: 'odaxp', colors: ['#4A1630', '#2A1A22'], avatars: ['u5', 'u11', 'u2'].map((id) => userById(id).avatar) },
];

// --- Category tabs --------------------------------------------------------------------------
export const ROOM_TABS = ['Popüler', 'Görüntülü', 'PK', 'İkili', 'Sahne'] as const;
export type RoomTab = (typeof ROOM_TABS)[number];

// --- Countries (globe button) ---------------------------------------------------------------
export const COUNTRIES = [
  { id: 'ALL', flag: '🌍', name: 'Tüm ülkeler' },
  { id: 'TR', flag: '🇹🇷', name: 'Türkiye' },
  { id: 'AZ', flag: '🇦🇿', name: 'Azerbaycan' },
  { id: 'DE', flag: '🇩🇪', name: 'Almanya' },
] as const;
export type CountryId = (typeof COUNTRIES)[number]['id'];
export const countryFlag = (id: CountryId) => COUNTRIES.find((c) => c.id === id)?.flag ?? '🌍';
/** Flag picture by country code (rooms and profiles); unknown codes get the globe. */
const COUNTRY_ART: Record<string, ArtName> = { ALL: 'ulke-tum-ulkeler', TR: 'ulke-turkiye', AZ: 'ulke-azerbaycan', DE: 'ulke-almanya', NL: 'ulke-hollanda', CY: 'ulke-kibris' };
export const countryArt = (code: string): ArtName => COUNTRY_ART[code] ?? 'ulke-tum-ulkeler';

// --- Per-room extras ------------------------------------------------------------------------
type RoomExtra = {
  agencyId?: string; // badge chip shows the agency
  familyId?: string; // ...or the family
  country?: Exclude<CountryId, 'ALL'>;
  /** Weekly room ranking position (1-3 get a gradient card with a TOP watermark). */
  top?: number;
  pk?: boolean; // live PK battle pill
  video?: boolean; // video (camera) room
  cp?: boolean; // couple / CP room
  /** Announcement fallback when the room has none (usually an invite code). */
  note?: string;
};
const ROOM_EXTRA: Record<string, RoomExtra> = {
  r1: { familyId: 'f1', video: true, note: 'Aile davet kodu GECE01 · hoş geldin 🌙' },
  r2: { agencyId: 'a1', top: 1, pk: true },
  r3: { familyId: 'f3' },
  r4: { familyId: 'f4', top: 2, cp: true, video: true },
  r5: { country: 'DE', note: 'Sessiz çalışma odası · davet kodu LOFI5X' },
  r6: { country: 'AZ' },
  r7: { agencyId: 'a3', top: 3, pk: true },
};
export const roomExtra = (id: string): RoomExtra => ROOM_EXTRA[id] ?? {};
/**
 * A row's extras: a server room's from what the server knows (Room.serverChips: the owner's agency or family, a
 * running PK, this week's place) and its layout (camera seats: the `video-…` ones, a pair's: `couple-…`); nothing else of a server room is made up. A demo room's from the table above.
 */
export const rowExtra = (room: Room): RoomExtra & { agencyName?: string; familyName?: string; familyTag?: string; familyLocked?: boolean } => {
  const c = room.serverChips;
  if (!c) return roomExtra(room.id);
  return { pk: c.pk, ...(room.layoutId?.startsWith('video-') && { video: true }), ...(room.layoutId?.startsWith('couple-') && { cp: true }), ...(c.weekRank && { top: c.weekRank }), ...(c.agency && { agencyName: c.agency }), ...(c.family && { familyName: c.family }), ...(c.familyTag && { familyTag: c.familyTag }), ...(c.familyLocked && { familyLocked: true }) };
};
export const roomCountry = (id: string): Exclude<CountryId, 'ALL'> => roomExtra(id).country ?? 'TR';

/** `icon`: a server room's chip shows an icon instead of the demo's emoji. */
/** A family's members-only room (Aile Faz 2) shows a lock and its tag. */
export type RoomBadge = { emoji: string; label: string; colors: readonly [string, string]; icon?: 'business' | 'people' | 'lock-closed' };
export const roomBadge = (room: Room): RoomBadge | null => {
  const x = rowExtra(room);
  if (x.agencyName) return { emoji: '', icon: 'business', label: x.agencyName, colors: ['#B45309', '#7C2D12'] };
  if (x.familyName) return { emoji: '', icon: x.familyLocked ? 'lock-closed' : 'people', label: x.familyTag ? `[${x.familyTag}] ${x.familyName}` : x.familyName, colors: ['#B81F66', '#4A1630'] };
  const agency = x.agencyId ? AGENCIES.find((a) => a.id === x.agencyId) : undefined;
  if (agency) return { emoji: agency.logo, label: agency.name, colors: ['#B45309', '#7C2D12'] };
  const family = x.familyId ? FAMILIES.find((f) => f.id === x.familyId) : undefined;
  if (family) return { emoji: family.emoji, label: family.name, colors: ['#B81F66', '#4A1630'] };
  return null;
};

export const roomAnnouncement = (room: Room) => {
  const x = roomExtra(room.id);
  if (room.announcement) return room.announcement;
  if (x.note) return x.note;
  const agency = x.agencyId ? AGENCIES.find((a) => a.id === x.agencyId) : undefined;
  return agency ? `Ajans davet kodu ${agency.code}` : 'Odaya hoş geldin, keyifli sohbetler!';
};

/** The layouts the picker marks PK: such a room is under PK before its battle starts too (the pill only while one runs). */
const PK_LAYOUTS = new Set(ROOM_LAYOUTS.filter((l) => l.isPkLayout).map((l) => l.id));
const THEME_TAG: Record<string, string> = { chat: 'Sohbet', pk: 'PK', music: 'Şarkı söyle', party: 'Parti', friends: 'Arkadaşlık' };
const CATEGORY_TAG: Record<string, string> = { Sohbet: 'Sohbet', Müzik: 'Şarkı söyle', Oyun: 'Oyun', Arkadaşlık: 'Parti' };
export const roomTagLabel = (room: Room) => (room.theme ? THEME_TAG[room.theme] : undefined) ?? CATEGORY_TAG[room.category] ?? 'Parti';

/** Does a room belong under a category tab? (Popüler shows everything.) */
export const matchesTab = (room: Room, tab: RoomTab) => {
  const x = rowExtra(room);
  switch (tab) {
    case 'Popüler':
      return true;
    case 'Görüntülü':
      return !!x.video;
    case 'PK':
      return room.theme === 'pk' || !!x.pk || room.tags.includes('PK') || PK_LAYOUTS.has(room.layoutId ?? '');
    case 'İkili':
      return !!x.cp || room.theme === 'friends' || room.category === 'Arkadaşlık';
    case 'Sahne':
      return room.theme === 'music' || room.roomType === 'music' || room.roomType === 'stage' || !!room.layoutId?.startsWith('cinema-');
  }
};

/** Popüler ordering: weekly TOP rooms first, then by listeners. */
export const popularScore = (room: Room) => {
  const top = rowExtra(room).top;
  return (top ? 10_000 - top * 1_000 : 0) + room.listeners;
};

// --- Benim tab --------------------------------------------------------------------------------
/** Rooms I'm a member of (mock). Rooms of my agency / family are added on top of these. */
export const JOINED_ROOM_IDS = ['r4', 'r1'];
export const isMemberRoom = (id: string, agencyId: string | null, familyId: string | null) => {
  const x = roomExtra(id);
  return JOINED_ROOM_IDS.includes(id) || (!!agencyId && x.agencyId === agencyId) || (!!familyId && x.familyId === familyId);
};

export const ROOM_BANNER = {
  title: 'Odana daha fazla koltuk aç',
  sub: 'Oda seviyen yükseldikçe sahnede yer açılır',
  emoji: '🎤',
  colors: ['#2563EB', '#B81F66'] as const,
};

// --- Calendar (events) ------------------------------------------------------------------------
export const ROOM_EVENTS = [
  { id: 'ev1', roomId: 'r7', title: 'Doğruluk mu Cesaret mi?', when: 'Bugün 22:00' },
  { id: 'ev2', roomId: 'r2', title: 'Karaoke yarışması', when: 'Cmt 21:00' },
  { id: 'ev3', roomId: 'r4', title: 'Yeni arkadaşlar tanışma saati', when: 'Paz 20:30' },
];

// --- Online hosts row -------------------------------------------------------------------------
/** Stable mock host level shown on the avatar badge. */
export const hostLevel = (userId: string) => 1 + ([...userId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % 20);
