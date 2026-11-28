// API oyunları on this phone (lib/api-games-core): the server's list, kept once for every screen that offers it
// (Oyunlar, the profile's card, the room menu), read again when one of them opens. The demo (no server) and an older
// server (404) have none. A launch asks the server for a fresh session each time.
import { useEffect, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { NO_GAMES, parseApiGames, parseApiLaunch, type ApiGames, type ApiLaunch } from '@/lib/api-games-core';
import { liveMode, onAccountChange } from '@/lib/live';

let state: ApiGames = NO_GAMES;
let loading: Promise<void> | null = null;
let readAt = 0;
const listeners = new Set<() => void>();
const set = (s: ApiGames) => {
  state = s;
  listeners.forEach((l) => l());
};
onAccountChange(() => {
  readAt = 0;
  set(NO_GAMES);
});

/** Reads the list again (at most every 20 seconds unless `force`); a failed read keeps the last one. */
export function refreshApiGames(force = false): Promise<void> {
  if (!liveMode()) return Promise.resolve();
  if (loading) return loading;
  if (!force && Date.now() - readAt < 20_000) return Promise.resolve();
  loading = api
    .apiGames()
    .then((r) => {
      readAt = Date.now();
      set(parseApiGames(r));
    })
    .catch((e) => {
      // An older server has no such call: no games.
      if (e instanceof api.ApiError && e.status === 404) {
        readAt = Date.now();
        set(NO_GAMES);
      }
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** The list now; reads it when a screen using it opens. */
export function useApiGames(): ApiGames & { refresh: (force?: boolean) => Promise<void> } {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
  useEffect(() => {
    void refreshApiGames();
  }, []);
  return { ...s, refresh: refreshApiGames };
}

/** A fresh session for `game`: the address to open. Throws the server's sentence (closed, locked, too young). */
export async function launchApiGame(game: string): Promise<ApiLaunch> {
  const r = parseApiLaunch(await api.apiGameLaunch(game));
  if (!r) throw new Error('Oyun açılamadı. Biraz sonra tekrar dene.');
  return r;
}
