// API oyunları (server/api/game-providers.mjs, docs/API_OYUNLARI.md): games a provider plays on its own servers, opened
// in a web view. Pure: reads the server's answers defensively, so a malformed one shows nothing instead of crashing.
//   GET  /api/games          → { games: [{ id, name, icon, category, provider, orientation, chance, money, needLevel, locked }], gameCoins, coins }
//   POST /api/games/launch   → { url, expiresAt, orientation }

export type ApiGame = {
  id: string;
  name: string;
  /** https only; null: the screen draws a plain tile. */
  icon: string | null;
  category: string;
  provider: string;
  orientation: 'portrait' | 'landscape';
  /** Played with coins for a prize drawn by chance: the screen shows the 18+ and game-coin notes. */
  chance: boolean;
  /** Has bets and wins (the provider calls the server's wallet); false: a free game. */
  money: boolean;
  /** Cömertlik level it opens from; `locked`: mine is below it now. */
  needLevel: number;
  locked: boolean;
};
export type ApiGames = { games: ApiGame[]; gameCoins: number | null; coins: number | null };
export type ApiLaunch = { url: string; expiresAt: number | null; orientation: 'portrait' | 'landscape' };

export const NO_GAMES: ApiGames = Object.freeze({ games: [], gameCoins: null, coins: null }) as ApiGames;

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const whole = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

/** An https address a web view may open (nothing else: no http, javascript:, file: or data:). */
export function safeUrl(v: unknown, max = 4000): string | null {
  if (typeof v !== 'string' || v.length > max) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !!u.hostname ? u.toString() : null;
  } catch {
    return null;
  }
}

function gameOf(v: unknown): ApiGame | null {
  const g = obj(v);
  const id = g && str(g.id, 64);
  const name = g && str(g.name, 40);
  if (!g || !id || !name) return null;
  return {
    id,
    name,
    icon: safeUrl(g.icon, 1000),
    category: str(g.category, 30) ?? '',
    provider: str(g.provider, 40) ?? '',
    orientation: g.orientation === 'landscape' ? 'landscape' : 'portrait',
    // Unknown is treated as a game of chance: the stricter notes show.
    chance: g.chance !== false,
    money: g.money !== false,
    needLevel: whole(g.needLevel) ?? 0,
    locked: g.locked === true,
  };
}

/** GET /api/games as this phone shows it: unreadable games are left out, at most 100, ids once. */
export function parseApiGames(v: unknown): ApiGames {
  const r = obj(v);
  if (!r || !Array.isArray(r.games)) return NO_GAMES;
  const seen = new Set<string>();
  const games: ApiGame[] = [];
  for (const x of r.games.slice(0, 100)) {
    const g = gameOf(x);
    if (!g || seen.has(g.id)) continue;
    seen.add(g.id);
    games.push(g);
  }
  return { games, gameCoins: whole(r.gameCoins), coins: whole(r.coins) };
}

/** POST /api/games/launch: the address to open, or null when the answer can't be opened safely. */
export function parseApiLaunch(v: unknown): ApiLaunch | null {
  const r = obj(v);
  const url = r && safeUrl(r.url);
  if (!r || !url) return null;
  const at = typeof r.expiresAt === 'string' ? Date.parse(r.expiresAt) : typeof r.expiresAt === 'number' ? r.expiresAt : NaN;
  return { url, expiresAt: Number.isFinite(at) ? at : null, orientation: r.orientation === 'landscape' ? 'landscape' : 'portrait' };
}

/**
 * Whether the web view may follow a link the game opens: https only, and nothing that leaves for another app (a store,
 * a phone call, an intent). The game's own pages and its provider's other hosts are fine.
 */
export const mayNavigate = (url: string) => safeUrl(url) !== null;

/** The game's way back to the lobby (the server's `{lobby}`, similarclub://oyunlar): the screen closes the game. */
export const isLobby = (url: string) => /^similarclub:\/\/oyunlar\b/i.test(url);
