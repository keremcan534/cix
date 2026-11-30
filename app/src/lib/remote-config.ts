// What the server's GET /api/config says about this app (server/api/features.mjs): the minimum version, where
// to update, a notice banner, where the staff's Yönetim is when it is on the web, features switched off for a
// while, and the live settings version. Pure logic, no
// React; the fetching and the hooks are in lib/remote-control, the screens in components/remote-control.

export const FEATURES = ['gifts', 'purchases', 'topup', 'exchange', 'jeton', 'games', 'dm', 'rooms', 'withdraw', 'iliski'] as const;
export type Feature = (typeof FEATURES)[number];

/** The welcome screen's ways in. `dev` = this device's development account (test servers only). */
export type SignInFlags = { dev: boolean; google: boolean; email: boolean; phone: boolean };
/** How Ayarlar can check a phone number. */
export type VerifyFlags = { sms: boolean; whatsapp: boolean };

export type RemoteConfig = {
  minVersion: string | null;
  updateUrl: string | null;
  notice: string | null;
  /** The SimilarClub notice on entering a room (Canlı ayarlar › Odalar); null: the app's own (an older server). */
  roomRules: string | null;
  /** Yönetim's website (Canlı ayarlar › Yönetim sitesi): set, Ayarlar › Yönetim opens it instead of the in-app
   *  screen; null keeps the screen (an older server sends none). */
  adminSite: string | null;
  featuresOff: Feature[];
  /** Old games' switches (server/api/game-switch.mjs): this app asks the config without them (?games=0), so these stay
   *  empty; kept so an answer that has them still reads. */
  gamesOff: string[];
  gamesStaff: string[];
  /** The server's live settings version (Canlı ayarlar); 0 from an older server. When it changes, the live
   *  catalog is read again (lib/remote-control, lib/live/catalog-live). */
  v: number;
  /** null: the server sent no sign-in switches (an older server, or no answer yet). */
  signIn: SignInFlags | null;
  verify: VerifyFlags;
};

const VERIFY_OFF: VerifyFlags = { sms: false, whatsapp: false };
/** Nothing set: what the app uses before the first answer, and without a server. */
export const EMPTY_CONFIG: RemoteConfig = { minVersion: null, updateUrl: null, notice: null, roomRules: null, adminSite: null, featuresOff: [], gamesOff: [], gamesStaff: [], v: 0, signIn: null, verify: VERIFY_OFF };

const GAME_ID = /^[a-z0-9_]{1,30}$/;
/** A list of game ids as the server sends it; anything else is left out. */
const gameIdsOf = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && GAME_ID.test(x)))].slice(0, 100) : []);
const isFeature = (v: unknown): v is Feature => typeof v === 'string' && (FEATURES as readonly string[]).includes(v);
const record = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** The server's sign-in switches: only a real `true` turns one on, so a switch an older server lacks stays off. */
export function parseSignIn(raw: unknown): SignInFlags | null {
  const r = record(raw);
  return r ? { dev: r.dev === true, google: r.google === true, email: r.email === true, phone: r.phone === true } : null;
}
/** The phone-check switches; any one missing is off. */
export function parseVerify(raw: unknown): VerifyFlags {
  const r = record(raw);
  return r ? { sms: r.sms === true, whatsapp: r.whatsapp === true } : VERIFY_OFF;
}

/** The server's answer (or a saved copy) as a config; anything malformed is left out, never thrown. */
export function parseConfig(raw: unknown): RemoteConfig {
  if (!raw || typeof raw !== 'object') return EMPTY_CONFIG;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const min = str(r.minVersion, 20);
  const url = str(r.updateUrl, 500);
  const site = str(r.adminSite, 200);
  return {
    minVersion: min && parseVersion(min) ? min : null,
    updateUrl: url && /^https:\/\/\S+$/.test(url) ? url : null,
    notice: str(r.notice, 300),
    roomRules: str(r.roomRules, 400),
    adminSite: site && /^https:\/\/[^\s/]+\.\S{2,}$/.test(site) ? site : null,
    featuresOff: Array.isArray(r.featuresOff) ? [...new Set(r.featuresOff.filter(isFeature))] : [],
    gamesOff: gameIdsOf(r.gamesOff),
    gamesStaff: gameIdsOf(r.gamesStaff),
    v: typeof r.v === 'number' && Number.isSafeInteger(r.v) && r.v >= 0 ? r.v : 0,
    signIn: parseSignIn(r.signIn),
    verify: parseVerify(r.verify),
  };
}

/** "1.2.3" → [1, 2, 3]; missing parts are 0, a suffix ("-beta", "+5") is ignored. Null when it isn't a version. */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?\s*$/.exec(v);
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}

/** <0 when a is older than b, 0 when equal, >0 when newer. Something that isn't a version counts as 0.0.0. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a) ?? [0, 0, 0];
  const y = parseVersion(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** True when this app (`current`) is below the minimum the server asks for. */
export const needsUpdate = (current: string, config: RemoteConfig) => !!config.minVersion && !!parseVersion(current) && compareVersions(current, config.minVersion) < 0;

export const isOff = (config: RemoteConfig, f: Feature) => config.featuresOff.includes(f);

/** The site's address as Ayarlar › Yönetim shows it: its host ("panel.ornek.com"). */
export const siteHost = (url: string) => url.replace(/^https:\/\//, '').split(/[/?#]/)[0];

const LABEL: Record<Feature, string> = {
  gifts: 'Hediye gönderme',
  purchases: 'Jeton satın alma',
  topup: 'Jeton yükleme',
  exchange: 'Elmas çevirme',
  jeton: 'Coins Bank',
  games: 'Oyunlar',
  dm: 'Özel mesajlar',
  rooms: 'Sesli odalar',
  withdraw: 'Para çekme',
  iliski: 'İlişki',
};
export const featureLabel = (f: Feature) => LABEL[f];

/** The calm sentence shown where a switched-off feature would be. */
export const offMessage = (f: Feature) => `${LABEL[f]} şu an geçici olarak kapalı. Kısa süre içinde yeniden açılacak; hesabın ve bakiyen güvende.`;

/**
 * Screens that belong to one feature (expo-router route names). `block` replaces the screen with a notice;
 * `banner` keeps the screen (balances, history, old messages) and shows the notice above it.
 */
export const ROUTE_FEATURES: Record<string, { features: Feature[]; mode: 'block' | 'banner' }> = {
  'oda/[id]': { features: ['rooms'], mode: 'block' },
  oyunlar: { features: ['games'], mode: 'block' },
  oyun: { features: ['games'], mode: 'block' },
  'coins-bank': { features: ['jeton'], mode: 'block' },
  'sohbet/[id]': { features: ['dm'], mode: 'banner' },
  cuzdan: { features: ['topup', 'purchases'], mode: 'banner' },
  'gelir/index': { features: ['exchange'], mode: 'banner' },
  // New requests stop; the history and cancelling a pending one stay (server features.mjs).
  'yayinci/cek': { features: ['withdraw'], mode: 'banner' },
  // Acil durum › İlişki (server features.mjs): Merkez and its screens show the notice; the relationship card on
  // profiles and its settings stay (ending one stays open).
  'iliski/index': { features: ['iliski'], mode: 'banner' },
  'iliski/gorevler': { features: ['iliski'], mode: 'block' },
  'iliski/anilar': { features: ['iliski'], mode: 'block' },
  'iliski/koleksiyon': { features: ['iliski'], mode: 'block' },
  'iliski/siralama': { features: ['iliski'], mode: 'block' },
  'iliski/seviyeler': { features: ['iliski'], mode: 'block' },
};

/** The switched-off feature of a screen and how to show it, or null when the screen is fully on. */
export function routeGate(config: RemoteConfig, route: string): { feature: Feature; mode: 'block' | 'banner' } | null {
  const g = ROUTE_FEATURES[route];
  const f = g?.features.find((x) => isOff(config, x));
  return g && f ? { feature: f, mode: g.mode } : null;
}
