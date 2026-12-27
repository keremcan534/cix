// API oyunları (server/api/game-providers.mjs, docs/API_OYUNLARI.md): games a provider plays on its own servers, opened
// in a web view and paid from the same coins as everything else (owners, 12 Dec 2026: a win is a normal coin, it can
// be gifted). Pure: reads the server's answers defensively, so a malformed one shows nothing instead of crashing, and
// speaks TingU's page bridge (its sgame_inside / webkit / sgame_flutter calls, and the app's calls back).
//   GET  /api/games          → { games: [{ id, name, icon, category, provider, orientation, money, needLevel, locked }], gameCoins, coins, night?,
//                                inRoom?: { id, name, icon } }
//   POST /api/games/launch   → { url, expiresAt, orientation }

export type ApiGame = {
  id: string;
  name: string;
  /** https only; null: the screen draws a plain tile. */
  icon: string | null;
  category: string;
  provider: string;
  orientation: 'portrait' | 'landscape';
  /** Has spending and wins (the provider calls the server's wallet); false: a free game. */
  money: boolean;
  /** Cömertlik level the games open from; `locked`: mine is below it now. */
  needLevel: number;
  locked: boolean;
};
/** A game with its own icon in every room, over the rocket. */
export type RoomGame = { id: string; name: string; icon: string };
/**
 * `night`: Gecenin oyunu, the id of one of `games`; null when the server names none (an older one too).
 * `inRoom`: the game whose icon stands in the rooms, if the server has one for me; it is not among `games`. Which game,
 * its name and its picture are the server's alone (owners, 24 Dec 2026), so it changes without a new version of the app.
 */
export type ApiGames = { games: ApiGame[]; gameCoins: number | null; coins: number | null; night: string | null; inRoom: RoomGame | null };
export type ApiLaunch = { url: string; expiresAt: number | null; orientation: 'portrait' | 'landscape' };

export const NO_GAMES: ApiGames = Object.freeze({ games: [], gameCoins: null, coins: null, night: null, inRoom: null }) as ApiGames;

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
  const name = g && str(g.name, 60);
  if (!g || !id || !name) return null;
  return {
    id,
    name,
    icon: safeUrl(g.icon, 1000),
    category: str(g.category, 30) ?? '',
    provider: str(g.provider, 40) ?? '',
    orientation: g.orientation === 'landscape' ? 'landscape' : 'portrait',
    money: g.money !== false,
    needLevel: whole(g.needLevel) ?? 0,
    locked: g.locked === true,
  };
}

/** The rooms' game: shown only whole, with a picture. */
function roomGameOf(v: unknown): RoomGame | null {
  const g = obj(v);
  const id = g && str(g.id, 64);
  const name = g && str(g.name, 60);
  const icon = g && safeUrl(g.icon, 1000);
  return id && name && icon ? { id, name, icon } : null;
}

/** GET /api/games as this phone shows it: unreadable games are left out, at most 200, ids once. */
export function parseApiGames(v: unknown): ApiGames {
  const r = obj(v);
  if (!r || !Array.isArray(r.games)) return NO_GAMES;
  const seen = new Set<string>();
  const games: ApiGame[] = [];
  for (const x of r.games.slice(0, 200)) {
    const g = gameOf(x);
    if (!g || seen.has(g.id)) continue;
    seen.add(g.id);
    games.push(g);
  }
  const night = str(r.night, 64);
  return { games, gameCoins: whole(r.gameCoins), coins: whole(r.coins), night: night && seen.has(night) ? night : null, inRoom: roomGameOf(r.inRoom) };
}

/** Oyun merkezi's stage, at most 3: the night's game when it is on a shown shelf, then the first of each shelf. */
export function stageOf(shelves: ApiGame[][], night: string | null): ApiGame[] {
  const tonight = shelves.flat().find((g) => g.id === night);
  const firsts = shelves.flatMap((list) => list.slice(0, 1)).filter((g) => g !== tonight);
  return [...(tonight ? [tonight] : []), ...firsts].slice(0, 3);
}

/** One line of Oyun merkezi's winners (GET /api/games/wins): `name` null when they hide it from announcements. */
export type ApiWin = { name: string | null; game: string; icon: string | null; coins: number };

/** GET /api/games/wins as shown: unreadable rows left out, at most 20. */
export function parseGameWins(v: unknown): ApiWin[] {
  const r = obj(v);
  if (!r || !Array.isArray(r.wins)) return [];
  const out: ApiWin[] = [];
  for (const x of r.wins.slice(0, 20)) {
    const w = obj(x);
    const game = w && str(w.game, 40);
    const coins = w && whole(w.coins);
    if (!w || !game || !coins) continue;
    out.push({ name: str(w.name, 40), game, icon: safeUrl(w.icon, 1000), coins });
  }
  return out;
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

/** An address inside a game's frame that would open another app (a phone call, a store, an intent): never followed. */
export const leavesApp = (url: string) => /^[a-z][a-z0-9+.-]*:/i.test(url) && !/^(https?|about|data|blob|javascript):/i.test(url);

/** The game's way back (the server's `{lobby}`, similarclub://oyunlar): the screen closes the game. */
export const isLobby = (url: string) => /^similarclub:\/\/oyunlar\b/i.test(url);

// --- TingU's bridge (its Frontend Integration Guide): the game page calls the app, the app calls the page -------------

const SPLASH_GONE = { similar: 'splash_gone' };
/** What a game page may ask of the app. Anything else it posts is ignored. */
export const GAME_CALLS = ['showRecharge', 'eventVibrat', 'closeChangeGameAni', 'closeGame', 'updateAppCoin', 'shareScreenShot'] as const;
export type GameCall = (typeof GAME_CALLS)[number];
/** What the app tells the page: a top-up screen closed, the app went to the background or came back. */
export type AppEvent = 'recharge_end' | 'application_enter_background' | 'application_enter_foreground';

/**
 * Put in the page before its own scripts: TingU's three ways in (Android's `sgame_inside.<call>(arg)`, iOS's
 * `webkit.messageHandlers.<call>.postMessage(arg)`, Flutter's `sgame_flutter.postMessage('{"methodName","params"}')`)
 * all end in one message to the app: `{ methodName, params }`. iOS's own message handlers are left as they are.
 */
export const BRIDGE_JS = `(function () {
  if (window.__similarBridge) return;
  window.__similarBridge = true;
  var names = ${JSON.stringify(GAME_CALLS)};
  var send = function (m, p) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify({ methodName: m, params: p === undefined ? null : p })); } catch (e) {}
  };
  var inside = {};
  names.forEach(function (n) { inside[n] = function (a) { send(n, a); }; });
  window.sgame_inside = inside;
  window.sgame_flutter = {
    postMessage: function (s) {
      try { var o = typeof s === 'string' ? JSON.parse(s) : s; if (o && o.methodName) send(o.methodName, o.params); } catch (e) {}
    }
  };
  try {
    window.webkit = window.webkit || {};
    window.webkit.messageHandlers = window.webkit.messageHandlers || {};
    names.forEach(function (n) {
      if (!window.webkit.messageHandlers[n]) window.webkit.messageHandlers[n] = { postMessage: function (a) { send(n, a); } };
    });
  } catch (e) {}
  // TingU's own opening (its logo and bar, #splash in each game's page) is never shown (owners, 13 Dec 2026): the
  // app's cover stays over the page until it is gone, then the game's own loading shows. A page without one says so
  // once it has loaded.
  // Before the page exists a style can be lost, so it goes in again once the page is there, and the element itself is
  // hidden as soon as it shows up.
  var hide = function () {
    try {
      if (!document.getElementById('similar-no-splash') && (document.head || document.body)) {
        var css = document.createElement('style');
        css.id = 'similar-no-splash';
        css.textContent = '#splash{visibility:hidden!important;background:none!important}';
        (document.head || document.body).appendChild(css);
      }
      var el = document.getElementById('splash');
      if (el) {
        el.style.setProperty('visibility', 'hidden', 'important');
        el.style.setProperty('background', 'none', 'important');
      }
    } catch (e) {}
  };
  try {
    hide();
    document.addEventListener('DOMContentLoaded', hide);
    var seen = new MutationObserver(hide);
    seen.observe(document, { childList: true, subtree: true });
  } catch (e) {}
  try {
  var started = Date.now();
  var watch = setInterval(function () {
    hide();
    var s = document.getElementById('splash');
    var gone = s ? s.style.display === 'none' || !s.isConnected : document.readyState !== 'loading';
    if (gone || Date.now() - started > 30000) {
      clearInterval(watch);
      try { seen.disconnect(); } catch (e) {}
      try { window.ReactNativeWebView.postMessage(${JSON.stringify(JSON.stringify(SPLASH_GONE))}); } catch (e) {}
    }
  }, 150);
  } catch (e) {}
})();
true;`;

/** What the page says once TingU's opening is gone (BRIDGE_JS): the app's cover lifts. */
export const isSplashGone = (data: unknown) => data === JSON.stringify(SPLASH_GONE);

/** A message the page posted, as a call the app knows; null for anything else (any page may post anything). */
export function gameCallOf(data: unknown): { call: GameCall; arg: unknown } | null {
  if (typeof data !== 'string' || data.length > 20_000) return null;
  let o: Record<string, unknown> | null;
  try {
    o = obj(JSON.parse(data));
  } catch {
    return null;
  }
  const call = o && o.methodName;
  if (typeof call !== 'string' || !(GAME_CALLS as readonly string[]).includes(call)) return null;
  let arg = o!.params ?? null;
  // Flutter sends its params as a JSON string.
  if (typeof arg === 'string' && /^[[{]/.test(arg)) {
    try {
      arg = JSON.parse(arg);
    } catch {}
  }
  return { call: call as GameCall, arg };
}

/** How long to vibrate for `eventVibrat(ms)`: 10–1000 ms; a value that is no number, 0 (none). */
export function vibrateMs(arg: unknown): number {
  const v = obj(arg);
  const raw = typeof arg === 'number' || typeof arg === 'string' ? Number(arg) : v ? Number(v.time ?? v.ms ?? v.duration) : NaN;
  return Number.isFinite(raw) && raw > 0 ? Math.min(1000, Math.max(10, Math.round(raw))) : 0;
}

/** The script that tells the page an app event, when the page has that function (TingU's window.<event>()). */
export const appEventJs = (e: AppEvent) => `try { if (typeof window.${e} === 'function') window.${e}(); } catch (e) {} true;`;
