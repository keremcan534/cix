// The room level rules as the server applies them now (Canlı ayarlar through the live catalog: people per level, the
// levels Patron koltuğu and Mikrofon izni open at), else the app's own. One place for the level table, the level-up
// line in the room and the Oda Seviyesi screen.
import { liveBossMinLevel, liveMemberLimit, liveMicMinLevel, liveStaffLimit } from '@/lib/live/catalog-live';
import { HONOUR_RULES } from '@/lib/profile-more';
import { remoteConfig } from '@/lib/remote-control';
import type { RoomLevelRules } from '@/lib/room-level-perks';
import { ROOM_XP_THRESHOLDS } from '@/data/catalog';

export const liveRoomLevelRules = (): RoomLevelRules => ({
  caps: Array.from({ length: ROOM_XP_THRESHOLDS.length }, (_, i) => liveMemberLimit(i + 1)),
  micMinLevel: liveMicMinLevel(),
  bossMinLevel: liveBossMinLevel(),
  titleLevel: HONOUR_RULES.roomLevel,
  staff: Array.from({ length: ROOM_XP_THRESHOLDS.length }, (_, i) => liveStaffLimit(i + 1)),
  noCameras: !remoteConfig().videoSeats,
});
