// Live mode (lib/live): my Rütbe as the server has it (server/api/rank-privileges.mjs). Before this the phone kept the
// tier it bought on its own and never saw it end, a staff grant, or a purchase made on another phone; now the server's
// answer is read on signing in, every minute or so, after a Rütbe purchase and each time a Rütbe screen comes to the
// front, and the store takes the tier and the days left from it (lib/live/sync). My choices (on/off per right, the
// username style) are read and saved here too. An older server (no /api/ranks) leaves the phone as it was.
import * as api from '@/lib/api';
import { loadLooks } from '@/lib/live/looks';
import { focusStore } from '@/lib/live/focus-store';
import { liveMode, myServerId } from '@/lib/live';
import { parseMyRank, parseRankMatrix, parseRankPrefs, type MyRank, type RankPrefs } from '@/lib/rank-core';

const takers = new Set<(r: MyRank) => void>();
const store = focusStore(async () => {
  const r = parseMyRank(await api.rankPrivileges());
  if (r) takers.forEach((t) => t(r));
  // A screen opened before signing in finished (a restored or deep-linked Rütbe screen) had its first read of my
  // choices dropped (it belonged to no account yet, and a refresh would join that same read): read them now that the
  // account is known.
  if (r && !prefs.current()) {
    void api
      .rankPrefs()
      .then((x) => {
        const p = parseRankPrefs(x);
        if (p) prefs.put(p);
      })
      .catch(() => {});
  }
  return r;
});
/** My Rütbe and its rights (null until read, and always without a server). */
export const useMyRank = (on = true) => store.useData(on);
/** The last read failed and nothing is held: Rütbe Ayrıcalıklarım says so with "Tekrar dene". */
export const useMyRankFailed = (on = true) => store.useFailed(on);
/** Reads it again now (signing in, after a purchase). */
export const refreshRank = store.refresh;
/** `fn` hears every read (the store takes my tier and days from it); returns the unsubscribe. */
export function onRank(fn: (r: MyRank) => void) {
  takers.add(fn);
  return () => void takers.delete(fn);
}

const matrix = focusStore(async () => parseRankMatrix(await api.rankMatrix()));
/** What each tier gets of the engine's rights (the Rütbe page); null until read, and without a server. */
export const useRankMatrix = (on = true) => matrix.useData(on);

const prefs = focusStore(async () => parseRankPrefs(await api.rankPrefs()));
/** My on/off and username style, with the styles my tier opens (null until read). */
export const useRankPrefs = (on = true) => prefs.useData(on);

/**
 * Saves some of my choices; the screens show the answer, the rooms I'm in hear it from the server at once, and my own
 * look is read again so my badge and name show the change here too. Throws the server's sentence when refused.
 */
export async function saveRankChoice(body: { prefs?: Record<string, boolean>; choices?: { nameStyle?: string | null; entryMusic?: string | null } }) {
  if (!liveMode()) return;
  const next = parseRankPrefs(await api.saveRankPrefs(body), prefs.current());
  if (next) prefs.put(next);
  void store.refresh();
  const me = myServerId();
  if (me) void loadLooks([me], Date.now());
  return next;
}
export type { MyRank, RankPrefs };
