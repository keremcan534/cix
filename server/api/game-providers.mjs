// API oyunları: third-party games in the app's games section, played on the provider's servers and paid from our
// wallet by the provider's own server (the "seamless wallet" pattern; docs/API_OYUNLARI.md, the rules in
// game-provider-rules.mjs). Nothing is on until staff add a provider and a game and switch both on: the list is empty.
//
//   GET  /api/games                        → { games: [{ id, name, icon, category, provider, orientation, chance, money,
//                                              needLevel, locked }], gameCoins, coins }
//   POST /api/games/launch { game }        → { url, expiresAt, orientation }
//   POST /api/games/wallet/<provider>      the provider's server, signed (X-Timestamp, X-Signature):
//                                          { action, token, txId?, roundId?, amount?, refTxId? } → { ok, balance, currency, … }
//   GET  /api/admin/games                  → { providers, games, categories, placeholders, settings, gamesOff }    (admins)
//   POST /api/admin/games/provider         { id, name?, launchUrl?, money?, status?, confirm? } → { provider, created, secret? }
//   POST /api/admin/games/provider/secret  { id } → { id, secret, secretAt }                                     (admins)
//   POST /api/admin/games/game             { id, provider?, code?, name?, icon?, category?, chance?, status?, sort?,
//                                            orientation?, minLevel?, confirm? } → { game, created }             (admins)
//   GET  /api/admin/games/report           → { periods: { today, week, month, kept } }                            (admins)
//
// Money, the safer default while the owners haven't closed the legal question (docs/DENETIM.md §1): a bet is taken
// from game coins first, then coins through spendCoins: their lots, the daily spending limit, a
// coin_spend for the finance panel; it never counts for Cömertlik), and a win is paid in game coins only, which can only
// be played: never gifted, exchanged or withdrawn. So nothing leads from a third-party game to diamonds or cash. A
// round's wins are capped at its stakes × provider_max_win_x (Canlı ayarlar). The provider draws the outcome; the
// rows of game_wallet_tx are the book (no shared house row, so two players' bets never wait for each other).
//
// Every wallet call is idempotent on (provider, txId): the same call again gets its stored answer, a different one 409
// tx_conflict. The account row is locked first (as in every wallet change), then its coin lots and its own rows, so two
// copies at once, or a debit and its rollback, run one after the other. The checks that can change (a closed game, an
// expired token, the bet limit, age, funds) come after the replay check, so a retry of a bet that went through gets its
// answer. A credit or a rollback is taken even when the game was closed or the token ran out meanwhile: rounds in
// flight settle. A provider's player id is an HMAC of our id with its own salt: never our id, phone, e-mail or name.
// Kept: launches 30 days past their end, wallet rows 180 days; both go with the account (social.mjs eraseAccount), the
// ledger keeps the trail.
import crypto from 'node:crypto';

import { HttpError, ageOf, auth, clientIp, db, env, int, limit, liveBan, move, readJson, readRaw, sha, text, tx } from './core.mjs';
import {
  CATEGORIES,
  CURRENCY,
  GAME_CODE,
  GAME_ID,
  LANG,
  MONEY_ACTIONS,
  ORIENTATIONS,
  PLACEHOLDERS,
  PROVIDER_ID,
  SESSION_HOURS,
  STATUSES,
  iconError,
  launchUrlError,
  launchUrlOf,
  ledgerRef,
  openFor,
  playerOf,
  requestOf,
  sameRequest,
  signatureError,
  walletBodyOf,
} from './game-provider-rules.mjs';
import { live } from './live-settings.mjs';
import { wealthLevel } from './levels.mjs';
import { panelDetail } from './panel.mjs';
import { LOCK_HOURS, paidCoins, spendCoins } from './wallet.mjs';
import { wealthPoints } from './wealth-points.mjs';

/** Where a provider's server calls: this, then its id. */
export const GAME_WALLET_PATH = '/api/games/wallet/';
/** Where a provider sends the player back ({lobby}): the app's games section, or GAMES_LOBBY_URL. */
const LOBBY = /^[a-z][a-z0-9+.-]*:\/\/\S{1,200}$/i.test(String(env.GAMES_LOBBY_URL ?? '')) ? env.GAMES_LOBBY_URL : 'similarclub://oyunlar';
const TX_DAYS = 180;
const SESSION_KEEP_DAYS = 30;
/** A game of chance is for adults only. */
const MIN_AGE = 18;
/** The name a provider may show: the first letters and stars ("Ays**"), never the whole name. */
export function maskName(name) {
  const chars = Array.from(String(name ?? '').trim());
  if (!chars.length) return 'Oyuncu';
  return `${chars.slice(0, chars.length > 3 ? 3 : 1).join('')}**`;
}
const DAY_START = `(date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')`;
const fmt = (n) => Number(n).toLocaleString('tr-TR');
const num = (x) => Number(x ?? 0);

// --- Games as the app lists them ---------------------------------------------------------------------------------
const GAME_SELECT = `SELECT g.*, p.name AS provider_name, p.status AS provider_status, p.money, p.launch_url, p.player_salt
                       FROM provider_games g JOIN game_providers p ON p.id = g.provider`;
/** The game and its provider are both open to `user`. */
const playable = (g, user) => openFor(g.status, user) && openFor(g.provider_status, user);
/**
 * Whether `uid` is an agency-approved account: a streamer of an approved agency, or the owner of one. Its games ask no
 * Cömertlik level (owners, 4 Dec 2026: "ajans onayı almış hesaplarda cömertlik özelliği aranmasın"); age still counts.
 */
async function agencyApproved(uid) {
  const r = await db.query(
    `SELECT EXISTS (SELECT 1 FROM agency_streamers m JOIN agencies a ON a.id = m.agency_id WHERE m.streamer_id = $1 AND m.ended_at IS NULL AND a.status = 'approved')
         OR EXISTS (SELECT 1 FROM agencies WHERE owner_id = $1 AND status = 'approved') AS ok`,
    [uid],
  );
  return r.rows[0].ok;
}
/** The Cömertlik level `uid` has for the game gates: past every gate for an agency-approved account. */
const gateLevel = async (uid) => ((await agencyApproved(uid)) ? Infinity : wealthLevel(await wealthPoints(db, uid)));

/** The Cömertlik level a game needs: its own (Yönetim › API oyunları), 0 for none. */
const needOf = (g) => Number(g.min_level);
/** Known to be under 18 (no birth date is not known: the launch asks for it). */
const minor = (u) => !!u.birth_date && ageOf(u.birth_date) < MIN_AGE;

let pruned = 0;
/** Launches 30 days past their end and wallet rows past 180 days go, a few thousand at a time, at most hourly. */
function prune() {
  if (Date.now() - pruned < 3_600_000) return;
  pruned = Date.now();
  const log = (e) => console.error('game providers prune', String(e?.message ?? e).slice(0, 200));
  db.query('DELETE FROM game_sessions WHERE token_hash IN (SELECT token_hash FROM game_sessions WHERE expires_at < now() - make_interval(days => $1) LIMIT 5000)', [SESSION_KEEP_DAYS]).catch(log);
  db.query('DELETE FROM game_wallet_tx WHERE (provider, tx_id) IN (SELECT provider, tx_id FROM game_wallet_tx WHERE created_at < now() - make_interval(days => $1) LIMIT 5000)', [TX_DAYS]).catch(log);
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
/** Open for a bet now: the provider and the game open to this account (each has its own status; off stops it). */
const gameOpen = (p, s, u) => openFor(p.status, u) && openFor(s.game_status, u);
const blocked = async (c, u) => !!u.deleted_at || !!(await liveBan(c, u.id));

/** The stored answer of a txId seen before, or the refusal of a different call with it. */
function replayOf(prior, w, uid) {
  if (prior.state === 'tombstone') throw fail(409, w.action === 'debit' && prior.user_id === uid ? 'tx_rolled_back' : 'tx_conflict');
  if (prior.user_id !== uid || prior.kind !== w.action || !sameRequest(prior.request, requestOf(w))) throw fail(409, 'tx_conflict');
  return prior.result;
}

/**
 * One money call in one transaction: the account row locked, the txId's replay, then `fn(c, u)` → { row, result },
 * whose row is written with the call and its answer. Two calls with one txId for two accounts at once: the second's
 * insert clashes and gets the first one's answer as a replay, or its conflict.
 */
async function settle(p, s, w, fn) {
  try {
    return await tx(async (c) => {
      const u = (await c.query('SELECT id, name, role, coins, game_coins, birth_date, deleted_at FROM users WHERE id = $1 FOR UPDATE', [s.user_id])).rows[0];
      const prior = (await c.query('SELECT * FROM game_wallet_tx WHERE provider = $1 AND tx_id = $2', [p.id, w.txId])).rows[0];
      if (prior) return replayOf(prior, w, u.id);
      const { row, result } = await fn(c, u);
      await c.query(
        `INSERT INTO game_wallet_tx (provider, tx_id, kind, user_id, game, round_id, amount, game_leg, coin_leg, ref_tx, request, result)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [p.id, w.txId, w.action, u.id, row.game, row.round ?? null, row.amount, row.gameLeg, row.coinLeg, row.refTx ?? null, JSON.stringify(requestOf(w)), JSON.stringify(result)],
      );
      return result;
    });
  } catch (e) {
    if (e?.code !== '23505') throw e;
    const prior = (await db.query('SELECT * FROM game_wallet_tx WHERE provider = $1 AND tx_id = $2', [p.id, w.txId])).rows[0];
    if (!prior) throw fail(409, 'tx_conflict');
    return replayOf(prior, w, s.user_id);
  }
}

/** A bet: game coins first, then coins (their lots, the spending limit). */
function debit(p, s, w) {
  const ref = ledgerRef(p.id, w.txId);
  return settle(p, s, w, async (c, u) => {
    if (!s.live) throw fail(403, 'token_expired', await balanceOf(c, u));
    if (await blocked(c, u)) throw fail(403, 'player_blocked');
    if (!gameOpen(p, s, u)) throw fail(409, 'game_closed', await balanceOf(c, u));
    if (w.amount > live().providerMaxBet) throw fail(409, 'bet_limit', await balanceOf(c, u));
    if (s.chance && (!u.birth_date || ageOf(u.birth_date) < MIN_AGE)) throw fail(403, 'age_restricted', await balanceOf(c, u));
    const paid = await paidCoins(c, u.id);
    const gameLeg = Math.min(w.amount, num(u.game_coins));
    const coinLeg = w.amount - gameLeg;
    if (coinLeg > paid) throw fail(402, 'insufficient_funds', num(u.game_coins) + paid);
    // A stake never counts for Cömertlik: its ref is gp:… (wealth-points.mjs COUNTED_SPEND).
    const what = `${s.game_name} · tur (${fmt(w.amount)})`;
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
    return {
      row: { game: s.game, round: w.roundId, amount: w.amount, gameLeg, coinLeg },
      result: { ok: true, balance: num(u.game_coins) - gameLeg + paid - coinLeg, currency: CURRENCY, txId: w.txId },
    };
  });
}

/** A win: game coins only, for a round of this player with a bet still standing, up to its stakes × the cap. */
function credit(p, s, w) {
  const ref = ledgerRef(p.id, w.txId);
  return settle(p, s, w, async (c, u) => {
    const r = (
      await c.query(
        `SELECT count(*) FILTER (WHERE kind = 'debit' AND state = 'ok') AS bets,
                coalesce(sum(amount) FILTER (WHERE kind = 'debit' AND state = 'ok'), 0) AS staked,
                coalesce(sum(amount) FILTER (WHERE kind = 'credit'), 0) AS won
           FROM game_wallet_tx WHERE provider = $1 AND user_id = $2 AND round_id = $3`,
        [p.id, u.id, w.roundId],
      )
    ).rows[0];
    if (!num(r.bets)) throw fail(409, 'round_not_found', await balanceOf(c, u));
    if (num(r.won) + w.amount > num(r.staked) * live().providerMaxWinX) throw fail(409, 'win_limit', await balanceOf(c, u));
    if (w.amount) await move(c, u.id, 'game', w.amount, `${s.game_name} kazancı`, ref);
    return {
      row: { game: s.game, round: w.roundId, amount: w.amount, gameLeg: w.amount, coinLeg: 0 },
      result: { ok: true, balance: num(u.game_coins) + w.amount + (await paidCoins(c, u.id)), currency: CURRENCY, txId: w.txId },
    };
  });
}

/**
 * A bet's coins back onto the lots they left (`spentRef`: the bet's coin row), with one ledger row. A lot a store refund
 * took (refunded_by) keeps nothing: those coins went with the purchase. Coins that had no lot get a 'legacy' lot, so
 * every coin has a source. Returns how many came back.
 */
async function coinsBack(c, uid, spentRef, why, ref) {
  const spent = (await c.query("SELECT detail FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [uid, spentRef])).rows[0];
  const lots = [];
  for (const part of Array.isArray(spent?.detail?.lots) ? spent.detail.lots : []) {
    const n = num(part.amount);
    if (!(n > 0)) continue;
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
    const answer = async (row = {}) => ({
      row: { game: s.game, round: w.roundId, amount: 0, gameLeg: 0, coinLeg: 0, refTx: w.refTxId, ...row },
      result: { ok: true, balance: num(u.game_coins) + (row.gameLeg ?? 0) + (await paidCoins(c, u.id)), currency: CURRENCY, txId: w.txId },
    });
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
    const why = `${d.game_name ?? s.game_name}: bahis iadesi`;
    const gameLeg = num(d.game_leg);
    if (gameLeg) await move(c, u.id, 'game', gameLeg, why, ref);
    const coinLeg = num(d.coin_leg) ? await coinsBack(c, u.id, ledgerRef(p.id, d.tx_id), why, ref) : 0;
    await c.query("UPDATE game_wallet_tx SET state = 'rolled_back', updated_at = now() WHERE provider = $1 AND tx_id = $2", [p.id, d.tx_id]);
    return answer({ game: d.game, round: d.round_id, amount: gameLeg + coinLeg, gameLeg, coinLeg });
  });
}

async function walletCall(req, url) {
  const pid = url.pathname.slice(GAME_WALLET_PATH.length);
  if (!PROVIDER_ID.test(pid)) throw fail(404, 'unknown_provider');
  const raw = await readRaw(req, 10_000);
  const p = (await db.query('SELECT * FROM game_providers WHERE id = $1', [pid])).rows[0];
  if (!p) throw fail(404, 'unknown_provider');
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
  const u = (await db.query('SELECT id, name, role, coins, game_coins, birth_date, deleted_at FROM users WHERE id = $1', [s.user_id])).rows[0];
  if (w.action === 'balance') return { ok: true, balance: await balanceOf(db, u), currency: CURRENCY };
  // authenticate: the launch's player, while the token and the game are open.
  if (!s.live) throw fail(403, 'token_expired');
  if (await blocked(db, u)) throw fail(403, 'player_blocked');
  const balance = p.money ? await balanceOf(db, u) : 0;
  if (!gameOpen(p, s, u)) throw fail(409, 'game_closed', balance);
  return { ok: true, player: playerOf(p.player_salt, u.id), name: maskName(u.name), balance, currency: CURRENCY, game: s.game_code };
}

/** POST /api/games/wallet/<provider> (index.mjs routes the path here). Every answer is the wallet's JSON. */
export async function gameWallet(req, url) {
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
const confirmNeeded = (preview) => Object.assign(new HttpError(409, 'Bu değişiklik için onay gerekli'), { extra: { code: 'confirm_needed', preview } });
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
const providerAudit = (p) => p && { id: p.id, name: p.name, launchUrl: p.launch_url, money: p.money, status: p.status, secretAt: p.secret_at };
const gameOut = (g) => ({
  id: g.id,
  provider: g.provider,
  code: g.code,
  name: g.name,
  icon: g.icon ?? null,
  category: g.category,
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

/** The report's periods: since the start of today (Istanbul), the last 7 and 30 days, and everything still kept. */
const PERIODS = [
  ['today', DAY_START],
  ['week', "now() - interval '7 days'"],
  ['month', "now() - interval '30 days'"],
  ['kept', `now() - make_interval(days => ${TX_DAYS})`],
];

export const gameProviderRoutes = {
  /**
   * The games section: every API game open to this account (on, or kept for staff and an admin). A game of chance is left out for an account known to be under 18. needLevel: the Cömertlik level
   * it needs (its own min_level); locked: this account is below it.
   */
  async 'GET /api/games'(req) {
    const me = await auth(req);
    const rows = (await db.query(`${GAME_SELECT} WHERE g.status <> 'off' AND p.status <> 'off' ORDER BY g.sort, g.name, g.id`)).rows.filter((g) => playable(g, me) && !(g.chance && minor(me)));
    const level = rows.some((g) => needOf(g) > 0) ? await gateLevel(me.id) : 0;
    return {
      games: rows.map((g) => {
        const needLevel = needOf(g);
        return { id: g.id, name: g.name, icon: g.icon ?? null, category: g.category, provider: g.provider_name, orientation: g.orientation, chance: g.chance, money: g.money, needLevel, locked: level < needLevel };
      }),
      gameCoins: num(me.game_coins),
      coins: num(me.coins),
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
    if (!playable(g, me)) throw new HttpError(409, `${g.name} şu an kapalı`);
    if (g.chance && !me.birth_date) throw new HttpError(403, `${g.name} ${MIN_AGE} yaş ve üzeri içindir. Profilinden doğum tarihini ekleyip yeniden dene.`);
    if (g.chance && minor(me)) throw new HttpError(403, `${g.name} ${MIN_AGE} yaş ve üzeri içindir`);
    const need = needOf(g);
    if (need > 0 && (await gateLevel(me.id)) < need) {
      throw new HttpError(403, `${g.name} için Cömertlik Lv.${need} gerekli. Hediye göndererek ve mağazada jeton harcayarak seviyeni yükseltebilirsin.`);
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
      url: launchUrlOf(g.launch_url, { token, game: g.code, lang: LANG, player: playerOf(g.player_salt, me.id), lobby: LOBBY }),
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
      settings: { maxBet: s.providerMaxBet, maxWinX: s.providerMaxWinX },
      // There is no emergency switch for games any more (a provider or a game is stopped by its own status); false
      // for a panel that still reads it.
      gamesOff: false,
    };
  },

  /**
   * Adds a provider (its secret made here and answered this once) or changes one. Switching a provider on for everyone
   * while it has games of chance on, or switching its money on while it is on for everyone, asks twice (`confirm:
   * true`). Switching its money off takes a closed provider with no round of the last day still open.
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
        // Its games of chance open to everyone become playable by everyone (switched on), or playable with purchased
        // coins (money switched on while it is on for everyone): either way it asks twice (docs/DENETIM.md §1).
        const paidNow = money && before?.status === 'on' && !before.money;
        if (status === 'on' && (before?.status !== 'on' || paidNow) && b.confirm !== true) {
          const n = num((await c.query("SELECT count(*) AS n FROM provider_games WHERE provider = $1 AND chance AND status = 'on'", [id])).rows[0].n);
          if (n && paidNow) throw confirmNeeded(`${name} jetonla oynanır olunca herkese açık ${n} şans oyunu satın alınan jetonla oynanır (kazanç yalnız oyun jetonu). Hukuki soru açık (DENETIM.md §1) ve mağaza beyanında yer almalı.`);
          if (n && money) throw confirmNeeded(`${name} herkese açılınca ${n} şans oyunu herkese açılır: satın alınan jetonla oynanır (kazanç yalnız oyun jetonu). Hukuki soru açık (DENETIM.md §1) ve mağaza beyanında yer almalı.`);
          if (n) throw confirmNeeded(`${name} herkese açılınca ${n} şans oyunu herkese açılır: jetonsuz sağlayıcı, jeton düşmez. Mağaza beyanında yer almalı; jetonla oynanır yapılınca yeniden onay istenir.`);
        }
        let row;
        let secret = null;
        if (!before) {
          secret = secretNew();
          row = (
            await c.query('INSERT INTO game_providers (id, name, launch_url, secret, player_salt, money, status, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING *', [
              id,
              name,
              launchUrl,
              secret,
              secretNew(),
              money,
              status,
              a.id,
            ])
          ).rows[0];
        } else {
          row = (await c.query('UPDATE game_providers SET name = $2, launch_url = $3, money = $4, status = $5, updated_by = $6, updated_at = now() WHERE id = $1 RETURNING *', [id, name, launchUrl, money, status, a.id])).rows[0];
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

  /** A new secret for a provider, answered this once; the old one stops at once (give the new one to the provider). */
  async 'POST /api/admin/games/provider/secret'(req) {
    const a = await admin(req);
    limit(`games-admin:${a.id}`, 60, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const id = typeof b.id === 'string' ? b.id.trim() : '';
    return tx(async (c) => {
      const before = (await c.query('SELECT * FROM game_providers WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!before) throw new HttpError(404, 'Sağlayıcı bulunamadı');
      const secret = secretNew();
      const row = (await c.query('UPDATE game_providers SET secret = $2, secret_at = now(), updated_by = $3, updated_at = now() WHERE id = $1 RETURNING *', [id, secret, a.id])).rows[0];
      await audited(c, a, req, 'games.provider.secret', { provider: id, before: { secretAt: before.secret_at }, after: { secretAt: row.secret_at } });
      return { id, secret, secretAt: row.secret_at };
    });
  },

  /**
   * Adds a game to a provider or changes one (its provider stays). A game of chance switched on for everyone asks twice
   * (`confirm: true`): it is played with purchased coins.
   */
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
          chance: field(b, 'chance', before, 'chance', (v) => flag(v, 'Şans oyunu (chance)'), true),
          status: field(b, 'status', before, 'status', statusOf, 'off'),
          sort: field(b, 'sort', before, 'sort', (v) => int(v, -100_000, 100_000) ?? bad('Sıra -100.000 ile 100.000 arasında tam sayı olmalı'), 0),
          orientation: field(b, 'orientation', before, 'orientation', (v) => (ORIENTATIONS.includes(v) ? v : bad('Yön portrait ya da landscape olmalı')), 'portrait'),
          minLevel: field(b, 'minLevel', before, 'min_level', (v) => int(v, 0, 100) ?? bad('En düşük seviye 0–100 arasında tam sayı olmalı'), 0),
        };
        if (!next.code) throw new HttpError(400, 'Oyun kodu gerekli');
        if (!next.name) throw new HttpError(400, 'Oyunun adı gerekli');
        const opensChance = next.chance && next.status === 'on' && !(before?.chance && before?.status === 'on');
        if (opensChance && b.confirm !== true) {
          throw confirmNeeded(`${next.name} bir şans oyunu: herkese açılınca satın alınan jetonla oynanır (kazanç yalnız oyun jetonu). Hukuki soru açık (DENETIM.md §1) ve mağaza beyanında yer almalı.`);
        }
        const cols = [next.code, next.name, next.icon, next.category, next.chance, next.status, next.sort, next.orientation, next.minLevel, a.id];
        const row = before
          ? (
              await c.query(
                `UPDATE provider_games SET code = $2, name = $3, icon = $4, category = $5, chance = $6, status = $7, sort = $8, orientation = $9, min_level = $10,
                        updated_by = $11, updated_at = now() WHERE id = $1 RETURNING *`,
                [id, ...cols],
              )
            ).rows[0]
          : (
              await c.query(
                `INSERT INTO provider_games (id, provider, code, name, icon, category, chance, status, sort, orientation, min_level, created_by, updated_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12) RETURNING *`,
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
   * given back. Rows are kept 180 days.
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
                  coalesce(sum(amount) FILTER (WHERE kind = 'debit' AND state = 'ok'), 0) AS stakes,
                  coalesce(sum(coin_leg) FILTER (WHERE kind = 'debit' AND state = 'ok'), 0) AS stakes_coins,
                  coalesce(sum(amount) FILTER (WHERE kind = 'credit'), 0) AS payouts,
                  count(*) FILTER (WHERE kind = 'rollback' AND amount > 0) AS rollbacks
             FROM game_wallet_tx WHERE created_at >= ${since} AND state <> 'tombstone'
            GROUP BY GROUPING SETS ((game), ())`,
        ),
      ),
    ]);
    const line = (r) => {
      const stakes = num(r?.stakes);
      const payouts = num(r?.payouts);
      return { rounds: num(r?.rounds), players: num(r?.players), stakes, stakesCoins: num(r?.stakes_coins), payouts, net: stakes - payouts, rollbacks: num(r?.rollbacks) };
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
};

function bad(message) {
  throw new HttpError(400, message);
}
