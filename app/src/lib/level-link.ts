// Where a tapped Cömertlik / Yankı badge leads (profile header, Profil tab, a room's person card): the level screen
// (app/seviye) on that badge's tab. The screen shows only my own points and progress (the server sends nobody else's),
// so for someone else's badge it opens on their level instead: that level's group and perks picked, with a line saying
// whose level it is. Pure, so the tests check the links and what the screen makes of a link's level.

export type LevelKind = 'wealth' | 'charm';

/** The level screen for a badge: mine without a level, someone else's with theirs (`lv`). */
export function levelHref(kind: LevelKind, level: number | null, mine: boolean): string {
  const tab = kind === 'charm' ? 'tab=charm' : '';
  const lv = !mine && level !== null && Number.isSafeInteger(level) && level > 0 ? `lv=${level}` : '';
  const q = [tab, lv].filter(Boolean).join('&');
  return q ? `/seviye?${q}` : '/seviye';
}

/**
 * The level a link asks the screen to open on: a whole number from 1 to the table's top (`max`), else none (a bad or
 * missing value, or a level the table doesn't have: the screen opens on my own level as before).
 */
export function linkedLevel(raw: unknown, max: number): number | null {
  const s = Array.isArray(raw) ? raw[0] : raw;
  if (typeof s !== 'string' || !/^\d{1,4}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= max ? n : null;
}
