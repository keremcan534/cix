// API oyunları on this phone (lib/api-games-core): the server's list, kept once for every screen that offers it
// (Profil › Oyun merkezi, the room menu's Oyunlar), read again when one of them opens. Only while the server says the
// games are on (GET /api/config `games`, lib/remote-config): off, nothing is shown or read. The demo (no server) and
// an older server (404) have none. A launch asks the server for a fresh session each time.
import { useEffect, useState, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { NO_GAMES, parseApiGames, parseApiLaunch, parseGameWins, type ApiGames, type ApiLaunch, type ApiWin } from '@/lib/api-games-core';
import { liveMode, myServerId, onAccountChange } from '@/lib/live';
import { everyWhileActive } from '@/lib/live/while-active';
import { remoteConfig, useRemoteConfig } from '@/lib/remote-control';

let state: ApiGames = NO_GAMES;
let loading: Promise<void> | null = null;
let readAt = 0;
const listeners = new Set<() => void>();
const set = (s: ApiGames) => {
  state = s;
  listeners.forEach((l) => l());
};
// Another account: its own list. The first answer of a run names the account too, after a room may have read the list
// already: a screen still open reads it again, or its Oyunlar would stay away (owners, 19 Dec 2026, iPhone). An answer
// on its way for the account before is dropped (`loading` is no longer its read).
onAccountChange(() => {
  readAt = 0;
  loading = null;
  set(NO_GAMES);
  if (myServerId() && listeners.size > 0 && remoteConfig().games) void refreshApiGames(true);
});

/** Whether this phone shows the games at all: a live build whose server says they are on (absent: off). */
export function useGamesOn() {
  const on = useRemoteConfig().games;
  return liveMode() && on;
}

/** Reads the list again (at most every 20 seconds unless `force`); a failed read keeps the last one. */
export function refreshApiGames(force = false): Promise<void> {
  if (!liveMode()) return Promise.resolve();
  if (loading) return loading;
  if (!force && Date.now() - readAt < 20_000) return Promise.resolve();
  const read: Promise<void> = api
    .apiGames()
    .then((r) => {
      if (loading !== read) return;
      readAt = Date.now();
      set(parseApiGames(r));
    })
    .catch((e) => {
      // An older server has no such call: no games.
      if (loading === read && e instanceof api.ApiError && e.status === 404) {
        readAt = Date.now();
        set(NO_GAMES);
      }
    })
    .finally(() => {
      if (loading === read) loading = null;
    });
  loading = read;
  return read;
}

/** The list now (empty while the games are off); reads it when a screen using it opens. */
export function useApiGames(): ApiGames & { refresh: (force?: boolean) => Promise<void> } {
  const on = useGamesOn();
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
  useEffect(() => {
    if (on) void refreshApiGames();
  }, [on]);
  return { ...(on ? s : NO_GAMES), refresh: refreshApiGames };
}

/**
 * Whether the games are offered on this phone at all (Profil › Oyun merkezi, the room's Oyunlar): on, and the server
 * listed some for me. Below the Cömertlik level the server lists none (owners, 12 Dec 2026: "kimse görmeyecek
 * cömertlik 10 değilse"), so nothing about the games shows.
 */
export function useGamesShown() {
  return useApiGames().games.length > 0;
}

/** The game whose icon stands in the rooms, if the server has one for me (it says who sees it). */
export const useRoomGame = () => useApiGames().inRoom;

/** A fresh session for `game`: the address to open. Throws the server's sentence (off, closed, locked). */
export async function launchApiGame(game: string): Promise<ApiLaunch> {
  const r = parseApiLaunch(await api.apiGameLaunch(game));
  if (!r) throw new Error('Oyun açılamadı. Biraz sonra tekrar dene.');
  return r;
}

/**
 * Oyun merkezi's winners line (GET /api/games/wins): read when the screen opens and every minute while it is open;
 * none while the games are off, in the demo or from an older server.
 */
export function useGameWins(): ApiWin[] {
  const on = useGamesOn();
  const [wins, setWins] = useState<ApiWin[]>([]);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const read = () =>
      api
        .apiGameWins()
        .then((r) => alive && setWins(parseGameWins(r)))
        .catch(() => {});
    void read();
    const stop = everyWhileActive(read, 60_000);
    return () => {
      alive = false;
      stop();
    };
  }, [on]);
  return on ? wins : [];
}
