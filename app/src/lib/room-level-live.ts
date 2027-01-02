// The room level rules as the server applies them now (the finance panel's Oda seviyeleri through the live catalog), else
// the app's own. One place for the level table, the level-up line in the room and the Oda Seviyesi screen.
import { LEVEL_CLOSED, liveBossMinLevel, liveMemberLimit, liveMicMinLevel, liveStaffLimit, liveSuperCap, liveCatalog } from '@/lib/live/catalog-live';
import { THEMES } from '@/lib/events';
import { HONOUR_RULES } from '@/lib/profile-more';
import { remoteConfig } from '@/lib/remote-control';
import type { RoomLevelRules } from '@/lib/room-level-perks';
import { LOCK_MIN_LEVEL, ROOM_XP_THRESHOLDS } from '@/data/catalog';
import { layoutsAt } from '@/data/room-layouts';
import { freeSeatColorsAt, rightLevel, roomLevelValues } from '@/data/room-level-values';

const perLevel = (of: (level: number) => number) => Array.from({ length: ROOM_XP_THRESHOLDS.length }, (_, i) => of(i + 1));

export const liveRoomLevelRules = (): RoomLevelRules => {
  const v = roomLevelValues();
  const bgs = liveCatalog()?.roomBgs?.filter((b) => b.section === 'free' && b.onSale);
  return {
    caps: perLevel(liveMemberLimit),
    micMinLevel: liveMicMinLevel(),
    bossMinLevel: liveBossMinLevel(),
    titleLevel: rightLevel('title', HONOUR_RULES.roomLevel) ?? LEVEL_CLOSED,
    staff: perLevel(liveStaffLimit),
    supers: perLevel(liveSuperCap),
    noCameras: !remoteConfig().videoSeats,
    layouts: layoutsAt(v.layouts),
    ...(bgs?.length && { backgrounds: bgs }),
    themes: THEMES.filter((t) => t.id !== 'sade').map((t) => ({ name: t.name, level: v.themes?.[t.id] === undefined ? t.minLevel : v.themes[t.id] })),
    lockLevel: rightLevel('lock', LOCK_MIN_LEVEL),
    ownBgLevel: rightLevel('ownbg', null),
    coverLevel: rightLevel('cover', null),
    celebrateLevel: rightLevel('celebrate', null),
    frames: v.frames,
    seatColors: perLevel(freeSeatColorsAt),
  };
};
