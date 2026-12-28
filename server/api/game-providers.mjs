// API oyunları: third-party games in the app's games section, played on the provider's servers and paid from our
// wallet by the provider's own server (the "seamless wallet" pattern; docs/API_OYUNLARI.md, the rules in
// game-provider-rules.mjs). Nothing is on until staff add a provider and a game and switch both on: the list is empty.
//
//   GET  /api/games                        → { games: [{ id, name, icon, category, provider, orientation, chance, money,
//                                              needLevel, locked }], gameCoins, coins, night?, inRoom? }   (night: Gecenin
//                                              oyunu's id; inRoom: { id, name, icon, orientation }, the icon in a room)
//   GET  /api/games/wins                   → { wins: [{ name, game, icon, coins, at }] }   Oyun merkezi's winners line
//   POST /api/games/launch { game }        → { url, expiresAt, orientation }
//   POST /api/games/wallet/<provider>      the provider's server, signed (X-Timestamp, X-Signature):
//                                          { action, token, txId?, roundId?, amount?, refTxId? } → { ok, balance, currency, … }
//   POST /api/games/wallet/<provider>/<op> a TingU provider's server (kind 'tingu'; op userinfo, balance, reimburse):
//                                          a form signed TingU's way (X-Timestamp, X-Sign) → { code, message, data }
//   GET  /api/admin/games                  → { providers, games, categories, placeholders, settings, gamesOff }    (admins)
//   POST /api/admin/games/provider         { id, name?, kind?, launchUrl?, ips?, money?, status? } → { provider, created, secret? }
//   POST /api/admin/games/provider/secret  { id, secret? } → { id, secret?, secretAt }  (secret: the provider's own key) (admins)
//   POST /api/admin/games/game             { id, provider?, code?, name?, icon?, category?, launchUrl?, status?, sort?,
//                                            orientation? } → { game, created }                                  (admins)
//   GET  /api/admin/games/report           → { periods: { today, week, month, kept } }                            (admins)
//   GET  /api/admin/games/summary?period=&who=&page= → { feePct, totals, test, days, games (every game on), top, recent }   (admins)
//
// Money (owners, 12 Dec 2026: the games are part of the app, not a system of their own): what a game takes comes from
// the account's coins (game coins left from before go first) through spendCoins: their lots, the daily spending limit,
// a coin_spend for the finance panel, and it counts for Cömertlik like any spend (its purchased coins). A win is a
// normal coin (channel 'oyun'), spent anywhere, gifts too; like every coin nobody bought, what it pays for never counts
// for Cömertlik. A round's wins are capped at its stakes × provider_max_win_x (Canlı ayarlar). The provider draws the
// outcome; the rows of game_wallet_tx are the book (no shared house row, so two players' bets never wait for each other).
// Who plays: Canlı ayarlar › API oyunları games_on (off: the app shows no game) and Cömertlik games_min_wealth (10); the
// owner of an approved agency plays without the level.
//
// Every wallet call is idempotent on (provider, txId): the same call again gets its stored answer, a different one 409
// tx_conflict. The account row is locked first (as in every wallet change), then its coin lots and its own rows, so two
// copies at once, or a debit and its rollback, run one after the other. The checks that can change (a closed game, an
// expired token, the bet limit, funds) come after the replay check, so a retry of a bet that went through gets its
// answer. A credit or a rollback is taken even when the game was closed or the token ran out meanwhile: rounds in
// flight settle. A provider's player id is an HMAC of our id with its own salt: never our id, phone, e-mail or name.
// Kept: launches 30 days past their end, wallet rows 180 days; both go with the account (social.mjs eraseAccount), the
// ledger keeps the trail.
import crypto from 'node:crypto';

import { HttpError, auth, clientIp, db, env, int, limit, liveBan, move, publicNoOf, readJson, readRaw, sha, text, tx } from './core.mjs';
import { crewSql, notCrew } from './crew-rule.mjs';
import {
  CATEGORIES,
  CURRENCY,
  GAME_CODE,
  GAME_ID,
  KINDS,
  LANG,
  MONEY_ACTIONS,
  ORIENTATIONS,
  PLACEHOLDERS,
  PROVIDER_ID,
  SESSION_HOURS,
  STATUSES,
  TINGU_OPS,
  centsBalance,
  formOf,
  iconError,
  launchUrlError,
  launchUrlOf,
  ledgerRef,
  nightDay,
  nightGame,
  nightSpan,
  openFor,
  playerOf,
  requestOf,
  sameRequest,
  signatureError,
  tinguBodyOf,
  tinguSignError,
  walletBodyOf,
} from './game-provider-rules.mjs';
import { isIphone } from './features.mjs';
import { ORBIT_PROVIDER } from './orbit-rules.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { charmLevel, wealthLevel } from './levels.mjs';
import { panelDetail } from './panel.mjs';
import { LOCK_HOURS, charmPoints, creditCoins, paidCoins, spendCoins } from './wallet.mjs';
import { wealthPoints } from './wealth-points.mjs';
import { WIND_MAX_BET, WIND_MAX_WIN_X, WIND_MIN_BET, WIND_PROVIDER } from './wind-rules.mjs';
import { announceGameWin, recentGameWins } from './win-news.mjs';

/** Our own web games: no provider takes a share of what they leave (the panel's games, finance-sync.mjs). */
export const OWN_PROVIDERS = Object.freeze([ORBIT_PROVIDER, WIND_PROVIDER]);
/** Where a provider's server calls: this, then its id. */
export const GAME_WALLET_PATH = '/api/games/wallet/';
/** Where a provider sends the player back ({lobby}): the app's games section, or GAMES_LOBBY_URL. */
const LOBBY = /^[a-z][a-z0-9+.-]*:\/\/\S{1,200}$/i.test(String(env.GAMES_LOBBY_URL ?? '')) ? env.GAMES_LOBBY_URL : 'similarclub://oyunlar';
const TX_DAYS = 180;
const SESSION_KEEP_DAYS = 30;
/** The games are on (Canlı ayarlar › API oyunları games_on): off, the app shows none and nothing new opens. */
export const gamesOn = (s = live()) => !!s.gamesOn;
/** The name a provider may show: the first letters and stars ("Ays**"), never the whole name. */
export function maskName(name) {
  const chars = Array.from(String(name ?? '').trim());
  if (!chars.length) return 'Oyuncu';
  return `${chars.slice(0, chars.length > 3 ? 3 : 1).join('')}**`;
}
const DAY_START = `(date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')`;
const fmt = (n) => Number(n).toLocaleString('tr-TR');
/** Hundredths of a coin as people read them: 1250 → "12,5", 37 → "0,37". */
const fmtCents = (c) => (c / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
const num = (x) => Number(x ?? 0);

// --- Games as the app lists them ---------------------------------------------------------------------------------
const GAME_SELECT = `SELECT g.*, coalesce(g.launch_url, p.launch_url) AS url, p.name AS provider_name, p.status AS provider_status, p.money, p.kind, p.player_salt
                       FROM provider_games g JOIN game_providers p ON p.id = g.provider`;
/** `status` is open to `user`, counting the Test hesapları (Canlı ayarlar › test_ids) as admins for a staff one. */
const openTo = (status, user) => openFor(status, user, testIdsOf(live().testIds) ?? []);
/** The game and its provider are both open to `user`. */
const playable = (g, user) => openTo(g.status, user) && openTo(g.provider_status, user);
/**
 * Whether `uid` owns an approved agency: its games ask no Cömertlik level (owners, 12 Dec 2026: the agency's owner
 * plays without it; its streamers, like everyone, need the level).
 */
async function agencyOwner(uid) {
  return (await db.query("SELECT 1 FROM agencies WHERE owner_id = $1 AND status = 'approved' LIMIT 1", [uid])).rowCount > 0;
}
/**
 * Whether `user` passes the games' level gate. Past it, whatever their level (owners, 12 Dec 2026: "yöneticiler, coins
 * banklar ve yalnızca ajans sahipleri"): admins, Coins Bank accounts and an approved agency's owner. Anyone else needs
 * Cömertlik games_min_wealth (0: no level asked), or Yankı games_min_charm (owners, 15 Dec 2026: either is enough; 0:
 * Yankı opens nothing).
 */
async function levelOk(user) {
  const need = Number(live().gamesMinWealth ?? 0);
  if (!(need > 0) || user.role === 'admin' || user.role === 'coins_bank' || (await agencyOwner(user.id))) return true;
  if (wealthLevel(await wealthPoints(db, user.id)) >= need) return true;
  const charm = Number(live().gamesMinCharm ?? 0);
  return charm > 0 && charmLevel(Number(await charmPoints(db, user.id)) || 0) >= charm;
}

/**
 * Whether `user` may see and play Rüzgâr (wind.mjs), the wheel that stands only in the rooms: its own levels (owners, 24
 * Dec 2026: Cömertlik 6 or Yankı 6; below both, nothing of it shows; 0 asks none), whoever they are but an admin, who
 * tries it. Never on an iPhone, as Şanslı hediye there (lucky.mjs luckyFor).
 */
async function windOk(req, user) {
  if (isIphone(req)) return false;
  const s = live();
  if (user.role === 'admin') return true;
  if (wealthLevel(await wealthPoints(db, user.id)) >= s.windMinWealth) return true;
  return charmLevel(Number(await charmPoints(db, user.id)) || 0) >= s.windMinCharm;
}

/**
 * How many real people bet in each game on the Turkish day before day `day` (game-provider-rules.mjs nightDay): the
 * 24 hours that end as the night's game changes. Read once a night, for everyone; a failed read is tried again at the next
 * call and only leaves the night's game to the turn.
 */
let nightPlays = { day: null, players: null };
function playersBefore(day) {
  if (nightPlays.day !== day) {
    const [from, to] = nightSpan(day);
    const players = db
      .query(
        `SELECT t.game, count(DISTINCT t.user_id) AS players FROM game_wallet_tx t JOIN users u ON u.id = t.user_id
          WHERE t.kind = 'debit' AND t.state = 'ok' AND t.created_at >= $2 AND t.created_at < $3 AND ${WHO.real} GROUP BY t.game`,
        [testIdsOf(live().testIds) ?? [], from, to],
      )
      .then((r) => new Map(r.rows.map((x) => [x.game, num(x.players)])))
      .catch((e) => {
        console.error('night game', String(e?.message ?? e).slice(0, 200));
        if (nightPlays.players === players) nightPlays = { day: null, players: null };
        return new Map();
      });
    nightPlays = { day, players };
  }
  return nightPlays.players;
}

let pruned = 0;
/** Launches 30 days past their end and wallet rows past 180 days go, a few thousand at a time, at most hourly. */
function prune() {
  if (Date.now() - pruned < 3_600_000) return;
  pruned = Date.now();
  const log = (e) => console.error('game providers prune', String(e?.message ?? e).slice(0, 200));
  db.query('DELETE FROM game_sessions WHERE token_hash IN (SELECT token_hash FROM game_sessions WHERE expires_at < now() - make_interval(days => $1) LIMIT 5000)', [SESSION_KEEP_DAYS]).catch(log);
  // What the rows going did to an account's game_cents moves to its game_cents_base in the same statement (money-check.mjs
  // gamecents adds the two).
  db.query(
    `WITH gone AS (DELETE FROM game_wallet_tx WHERE (provider, tx_id) IN (SELECT provider, tx_id FROM game_wallet_tx WHERE created_at < now() - make_interval(days => $1) LIMIT 5000)
                   RETURNING user_id, cent_leg)
     UPDATE users u SET game_cents_base = u.game_cents_base + g.legs
       FROM (SELECT user_id, sum(cent_leg)::int AS legs FROM gone WHERE cent_leg <> 0 GROUP BY user_id) g WHERE u.id = g.user_id`,
    [TX_DAYS],
  ).catch(log);
}

// --- The provider's wallet calls ---------------------------------------------------------------------------------
/** A wallet refusal: `{ ok: false, error, balance, currency }` with its HTTP status. */
const fail = (status, error, balance = null) => Object.assign(new HttpError(status, error), { extra: { ok: false, balance, currency: CURRENCY } });
const header = (req, name) => {
  const v = req.headers[name];
  return typeof v === 'string' ? v : '';
};

/** What a bet could take now: game coins and the coins that may pay outside the shop (not reward coins). */
const balanceOf = async (c, u) => num(u.game_coins) + (await paidCoins(c, u.id));
/** Open for a bet now: the games on, the provider and the game open to this account (each has its own status). */
const gameOpen = (p, s, u) => gamesOn() && openTo(p.status, u) && openTo(s.game_status, u);
const blocked = async (c, u) => !!u.deleted_at || !!(await liveBan(c, u.id));
/** The lowest and highest bet and the most a round pays (times its stakes): Canlı ayarlar's, but the wheel's own. */
const boundsOf = (p, s = live()) => (p.id === WIND_PROVIDER ? { min: WIND_MIN_BET, max: WIND_MAX_BET, winX: WIND_MAX_WIN_X } : { min: s.providerMinBet, max: s.providerMaxBet, winX: s.providerMaxWinX });

/** The stored answer of a txId seen before, or the refusal of a different call with it. */
function replayOf(prior, w, uid) {
  if (prior.state === 'tombstone') throw fail(409, w.action === 'debit' && prior.user_id === uid ? 'tx_rolled_back' : 'tx_conflict');
  if (prior.user_id !== uid || prior.kind !== w.action || !sameRequest(prior.request, requestOf(w))) throw fail(409, 'tx_conflict');
  return prior.result;
}

/**
 * One money call in one transaction: the account row locked, the txId's replay, then `fn(c, u)` → { row, result },
 * whose row is written with the call and its answer, then `onPaid(row)` once it committed (never on a replay). Two
 * calls with one txId for two accounts at once: the second's insert clashes and gets the first one's answer as a
 * replay, or its conflict.
 */
async function settle(p, s, w, fn, onPaid = null) {
  try {
    let fresh = null;
    const out = await tx(async (c) => {
      const u = (await c.query('SELECT id, name, role, public_no, coins, game_coins, game_cents, birth_date, deleted_at FROM users WHERE id = $1 FOR UPDATE', [s.user_id])).rows[0];
      const prior = (await c.query('SELECT * FROM game_wallet_tx WHERE provider = $1 AND tx_id = $2', [p.id, w.txId])).rows[0];
      if (prior) return replayOf(prior, w, u.id);
      const { row, result } = await fn(c, u);
      await c.query(
        `INSERT INTO game_wallet_tx (provider, tx_id, kind, user_id, game, round_id, amount, game_leg, coin_leg, ref_tx, request, result, cents, cent_leg)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [p.id, w.txId, w.action, u.id, row.game, row.round ?? null, row.amount, row.gameLeg, row.coinLeg, row.refTx ?? null, JSON.stringify(requestOf(w)), JSON.stringify(result), w.cents ?? row.cents ?? null, row.centLeg ?? 0],
      );
      if (row.centLeg) await c.query('UPDATE users SET game_cents = game_cents + $2 WHERE id = $1', [u.id, row.centLeg]);
      fresh = row;
      return result;
    });
    // Committed and not a replay: `onPaid(row)` (a win told to every room) never runs for a call that moved nothing.
    if (fresh && onPaid) onPaid(fresh);
    return out;
  } catch (e) {
    if (e?.code !== '23505') throw e;
    const prior = (await db.query('SELECT * FROM game_wallet_tx WHERE provider = $1 AND tx_id = $2', [p.id, w.txId])).rows[0];
    if (!prior) throw fail(409, 'tx_conflict');
    return replayOf(prior, w, s.user_id);
  }
}

/**
 * A bet: game coins first, then coins (their lots, the spending limit). A TingU bet (w.cents, hundredths) takes from
 * game_cents first and its whole coins (`amount`) the usual way; what a whole coin had over goes to game_cents, which
 * stays 0–99: amount = ⌈(cents − game_cents) / 100⌉, game_cents + amount × 100 − cents.
 */
function debit(p, s, w) {
  const ref = ledgerRef(p.id, w.txId);
  return settle(p, s, w, async (c, u) => {
    const had = num(u.game_cents);
    if (!s.live) throw fail(403, 'token_expired', await balanceOf(c, u));
    if (await blocked(c, u)) throw fail(403, 'player_blocked');
    if (!gameOpen(p, s, u)) throw fail(409, 'game_closed', await balanceOf(c, u));
    const exact = w.cents != null;
    const amount = exact ? Math.max(0, Math.ceil((w.cents - had) / 100)) : w.amount;
    const centLeg = exact ? amount * 100 - w.cents : 0;
    // The bet between the lowest and the highest (Canlı ayarlar; TingU picks its own steps between them), in hundredths.
    const stake = exact ? w.cents : w.amount * 100;
    const bounds = boundsOf(p);
    if (stake < bounds.min * 100 || stake > bounds.max * 100) throw fail(409, 'bet_limit', await balanceOf(c, u));
    const paid = await paidCoins(c, u.id);
    const gameLeg = Math.min(amount, num(u.game_coins));
    const coinLeg = amount - gameLeg;
    if (coinLeg > paid) throw fail(402, 'insufficient_funds', num(u.game_coins) + paid);
    // A stake counts for Cömertlik like any spend: its purchased coins (wealth-points.mjs COUNTED_SPEND).
    const what = `${s.game_name} · tur (${exact ? fmtCents(w.cents) : fmt(amount)})`;
    if (gameLeg) await move(c, u.id, 'game', -gameLeg, what, ref);
    if (coinLeg) {
      try {
        // "Uygulama içi:" makes it a coin_spend for the finance panel; detail.game names the game there.
        await spendCoins(c, u.id, coinLeg, `Uygulama içi: ${what}`, ref, null, { detail: { game: `api:${s.game}` } });
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        throw e.extra?.code === 'daily_limit' ? fail(409, 'limit_reached', num(u.game_coins) + paid) : fail(402, 'insufficient_funds', num(u.game_coins) + paid);
      }
    }
    const after = num(u.game_coins) - gameLeg + paid - coinLeg;
    return {
      row: { game: s.game, round: w.roundId, amount, gameLeg, coinLeg, centLeg },
      result: { ok: true, balance: exact ? centsBalance(after * 100 + had + centLeg) : after, currency: CURRENCY, txId: w.txId },
    };
  });
}

/**
 * A win: normal coins (channel 'oyun', owners 12 Dec 2026), for a round of this player with a bet still standing, up to
 * its stakes × the cap. A TingU win (w.cents) adds to game_cents and its whole coins go in as coins (`amount`).
 */
function credit(p, s, w) {
  const ref = ledgerRef(p.id, w.txId);
  // What this call paid, told to every room once it commits, never on a replay (Kazanç duyurusu, win-news.mjs).
  let paid = null;
  return settle(p, s, w, async (c, u) => {
    const r = (
      await c.query(
        `SELECT count(*) FILTER (WHERE kind = 'debit' AND state = 'ok') AS bets,
                coalesce(sum(coalesce(cents, amount * 100)) FILTER (WHERE kind = 'debit' AND state = 'ok'), 0) AS staked,
                coalesce(sum(coalesce(cents, amount * 100)) FILTER (WHERE kind = 'credit'), 0) AS won
           FROM game_wallet_tx WHERE provider = $1 AND user_id = $2 AND round_id = $3`,
        [p.id, u.id, w.roundId],
      )
    ).rows[0];
    const exact = w.cents != null;
    if (!num(r.bets)) {
      // A TingU win on a round with no bet of its own: a game's bonus paid on its own round, whenever the game pays it
      // (Fishing Tycoon's lucky cat, 15 Dec 2026; its Kumbara, yesterday's shots paid today in a new launch, 17 Dec 2026;
      // owners: "her gün bunu düzeltmeye gerek kalmasın"). So no day, launch or game window: paid when this player has
      // ever staked with this provider, under that whole cap: all their wins there ≤ all their stakes there × the cap.
      // Someone who never staked there gets nothing, as before.
      const o = exact
        ? (
            await c.query(
              `SELECT count(*) FILTER (WHERE kind = 'debit' AND state = 'ok') AS bets,
                      coalesce(sum(coalesce(cents, amount * 100)) FILTER (WHERE kind = 'debit' AND state = 'ok'), 0) AS staked,
                      coalesce(sum(coalesce(cents, amount * 100)) FILTER (WHERE kind = 'credit'), 0) AS won
                 FROM game_wallet_tx WHERE provider = $1 AND user_id = $2`,
              [p.id, u.id],
            )
          ).rows[0]
        : null;
      if (!num(o?.bets)) throw fail(409, 'round_not_found', await balanceOf(c, u));
      Object.assign(r, o);
    }
    const had = num(u.game_cents);
    if (num(r.won) + (exact ? w.cents : w.amount * 100) > num(r.staked) * boundsOf(p).winX) throw fail(409, 'win_limit', await balanceOf(c, u));
    const amount = exact ? Math.floor((had + w.cents) / 100) : w.amount;
    const centLeg = exact ? w.cents - amount * 100 : 0;
    if (amount) await creditCoins(c, u.id, [{ channel: 'oyun', amount }], `${s.game_name} kazancı`, ref, null, { detail: { game: `api:${s.game}` } });
    const after = num(u.game_coins) + (await paidCoins(c, u.id));
    paid = { uid: u.id, coins: exact ? Math.floor(w.cents / 100) : w.amount, wonCents: exact ? w.cents : w.amount * 100, stakedCents: num(r.staked) };
    return {
      row: { game: s.game, round: w.roundId, amount, gameLeg: 0, coinLeg: amount, centLeg },
      result: { ok: true, balance: exact ? centsBalance(after * 100 + had + centLeg) : after, currency: CURRENCY, txId: w.txId },
    };
    // Told to every room, but the wheel's: whoever is below its level hears nothing of it.
  }, () => paid && p.id !== WIND_PROVIDER && void announceGameWin({ ...paid, provider: p.id, txId: w.txId, game: s.game }));
}

/**
 * A bet's coins back onto the lots they left (`spentRef`: the bet's coin row), with one ledger row. A lot a store refund
 * took (refunded_by) keeps nothing: those coins went with the purchase. Coins that had no lot get a 'legacy' lot, so
 * every coin has a source. Returns how many came back (`most` at most).
 */
async function coinsBack(c, uid, spentRef, why, ref, most = Infinity) {
  const spent = (await c.query("SELECT detail FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [uid, spentRef])).rows[0];
  const lots = [];
  let left = most;
  for (const part of Array.isArray(spent?.detail?.lots) ? spent.detail.lots : []) {
    const n = Math.min(num(part.amount), left);
    if (!(n > 0)) continue;
    left -= n;
    if (part.lot) {
      const r = await c.query('UPDATE coin_lots SET remaining = remaining + $2 WHERE id = $1 AND user_id = $3 AND refunded_by IS NULL AND remaining + $2 <= amount RETURNING id', [part.lot, n, uid]);
      if (r.rowCount) lots.push({ lot: Number(part.lot), channel: part.channel, amount: n, lockHours: part.lockHours });
    } else {
      const r = await c.query("INSERT INTO coin_lots (user_id, channel, amount, remaining, lock_hours, ref) VALUES ($1, 'legacy', $2, $2, $3, $4) RETURNING id", [uid, n, LOCK_HOURS.store, ref]);
      lots.push({ lot: Number(r.rows[0].id), channel: 'legacy', amount: n, lockHours: LOCK_HOURS.store });
    }
  }
  const total = lots.reduce((a, x) => a + x.amount, 0);
  // No channel: the coins come back, none are created. detail.stake: the bet's coin row, which the finance panel's
  // rollback names (finance-sync.mjs), so the game's revenue there is net of it.
  if (total) await move(c, uid, 'coin', total, why, ref, null, { detail: { lots, stake: spentRef } });
  return total;
}

/**
 * A bet given back exactly where it came from, while its round has no win (not even 0). A txId never seen is marked
 * (a tombstone): that debit, when it comes late, is refused with nothing moved. Again for the same bet: ok, nothing more.
 */
function rollback(p, s, w) {
  const ref = ledgerRef(p.id, w.txId);
  return settle(p, s, w, async (c, u) => {
    // `u` was read before anything moved: the game coins given back are added to it (coins are read again).
    const exact = w.exact === true;
    const answer = async (row = {}) => {
      const after = num(u.game_coins) + (row.gameLeg ?? 0) + (await paidCoins(c, u.id));
      return {
        row: { game: s.game, round: w.roundId, amount: 0, gameLeg: 0, coinLeg: 0, refTx: w.refTxId, ...row },
        result: { ok: true, balance: exact ? centsBalance(after * 100 + num(u.game_cents) + (row.centLeg ?? 0)) : after, currency: CURRENCY, txId: w.txId },
      };
    };
    const d = (await c.query('SELECT t.*, g.name AS game_name FROM game_wallet_tx t LEFT JOIN provider_games g ON g.id = t.game WHERE t.provider = $1 AND t.tx_id = $2 FOR UPDATE OF t', [p.id, w.refTxId])).rows[0];
    if (!d) {
      await c.query(
        `INSERT INTO game_wallet_tx (provider, tx_id, kind, user_id, game, round_id, state, request, result)
         VALUES ($1, $2, 'debit', $3, $4, $5, 'tombstone', $6, $7)`,
        [p.id, w.refTxId, u.id, s.game, w.roundId, JSON.stringify({ action: 'debit' }), JSON.stringify({ ok: false, error: 'tx_rolled_back' })],
      );
      return answer();
    }
    if (d.user_id !== u.id || d.kind !== 'debit') throw fail(409, 'tx_conflict', await balanceOf(c, u));
    if (d.state !== 'ok') return answer({ game: d.game, round: d.round_id });
    const won = await c.query("SELECT 1 FROM game_wallet_tx WHERE provider = $1 AND user_id = $2 AND round_id = $3 AND kind = 'credit' LIMIT 1", [p.id, u.id, d.round_id]);
    if (won.rowCount) throw fail(409, 'round_settled', await balanceOf(c, u));
    const why = `${d.game_name ?? s.game_name}: iade`;
    // A TingU bet (d.cents) gives back its hundredths: its whole coins and game_cents as the bet left them. When what the
    // bet put in game_cents was spent since, one whole coin less comes back (and its 100 go to game_cents); a whole
    // coin game_cents would pass 99 with comes as a normal coin (ref …:k).
    const bet = d.cents == null ? null : num(d.cents);
    const legs = num(d.game_leg) + num(d.coin_leg);
    let cents = bet == null ? 0 : num(u.game_cents) + bet - legs * 100;
    const most = cents < 0 ? legs - 1 : legs;
    if (cents < 0) cents += 100;
    const gameLeg = Math.min(num(d.game_leg), most);
    if (gameLeg) await move(c, u.id, 'game', gameLeg, why, ref);
    const coinLeg = num(d.coin_leg) && most > gameLeg ? await coinsBack(c, u.id, ledgerRef(p.id, d.tx_id), why, ref, most - gameLeg) : 0;
    const carry = Math.floor(cents / 100);
    if (carry) await creditCoins(c, u.id, [{ channel: 'oyun', amount: carry }], why, `${ref}:k`, null, { detail: { game: `api:${d.game}` } });
    await c.query("UPDATE game_wallet_tx SET state = 'rolled_back', updated_at = now() WHERE provider = $1 AND tx_id = $2", [p.id, d.tx_id]);
    const centLeg = bet == null ? 0 : cents - carry * 100 - num(u.game_cents);
    return answer({ game: d.game, round: d.round_id, amount: gameLeg + coinLeg, gameLeg, coinLeg, centLeg, cents: bet });
  });
}

async function walletCall(req, url) {
  const pid = url.pathname.slice(GAME_WALLET_PATH.length);
  if (!PROVIDER_ID.test(pid)) throw fail(404, 'unknown_provider');
  const raw = await readRaw(req, 10_000);
  const p = (await db.query('SELECT * FROM game_providers WHERE id = $1', [pid])).rows[0];
  if (!p || p.kind !== 'standard') throw fail(404, 'unknown_provider');
  if (!ipAllowed(p, req)) throw fail(401, 'bad_signature');
  // On the body as it arrived, before anything reads it.
  const bad = signatureError({ secret: p.secret, timestamp: header(req, 'x-timestamp'), signature: header(req, 'x-signature'), raw });
  if (bad) throw fail(401, bad);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw fail(400, 'bad_request');
  }
  const w = walletBodyOf(body);
  if (!w) throw fail(400, 'bad_request');
  if (!p.money && MONEY_ACTIONS.includes(w.action)) throw fail(403, 'wallet_off');
  const s = (
    await db.query(
      `SELECT s.*, s.expires_at > now() AS live, g.name AS game_name, g.code AS game_code, g.status AS game_status, g.chance
         FROM game_sessions s JOIN provider_games g ON g.id = s.game WHERE s.token_hash = $1 AND s.provider = $2`,
      [sha(w.token), p.id],
    )
  ).rows[0];
  if (!s) throw fail(403, 'token_invalid');
  prune();
  if (w.action === 'debit') return debit(p, s, w);
  if (w.action === 'credit') return credit(p, s, w);
  if (w.action === 'rollback') return rollback(p, s, w);
  const u = (await db.query('SELECT id, name, role, public_no, coins, game_coins, birth_date, deleted_at FROM users WHERE id = $1', [s.user_id])).rows[0];
  if (w.action === 'balance') return { ok: true, balance: await balanceOf(db, u), currency: CURRENCY };
  // authenticate: the launch's player, while the token and the game are open.
  if (!s.live) throw fail(403, 'token_expired');
  if (await blocked(db, u)) throw fail(403, 'player_blocked');
  const balance = p.money ? await balanceOf(db, u) : 0;
  if (!gameOpen(p, s, u)) throw fail(409, 'game_closed', balance);
  return { ok: true, player: playerOf(p.player_salt, u.id), name: maskName(u.name), balance, currency: CURRENCY, game: s.game_code };
}

/** A provider's calls come only from its addresses (game_providers.ips), when staff gave any. */
const ipAllowed = (p, req) => !p.ips?.length || p.ips.includes(clientIp(req));

// --- TingU's calls (kind 'tingu'; docs/API_OYUNLARI.md "TingU") ---------------------------------------------------
// TingU calls /userinfo (who the launch's token is), /balance (amount < 0 a bet, else a win) and /reimburse (a call
// that timed out on its side: a bet to give back, or a win that never arrived), each a form signed TingU's way. Only
// /userinfo carries our token: the others name the player by the number TingU knows them by (game_players) and the
// game by TingU's code, and the launch is that player's latest of that game. Everything else is the standard wallet's
// own: debit, credit and rollback above, their replay, limits and cap. Every answer is HTTP 200 with TingU's code.
const TINGU_CODES = { insufficient_funds: 403, token_expired: 402, token_invalid: 402, player_blocked: 402, bad_signature: 401, bad_timestamp: 401, internal_error: 500 };
/** The avatar TingU shows for everyone (never a person's photo): GAMES_AVATAR_URL, or none. */
const AVATAR = /^https:\/\/\S{4,300}$/.test(String(env.GAMES_AVATAR_URL ?? '')) ? env.GAMES_AVATAR_URL : '';
const SESSION_COLS = `s.*, s.expires_at > now() AS live, g.name AS game_name, g.code AS game_code, g.status AS game_status`;

/** The number `provider` knows `uid` by: made the first time, random, 10 digits, never our id. */
export async function playerNum(c, provider, uid) {
  for (let i = 0; i < 6; i++) {
    const r = await c.query('SELECT num FROM game_players WHERE provider = $1 AND user_id = $2', [provider, uid]);
    if (r.rowCount) return Number(r.rows[0].num);
    const n = 1_000_000_000 + crypto.randomInt(0, 9_000_000_000);
    await c.query('INSERT INTO game_players (provider, user_id, num) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [provider, uid, n]);
  }
  throw new HttpError(500, 'Oyuncu numarası verilemedi');
}

async function tinguCall(req, p, op) {
  if (!ipAllowed(p, req)) throw fail(401, 'bad_signature');
  const fields = formOf(await readRaw(req, 10_000));
  if (!fields) throw fail(400, 'bad_request');
  const bad = tinguSignError({ secret: p.secret, timestamp: header(req, 'x-timestamp'), sign: header(req, 'x-sign'), fields });
  if (bad) throw fail(401, bad);
  const t = tinguBodyOf(op, fields);
  if (!t) throw fail(400, 'bad_request');
  if (op === 'userinfo') {
    const s = (await db.query(`SELECT ${SESSION_COLS} FROM game_sessions s JOIN provider_games g ON g.id = s.game WHERE s.token_hash = $1 AND s.provider = $2`, [sha(t.token), p.id])).rows[0];
    if (!s || s.game_code !== t.gameCode) throw fail(403, 'token_invalid');
    if (!s.live) throw fail(403, 'token_expired');
    // public_no: a Test hesapları account plays a Yalnız yöneticiler game (openTo), here as at the launch and the bets.
    const u = (await db.query('SELECT id, name, role, public_no, coins, game_coins, game_cents, deleted_at FROM users WHERE id = $1', [s.user_id])).rows[0];
    if (await blocked(db, u)) throw fail(403, 'player_blocked');
    const id = await playerNum(db, p.id, u.id);
    if (id !== t.userNum) throw fail(403, 'token_invalid');
    const balance = p.money ? centsBalance((await balanceOf(db, u)) * 100 + num(u.game_cents)) : 0;
    if (!gameOpen(p, s, u)) throw fail(409, 'game_closed', balance);
    return { id, nickname: maskName(u.name), avatar: AVATAR, balance };
  }
  if (!p.money) throw fail(403, 'wallet_off');
  const s = (
    await db.query(
      `SELECT ${SESSION_COLS} FROM game_players n JOIN game_sessions s ON s.user_id = n.user_id AND s.provider = n.provider JOIN provider_games g ON g.id = s.game
        WHERE n.provider = $1 AND n.num = $2 AND g.code = $3 ORDER BY s.created_at DESC LIMIT 1`,
      [p.id, t.userNum, t.gameCode],
    )
  ).rows[0];
  if (!s) throw fail(403, 'token_invalid');
  prune();
  // Amounts in hundredths (w.cents): what is below one coin waits in game_cents (migration 246).
  const call = (w) => ({ token: null, txId: null, roundId: t.roundId, amount: null, refTxId: null, exact: true, ...w });
  let r;
  if (op === 'balance') {
    r = t.cents < 0 ? await debit(p, s, call({ action: 'debit', txId: t.orderId, cents: -t.cents })) : await credit(p, s, call({ action: 'credit', txId: t.orderId, cents: t.cents }));
  } else {
    // reimburse: what the orderId was here decides. A bet: given back (once). A win, or a call already given back: nothing
    // to do. Never seen: a win that never arrived when this player has a bet standing in the round (paid now, under the
    // round's cap), else a bet that timed out before it arrived (marked, so a late copy is refused; nothing moves).
    const d = (await db.query('SELECT kind, state, user_id FROM game_wallet_tx WHERE provider = $1 AND tx_id = $2', [p.id, t.orderId])).rows[0];
    if (d && d.user_id !== s.user_id) throw fail(409, 'tx_conflict');
    const back = () => rollback(p, s, call({ action: 'rollback', txId: `${t.orderId}:iade`, refTxId: t.orderId }));
    if (d?.kind === 'debit') await back();
    else if (!d) {
      const bets = await db.query("SELECT 1 FROM game_wallet_tx WHERE provider = $1 AND user_id = $2 AND round_id = $3 AND kind = 'debit' AND state = 'ok' LIMIT 1", [p.id, s.user_id, t.roundId]);
      await (bets.rowCount && t.cents > 0 ? credit(p, s, call({ action: 'credit', txId: t.orderId, cents: t.cents })) : back());
    }
    return { orderId: t.orderId };
  }
  const incr = (await db.query("SELECT nextval('game_wallet_incr') AS n")).rows[0].n;
  return { balance: r.balance, orderId: t.orderId, incrId: Number(incr) };
}

/** A TingU answer: HTTP 200, `{ code, message, data }` (TingU's codes; the reason in message). */
async function tinguAnswer(req, p, op) {
  try {
    return { code: 200, message: 'success', data: await tinguCall(req, p, op) };
  } catch (e) {
    if (e instanceof HttpError && e.extra?.ok === false) return { code: TINGU_CODES[e.message] ?? 400, message: e.message, data: null };
    if (e instanceof HttpError && e.code < 500) return { code: 400, message: e.code === 413 ? 'too_large' : 'bad_request', data: null };
    console.error('tingu wallet', String(e?.stack ?? e).slice(0, 500));
    return { code: 500, message: 'internal_error', data: null };
  }
}

/** POST /api/games/wallet/<provider> (index.mjs routes the path here). Every answer is the wallet's JSON. */
export async function gameWallet(req, url) {
  // A TingU provider: /api/games/wallet/<provider>/<op>.
  const parts = url.pathname.slice(GAME_WALLET_PATH.length).split('/');
  if (parts.length === 2 && PROVIDER_ID.test(parts[0]) && TINGU_OPS.includes(parts[1])) {
    const p = (await db.query("SELECT * FROM game_providers WHERE id = $1 AND kind = 'tingu'", [parts[0]])).rows[0];
    if (!p) throw fail(404, 'unknown_provider');
    return tinguAnswer(req, p, parts[1]);
  }
  try {
    return await walletCall(req, url);
  } catch (e) {
    if (e instanceof HttpError && e.extra?.ok === false) throw e;
    if (e instanceof HttpError && e.code < 500) throw fail(e.code, e.code === 413 ? 'too_large' : 'bad_request');
    console.error('game wallet', String(e?.stack ?? e).slice(0, 500));
    throw fail(500, 'internal_error');
  }
}

// --- Staff -------------------------------------------------------------------------------------------------------
async function admin(req) {
  const a = await auth(req);
  if (a.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return a;
}
/**
 * A bet older than this no longer holds a provider's switch to free: one that never closes a lost round with a win of 0
 * would otherwise hold it for as long as its rows are kept.
 */
const OPEN_ROUND_HOURS = 24;
/** A provider's rounds with a bet still standing (not given back) and no win yet, not even 0, from its recent bets. */
const OPEN_ROUNDS = `SELECT count(DISTINCT (d.user_id, d.round_id)) AS n FROM game_wallet_tx d
                      WHERE d.provider = $1 AND d.kind = 'debit' AND d.state = 'ok' AND d.created_at > now() - make_interval(hours => $2)
                        AND NOT EXISTS (SELECT 1 FROM game_wallet_tx w
                                         WHERE w.provider = d.provider AND w.user_id = d.user_id AND w.round_id = d.round_id AND w.kind = 'credit')`;
/** A provider as staff see it: never its secret or salt (only when the secret last changed). */
const providerOut = (p) => ({
  id: p.id,
  name: p.name,
  kind: p.kind,
  ips: p.ips ?? [],
  launchUrl: p.launch_url,
  money: p.money,
  status: p.status,
  secret: '••••••••',
  secretAt: p.secret_at,
  walletUrl: `${GAME_WALLET_PATH}${p.id}`,
  games: num(p.games),
  createdAt: p.created_at,
  updatedAt: p.updated_at,
});
/** A provider in an audit row: what staff changed, never its secret or salt. */
const providerAudit = (p) => p && { id: p.id, name: p.name, kind: p.kind, ips: p.ips ?? [], launchUrl: p.launch_url, money: p.money, status: p.status, secretAt: p.secret_at };
const gameOut = (g) => ({
  id: g.id,
  provider: g.provider,
  code: g.code,
  name: g.name,
  icon: g.icon ?? null,
  category: g.category,
  launchUrl: g.launch_url ?? null,
  chance: g.chance,
  status: g.status,
  sort: g.sort,
  orientation: g.orientation,
  minLevel: g.min_level,
  createdAt: g.created_at,
  updatedAt: g.updated_at,
});
const gameAudit = (g) => g && (({ createdAt, updatedAt, ...x }) => x)(gameOut(g));
const audited = (c, a, req, action, detail) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [a.id, action, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);

const flag = (v, what) => {
  if (typeof v !== 'boolean') throw new HttpError(400, `${what} true ya da false olmalı`);
  return v;
};
const statusOf = (v) => {
  if (!STATUSES.includes(v)) throw new HttpError(400, 'Durum off, staff ya da on olmalı');
  return v;
};
/** `b[key]` when the body has it (checked by `fn`), else the stored value, else `d`. */
const field = (b, key, before, col, fn, d) => (b[key] === undefined ? (before ? before[col] : d) : fn(b[key]));
const secretNew = () => crypto.randomBytes(32).toString('hex');
/** The addresses a provider's calls may come from: IPv4 or IPv6 addresses, at most 10 (an empty list: anywhere). */
const ipsOf = (v) => {
  if (!Array.isArray(v) || v.length > 10) bad('IP listesi en çok 10 adres olabilir');
  const out = [...new Set(v.map((x) => (typeof x === 'string' ? x.trim() : '')))].filter(Boolean);
  for (const x of out) if (!/^(\d{1,3}(\.\d{1,3}){3}|[0-9a-fA-F:]{2,39})$/.test(x)) bad(`Geçersiz IP adresi: ${x}`);
  return out;
};
/** A key a provider gave (TingU's): 16–200 visible characters. */
const givenSecret = (v) => (typeof v === 'string' && /^[\x21-\x7e]{16,200}$/.test(v.trim()) ? v.trim() : bad('Anahtar 16–200 karakter olmalı, boşluksuz'));

/** The report's periods: since the start of today (Istanbul), the last 7 and 30 days, and everything still kept. */
const PERIODS = [
  ['today', DAY_START],
  ['week', "now() - interval '7 days'"],
  ['month', "now() - interval '30 days'"],
  ['kept', `now() - make_interval(days => ${TX_DAYS})`],
];

export const gameProviderRoutes = {
  /**
   * The games section: every API game open to this account (on, or kept for staff and an admin); none while the games
   * are off (games_on). Rüzgâr is never among them (owners: only in the rooms): `inRoom` is it, for whom its icon in a
   * room shows (windOk). needLevel: the Cömertlik level every game needs (games_min_wealth); locked: this account is
   * below it (an approved agency's owner never is).
   */
  /**
   * Oyun merkezi's winners line (win-news.mjs recentGameWins): { wins: [{ name (null: hidden), game, icon, coins, at }] };
   * empty while the games are off or not shown to this account.
   */
  async 'GET /api/games/wins'(req) {
    const me = await auth(req);
    if (!gamesOn() || !(await levelOk(me))) return { wins: [] };
    return { wins: await recentGameWins(me.id) };
  },

  async 'GET /api/games'(req) {
    const me = await auth(req);
    const open = gamesOn() ? (await db.query(`${GAME_SELECT} WHERE g.status <> 'off' AND p.status <> 'off' ORDER BY g.sort, g.name, g.id`)).rows.filter((g) => playable(g, me)) : [];
    const rows = open.filter((g) => g.provider !== WIND_PROVIDER);
    const wind = open.find((g) => g.provider === WIND_PROVIDER);
    const inRoom = wind && (await windOk(req, me)) ? { id: wind.id, name: wind.name, icon: wind.icon, orientation: wind.orientation } : null;
    const need = Number(live().gamesMinWealth ?? 0);
    const locked = rows.length > 0 && !(await levelOk(me));
    // Below the level the games are not shown at all (owners, 12 Dec 2026: "kimse görmeyecek cömertlik 10 değilse"):
    // the list is empty, so the app shows no Oyun merkezi and no room Oyunlar; launching is refused as before.
    const shown = locked ? [] : rows;
    // Gecenin oyunu: among the games open to everyone, so a staff member sees the same one as the rest.
    const day = nightDay();
    const night = shown.length ? nightGame(shown.filter((g) => g.status === 'on' && g.provider_status === 'on').map((g) => g.id), await playersBefore(day), day) : null;
    return {
      games: shown.map((g) => ({ id: g.id, name: g.name, icon: g.icon ?? null, category: g.category, provider: g.provider_name, orientation: g.orientation, chance: g.chance, money: g.money, needLevel: need, locked })),
      gameCoins: num(me.game_coins),
      coins: num(me.coins),
      ...(night && { night }),
      ...(inRoom && { inRoom }),
    };
  },

  /**
   * Opens a game: a token for the provider (we keep its hash), good for SESSION_HOURS, in the game's launch address with
   * the provider's code for the game, the language, the player's id at that provider and where to send them back.
   */
  async 'POST /api/games/launch'(req) {
    const me = await auth(req);
    limit(`games-launch:${me.id}`, 20, 'Çok sık oyun açıyorsun, biraz bekle');
    const b = await readJson(req);
    const id = typeof b.game === 'string' && GAME_ID.test(b.game) ? b.game : null;
    if (!id) throw new HttpError(400, 'Geçersiz oyun');
    const g = (await db.query(`${GAME_SELECT} WHERE g.id = $1`, [id])).rows[0];
    if (!g) throw new HttpError(404, 'Oyun bulunamadı');
    if (!gamesOn() || !playable(g, me)) throw new HttpError(409, `${g.name} şu an kapalı`);
    if (g.provider === WIND_PROVIDER) {
      // Whoever it doesn't show to is told no more than that it isn't there.
      if (!(await windOk(req, me))) throw new HttpError(404, 'Oyun bulunamadı');
    } else if (!(await levelOk(me))) {
      const charm = Number(live().gamesMinCharm ?? 0);
      throw new HttpError(403, `Oyunlar için Cömertlik Lv.${live().gamesMinWealth}${charm > 0 ? ` ya da Yankı Lv.${charm}` : ''} gerekli. Hediye göndererek ve mağazada jeton harcayarak seviyeni yükseltebilirsin.`);
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const r = await db.query('INSERT INTO game_sessions (token_hash, user_id, provider, game, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5)) RETURNING expires_at', [
      sha(token),
      me.id,
      g.provider,
      g.id,
      SESSION_HOURS,
    ]);
    prune();
    return {
      url: launchUrlOf(g.url, { token, game: g.code, lang: LANG, player: g.kind === 'tingu' ? await playerNum(db, g.provider, me.id) : playerOf(g.player_salt, me.id), lobby: LOBBY }),
      expiresAt: r.rows[0].expires_at,
      orientation: g.orientation,
    };
  },

  /** Yönetim › API oyunları: the providers (their secrets masked), the games, the choices and the two live settings. */
  async 'GET /api/admin/games'(req) {
    await admin(req);
    const [providers, games] = await Promise.all([
      db.query('SELECT p.*, (SELECT count(*) FROM provider_games g WHERE g.provider = p.id) AS games FROM game_providers p ORDER BY p.created_at, p.id'),
      db.query('SELECT * FROM provider_games ORDER BY provider, sort, name, id'),
    ]);
    const s = live();
    return {
      providers: providers.rows.map(providerOut),
      games: games.rows.map(gameOut),
      categories: Object.entries(CATEGORIES).map(([id, label]) => ({ id, label })),
      placeholders: PLACEHOLDERS.map((k) => `{${k}}`),
      kinds: [...KINDS],
      settings: { gamesOn: !!s.gamesOn, minWealth: s.gamesMinWealth, minBet: s.providerMinBet, maxBet: s.providerMaxBet, maxWinX: s.providerMaxWinX },
      // There is no emergency switch for games any more (a provider or a game is stopped by its own status); false
      // for a panel that still reads it.
      gamesOff: false,
    };
  },

  /**
   * Adds a provider or changes one. A standard provider's secret is made here and answered this once; a TingU
   * provider's is TingU's own (`secret`, entered by staff, never answered). Its kind stays. Switching its money off
   * takes a closed provider with no round of the last day still open.
   */
  async 'POST /api/admin/games/provider'(req) {
    const a = await admin(req);
    limit(`games-admin:${a.id}`, 60, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const id = typeof b.id === 'string' ? b.id.trim() : '';
    if (!PROVIDER_ID.test(id)) throw new HttpError(400, 'Sağlayıcı kimliği 2–24 karakter olmalı: küçük harf, rakam ve tire, başı harf ya da rakam');
    try {
      return await tx(async (c) => {
        const before = (await c.query('SELECT * FROM game_providers WHERE id = $1 FOR UPDATE', [id])).rows[0];
        const name = field(b, 'name', before, 'name', (v) => text(v, 1, 40, 'Sağlayıcının adı'), null);
        if (!name) throw new HttpError(400, 'Sağlayıcının adı gerekli');
        const launchUrl = field(
          b,
          'launchUrl',
          before,
          'launch_url',
          (v) => {
            const why = launchUrlError(v);
            if (why) throw new HttpError(400, why);
            return v.trim();
          },
          null,
        );
        if (!launchUrl) throw new HttpError(400, 'Açılış adresi gerekli');
        const kind = before?.kind ?? (b.kind === undefined ? 'standard' : KINDS.includes(b.kind) ? b.kind : bad('Tür standard ya da tingu olmalı'));
        if (before && b.kind !== undefined && b.kind !== before.kind) throw new HttpError(400, 'Sağlayıcının türü değiştirilemez; yeni bir sağlayıcı olarak ekle');
        const ips = field(b, 'ips', before, 'ips', ipsOf, []);
        const money = field(b, 'money', before, 'money', (v) => flag(v, 'Jetonla oynanır (money)'), false);
        const status = field(b, 'status', before, 'status', statusOf, 'off');
        // Turning free: a free provider's wins and rollbacks are refused (wallet_off), so the stakes of a round still
        // open would stay taken. Only a provider closed beforehand (a bet already in flight then lands in between and
        // is counted here), and only once its recent rounds are over.
        if (before?.money && !money) {
          if (before.status !== 'off') throw new HttpError(409, `${name} jetonsuz yapılmadan önce kapatılmalı: önce durumunu Kapalı yapıp kaydedin, süren turlar kapanınca jetonsuz yapın.`);
          const open = num((await c.query(OPEN_ROUNDS, [id, OPEN_ROUND_HOURS])).rows[0].n);
          if (open) {
            const why = `${name} jetonsuz yapılamaz: son ${OPEN_ROUND_HOURS} saatte açılıp henüz kapanmamış ${open} tur var ve jetonsuz sağlayıcının kazanç ve iade çağrıları reddedilir. Turlar kapanınca yeniden deneyin.`;
            throw Object.assign(new HttpError(409, why), { extra: { code: 'rounds_open', rounds: open } });
          }
        }
        let row;
        let secret = null;
        if (!before) {
          // TingU's key is TingU's: staff enter it (a placeholder until then refuses every call: nobody knows it).
          const own = kind === 'tingu' ? (b.secret === undefined ? secretNew() : givenSecret(b.secret)) : (secret = secretNew());
          row = (
            await c.query(
              'INSERT INTO game_providers (id, name, kind, ips, launch_url, secret, player_salt, money, status, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING *',
              [id, name, kind, ips, launchUrl, own, secretNew(), money, status, a.id],
            )
          ).rows[0];
        } else {
          row = (await c.query('UPDATE game_providers SET name = $2, ips = $3, launch_url = $4, money = $5, status = $6, updated_by = $7, updated_at = now() WHERE id = $1 RETURNING *', [id, name, ips, launchUrl, money, status, a.id])).rows[0];
        }
        await audited(c, a, req, before ? 'games.provider.update' : 'games.provider.create', { provider: id, before: providerAudit(before) ?? null, after: providerAudit(row) });
        const games = num((await c.query('SELECT count(*) AS n FROM provider_games WHERE provider = $1', [id])).rows[0].n);
        return { provider: providerOut({ ...row, games }), created: !before, ...(secret ? { secret } : {}) };
      });
    } catch (e) {
      if (e?.code === '23505') throw new HttpError(409, 'Bu sağlayıcı az önce eklendi, sayfayı yenile');
      throw e;
    }
  },

  /**
   * A provider's new secret; the old one stops at once. `secret` given (a TingU provider's own key, entered by staff):
   * stored, never answered. Else made here and answered this once (give it to the provider); a TingU provider's key is
   * always given.
   */
  async 'POST /api/admin/games/provider/secret'(req) {
    const a = await admin(req);
    limit(`games-admin:${a.id}`, 60, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const id = typeof b.id === 'string' ? b.id.trim() : '';
    return tx(async (c) => {
      const before = (await c.query('SELECT * FROM game_providers WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!before) throw new HttpError(404, 'Sağlayıcı bulunamadı');
      if (before.kind === 'tingu' && b.secret === undefined) throw new HttpError(400, 'TingU anahtarı TingU’nun verdiğidir: anahtarı girin');
      const given = b.secret === undefined ? null : givenSecret(b.secret);
      const secret = given ?? secretNew();
      const row = (await c.query('UPDATE game_providers SET secret = $2, secret_at = now(), updated_by = $3, updated_at = now() WHERE id = $1 RETURNING *', [id, secret, a.id])).rows[0];
      await audited(c, a, req, 'games.provider.secret', { provider: id, before: { secretAt: before.secret_at }, after: { secretAt: row.secret_at }, given: !!given });
      return { id, secretAt: row.secret_at, ...(given ? {} : { secret }) };
    });
  },

  /** Adds a game to a provider or changes one (its provider stays). `launchUrl`: its own address, or null for the provider's. */
  async 'POST /api/admin/games/game'(req) {
    const a = await admin(req);
    limit(`games-admin:${a.id}`, 60, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const id = typeof b.id === 'string' ? b.id.trim() : '';
    if (!GAME_ID.test(id)) throw new HttpError(400, 'Oyun kimliği 2–40 karakter olmalı: küçük harf, rakam ve tire, başı harf ya da rakam');
    try {
      return await tx(async (c) => {
        const before = (await c.query('SELECT * FROM provider_games WHERE id = $1 FOR UPDATE', [id])).rows[0];
        let provider = before?.provider;
        if (b.provider !== undefined && b.provider !== provider) {
          if (before) throw new HttpError(400, 'Oyunun sağlayıcısı değiştirilemez; yeni bir oyun olarak ekle');
          provider = typeof b.provider === 'string' ? b.provider : '';
        }
        if (!provider || !(await c.query('SELECT 1 FROM game_providers WHERE id = $1', [provider])).rowCount) throw new HttpError(400, 'Sağlayıcı bulunamadı');
        const next = {
          code: field(b, 'code', before, 'code', (v) => (typeof v === 'string' && GAME_CODE.test(v) ? v : bad('Oyun kodu 1–100 karakter: harf, rakam, nokta, alt çizgi, iki nokta, eğik çizgi ve tire')), null),
          name: field(b, 'name', before, 'name', (v) => text(v, 1, 40, 'Oyunun adı'), null),
          icon: field(b, 'icon', before, 'icon', (v) => (iconError(v) ? bad(iconError(v)) : v || null), null),
          category: field(b, 'category', before, 'category', (v) => (Object.hasOwn(CATEGORIES, v) ? v : bad(`Kategori şunlardan biri olmalı: ${Object.keys(CATEGORIES).join(', ')}`)), 'diger'),
          launchUrl: field(b, 'launchUrl', before, 'launch_url', (v) => (v === null || v === '' ? null : launchUrlError(v) ? bad(launchUrlError(v)) : v.trim()), null),
          chance: field(b, 'chance', before, 'chance', (v) => flag(v, 'Şans oyunu (chance)'), true),
          status: field(b, 'status', before, 'status', statusOf, 'off'),
          sort: field(b, 'sort', before, 'sort', (v) => int(v, -100_000, 100_000) ?? bad('Sıra -100.000 ile 100.000 arasında tam sayı olmalı'), 0),
          orientation: field(b, 'orientation', before, 'orientation', (v) => (ORIENTATIONS.includes(v) ? v : bad('Yön portrait ya da landscape olmalı')), 'portrait'),
          minLevel: field(b, 'minLevel', before, 'min_level', (v) => int(v, 0, 100) ?? bad('En düşük seviye 0–100 arasında tam sayı olmalı'), 0),
        };
        if (!next.code) throw new HttpError(400, 'Oyun kodu gerekli');
        if (!next.name) throw new HttpError(400, 'Oyunun adı gerekli');
        const cols = [next.code, next.name, next.icon, next.category, next.chance, next.status, next.sort, next.orientation, next.minLevel, next.launchUrl, a.id];
        const row = before
          ? (
              await c.query(
                `UPDATE provider_games SET code = $2, name = $3, icon = $4, category = $5, chance = $6, status = $7, sort = $8, orientation = $9, min_level = $10,
                        launch_url = $11, updated_by = $12, updated_at = now() WHERE id = $1 RETURNING *`,
                [id, ...cols],
              )
            ).rows[0]
          : (
              await c.query(
                `INSERT INTO provider_games (id, provider, code, name, icon, category, chance, status, sort, orientation, min_level, launch_url, created_by, updated_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13) RETURNING *`,
                [id, provider, ...cols],
              )
            ).rows[0];
        await audited(c, a, req, before ? 'games.game.update' : 'games.game.create', { game: id, provider, before: gameAudit(before) ?? null, after: gameAudit(row) });
        return { game: gameOut(row), created: !before };
      });
    } catch (e) {
      if (e?.code === '23505') throw new HttpError(409, e.constraint === 'provider_games_pkey' ? 'Bu oyun az önce eklendi, sayfayı yenile' : 'Bu sağlayıcının bu kodla bir oyunu zaten var');
      throw e;
    }
  },

  /**
   * Yönetim › API oyunları raporu: per period and per game the rounds (a player's round id), players, what was staked
   * (and how much of it in coins), what was paid (game coins), the net (stakes − wins, what stayed with us) and the bets
   * given back, without the test accounts (crew-rule.mjs). Rows are kept 180 days.
   */
  async 'GET /api/admin/games/report'(req) {
    await admin(req);
    const [games, ...periods] = await Promise.all([
      db.query('SELECT id, name, provider FROM provider_games ORDER BY provider, sort, name, id'),
      ...PERIODS.map(([, since]) =>
        db.query(
          `SELECT game, GROUPING(game) AS total,
                  count(DISTINCT (user_id, round_id)) FILTER (WHERE kind = 'debit' AND state = 'ok') AS rounds,
                  count(DISTINCT user_id) FILTER (WHERE kind = 'debit' AND state = 'ok') AS players,
                  coalesce(sum(coalesce(cents, amount * 100)) FILTER (WHERE kind = 'debit' AND state = 'ok'), 0) AS stakes,
                  coalesce(sum(coin_leg) FILTER (WHERE kind = 'debit' AND state = 'ok'), 0) AS stakes_coins,
                  coalesce(sum(coalesce(cents, amount * 100)) FILTER (WHERE kind = 'credit'), 0) AS payouts,
                  count(*) FILTER (WHERE kind = 'rollback' AND amount > 0) AS rollbacks
             FROM game_wallet_tx t WHERE created_at >= ${since} AND state <> 'tombstone' AND ${notCrew('t.user_id')}
            GROUP BY GROUPING SETS ((game), ())`,
        ),
      ),
    ]);
    const line = (r) => {
      // Hundredths in the sums (TingU's amounts have two decimals), coins in the answer.
      const stakes = num(r?.stakes);
      const payouts = num(r?.payouts);
      return { rounds: num(r?.rounds), players: num(r?.players), stakes: stakes / 100, stakesCoins: num(r?.stakes_coins), payouts: payouts / 100, net: (stakes - payouts) / 100, rollbacks: num(r?.rollbacks) };
    };
    return {
      periods: Object.fromEntries(
        PERIODS.map(([key], i) => {
          const rows = periods[i].rows;
          const by = new Map(rows.filter((r) => !num(r.total)).map((r) => [r.game, r]));
          return [key, { ...line(rows.find((r) => num(r.total))), games: games.rows.map((g) => ({ id: g.id, name: g.name, provider: g.provider, ...line(by.get(g.id)) })) }];
        }),
      ),
    };
  },

  /**
   * Yönetim paneli › Ana panel › Oyunlar (the tile and its window): one period's games in one answer. `period` today
   * (default), yesterday, 7d, 30d or month (Istanbul days); `who` real (default: without the Test hesapları, Canlı
   * ayarlar › test_ids), test or all; `page` the recent calls' page (50 a page). Totals: what was staked, paid, the net
   * (stakes − wins: what stayed with us), the provider's share of it (fee, Canlı ayarlar › games_provider_fee_pct) and
   * what is ours (kept), players, rounds, bets given back (count, coins) and late bets refused; the
   * Test hesapları's own totals beside them. Then the days, the games (with RTP; every game that is on, played or not, and `on` false for one now closed), the top players (app ID and name,
   * never our id) and the latest calls. Read only; rows are kept 180 days.
   */
  async 'GET /api/admin/games/summary'(req, url) {
    await admin(req);
    const period = url.searchParams.get('period') ?? 'today';
    if (!Object.hasOwn(SUMMARY_PERIODS, period)) bad('Dönem today, yesterday, 7d, 30d ya da month olmalı');
    const who = url.searchParams.get('who') ?? 'real';
    if (!Object.hasOwn(WHO, who)) bad('Kimler real, test ya da all olmalı');
    const page = int(Number(url.searchParams.get('page') ?? 1), 1, 200) ?? bad('Sayfa 1–200 olmalı');
    const [from, to] = SUMMARY_PERIODS[period];
    const ids = testIdsOf(live().testIds) ?? [];
    const pct = live().gamesProviderFeePct ?? 12;
    const sumsOf = (r) => sumsAt(r, pct);
    const span = `t.created_at >= ${from} AND t.created_at < ${to}`;
    const base = `FROM game_wallet_tx t JOIN users u ON u.id = t.user_id WHERE ${span}`;
    const [totals, test, days, games, top, recent, range, active] = await Promise.all([
      db.query(`SELECT ${SUMS} ${base} AND ${WHO[who]}`, [ids]),
      db.query(`SELECT ${SUMS} ${base} AND ${WHO.test}`, [ids]),
      db.query(
        `SELECT d.day::date::text AS day, s.* FROM generate_series((${from} AT TIME ZONE '${TZ}')::date, ((${to} - interval '1 second') AT TIME ZONE '${TZ}')::date, interval '1 day') AS d(day)
           LEFT JOIN (SELECT (t.created_at AT TIME ZONE '${TZ}')::date AS on_day, ${SUMS} ${base} AND ${WHO[who]} GROUP BY 1) s ON s.on_day = d.day::date
          ORDER BY d.day DESC`,
        [ids],
      ),
      db.query(
        `SELECT t.game, g.name, g.status, coalesce(p.name, t.provider) AS provider, ${SUMS}
           FROM game_wallet_tx t JOIN users u ON u.id = t.user_id LEFT JOIN provider_games g ON g.id = t.game LEFT JOIN game_providers p ON p.id = t.provider
          WHERE ${span} AND ${WHO[who]}
          GROUP BY t.game, g.name, g.status, p.name, t.provider ORDER BY stakes DESC, t.game LIMIT 100`,
        [ids],
      ),
      db.query(
        `SELECT u.public_no, u.name, ${SUMS} ${base} AND ${WHO[who]} GROUP BY u.id, u.public_no, u.name
          HAVING count(*) FILTER (WHERE t.kind = 'debit' AND t.state = 'ok') > 0 ORDER BY stakes DESC, payouts DESC LIMIT 20`,
        [ids],
      ),
      db.query(
        `SELECT t.created_at, t.kind, t.state, coalesce(t.cents, t.amount * 100) AS cents, t.round_id, u.public_no, u.name, coalesce(g.name, t.game) AS game
           FROM game_wallet_tx t JOIN users u ON u.id = t.user_id LEFT JOIN provider_games g ON g.id = t.game
          WHERE ${span} AND ${WHO[who]} ORDER BY t.created_at DESC, t.tx_id DESC LIMIT 51 OFFSET $2`,
        [ids, (page - 1) * 50],
      ),
      db.query(`SELECT ${from} AS start_at, ${to} AS end_at`),
      db.query(`SELECT g.id, g.name, coalesce(p.name, g.provider) AS provider FROM provider_games g LEFT JOIN game_providers p ON p.id = g.provider WHERE g.status = 'on'`),
    ]);
    // Every game that is on has its line, played or not (owners, 15 Dec 2026: "6 oyun aktifken neden 5in datası var"):
    // the played ones first as they are (a game now closed keeps its line, `on` false), then the unplayed by name.
    const played = new Set(games.rows.map((r) => r.game));
    const idle = active.rows.filter((g) => !played.has(g.id)).sort((a, b) => a.name.localeCompare(b.name, 'tr') || a.id.localeCompare(b.id));
    return {
      period,
      who,
      from: range.rows[0].start_at,
      to: range.rows[0].end_at,
      testIds: ids.length,
      feePct: pct,
      totals: sumsOf(totals.rows[0]),
      test: sumsOf(test.rows[0]),
      days: days.rows.map((r) => ({ day: r.day, ...sumsOf(r) })),
      games: [
        ...games.rows.map((r) => ({ id: r.game, name: r.name ?? r.game, provider: r.provider, on: r.status === 'on', ...sumsOf(r) })),
        ...idle.map((g) => ({ id: g.id, name: g.name, provider: g.provider, on: true, ...sumsOf(null) })),
      ],
      top: top.rows.map((r) => ({ publicNo: publicNoOf(r), name: r.name ?? '', ...sumsOf(r) })),
      recent: {
        page,
        more: recent.rows.length > 50,
        rows: recent.rows.slice(0, 50).map((r) => ({
          at: r.created_at,
          publicNo: publicNoOf(r),
          name: r.name ?? '',
          game: r.game,
          kind: r.state === 'tombstone' ? 'refused' : r.kind,
          coins: num(r.cents) / 100,
          rolledBack: r.state === 'rolled_back',
          round: r.round_id,
        })),
      },
    };
  },
};

const TZ = 'Europe/Istanbul';
/** The summary's periods: [from, to) as SQL, Istanbul days. */
export const SUMMARY_PERIODS = {
  today: [DAY_START, 'now()'],
  yesterday: [`(${DAY_START} - interval '1 day')`, DAY_START],
  '7d': [`(${DAY_START} - interval '6 days')`, 'now()'],
  '30d': [`(${DAY_START} - interval '29 days')`, 'now()'],
  month: [`(date_trunc('month', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`, 'now()'],
};
/** Whose calls ($1: the Test hesapları's app IDs): real people, the tests (the team's test accounts too, crew-rule.mjs), everyone. */
const WHO = {
  real: `NOT (coalesce(u.public_no::text, '') = ANY($1::text[])) AND ${notCrew('u.id')}`,
  test: `(u.public_no::text = ANY($1::text[]) OR ${crewSql('u.id')})`,
  all: 'cardinality($1::text[]) >= 0',
};
/** One group's sums, in hundredths of a coin (TingU's amounts have two decimals). */
const SUMS = `count(DISTINCT (t.user_id, t.round_id)) FILTER (WHERE t.kind = 'debit' AND t.state = 'ok') AS rounds,
  count(DISTINCT t.user_id) FILTER (WHERE t.kind = 'debit' AND t.state = 'ok') AS players,
  coalesce(sum(coalesce(t.cents, t.amount * 100)) FILTER (WHERE t.kind = 'debit' AND t.state = 'ok'), 0) AS stakes,
  coalesce(sum(coalesce(t.cents, t.amount * 100)) FILTER (WHERE t.kind = 'credit'), 0) AS payouts,
  coalesce(sum(coalesce(t.cents, t.amount * 100) * CASE t.kind WHEN 'debit' THEN 1 ELSE -1 END) FILTER (WHERE t.provider IN (${OWN_PROVIDERS.map((p) => `'${p}'`).join(', ')}) AND (t.kind = 'credit' OR (t.kind = 'debit' AND t.state = 'ok'))), 0) AS own_net,
  count(*) FILTER (WHERE t.kind = 'credit' AND coalesce(t.cents, t.amount * 100) > 0) AS wins,
  count(*) FILTER (WHERE t.kind = 'rollback' AND (t.amount > 0 OR coalesce(t.cents, 0) > 0)) AS refunds,
  coalesce(sum(coalesce(t.cents, t.amount * 100)) FILTER (WHERE t.kind = 'rollback'), 0) AS refunded,
  count(*) FILTER (WHERE t.state = 'tombstone') AS refused`;
/**
 * Coins from hundredths; RTP: what was paid of what was staked, in percent (one decimal), null with no stakes. `net`
 * (stakes − wins) is what stayed (Kalan); the provider takes `pct` % of it as `fee` (none of a loss, owners 14 Dec
 * 2026: Canlı ayarlar › games_provider_fee_pct) and `kept` is ours (Bize kalan).
 */
const sumsAt = (r, pct) => {
  const stakes = num(r?.stakes);
  const payouts = num(r?.payouts);
  // Our own games (OWN_PROVIDERS): no provider takes a share of what they leave.
  const theirs = stakes - payouts - num(r?.own_net);
  const fee = theirs > 0 ? Math.round((theirs * pct) / 100) : 0;
  return {
    rounds: num(r?.rounds),
    players: num(r?.players),
    stakes: stakes / 100,
    payouts: payouts / 100,
    net: (stakes - payouts) / 100,
    fee: fee / 100,
    kept: (stakes - payouts - fee) / 100,
    rtp: stakes ? Math.round((payouts * 1000) / stakes) / 10 : null,
    wins: num(r?.wins),
    refunds: num(r?.refunds),
    refunded: num(r?.refunded) / 100,
    refused: num(r?.refused),
  };
};

function bad(message) {
  throw new HttpError(400, message);
}
