// Which notices ring with the coin top-up's cash sound, and when a ring is a new top-up's (lib/coin-sound plays it).
// Pure: the tests load it.

/** The notice categories that ring with the cash sound (server push.mjs COIN_SOUND). */
export const COIN_SOUND_CATEGORIES: readonly string[] = ['topup', 'coins_bank'];
/** Two rings closer than this are one top-up's two messages (the live line's and the push's): the second is skipped. */
export const COIN_SOUND_GAP_MS = 4000;

/** Whether a push's or the live line's data is a top-up notice. */
export function isCoinNotice(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const d = data as { type?: unknown; category?: unknown };
  return d.type === 'team' && typeof d.category === 'string' && COIN_SOUND_CATEGORIES.includes(d.category);
}

/** Whether a ring at `now` is a new top-up's, the last one having rung at `last` (0: never). */
export const coinSoundDue = (now: number, last: number, gap = COIN_SOUND_GAP_MS) => last === 0 || now - last >= gap;
