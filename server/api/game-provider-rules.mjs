// API oyunları: the pure rules of third-party games (game-providers.mjs, docs/API_OYUNLARI.md). What a provider's
// launch address may hold and how it is filled in, the signature of a provider's wallet call, the shape of its body,
// the player id a provider sees instead of ours, and the two live settings (Canlı ayarlar › API oyunları). Pure
// (node:crypto only, no database, no core.mjs), so the registry and the tests import it.
import crypto from 'node:crypto';

export const GAME_API_GROUP = 'API oyunları';
/**
 * A provider's or a game's status: off for everyone, staff (admin accounts and the Test hesapları of Canlı ayarlar
 * test_ids, to try it), on for everyone.
 */
export const STATUSES = Object.freeze(['off', 'staff', 'on']);
export const ORIENTATIONS = Object.freeze(['portrait', 'landscape']);
/** The games section's shelves: id → what the app may write. */
export const CATEGORIES = Object.freeze({ slot: 'Slot', crash: 'Crash', kart: 'Kart', masa: 'Masa', arcade: 'Arcade', bulmaca: 'Bulmaca', spor: 'Spor', diger: 'Diğer' });
/** What a launch address may hold; {token} is required. */
export const PLACEHOLDERS = Object.freeze(['token', 'game', 'lang', 'player', 'lobby']);
export const ACTIONS = Object.freeze(['authenticate', 'balance', 'debit', 'credit', 'rollback']);
/**
 * How a provider calls our wallet: 'standard' our own contract (one address, JSON, HMAC-SHA256, the key made here),
 * 'tingu' TingU's (an address per call, a form, TingU's MD5 signature, the key TingU gives).
 */
export const KINDS = Object.freeze(['standard', 'tingu']);
/** TingU's calls, the last part of the address: /api/games/wallet/<provider>/<op>. */
export const TINGU_OPS = Object.freeze(['userinfo', 'balance', 'reimburse']);
/** The wallet calls that move or read money: a free provider (money = false) may only authenticate. */
export const MONEY_ACTIONS = Object.freeze(['balance', 'debit', 'credit', 'rollback']);
/** How long a launch's token lets the provider take bets (a credit or rollback after it still settles). */
export const SESSION_HOURS = 6;
/** A wallet call's X-Timestamp may be this far from our clock, either way. */
export const SIGNATURE_WINDOW_S = 300;
export const CURRENCY = 'COIN';
export const LANG = 'tr';

export const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{1,23}$/;
export const GAME_ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
/** The provider's own code for a game: what {game} becomes. */
export const GAME_CODE = /^[A-Za-z0-9._:/-]{1,100}$/;
/** A provider's transaction and round ids. */
export const TX_ID = /^[A-Za-z0-9._:-]{1,100}$/;
export const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

/** The ledger ref of a provider's transaction: server-made (a ':' no client ref may hold), unique per provider. */
export const ledgerRef = (provider, txId) => `gp:${provider}:${txId}`;

/** The id `provider` knows a person by: an HMAC of our id with the provider's salt, which never leaves the server. */
export const playerOf = (salt, userId) => crypto.createHmac('sha256', String(salt)).update(String(userId)).digest('hex').slice(0, 32);

const PLACEHOLDER = /\{([a-z]+)\}/g;
const SAMPLE = { token: 'T0KEN', game: 'game-1', lang: LANG, player: 'p1', lobby: 'similarclub://oyunlar' };

/** The launch address filled in: each placeholder becomes its value, URL-encoded. */
export const launchUrlOf = (template, values) => String(template).replace(PLACEHOLDER, (all, k) => (PLACEHOLDERS.includes(k) ? encodeURIComponent(String(values[k] ?? '')) : all));

/**
 * Why `v` can't be a launch address (Turkish, for the panel), or null: https only, at most 500 characters, {token}
 * in it, no placeholder other than PLACEHOLDERS, no user name or password, a real host.
 */
export function launchUrlError(v) {
  if (typeof v !== 'string' || !v.trim()) return 'Açılış adresi gerekli';
  const s = v.trim();
  if (s.length > 500) return 'Açılış adresi en çok 500 karakter olabilir';
  if (!s.startsWith('https://')) return 'Açılış adresi https:// ile başlamalı';
  if (!s.includes('{token}')) return 'Açılış adresinde {token} olmalı';
  const unknown = [...s.matchAll(PLACEHOLDER)].map((m) => m[1]).filter((k) => !PLACEHOLDERS.includes(k));
  if (unknown.length) return `Açılış adresinde bilinmeyen alan: {${unknown[0]}}. Kullanılabilenler: ${PLACEHOLDERS.map((k) => `{${k}}`).join(' ')}`;
  const filled = launchUrlOf(s, SAMPLE);
  if (/[{}\s]/.test(filled)) return 'Açılış adresinde boşluk ya da kapanmamış süslü parantez var';
  let u;
  try {
    u = new URL(filled);
  } catch {
    return 'Açılış adresi geçerli bir adres değil';
  }
  if (u.protocol !== 'https:' || !u.hostname.includes('.')) return 'Açılış adresi https:// ile başlayan gerçek bir adres olmalı';
  if (u.username || u.password) return 'Açılış adresinde kullanıcı adı ya da şifre olamaz';
  return null;
}

/** A game's icon: an https address of at most 500 characters, or null for none. Why not (Turkish), or null. */
export function iconError(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || v.length > 500) return 'İkon adresi en çok 500 karakter olabilir';
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' || u.username || u.password) return 'İkon adresi https:// ile başlamalı';
  } catch {
    return 'İkon adresi geçerli bir adres değil';
  }
  return null;
}

/** The signature a provider sends in X-Signature: hex HMAC-SHA256 of "<timestamp>.<raw body>" with its secret. */
export const signatureOf = (secret, timestamp, raw) => crypto.createHmac('sha256', String(secret)).update(`${timestamp}.${raw}`).digest('hex');

/**
 * Why a wallet call's signature is refused ('bad_signature', 'bad_timestamp'), or null when it holds. Compared in
 * constant time on the raw body as it arrived; the timestamp is unix seconds within SIGNATURE_WINDOW_S of `now` (ms).
 */
export function signatureError({ secret, timestamp, signature, raw, now = Date.now() }) {
  const ts = typeof timestamp === 'string' && /^\d{1,12}$/.test(timestamp.trim()) ? Number(timestamp.trim()) : NaN;
  if (!Number.isSafeInteger(ts) || Math.abs(now / 1000 - ts) > SIGNATURE_WINDOW_S) return 'bad_timestamp';
  const given = Buffer.from(typeof signature === 'string' ? signature.trim().toLowerCase() : '', 'utf8');
  const want = Buffer.from(signatureOf(secret, timestamp.trim(), raw), 'utf8');
  return given.length === want.length && crypto.timingSafeEqual(given, want) ? null : 'bad_signature';
}

const idOf = (v) => (typeof v === 'string' && TX_ID.test(v) ? v : null);

/**
 * A wallet call's body, checked: { action, token, txId, roundId, amount, refTxId } (null where the action has none),
 * or null when it is malformed. debit: txId, roundId, a whole amount ≥ 1; credit: txId, roundId, a whole amount ≥ 0;
 * rollback: txId, refTxId (roundId optional). The bet limit is the live setting's, checked by the route.
 */
export function walletBodyOf(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const action = ACTIONS.includes(b.action) ? b.action : null;
  if (!action || typeof b.token !== 'string' || !TOKEN.test(b.token)) return null;
  const out = { action, token: b.token, txId: null, roundId: null, amount: null, refTxId: null };
  if (action === 'authenticate' || action === 'balance') return out;
  out.txId = idOf(b.txId);
  if (!out.txId) return null;
  if (action === 'rollback') {
    out.refTxId = idOf(b.refTxId);
    if (!out.refTxId || out.refTxId === out.txId) return null;
    if (b.roundId !== undefined && b.roundId !== null && !(out.roundId = idOf(b.roundId))) return null;
    return out;
  }
  out.roundId = idOf(b.roundId);
  if (!out.roundId || !Number.isSafeInteger(b.amount) || b.amount < (action === 'debit' ? 1 : 0)) return null;
  out.amount = b.amount;
  return out;
}

/** What a repeated txId is compared on: the same call again is a replay, anything else a conflict. */
export const requestOf = (w) => ({ action: w.action, roundId: w.roundId, amount: w.amount, refTxId: w.refTxId, ...(w.cents == null ? {} : { cents: w.cents }) });
export const sameRequest = (a, b) =>
  !!a && !!b && a.action === b.action && (a.roundId ?? null) === (b.roundId ?? null) && (a.amount ?? null) === (b.amount ?? null) && (a.refTxId ?? null) === (b.refTxId ?? null) && (a.cents ?? null) === (b.cents ?? null);

// --- TingU (docs/API_OYUNLARI.md "TingU") ------------------------------------------------------------------------
/**
 * TingU's X-Sign: md5 of X-Timestamp, then every field's value in the order of the field names (as JavaScript sorts
 * them, TingU's own example), with nothing between, then the key.
 */
export const tinguSignOf = (secret, timestamp, fields) =>
  crypto
    .createHash('md5')
    .update(`${timestamp}${Object.keys(fields).sort().map((k) => fields[k]).join('')}${secret}`, 'utf8')
    .digest('hex');

/**
 * Why a TingU call's signature is refused ('bad_signature', 'bad_timestamp'), or null when it holds. X-Timestamp is
 * in milliseconds, within SIGNATURE_WINDOW_S of `now`; compared in constant time.
 */
export function tinguSignError({ secret, timestamp, sign, fields, now = Date.now() }) {
  const t = typeof timestamp === 'string' ? timestamp.trim() : '';
  const ms = /^\d{1,15}$/.test(t) ? Number(t) : NaN;
  if (!Number.isSafeInteger(ms) || Math.abs(now - ms) > SIGNATURE_WINDOW_S * 1000) return 'bad_timestamp';
  const given = Buffer.from(typeof sign === 'string' ? sign.trim().toLowerCase() : '', 'utf8');
  const want = Buffer.from(tinguSignOf(secret, t, fields), 'utf8');
  return given.length === want.length && crypto.timingSafeEqual(given, want) ? null : 'bad_signature';
}

/** A form body as { name: value }, or null when it is not one (a name twice, or too many). */
export function formOf(raw) {
  const out = {};
  let n = 0;
  for (const [k, v] of new URLSearchParams(String(raw))) {
    if (Object.hasOwn(out, k) || ++n > 30) return null;
    out[k] = v;
  }
  return out;
}

const DIGITS = /^\d{1,19}$/;
/**
 * An amount as TingU writes it ("-250", "600", "0.37", "12.5", "600.00"), in hundredths of a coin (-25000, 60000, 37,
 * 1250, 60000), or null. Two decimals at most (TingU's balance has two): a third that is not 0 is never rounded away.
 */
export function tinguCentsOf(v) {
  const m = typeof v === 'string' ? /^(-?)(\d{1,12})(?:\.(\d{1,2})0*)?$/.exec(v.trim()) : null;
  if (!m) return null;
  const n = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(n) ? (m[1] && n ? -n : n) : null;
}

/** Hundredths of a coin as a balance TingU reads: 123456 → 1234.56 (a number, two decimals at most: c / 100 of a whole
 *  number prints as its own decimals). */
export const centsBalance = (c) => c / 100;

/**
 * A TingU call's fields, checked: userinfo { userNum, gameCode, token }; balance and reimburse { userNum, gameCode,
 * roundId, orderId, cents } (roundId: "<roomId>:<roundId>", a round is per room; cents: the amount in hundredths). Null
 * when malformed. reimburse's amount is never below 0; balance's sign says what it is (below 0 a bet, else a win).
 */
export function tinguBodyOf(op, f) {
  if (!f || !TINGU_OPS.includes(op) || !DIGITS.test(f.userId ?? '') || !DIGITS.test(f.gameId ?? '')) return null;
  const out = { op, userNum: Number(f.userId), gameCode: f.gameId };
  if (!Number.isSafeInteger(out.userNum)) return null;
  if (op === 'userinfo') return typeof f.token === 'string' && TOKEN.test(f.token) ? { ...out, token: f.token } : null;
  const room = f.roomId === undefined || f.roomId === '' ? '0' : f.roomId;
  if (!DIGITS.test(room) || !DIGITS.test(f.roundId ?? '') || !TX_ID.test(f.orderId ?? '') || f.orderId.length > 90) return null;
  const cents = tinguCentsOf(f.amount);
  if (cents === null || (op === 'reimburse' && cents < 0)) return null;
  return { ...out, roundId: `${room}:${f.roundId}`, orderId: f.orderId, cents };
}

/**
 * Open to `user` now: on for everyone, or staff and an admin account or one of `testers` (the app IDs of Canlı ayarlar ›
 * Test hesapları, owners, 14 Dec 2026: "coins bank hesabı oyunları da test edebilmek istiyorum": a Coins Bank, or any
 * account listed there, tries a game before everyone has it).
 */
export const openFor = (status, user, testers = []) =>
  status === 'on' || (status === 'staff' && (user?.role === 'admin' || (user?.public_no != null && testers.includes(String(user.public_no)))));

/**
 * Canlı ayarlar › API oyunları (live-registry.mjs): the smallest and the biggest bet one debit may take, and how many times its stakes
 * a round may pay at most (a leaked secret can't mint more than that), the games' switch and their Cömertlik level.
 */
export const GAME_API_AMOUNTS = Object.freeze({
  // Owners, 12 Dec 2026: like Şanslı hediye, the games reach the app only when switched on here. Off: /api/config says
  // nothing of them (the app shows no games anywhere), the list is empty, nothing opens and no bet is taken; the wins
  // and refunds of rounds already played still settle.
  games_on: {
    group: GAME_API_GROUP,
    field: 'gamesOn',
    label: 'Oyunlar',
    default: 0,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: '1: oyunlar uygulamada görünür (odada 3 nokta menüsü, profilde Oyun merkezi) ve oynanır. 0: uygulamada oyunlardan hiçbir şey görünmez, yeni oyun açılmaz. Sağlayıcıların ve oyunların kendi durumları (Kapalı, Yöneticiler ve test hesapları, Herkese açık) ayrıca geçerlidir.',
    text: (a, b) => `Oyunlar: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.`,
  },
  // Owners, 12 Dec 2026: every game asks Cömertlik Lv.10 (an approved agency's owner plays without it).
  games_min_wealth: {
    group: GAME_API_GROUP,
    field: 'gamesMinWealth',
    label: 'Oyunlar için Cömertlik seviyesi',
    default: 10,
    bounds: { min: 0, max: 50, step: 1 },
    unit: '',
    help: 'Oyun oynamak için kişinin Cömertlik seviyesi en az bu kadar olmalı (yayıncılar dahil). Onaylı bir ajansın sahibi seviyeye bakılmadan oynar. 0: seviye şartı yok.',
    text: (a, b) => `Oyunlar için Cömertlik Lv.${a} → Lv.${b}.`,
  },
  // Owners, 15 Dec 2026: "yankı seviyesi 6 oyun merkezi görüntülenme": Cömertlik or Yankı, either is enough.
  games_min_charm: {
    group: GAME_API_GROUP,
    field: 'gamesMinCharm',
    label: 'Oyunlar için Yankı seviyesi',
    default: 6,
    bounds: { min: 0, max: 50, step: 1 },
    unit: '',
    help: 'Cömertlik seviyesi yetmeyen biri, Yankı seviyesi en az bu kadarsa da oyunları görür ve oynar (ikisinden biri yeter). 0: Yankı ile açılmaz, yalnız Cömertlik.',
    text: (a, b) => `Oyunlar için Yankı Lv.${a} → Lv.${b}.`,
  },
  // TingU, 12 Dec 2026: the bet steps are the game's own (at most 6); we give only the lowest and the highest bet, and
  // take any amount between them (two decimals). Owners: 10 to 5.000 coins.
  provider_min_bet: {
    group: GAME_API_GROUP,
    field: 'providerMinBet',
    label: 'Oyunlar: tek seferde en az harcama',
    default: 10,
    bounds: { min: 0, max: 1_000_000, step: 1 },
    unit: ' jeton',
    help: 'Bir oyunun tek seferde düşebileceği en az jeton. Altı reddedilir, hiçbir şey düşmez. Oyun kendi bahis basamaklarını bu en az ile en çok arasında seçer. 0: en az yok. En çoktan büyük olursa hiçbir harcama alınmaz.',
    text: (a, b) => `Oyunlarda tek seferde en az ${a} → ${b} jeton.`,
  },
  provider_max_bet: {
    group: GAME_API_GROUP,
    field: 'providerMaxBet',
    label: 'Oyunlar: tek seferde en çok harcama',
    default: 5_000,
    bounds: { min: 1, max: 1_000_000, step: 1 },
    unit: ' jeton',
    help: 'Bir oyunun tek seferde düşebileceği en çok jeton. Fazlası reddedilir, hiçbir şey düşmez. Yükseltmek iki kez onay ister.',
    text: (a, b) => `Oyunlarda tek seferde en çok ${a} → ${b} jeton.`,
  },
  provider_max_win_x: {
    group: GAME_API_GROUP,
    field: 'providerMaxWinX',
    label: 'Oyunlar: bir turda en çok kazanç (harcananın katı)',
    default: 500,
    bounds: { min: 1, max: 10_000, step: 1 },
    unit: ' kat',
    help: 'Bir turun bütün kazançları o turda harcanan jetonun en çok bu kadar katı olabilir; fazlası reddedilir. Sağlayıcının anahtarı çalınsa bile bundan fazla jeton yazılamaz. Yükseltmek iki kez onay ister.',
    text: (a, b) => `Oyunlarda bir turun kazancı en çok harcananın ${a} → ${b} katı.`,
  },
  // Owners, 14 Dec 2026: the provider takes a share of what stays with us (stakes − wins), never of a loss. Only the
  // panel's games summary reads it (Oyun kazancı: Kalan, sağlayıcı payı, Bize kalan); no money moves by it. The finance
  // panel's cost of it is the provider's tariff there (0.12 per TL of the net finance-sync.mjs sends for 12 %): the same
  // rate, kept apart.
  games_provider_fee_pct: {
    group: GAME_API_GROUP,
    field: 'gamesProviderFeePct',
    label: 'Oyunlar: sağlayıcı (TingU) komisyonu',
    default: 12,
    bounds: { min: 0, max: 50, step: 1 },
    unit: '%',
    help: 'Oyun sağlayıcının net oyun gelirinden aldığı pay. Net oyun geliri bahisler eksi kazançlardır; eksiye düşerse pay yoktur. Panelde Oyun kazancı karesi Bize kalanı bu payı düşerek gösterir.',
    text: (a, b) => `Oyun sağlayıcının payı %${a} → %${b}.`,
  },
  // Yörünge, our own game (orbit.mjs; owners, 22 Dec 2026: 20 % stays, 80 % goes back, at most 250.000 coins a round). Neither is written
  // anywhere in the game (their decision).
  orbit_house_pct: {
    group: GAME_API_GROUP,
    field: 'orbitHousePct',
    label: 'Yörünge: kasa payı',
    default: 20,
    bounds: { min: 1, max: 60, step: 1 },
    unit: '%',
    help: 'Yörünge’de harcanan jetonun uzun vadede bizde kalan payı; 100 turun yaklaşık bu kadarında roket kalkmadan patlar. Yeni oran sıradaki turda geçerli olur.',
    text: (a, b) => `Yörünge kasa payı %${a} → %${b}.`,
    big: (before, after) => after !== null && after !== before,
  },
  orbit_max_win: {
    group: GAME_API_GROUP,
    field: 'orbitMaxWin',
    label: 'Yörünge: bir kişinin bir turda en çok kazancı',
    default: 250_000,
    bounds: { min: 1_000, max: 10_000_000, step: 1_000 },
    unit: ' jeton',
    help: 'Bir kişi Yörünge’nin bir turunda en çok bu kadar jeton kazanır: kazancı buna ulaşınca kendiliğinden iner. Bir turda alabileceği yakıt da en çok bunun yarısıdır. Yükseltmek iki kez onay ister.',
    text: (a, b) => `Yörünge’de bir kişinin bir turda en çok kazancı ${a} → ${b} jeton.`,
  },
  // Rüzgâr Gülü, the wheel in the rooms (wind.mjs; owners, 24 Dec 2026: 80 % goes back, prizes and what a gift brings its
  // streamer counted; Cömertlik 6 or Yankı 6). None of it is written anywhere in the game.
  wind_house_pct: {
    group: GAME_API_GROUP,
    field: 'windHousePct',
    label: 'Rüzgâr Gülü: kasa payı',
    default: 20,
    bounds: { min: 5, max: 28, step: 1 },
    unit: '%',
    help: 'Rüzgâr Gülü’nde harcanan jetonun uzun vadede bizde kalan payı. Gidene jeton, JACKPOT, Çarşı eşyası (Çarşı fiyatıyla) ve hediyenin yayıncıya yazdığı sayılır. Çarşı’da bir ödülün fiyatı değişince çark kendini bu paya göre yeniden ayarlar.',
    text: (a, b) => `Rüzgâr Gülü kasa payı %${a} → %${b}.`,
    big: (before, after) => after !== null && after !== before,
  },
  wind_min_wealth: {
    group: GAME_API_GROUP,
    field: 'windMinWealth',
    label: 'Rüzgâr Gülü için Cömertlik seviyesi',
    default: 6,
    bounds: { min: 0, max: 50, step: 1 },
    unit: '',
    help: 'Odadaki Rüzgâr Gülü simgesi, Cömertlik seviyesi en az bu kadar olana görünür; Yankı seviyesi yeten de görür. İkisi de yetmeyen hiçbir şey görmez. 0: herkes görür.',
    text: (a, b) => `Rüzgâr Gülü için Cömertlik Lv.${a} → Lv.${b}.`,
  },
  wind_min_charm: {
    group: GAME_API_GROUP,
    field: 'windMinCharm',
    label: 'Rüzgâr Gülü için Yankı seviyesi',
    default: 6,
    bounds: { min: 0, max: 50, step: 1 },
    unit: '',
    help: 'Odadaki Rüzgâr Gülü simgesi, Yankı seviyesi en az bu kadar olana da görünür (Cömertlik ya da Yankı, biri yeter). 0: herkes görür.',
    text: (a, b) => `Rüzgâr Gülü için Yankı Lv.${a} → Lv.${b}.`,
  },
  // Owners, 30 Dec 2026: one free turn a day, on the first wheel only (wind-rules.mjs FREE_ODDS).
  wind_free_on: {
    group: GAME_API_GROUP,
    field: 'windFreeOn',
    label: 'Rüzgâr Gülü: günde 1 ücretsiz tur',
    default: 1,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: '1: Rüzgâr Gülü’nü gören herkes Klasik çarkı günde bir kez jetonsuz çevirir; hak gece 00.00’da yenilenir, birikmez. Kazanma ihtimali düşüktür, JACKPOT çıkmaz; ücretli turların kasa payı değişmez. 0: ücretsiz tur yok.',
    text: (a, b) => `Rüzgâr Gülü günlük ücretsiz tur: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.`,
  },
});

// --- Gecenin oyunu (owners, 22 Dec 2026: "her gece otomatik değişsin ve son 24 saatte en çok kişinin oynadığı oyun
// seçilsin"): picked at 00.00 Turkish time (UTC+3 all year) from the day that just ended, the same until the next 00.00.
const DAY_MS = 86_400_000;
const TR_MS = 3 * 3_600_000;
/** The Turkish day `at` falls on, as a number that goes up by one each midnight. */
export const nightDay = (at = Date.now()) => Math.floor((at + TR_MS) / DAY_MS);
/** The 24 hours before day `day` began: [from, to). */
export const nightSpan = (day) => [new Date((day - 1) * DAY_MS - TR_MS), new Date(day * DAY_MS - TR_MS)];
/**
 * The night's game among `ids` (the open games, in their order): the one most people played (`players`: id → people).
 * Games level with each other, or all of them when nobody played, take turns by the day. Null without games.
 */
export function nightGame(ids, players, day) {
  const most = Math.max(0, ...ids.map((id) => players.get(id) ?? 0));
  const best = ids.filter((id) => (players.get(id) ?? 0) === most);
  return best.length ? best[day % best.length] : null;
}
