// Yörünge (docs/YORUNGE.md; owners, 22 Dec 2026): our own live rocket as a web game. The page is on similarclub.online
// (website/yorunge), which only serves files; the rounds run here. To the rest of the server it is a provider's game
// like any other (API oyunları, provider 'yorunge'): every coin moves through the wallet's signed calls, nothing else.
//
//   POST /api/orbit/open    { token }                        → { line, seats, cans, balance, history, view, me }
//   GET  /api/orbit/line?k=<line>                            → text/event-stream: { …view, me } on every change
//   POST /api/orbit/fuel    { token, round, amount, auto?, ref, seat? } → { me } fuel on board of the open round
//   POST /api/orbit/escape  { token, round, seat? }          → { me }         I leave the rocket now
//   POST /api/orbit/balance { token }                        → { balance }    after a top-up
//   GET  /api/orbit/face/<f>                                 → the small photo of someone on board (sendOrbitFace)
//
// seat (Tek / Çift): 0 or 1. A person may have two fuels in a round, each with its own amount, target and end: two
// players here (seatKey), two rounds in the wallet (walletRound); only the most a round pays a person is one for both.
//
// `token` is the launch's (POST /api/games/launch), so only someone the games are open to plays. The page never sees
// the wallet's key, and `line` opens the stream only: an address that ends up in a log can't spend anything.
//
// Others see the first letters of a name and the profile photo (owners, 22 Dec 2026). A photo's own address has the
// person's id in it, so the page gets a made-up one (faceName). No photo for someone who chose Gizlilik › "Adım genel
// duyurularda görünmesin", nor for whoever they blocked, as GET /api/looks.
//
// The server alone decides: the crash point is drawn when a round opens and leaves here once the rocket has blown up;
// an escape counts at the moment its request has arrived; one with a target pays when the climb gets there.
//
// Money. A fuel is written down, then taken (debit). How it ended is written down first (win, loss, back) and then told
// to the wallet under an id made from the row, so a call can be repeated for ever and pays once. A seat's round has
// one outcome call (credit; 0 for a loss, which also closes it for refunds). recoverOrbit, at start: fuel still on
// board of a round a restart cut off goes back (rollback), outcomes already written are finished.
// One process runs the rounds (as live-line.mjs): they go on while someone has the page open.
import crypto from 'node:crypto';
import { Readable } from 'node:stream';

import { HttpError, REF, db, env, limit, readJson, sha } from './core.mjs';
import { GAME_WALLET_PATH, gameWallet, gamesOn } from './game-providers.mjs';
import { TOKEN, signatureOf } from './game-provider-rules.mjs';
import { live } from './live-settings.mjs';
import { keyOf, sendFile } from './media.mjs';
import { DRAW, ORBIT_PROVIDER, RATE, SEATS, autoOf, cansOf, crashOf, landOf, maxFuelOf, msTo, multAt, payoutOf } from './orbit-rules.mjs';
import { THUMB_PX, sendThumb, wantsThumb } from './thumbs.mjs';

const msOf = (v, d, min = 50) => (Number(v) >= min ? Math.round(Number(v)) : d);
const BET_MS = msOf(env.ORBIT_BET_MS, 10_000);
/** From the end of the countdown to the launch: the engine lights, and fuel asked for in time is still taken. */
const IGNITE_MS = msOf(env.ORBIT_IGNITE_MS, 1_200);
const PAUSE_MS = msOf(env.ORBIT_PAUSE_MS, 5_000);
const SWEEP_MS = msOf(env.ORBIT_SWEEP_MS, 15_000);
/** Climb speed per second; the page takes the server's (tests run it faster). */
const SPEED = Number(env.ORBIT_RATE) > 0 && Number(env.ORBIT_RATE) <= 50 ? Number(env.ORBIT_RATE) : RATE;
const PUSH_MS = 300;
const BEAT_MS = 15_000;
/** People on the screen: the biggest fuels; the count and the total cover everyone. */
const SHOW = 30;
const HISTORY = 100;
const KEEP_DAYS = 30;
const MAX_LINES = 3;
const SESSION_MS = 6 * 3_600_000;
export const ORBIT_PATH = '/api/orbit/';
export const ORBIT_LINE = '/api/orbit/line';
export const ORBIT_FACE = '/api/orbit/face/';

/** An HttpError whose answer carries `extra` beside the sentence. */
const refusal = (code, message, extra) => Object.assign(new HttpError(code, message), { extra });
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const logErr = (what) => (e) => console.error(`orbit ${what}`, String(e?.stack ?? e).slice(0, 400));

// --- The wallet --------------------------------------------------------------------------------------------------
/** One signed call to the API games wallet, through the same door as any provider's server (game-providers.mjs). */
async function wallet(body) {
  const secret = (await db.query('SELECT secret FROM game_providers WHERE id = $1', [ORBIT_PROVIDER])).rows[0]?.secret;
  if (!secret) throw refusal(409, 'game_closed', { ok: false });
  const raw = JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000));
  const req = Object.assign(Readable.from([Buffer.from(raw)]), { headers: { 'x-timestamp': ts, 'x-signature': signatureOf(secret, ts, raw) }, socket: { remoteAddress: '127.0.0.1' } });
  return gameWallet(req, new URL(`http://wallet${GAME_WALLET_PATH}${ORBIT_PROVIDER}`));
}
/** The wallet said no (nothing moved), as opposed to an error nobody knows the outcome of. */
const isRefusal = (e) => e instanceof HttpError && e.extra?.ok === false && e.code < 500;
const WORDS = {
  insufficient_funds: 'Jetonun yetmiyor',
  limit_reached: 'Bugün daha fazla yakıt alamazsın',
  token_invalid: 'Oturumun bitti. Oyunu kapatıp yeniden aç.',
  token_expired: 'Oturumun bitti. Oyunu kapatıp yeniden aç.',
  player_blocked: 'Bu hesapla oynanamıyor',
  game_closed: 'Yörünge şu an kapalı',
  bet_limit: 'Bu tutarda yakıt alınamıyor',
};
const said = (e) => (isRefusal(e) ? refusal(e.code === 401 ? 503 : e.code, WORDS[e.message] ?? 'Oyun şu an açılmıyor. Biraz sonra tekrar dene.', { why: e.message }) : e);

/** Launch tokens seen by this process: hash → { uid, name, until }. */
const sessions = new Map();
/** Whose launch this is; the wallet checks a token the first time (and again on every fuel). */
async function sessionOf(token, fresh = false) {
  if (typeof token !== 'string' || !TOKEN.test(token)) throw refusal(400, WORDS.token_invalid, { why: 'token_invalid' });
  const key = sha(token);
  const now = Date.now();
  const known = sessions.get(key);
  if (known && known.until > now && !fresh) return known;
  let a;
  try {
    a = await wallet({ action: 'authenticate', token });
  } catch (e) {
    throw said(e);
  }
  const row = (await db.query('SELECT user_id FROM game_sessions WHERE token_hash = $1', [key])).rows[0];
  if (!row) throw refusal(403, WORDS.token_invalid, { why: 'token_invalid' });
  if (sessions.size > 5_000) for (const [k, s] of sessions) if (s.until <= now) sessions.delete(k);
  const s = { uid: row.user_id, name: a.name, until: now + SESSION_MS };
  sessions.set(key, s);
  balances.set(s.uid, a.balance);
  return s;
}
/** The last balance the wallet told of each person watching, for the page. */
const balances = new Map();

// --- Photos ------------------------------------------------------------------------------------------------------
/** Made-up name → the stored photo, for the people lately on board. The names are this process's own (SALT): the same
    photo keeps its name from round to round, so a phone loads it once. */
const faces = new Map();
const SALT = crypto.randomBytes(16).toString('hex');
const MAX_FACES = 5_000;
function faceName(url) {
  const key = keyOf(url);
  if (!key) return null;
  const f = sha(`${SALT}${key}`).slice(0, 24);
  // The latest seen last: the ones nobody flew with for the longest go first.
  faces.delete(f);
  faces.set(f, key);
  if (faces.size > MAX_FACES) faces.delete(faces.keys().next().value);
  return f;
}
async function faceOf(uid) {
  const r = await db.query('SELECT u.avatar_url FROM users u LEFT JOIN privacy_settings p ON p.user_id = u.id WHERE u.id = $1 AND NOT coalesce(p.global_hide_name, false)', [uid]);
  return faceName(r.rows[0]?.avatar_url);
}
/** GET or HEAD /api/orbit/face/<f> (index.mjs). No sign-in: the name can't be guessed, as a stored file's address. */
export async function sendOrbitFace(req, res, f) {
  const key = faces.get(f) ?? '';
  if (wantsThumb(key, String(THUMB_PX))) return sendThumb(req, res, key);
  return sendFile(req, res, key);
}
/** uid → the people who blocked them, read when they open the game: their photos don't come. */
const blockers = new Map();

// --- The round in this process -----------------------------------------------------------------------------------
/** { id, state: bet | shut | fly | done, betUntil, launchAt, crashAt, crash, max, maxWin, housePct } */
let round = null;
/** seatKey → { uid, seat, k (first fuel's id), name, face, token, fuel, pending, auto, land, cashed (null, 0 lost, hundredths), payout } */
let players = new Map();
/** A person's first or second fuel of the round: each is a player of its own, with its own outcome. */
const seatKey = (uid, seat) => (seat ? `${uid}.2` : uid);
/** The wallet's round of a seat: the second is a round of its own there, so one's outcome never closes the other. */
const walletRound = (round, seat) => (seat ? `r${round}.2` : `r${round}`);
const fuelOf = (uid) => (players.get(uid)?.fuel ?? 0) + (players.get(seatKey(uid, 1))?.fuel ?? 0);
let history = [];
let historyRead = false;
let running = false;
/** Staff closed the game: the pages say so, and it is looked at again every few seconds. */
let closed = false;
let stopped = false;
const timers = new Set();
function later(fn, ms) {
  const t = setTimeout(() => {
    timers.delete(t);
    if (!stopped) Promise.resolve().then(fn).catch(logErr('timer'));
  }, Math.max(0, ms));
  t.unref?.();
  timers.add(t);
}

/** `fly` from the moment the launch is sure, a little before launchAt: nothing more is said until someone leaves, so a
    page that is told `ignite` there would never see the rocket go. The page starts the climb at launchAt. */
const phaseOf = (r, now) => (!r ? 'idle' : r.state === 'done' || r.state === 'fly' ? r.state : now < r.betUntil ? 'bet' : 'ignite');

/** What everyone may see: the round (its crash point only once it blew up), who is on board, the last crash points.
    `hidden`: people whose photo this viewer doesn't get. */
export function orbitView(now = Date.now(), hidden = null) {
  const r = round;
  const phase = phaseOf(r, now);
  const all = [...players.values()].filter((p) => p.fuel > 0);
  const seat = (p) => ({ k: p.k, n: p.name, f: hidden?.has(p.uid) ? null : p.face, b: p.fuel, c: p.cashed, p: p.payout });
  return {
    now,
    rate: SPEED,
    closed,
    round: r && {
      id: r.id,
      phase,
      betUntil: r.betUntil,
      launchAt: r.launchAt,
      crash: phase === 'done' ? Math.max(100, r.crash) : null,
      players: new Set(all.map((p) => p.uid)).size,
      fuel: all.reduce((n, p) => n + p.fuel, 0),
    },
    players: all.sort((a, b) => b.fuel - a.fuel || a.k - b.k).slice(0, SHOW).map(seat),
    top: phase === 'done' ? all.filter((p) => p.cashed > 0).sort((a, b) => b.cashed - a.cashed || b.payout - a.payout || a.k - b.k).slice(0, 3).map(seat) : [],
    last: history.slice(0, 20),
  };
}
function mineOf(uid) {
  const seat = (n) => {
    const p = players.get(seatKey(uid, n));
    return p && p.fuel > 0 ? { round: round?.id ?? null, k: p.k, fuel: p.fuel, auto: p.auto, cashed: p.cashed, payout: p.payout } : { round: null, k: null, fuel: 0, auto: null, cashed: null, payout: 0 };
  };
  return { ...seat(0), balance: balances.get(uid) ?? null, two: seat(1) };
}

// --- The lines ---------------------------------------------------------------------------------------------------
/** Open streams: uid → Set of responses. Tickets: `line` → { uid, until }. */
const lines = new Map();
const tickets = new Map();
let pushTimer = null;
let pushedAt = 0;
function write(res, text) {
  // A phone that stopped reading: its line goes, it opens another.
  if (res.writableLength > 500_000) return void res.destroy();
  res.write(text);
}
/** The view for one person: everyone's (`all`), or their own while someone who blocked them is on board. */
function viewFor(uid, all) {
  const hidden = blockers.get(uid);
  return hidden && [...players.values()].some((p) => hidden.has(p.uid)) ? JSON.stringify(orbitView(Date.now(), hidden)) : all;
}
function sendTo(uid, all) {
  const set = lines.get(uid);
  if (!set) return;
  const text = `data: ${viewFor(uid, all).slice(0, -1)},"me":${JSON.stringify(mineOf(uid))}}\n\n`;
  for (const res of set) write(res, text);
}
/** Tells every open page what changed: at once, or together with what else changes in the next PUSH_MS. */
function push(now = false) {
  const send = () => {
    pushTimer = null;
    pushedAt = Date.now();
    const view = JSON.stringify(orbitView());
    for (const uid of lines.keys()) sendTo(uid, view);
  };
  if (now) {
    if (pushTimer) clearTimeout(pushTimer);
    send();
  } else if (!pushTimer) {
    pushTimer = setTimeout(send, Math.max(0, pushedAt + PUSH_MS - Date.now()));
    pushTimer.unref?.();
  }
}

export async function openOrbitLine(req, res, url) {
  const t = tickets.get(url.searchParams.get('k') ?? '');
  if (!t || t.until < Date.now() || stopped) throw refusal(403, WORDS.token_invalid, { why: 'line' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
  res.write('retry: 2000\n\n');
  let set = lines.get(t.uid);
  if (!set) lines.set(t.uid, (set = new Set()));
  while (set.size >= MAX_LINES) {
    const old = set.values().next().value;
    set.delete(old);
    old.end();
  }
  set.add(res);
  const beat = setInterval(() => write(res, ': \n\n'), BEAT_MS);
  res.on('error', () => {});
  res.on('close', () => {
    clearInterval(beat);
    set.delete(res);
    if (!set.size && lines.get(t.uid) === set) {
      lines.delete(t.uid);
      blockers.delete(t.uid);
      if (!players.has(t.uid) && !players.has(seatKey(t.uid, 1))) balances.delete(t.uid);
    }
  });
  wake();
  sendTo(t.uid, JSON.stringify(orbitView()));
}

// --- Rounds ------------------------------------------------------------------------------------------------------
async function isOpen() {
  if (!gamesOn()) return false;
  const r = await db.query("SELECT 1 FROM provider_games g JOIN game_providers p ON p.id = g.provider WHERE p.id = $1 AND p.status <> 'off' AND g.status <> 'off' LIMIT 1", [ORBIT_PROVIDER]);
  return r.rowCount > 0;
}
function wake() {
  if (running || stopped) return;
  running = true;
  openRound().catch(retryRound);
}
function retryRound(e) {
  logErr('round')(e);
  later(() => openRound().catch(retryRound), 2_000);
}

/** The rounds before a restart, read once: whoever opens the game first sees them too, before any round has begun. */
async function readHistory() {
  if (historyRead) return;
  const { rows } = await db.query("SELECT crash FROM orbit_rounds WHERE state = 'done' ORDER BY id DESC LIMIT $1", [HISTORY]);
  if (historyRead) return;
  history = rows.map((r) => Math.max(100, r.crash));
  historyRead = true;
}
async function openRound() {
  round = null;
  players = new Map();
  if (!lines.size) {
    running = false;
    return;
  }
  await readHistory();
  closed = !(await isOpen());
  if (closed) {
    push(true);
    return later(() => openRound().catch(retryRound), 5_000);
  }
  const s = live();
  const max = s.providerMaxWinX * 100;
  const crash = crashOf(crypto.randomInt(0, DRAW), 100 - s.orbitHousePct, max);
  const id = Number((await db.query('INSERT INTO orbit_rounds (crash, house_pct) VALUES ($1, $2) RETURNING id', [crash, s.orbitHousePct])).rows[0].id);
  if (stopped) return;
  const betUntil = Date.now() + BET_MS;
  const r = { id, state: 'bet', betUntil, launchAt: betUntil + IGNITE_MS, crashAt: null, crash: null, max, maxWin: s.orbitMaxWin, maxFuel: maxFuelOf(s.providerMaxBet, s.orbitMaxWin) };
  round = r;
  // Fuel asked for before the countdown ended has a part of the ignition to be taken.
  later(() => launch(r), BET_MS + Math.floor(IGNITE_MS * 0.6));
  push(true);
  prune();
}

async function launch(r) {
  r.state = 'shut';
  let row;
  try {
    row = (await db.query("UPDATE orbit_rounds SET state = 'fly', launched_at = $2 WHERE id = $1 AND state = 'bet' RETURNING crash", [r.id, new Date(r.launchAt).toISOString()])).rows[0];
    if (!row) throw new Error(`round ${r.id} is not open`);
  } catch (e) {
    // No launch, no loss: everyone's fuel goes back and the next round starts.
    logErr('launch')(e);
    await giveRoundBack(r);
    players = new Map();
    return openRound().catch(retryRound);
  }
  r.crash = row.crash;
  r.launchAt = Math.max(r.launchAt, Date.now());
  const flies = r.crash > 100;
  r.crashAt = r.launchAt + (flies ? msTo(r.crash, SPEED) : 0);
  r.state = 'fly';
  const stops = new Set();
  for (const p of players.values()) {
    if (!p.fuel) continue;
    p.land = landOf(fuelOf(p.uid), p.auto, r.maxWin, r.max);
    if (flies && p.land <= r.crash) stops.add(p.land);
  }
  for (const x of stops) later(() => landAll(r, x), r.launchAt + msTo(x, SPEED) - Date.now());
  later(() => crash(r), r.crashAt - Date.now());
  push(true);
}

/** Someone leaves at `x`: decided here, at once and once; then written down and paid. */
function leave(r, p, x) {
  p.cashed = x;
  p.payout = payoutOf(p.fuel, x);
  push();
  p.paid = finish(r, p, 'win');
  p.paid.catch(logErr('finish'));
  return p.paid;
}
function landAll(r, x) {
  if (round !== r || r.state !== 'fly') return;
  for (const p of players.values()) if (p.fuel && p.cashed === null && p.land === x) leave(r, p, x);
}

async function crash(r) {
  if (round !== r || r.state !== 'fly') return;
  const jobs = [];
  for (const p of players.values()) {
    if (!p.fuel || p.cashed !== null) continue;
    // A target the climb reached whose timer comes after the crash's.
    if (r.crash > 100 && p.land <= r.crash) jobs.push(leave(r, p, p.land));
    else {
      p.cashed = 0;
      jobs.push(finish(r, p, 'loss'));
    }
  }
  for (const j of jobs) j.catch(logErr('finish'));
  r.state = 'done';
  history.unshift(Math.max(100, r.crash));
  history.length = Math.min(history.length, HISTORY);
  push(true);
  later(() => openRound().catch(retryRound), PAUSE_MS);
  await stubborn(() => db.query("UPDATE orbit_rounds SET state = 'done', ended_at = now() WHERE id = $1 AND state = 'fly'", [r.id]));
}

/** Tries a write until the database takes it (half a minute); what is left after that is recoverOrbit's. */
async function stubborn(fn) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= 30) throw e;
      await sleepMs(Math.min(1_000, 100 * (i + 1)));
    }
  }
}

/** Writes down how a person's round ended, then tells the wallet. */
async function finish(r, p, state) {
  await stubborn(() =>
    db.query("UPDATE orbit_fuel SET state = $3, cashed = $4, payout = CASE WHEN id = $5 THEN $6::bigint ELSE 0 END WHERE round = $1 AND user_id = $2 AND state = 'open' AND id = ANY($7::bigint[])", [
      r.id,
      p.uid,
      state,
      p.cashed,
      p.k,
      p.payout,
      p.ids,
    ]),
  );
  await settleOutcome({ round: r.id, user_id: p.uid, seat: p.seat, first: p.k, payout: p.payout, token: p.token });
}

async function giveRoundBack(r) {
  await stubborn(() => db.query("UPDATE orbit_fuel SET state = 'back' WHERE round = $1 AND state = 'open'", [r.id]));
  await db.query("UPDATE orbit_rounds SET state = 'void', ended_at = now() WHERE id = $1", [r.id]);
  await settleDue();
}

// --- Telling the wallet ------------------------------------------------------------------------------------------
/** The wallet will never take this call: no such launch (the account was deleted), or the round is closed there. */
const FINAL = new Set(['token_invalid', 'round_not_found', 'round_settled', 'tx_conflict']);

/** A seat's one outcome of a round (0: lost). Safe to repeat: the id is the seat's first fuel of the round. */
async function settleOutcome(o) {
  const call = (amount) => wallet({ action: 'credit', token: o.token, txId: `w${o.first}`, roundId: walletRound(o.round, o.seat), amount });
  try {
    let a;
    try {
      a = await call(o.payout);
    } catch (e) {
      if (!isRefusal(e) || e.message !== 'win_limit') throw e;
      // The games' cap (provider_max_win_x) was lowered while this round was in the air: as much as it allows now.
      const fuel = Number((await db.query("SELECT coalesce(sum(amount), 0) AS n FROM orbit_fuel WHERE round = $1 AND user_id = $2 AND seat = $3 AND state = 'win'", [o.round, o.user_id, o.seat])).rows[0].n);
      a = await call(Math.min(o.payout, fuel * live().providerMaxWinX));
    }
    if (balances.has(o.user_id)) balances.set(o.user_id, a.balance);
  } catch (e) {
    if (!isRefusal(e) || !FINAL.has(e.message)) throw e;
    console.error('orbit outcome refused', e.message, walletRound(o.round, o.seat), `w${o.first}`);
  }
  await db.query("UPDATE orbit_fuel SET settled = true, token = NULL WHERE round = $1 AND user_id = $2 AND seat = $3 AND state IN ('win', 'loss')", [o.round, o.user_id, o.seat]);
  if (round?.id === o.round) push();
}

/** One fuel back where it came from. Safe to repeat; a fuel that was never taken stays not taken. */
async function settleBack(f) {
  try {
    const a = await wallet({ action: 'rollback', token: f.token, txId: `b${f.id}`, refTxId: `f${f.id}`, roundId: walletRound(f.round, f.seat) });
    if (balances.has(f.user_id)) balances.set(f.user_id, a.balance);
  } catch (e) {
    if (!isRefusal(e) || !FINAL.has(e.message)) throw e;
    console.error('orbit refund refused', e.message, `f${f.id}`);
  }
  await db.query('UPDATE orbit_fuel SET settled = true, token = NULL WHERE id = $1', [f.id]);
}

/** Everything written down that the wallet hasn't been told yet (after an error or a restart). Returns how many. */
export async function settleDue() {
  const backs = (await db.query("SELECT id, round, user_id, seat, token FROM orbit_fuel WHERE NOT settled AND state = 'back' ORDER BY id LIMIT 1000")).rows;
  const ends = (
    await db.query("SELECT round, user_id, seat, min(id) AS first, sum(payout) AS payout, min(token) AS token FROM orbit_fuel WHERE NOT settled AND state IN ('win', 'loss') GROUP BY round, user_id, seat ORDER BY 4 LIMIT 1000")
  ).rows;
  let n = 0;
  for (const f of backs) await settleBack({ ...f, id: Number(f.id), round: Number(f.round) }).then(() => n++, logErr('refund'));
  for (const o of ends) await settleOutcome({ ...o, round: Number(o.round), first: Number(o.first), payout: Number(o.payout) }).then(() => n++, logErr('outcome'));
  return n;
}

/** At start, before any round runs: the fuel of a round a restart cut off goes back; written outcomes are finished. */
export async function recoverOrbit() {
  const r = await db.query("UPDATE orbit_fuel SET state = 'back' WHERE state = 'open'");
  await db.query("UPDATE orbit_rounds SET state = 'void', ended_at = now() WHERE state IN ('bet', 'fly')");
  const n = await settleDue();
  if (r.rowCount || n) console.log(`orbit: ${r.rowCount} fuel given back, ${n} settled at start`);
}

let sweep = null;
let sweeping = false;
export function startOrbit() {
  sweep = setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    settleDue().catch(logErr('sweep')).finally(() => (sweeping = false));
  }, SWEEP_MS);
  sweep.unref?.();
}
/** Shutdown: no more rounds; the next process gives back what is on board (recoverOrbit). */
export function stopOrbit() {
  stopped = true;
  clearInterval(sweep);
  for (const t of timers) clearTimeout(t);
  timers.clear();
  if (pushTimer) clearTimeout(pushTimer);
  for (const set of lines.values()) for (const res of set) res.end();
}

let pruned = 0;
function prune() {
  if (Date.now() - pruned < 3_600_000) return;
  pruned = Date.now();
  db.query(
    `DELETE FROM orbit_rounds WHERE id IN (SELECT r.id FROM orbit_rounds r WHERE r.created_at < now() - make_interval(days => $1)
        AND NOT EXISTS (SELECT 1 FROM orbit_fuel f WHERE f.round = r.id AND NOT f.settled) LIMIT 5000)`,
    [KEEP_DAYS],
  ).catch(logErr('prune'));
}

// --- Routes ------------------------------------------------------------------------------------------------------
/** Which of the two fuels a request is about; a page from before Çift names none: the first. */
function seatOf(v) {
  if (v === undefined || v === 0) return 0;
  if (v === 1) return 1;
  throw new HttpError(400, 'Geçersiz yakıt yeri');
}
const TOO_FAST = 'Çok hızlı oynuyorsun, biraz bekle';
export const orbitRoutes = {
  async 'POST /api/orbit/open'(req) {
    const b = await readJson(req);
    const s = await sessionOf(b.token, true);
    limit(`orbit-open:${s.uid}`, 60, 'Çok sık yeniliyorsun, biraz bekle');
    const now = Date.now();
    if (tickets.size > 5_000) for (const [k, t] of tickets) if (t.until < now) tickets.delete(k);
    const line = crypto.randomBytes(24).toString('base64url');
    tickets.set(line, { uid: s.uid, until: now + SESSION_MS });
    const by = (await db.query('SELECT blocker FROM blocks WHERE blocked = $1', [s.uid])).rows.map((x) => x.blocker);
    if (by.length) blockers.set(s.uid, new Set(by));
    else blockers.delete(s.uid);
    const set = live();
    // seats: the page offers Çift only to a server that knows it.
    await readHistory();
    return { line, seats: SEATS, cans: cansOf(set.providerMinBet, maxFuelOf(set.providerMaxBet, set.orbitMaxWin)), balance: balances.get(s.uid), history, view: orbitView(now, blockers.get(s.uid)), me: mineOf(s.uid) };
  },

  // Answered by openOrbitLine (index.mjs).
  async [`GET ${ORBIT_LINE}`]() {
    throw new HttpError(404, 'Bulunamadı');
  },

  async 'POST /api/orbit/fuel'(req) {
    const b = await readJson(req);
    const s = await sessionOf(b.token);
    limit(`orbit:${s.uid}`, 120, TOO_FAST);
    if (typeof b.ref !== 'string' || !REF.test(b.ref)) throw new HttpError(400, 'Geçersiz istek kimliği');
    const before = (await db.query('SELECT state FROM orbit_fuel WHERE user_id = $1 AND ref = $2', [s.uid, b.ref])).rows[0];
    if (before) {
      if (before.state === 'back' || before.state === 'refused') throw new HttpError(409, 'Bu yakıt alınmadı');
      return { me: mineOf(s.uid) };
    }
    const face = await faceOf(s.uid);
    const r = round;
    if (!r || r.id !== b.round || r.state !== 'bet' || Date.now() >= r.betUntil) throw new HttpError(409, 'Yakıt alımı kapandı, sıradaki turu bekle');
    const set = live();
    if (!cansOf(set.providerMinBet, r.maxFuel).includes(b.amount)) throw new HttpError(400, WORDS.bet_limit);
    const auto = autoOf(b.auto, r.max);
    if (auto === undefined) throw new HttpError(400, 'Otomatik kaçış çarpanı geçersiz');
    const seat = seatOf(b.seat);
    const key = seatKey(s.uid, seat);
    let p = players.get(key);
    if (!p) players.set(key, (p = { uid: s.uid, seat, k: null, ids: [], name: s.name, face, token: b.token, fuel: 0, pending: 0, auto, land: null, cashed: null, payout: 0 }));
    if (!p.fuel && !p.pending) p.auto = auto;
    // Each seat up to its own limit, both together up to where 2× still fits under the most a round pays.
    const both = [0, 1].reduce((n, x) => n + (players.get(seatKey(s.uid, x))?.pending ?? 0), fuelOf(s.uid));
    if (p.fuel + p.pending + b.amount > r.maxFuel || both + b.amount > Math.floor(r.maxWin / 2)) throw new HttpError(409, 'Bu turda daha fazla yakıt alamazsın');
    p.pending += b.amount;
    let id;
    try {
      const row = (await db.query('INSERT INTO orbit_fuel (round, user_id, ref, token, amount, auto, seat) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (user_id, ref) DO NOTHING RETURNING id', [r.id, s.uid, b.ref, b.token, b.amount, p.auto, seat])).rows[0];
      if (!row) throw new HttpError(409, 'Yakıtın alınıyor');
      id = Number(row.id);
      const a = await wallet({ action: 'debit', token: b.token, txId: `f${id}`, roundId: walletRound(r.id, seat), amount: b.amount });
      balances.set(s.uid, a.balance);
    } catch (e) {
      p.pending -= b.amount;
      if (id && isRefusal(e)) await db.query("UPDATE orbit_fuel SET state = 'refused', settled = true, token = NULL WHERE id = $1", [id]);
      else if (id) await undo(id, r, s.uid, seat, b.token);
      throw said(e);
    }
    p.pending -= b.amount;
    // No await between this check and the seat: the launch counts exactly the fuel that is on board.
    if (round !== r || r.state !== 'bet') {
      await undo(id, r, s.uid, seat, b.token);
      throw new HttpError(409, 'Yakıt alımı kapandı, jetonun geri verildi');
    }
    p.fuel += b.amount;
    p.ids.push(id);
    p.k = Math.min(p.k ?? id, id);
    // The newest launch's token: the older one's may run out first.
    p.token = b.token;
    push();
    return { me: mineOf(s.uid) };
  },

  async 'POST /api/orbit/escape'(req) {
    const b = await readJson(req);
    const now = Date.now();
    const s = await sessionOf(b.token);
    limit(`orbit:${s.uid}`, 120, TOO_FAST);
    const r = round;
    const p = players.get(seatKey(s.uid, seatOf(b.seat)));
    if (!r || r.id !== b.round || !p?.fuel) throw new HttpError(409, 'Bu turda yakıtın yok');
    if (p.cashed === null) {
      if (r.state === 'bet' || r.state === 'shut' || now < r.launchAt) throw new HttpError(409, 'Roket henüz kalkmadı');
      if (r.state !== 'fly' || now >= r.crashAt) throw new HttpError(409, 'Roket patladı');
      leave(r, p, Math.min(multAt(now - r.launchAt, SPEED), p.land));
    }
    if (p.cashed === 0) throw new HttpError(409, 'Roket patladı');
    // The escape stands whatever happens to the payment now: it is written down and tried again (settleDue).
    await Promise.race([p.paid.catch(() => {}), sleepMs(3_000)]);
    return { me: mineOf(s.uid) };
  },

  async 'POST /api/orbit/balance'(req) {
    const b = await readJson(req);
    const s = await sessionOf(b.token);
    limit(`orbit:${s.uid}`, 120, TOO_FAST);
    try {
      const a = await wallet({ action: 'balance', token: b.token });
      balances.set(s.uid, a.balance);
      return { balance: a.balance };
    } catch (e) {
      throw said(e);
    }
  },
};

/** A fuel that must not stand (too late, or nobody knows whether it was taken): given back now, or by the sweep. */
async function undo(id, r, uid, seat, token) {
  await stubborn(() => db.query("UPDATE orbit_fuel SET state = 'back' WHERE id = $1", [id]));
  await settleBack({ id, round: r.id, user_id: uid, seat, token }).catch(logErr('refund'));
}
