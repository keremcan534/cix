// Rüzgâr Gülü (docs/RUZGAR.md; owners, 24 Dec 2026): our own wheel, played only in the rooms. The page is on
// similarclub.online (website/ruzgar), which only serves files; everything is decided here (wind-rules.mjs: the wheels,
// the prizes, the share that goes back). To the rest of the server it is a provider's game (API oyunları, provider
// 'ruzgar'): every coin moves through the wallet's signed calls. Who sees it: game-providers.mjs windOk.
//
//   POST /api/wind/open    { token }                          → { counts, jackpot, arenas, funds, balance, free }
//   POST /api/wind/spin    { token, arena, count, stake, ref, free? } → { spin, funds, balance, free }
//   POST /api/wind/result  { token, ref }                     → { spin | null, funds, balance, free }  a turn whose answer got lost
//   POST /api/wind/state   { token }                          → { funds, balance, free }   free: today's free turn is there
//   POST /api/wind/bag     { token }                          → { items: [{ key, kind, name, days | count }] }
//   POST /api/wind/people  { token }                          → { people: [{ no, name, face }] }  who is in my room
//   POST /api/wind/find    { token, no }                      → { person: { no, name, face } }
//   POST /api/wind/give    { token, prize, to }               → { name }  a frame or effect just won, to someone
//   GET  /api/admin/wind/summary?period=&who=                 → { arenas, … } (admins, the panel)
//
// `token` is the launch's (POST /api/games/launch). The page never gets an account id: people are their app ID, photos
// have made-up names (own-games.mjs), and no chance, rate or limit ever leaves here.
//
// A spin (1, 10 or 50 turns): it is written down (state new), taken from the wallet (debit), then drawn in one
// transaction with everything it changes here: the JACKPOT fund, the prizes in the winner's Çantam, the outcome itself
// (state drawn). Only then are the coins paid (credit) under an id made from the row, so the call can be repeated for ever
// and pays once. What can't be drawn goes back (rollback). recoverWind, at start, and a sweep finish what was cut off.
//
// The day's free turn (spinFree; owners, 30 Dec 2026): one turn of the first wheel a day (Turkey's), not saved up. No
// bet, so nothing for the wallet to answer: the turn, its prizes and its coins ('ugurlu', as any prize coins) are written
// in one transaction. It leaves the JACKPOT and the share of the paid turns alone.
//
// Prizes go to the winner at once (owners): a gift to be sent from Çantam in any room later; a frame or an effect to be
// worn. The page may ask whether to give an item to someone instead (they had it already, or its `ask`): then it is taken
// back from the one and given to the other (economy.mjs passItOn), for GIVE_MIN minutes after the spin.
import crypto from 'node:crypto';

import { bagGift, grantBagGift } from './backpack.mjs';
import { HttpError, REF, auth, db, env, limit, publicNoOf, readJson, tx } from './core.mjs';
import { crewSql, isCrew, notCrew } from './crew-rule.mjs';
import { giftable, grantInTx, passItOn, rewardItem, statusOf, tellGift } from './economy.mjs';
import { SUMMARY_PERIODS, gamesOn } from './game-providers.mjs';
import { presenceTracked } from './live.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { FINAL, faceName, isRefusal, ownGame, refusal, sleepMs, stubborn } from './own-games.mjs';
import { roomNameOf, voiceWhere } from './presence-room.mjs';
import { whoIs } from './public-no.mjs';
import { plansNow } from './shop-plan-rules.mjs';
import { creditCoins } from './wallet.mjs';
import { ARENAS, COUNTS, FREE_ARENA, FREE_ODDS, GIFT_COST, JACKPOT, SLICES, TOTAL, WIND_FREE_REASON, WIND_GIFTS, WIND_PROVIDER, backOf, coinsOf, oddsOf, playTurns, seedMilli } from './wind-rules.mjs';

export const WIND_PATH = '/api/wind/';
const SWEEP_MS = Number(env.WIND_SWEEP_MS) >= 50 ? Number(env.WIND_SWEEP_MS) : 15_000;
/** A spin still being taken after this long lost its request: it goes back. */
const STUCK = '2 minutes';
const KEEP_DAYS = 180;
/** How long a won item may be given to someone. */
const GIVE_MIN = 30;
/** People of the room the page shows; anyone else is found by their ID. */
const SHOW = 60;
const TOO_FAST = 'Çok hızlı oynuyorsun, biraz bekle';
const CLOSED = 'Bu çark şu an kapalı. Biraz sonra tekrar dene.';
const logErr = (what) => (e) => console.error(`wind ${what}`, String(e?.stack ?? e).slice(0, 400));
const { wallet, said, sessionOf, balances } = ownGame(WIND_PROVIDER, { limit_reached: 'Bugünkü jeton harcama sınırına ulaştın', game_closed: 'Çark şu an kapalı', bet_limit: CLOSED });

// --- The wheels as they are now -----------------------------------------------------------------------------------
/** What a frame or entry effect costs in Çarşı for `days`: its own term, a package, or its part of the main term. */
function itemPrice(item, days) {
  if (item.days === days) return item.price;
  const plan = plansNow(item, live()).find((p) => p.days === days);
  return plan ? plan.price : Math.max(1, item.days ? Math.ceil((item.price * days) / item.days) : item.price);
}
/** A prize as it is now: { ...prize, name, value (coins in Çarşı), item }, or null when it is gone. */
function prizeNow(p) {
  if (p.kind === 'gift') {
    const g = bagGift(p.id);
    return g ? { ...p, name: g.name, value: g.price } : null;
  }
  const item = rewardItem(p.id);
  return item ? { ...p, name: item.name, value: itemPrice(item, p.days), item } : null;
}
/** A wheel now: { prizes (slice → prizeNow), values, odds }, or null while a prize is gone or the share can't be kept. */
export function arenaNow(arena) {
  const prizes = {};
  const values = {};
  for (const [s, p] of Object.entries(ARENAS[arena].prizes)) {
    const now = prizeNow(p);
    if (!now) return null;
    prizes[s] = now;
    values[s] = now.value;
  }
  const odds = oddsOf(arena, values, 100 - live().windHousePct);
  return odds && { prizes, values, odds };
}

/** Each wheel's JACKPOT in whole coins, as a real person or a test account sees it. */
async function fundsOf(uid) {
  const r = await db.query('SELECT arena, milli FROM wind_funds WHERE crew = $1', [await isCrew(db, uid)]);
  const by = new Map(r.rows.map((x) => [x.arena, Number(x.milli)]));
  return Object.fromEntries(Object.keys(ARENAS).map((a) => [a, Math.floor((by.get(a) ?? seedMilli(a)) / 1_000)]));
}

// --- A spin --------------------------------------------------------------------------------------------------------
/** The slice the wheel stops on when there were many turns: the JACKPOT, else the one worth the most. */
function bestOf(arena, t, values) {
  const worth = t.slices.map((s, i) => (s === JACKPOT ? Infinity : (values[s] ?? t.wins[i])));
  return worth.indexOf(Math.max(...worth));
}

/** Turkey's day as SQL. */
const TODAY = "(now() AT TIME ZONE 'Europe/Istanbul')::date";
/** Whether `uid` has today's free turn still. */
async function freeNow(uid) {
  if (!live().windFreeOn || !arenaNow(FREE_ARENA)) return false;
  return !(await db.query(`SELECT 1 FROM wind_spins WHERE user_id = $1 AND free_day = ${TODAY}`, [uid])).rowCount;
}

/**
 * Draws a spin that has been paid for, with everything it changes here, in one transaction: the person's row is locked
 * first, then the spin's, then the fund's (every spin of a wheel waits for the one before it there). A spin drawn
 * already is returned as it is. null when its wheel closed meanwhile.
 */
const drawSpin = (id, uid) =>
  tx(async (c) => {
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [uid]);
    const row = (await c.query('SELECT * FROM wind_spins WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (row?.state !== 'new') return row ?? null;
    const { arena, crew, count } = row;
    const now = arenaNow(arena);
    if (!now) return null;
    await c.query('INSERT INTO wind_funds (arena, crew, milli) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [arena, crew, seedMilli(arena)]);
    const fund = Number((await c.query('SELECT milli FROM wind_funds WHERE arena = $1 AND crew = $2 FOR UPDATE', [arena, crew])).rows[0].milli);
    const t = playTurns(arena, now.odds, count, fund, () => crypto.randomInt(0, TOTAL));
    await c.query('UPDATE wind_funds SET milli = $3 WHERE arena = $1 AND crew = $2', [arena, crew, t.fund]);
    return writeDrawn(c, row, now, t, { fund: [Math.floor(fund / 1_000), Math.floor(t.fund / 1_000)] });
  });

/** Writes what the turns `t` (playTurns) of spin `row` brought: the prizes into Çantam, then the outcome. → the row. */
async function writeDrawn(c, row, now, t, extra) {
  const { id, user_id: uid, arena } = row;
  const st = await statusOf(c, uid);
  let goods = 0;
  let gifts = 0;
  let turned = 0;
  const prizes = [];
  for (const [s, times] of Object.entries(t.prizes)) {
    const p = now.prizes[s];
    const ref = `wind:${id}:${p.id}`;
    if (p.kind === 'gift') {
      await grantBagGift(c, uid, { giftId: p.id, count: times, source: 'wind', ref });
      gifts += p.value * times;
      prizes.push({ id: null, key: p.key, kind: p.kind, name: p.name, days: null, count: times, had: false, ask: false });
      continue;
    }
    // Won more than once in a spin: one term, as long as all of them. What doesn't fit (theirs for good, or further
    // ahead than a term may reach) is paid in coins at its price.
    let n = times;
    let got = null;
    while (n && got === null) {
      try {
        got = await grantInTx(c, uid, p.item, { ref, source: 'wind', price: 0, mode: 'admin', days: p.days * n, origin: 'Rüzgâr' });
      } catch (e) {
        const why = e instanceof HttpError ? e.extra?.code : null;
        if (why !== 'owned' && why !== 'too_far') throw e;
        n = why === 'owned' ? 0 : n - 1;
      }
    }
    goods += p.value * n;
    turned += p.value * (times - n);
    if (got === null) continue;
    const days = p.days * n;
    const prize = (await c.query('INSERT INTO wind_prizes (spin, user_id, sku, days, entitlement) VALUES ($1, $2, $3, $4, $5) RETURNING id', [id, uid, p.id, days, got])).rows[0];
    const may = giftable(p.item);
    prizes.push({ id: Number(prize.id), key: p.key, kind: p.kind, name: p.name, days, count: null, had: may && st.bySku.has(p.id), ask: may && !!p.ask });
  }
  const result = { slices: t.slices, wins: t.wins, best: bestOf(arena, t, now.values), prizes, turned, ...extra };
  return (
    await c.query("UPDATE wind_spins SET state = 'drawn', coins = $2, jackpot = $3, goods = $4, gifts = $5, result = $6 WHERE id = $1 RETURNING *", [id, t.coins + turned, t.jackpot, goods, gifts, JSON.stringify(result)])
  ).rows[0];
}

/** Pays a drawn spin's coins (0 closes its round in the wallet). Safe to repeat. */
async function settleDrawn(row) {
  try {
    const a = await wallet({ action: 'credit', token: row.token, txId: `w${row.id}`, roundId: `r${row.id}`, amount: Number(row.coins) });
    balances.set(row.user_id, a.balance);
  } catch (e) {
    if (!isRefusal(e) || !FINAL.has(e.message)) throw e;
    console.error('wind payment refused', e.message, `w${row.id}`);
  }
  await db.query('UPDATE wind_spins SET settled = true, token = NULL WHERE id = $1', [row.id]);
}
/** Gives a spin's stake back. Safe to repeat; a stake that was never taken stays not taken. */
async function settleBack(row) {
  try {
    const a = await wallet({ action: 'rollback', token: row.token, txId: `b${row.id}`, refTxId: `s${row.id}`, roundId: `r${row.id}` });
    balances.set(row.user_id, a.balance);
  } catch (e) {
    if (!isRefusal(e) || !FINAL.has(e.message)) throw e;
    console.error('wind refund refused', e.message, `s${row.id}`);
  }
  await db.query('UPDATE wind_spins SET settled = true, token = NULL WHERE id = $1', [row.id]);
}
/** A spin that wasn't drawn goes back, now or by the sweep; the row when it had been drawn after all. */
async function undo(id) {
  const r = await stubborn(() => db.query("UPDATE wind_spins SET state = 'back' WHERE id = $1 AND state = 'new' RETURNING *", [id]));
  if (r.rowCount) {
    await settleBack(r.rows[0]).catch(logErr('refund'));
    return null;
  }
  return (await db.query("SELECT * FROM wind_spins WHERE id = $1 AND state = 'drawn'", [id])).rows[0] ?? null;
}

/** What the page shows of a drawn spin. paid: its coins are in the balance told with it (else they are on their way). */
const spinOut = (row, paid) => ({ paid, arena: row.arena, count: row.count, stake: row.stake, coins: Number(row.coins), jackpot: Number(row.jackpot), ...row.result });
const answer = async (uid, row, paid = row?.settled) => ({ spin: row && spinOut(row, paid), funds: await fundsOf(uid), balance: balances.get(uid) ?? null, free: await freeNow(uid) });
const seen = async (uid, ref) => (await db.query('SELECT * FROM wind_spins WHERE user_id = $1 AND ref = $2', [uid, ref])).rows[0];

/** Spins being played by this process: `uid:ref` → the answer to come. A phone asking again waits for the same one. */
const jobs = new Map();
/** The rows of those spins: the sweep leaves them alone. */
const playing = new Set();
async function spin(s, b) {
  const { uid } = s;
  const before = await seen(uid, b.ref);
  if (before) {
    if (before.state === 'drawn') return answer(uid, before);
    throw new HttpError(409, before.state === 'new' ? 'Önceki turun işleniyor, biraz bekle' : 'Bu tur alınmadı');
  }
  const stake = ARENAS[b.arena].price * b.count;
  if (b.stake !== stake) throw new HttpError(409, 'Fiyat değişti. Oyunu kapatıp yeniden aç.');
  if (!arenaNow(b.arena)) throw new HttpError(409, CLOSED);
  const row = (
    await db.query('INSERT INTO wind_spins (user_id, ref, token, arena, count, stake, crew) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (user_id, ref) DO NOTHING RETURNING id', [
      uid,
      b.ref,
      b.token,
      b.arena,
      b.count,
      stake,
      await isCrew(db, uid),
    ])
  ).rows[0];
  if (!row) throw new HttpError(409, 'Önceki turun işleniyor, biraz bekle');
  const id = Number(row.id);
  playing.add(id);
  try {
    try {
      const a = await wallet({ action: 'debit', token: b.token, txId: `s${id}`, roundId: `r${id}`, amount: stake });
      balances.set(uid, a.balance);
    } catch (e) {
      if (isRefusal(e)) await db.query("UPDATE wind_spins SET state = 'refused', settled = true, token = NULL WHERE id = $1", [id]);
      else await undo(id);
      throw said(e);
    }
    let drawn = null;
    try {
      drawn = await stubborn(() => drawSpin(id, uid), 4);
    } catch (e) {
      logErr('draw')(e);
    }
    drawn ??= await undo(id);
    if (!drawn) throw new HttpError(409, 'Çark dönemedi, jetonun geri verildi');
    // The outcome stands whatever happens to the payment now: it is written down and tried again (settleDue).
    const paying = settleDrawn(drawn).then(
      () => true,
      (e) => (logErr('payment')(e), false),
    );
    const paid = await Promise.race([paying, sleepMs(3_000).then(() => false)]);
    prune();
    return await answer(uid, drawn, paid);
  } finally {
    playing.delete(id);
  }
}
const FREE_USED = 'Bugünkü ücretsiz turunu kullandın; yarın yenisi gelir.';
/** The day's free turn: all of it in one transaction, so it is either played and paid or still there. */
async function spinFree(s, b) {
  const { uid } = s;
  const before = await seen(uid, b.ref);
  if (before?.state === 'drawn') return answer(uid, before);
  if (before) throw new HttpError(409, 'Bu tur alınmadı');
  // As every bet: the launch still lives, the person may play, the game is open.
  await wallet({ action: 'authenticate', token: b.token }).catch((e) => {
    throw said(e);
  });
  if (!live().windFreeOn) throw refusal(409, 'Ücretsiz tur şu an yok.', { why: 'free_used' });
  const now = arenaNow(FREE_ARENA);
  if (!now) throw new HttpError(409, CLOSED);
  const crew = await isCrew(db, uid);
  const drawn = await tx(async (c) => {
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [uid]);
    const row = (
      await c.query(`INSERT INTO wind_spins (user_id, ref, arena, count, stake, crew, free_day) VALUES ($1, $2, $3, 1, 0, $4, ${TODAY}) ON CONFLICT DO NOTHING RETURNING *`, [uid, b.ref, FREE_ARENA, crew])
    ).rows[0];
    if (!row) throw refusal(409, FREE_USED, { why: 'free_used' });
    const done = await writeDrawn(c, row, now, playTurns(FREE_ARENA, FREE_ODDS, 1, 0, () => crypto.randomInt(0, TOTAL)), {});
    if (Number(done.coins)) await creditCoins(c, uid, [{ channel: 'ugurlu', amount: Number(done.coins) }], WIND_FREE_REASON, `wind:free:${row.id}`);
    return (await c.query('UPDATE wind_spins SET settled = true WHERE id = $1 RETURNING *', [row.id])).rows[0];
  });
  await wallet({ action: 'balance', token: b.token }).then((a) => balances.set(uid, a.balance), logErr('balance'));
  prune();
  return answer(uid, drawn, true);
}
/** Everything the wallet hasn't been told yet (after an error or a restart). Returns how many it told. */
export async function settleDue(old = STUCK) {
  await db.query("UPDATE wind_spins SET state = 'back' WHERE state = 'new' AND created_at <= now() - $1::interval AND id <> ALL($2::bigint[])", [old, [...playing]]);
  const due = (await db.query("SELECT * FROM wind_spins WHERE NOT settled AND state IN ('drawn', 'back') AND id <> ALL($1::bigint[]) ORDER BY id LIMIT 500", [[...playing]])).rows;
  let n = 0;
  for (const row of due) await (row.state === 'drawn' ? settleDrawn(row) : settleBack(row)).then(() => n++, logErr('sweep'));
  return n;
}
/** At start, before anyone plays: a spin a restart cut off goes back, a drawn one is paid. */
export async function recoverWind() {
  const n = await settleDue('0 seconds');
  if (n) console.log(`wind: ${n} spins settled at start`);
}
let sweep = null;
let sweeping = false;
export function startWind() {
  sweep = setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    settleDue().catch(logErr('sweep')).finally(() => (sweeping = false));
  }, SWEEP_MS);
  sweep.unref?.();
}
export const stopWind = () => clearInterval(sweep);

let pruned = 0;
function prune() {
  if (Date.now() - pruned < 3_600_000) return;
  pruned = Date.now();
  db.query('DELETE FROM wind_spins WHERE id IN (SELECT id FROM wind_spins WHERE settled AND created_at < now() - make_interval(days => $1) LIMIT 5000)', [KEEP_DAYS]).catch(logErr('prune'));
}

// --- Giving -------------------------------------------------------------------------------------------------------
const personOut = (u) => ({ no: publicNoOf(u), name: u.name ?? '', face: faceName(u.avatar_url) });

/** The people in `uid`'s room now, but them, whoever is in a block with them and the other side of the test accounts' wall. */
async function peopleWith(uid) {
  const room = await roomNameOf(uid);
  if (!room) return [];
  let ids;
  if (presenceTracked()) ids = (await db.query('SELECT identity FROM room_presence WHERE room = $1 ORDER BY joined_at LIMIT 300', [room])).rows.map((r) => r.identity);
  else ids = [...((await voiceWhere()) ?? new Map())].filter(([, r]) => r === room).map(([who]) => who);
  const r = await db.query(
    `SELECT u.id, u.name, u.avatar_url, u.public_no FROM users u
      WHERE u.id::text = ANY($1::text[]) AND u.id <> $2 AND u.deleted_at IS NULL AND ${crewSql('u.id')} = $3
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = u.id AND b.blocked = $2) OR (b.blocker = $2 AND b.blocked = u.id))
      ORDER BY array_position($1::text[], u.id::text) LIMIT $4`,
    [ids, uid, await isCrew(db, uid), SHOW],
  );
  return r.rows.map(personOut);
}
/** The account an app ID names, as GET /api/lookup finds it: nobody when they blocked `uid`. */
async function personOf(uid, no) {
  const u = await whoIs(no);
  if (!u || (u.id !== uid && (await db.query('SELECT 1 FROM blocks WHERE blocker = $1 AND blocked = $2', [u.id, uid])).rowCount)) throw new HttpError(404, 'Bu ID ile kimse bulunamadı');
  if (u.id === uid) throw new HttpError(400, 'Bu senin kendi ID’n');
  return u;
}

// --- Routes ------------------------------------------------------------------------------------------------------
async function session(req, { fresh = false, per = 120 } = {}) {
  const b = await readJson(req);
  const s = await sessionOf(b.token, fresh);
  limit(`wind:${s.uid}`, per, TOO_FAST);
  return { b, s };
}
export const windRoutes = {
  async 'POST /api/wind/open'(req) {
    const { s } = await session(req, { fresh: true });
    const arenas = Object.fromEntries(
      Object.entries(ARENAS).map(([id, a]) => {
        const now = arenaNow(id);
        // Cheapest first, as the page lines them up; what each is worth isn't said.
        const prizes = now ? Object.entries(now.prizes).sort(([, x], [, y]) => x.value - y.value) : [];
        // What is written on the wheel: a slice's coins, 0 where the JACKPOT or a prize stands.
        const slices = Array.from({ length: SLICES }, (_, s) => coinsOf(id, s));
        return [id, { price: a.price, open: !!now, slices, prizes: prizes.map(([slice, p]) => ({ slice: Number(slice), key: p.key, kind: p.kind, name: p.name, days: p.days ?? null })) }];
      }),
    );
    return { counts: COUNTS, jackpot: JACKPOT, arenas, funds: await fundsOf(s.uid), balance: balances.get(s.uid) ?? null, free: await freeNow(s.uid) };
  },

  async 'POST /api/wind/spin'(req) {
    const { b, s } = await session(req);
    if (typeof b.ref !== 'string' || !REF.test(b.ref)) throw new HttpError(400, 'Geçersiz istek kimliği');
    if (typeof b.arena !== 'string' || !Object.hasOwn(ARENAS, b.arena) || !COUNTS.includes(b.count)) throw new HttpError(400, 'Geçersiz tur');
    const free = b.free === true;
    if (free && (b.arena !== FREE_ARENA || b.count !== 1 || b.stake !== 0)) throw new HttpError(400, 'Geçersiz tur');
    const key = `${s.uid}:${b.ref}`;
    if (!jobs.has(key)) {
      jobs.set(
        key,
        (free ? spinFree(s, b) : spin(s, b)).finally(() => jobs.delete(key)),
      );
    }
    return jobs.get(key);
  },

  async 'POST /api/wind/result'(req) {
    const { b, s } = await session(req);
    if (typeof b.ref !== 'string' || !REF.test(b.ref)) throw new HttpError(400, 'Geçersiz istek kimliği');
    const job = jobs.get(`${s.uid}:${b.ref}`);
    if (job) return job;
    const row = await seen(s.uid, b.ref);
    return answer(s.uid, row?.state === 'drawn' ? row : null);
  },

  async 'POST /api/wind/state'(req) {
    const { b, s } = await session(req);
    try {
      const a = await wallet({ action: 'balance', token: b.token });
      balances.set(s.uid, a.balance);
    } catch (e) {
      throw said(e);
    }
    return { funds: await fundsOf(s.uid), balance: balances.get(s.uid), free: await freeNow(s.uid) };
  },

  /** What the wheel's prizes amount to in my Çantam now, wherever each came from. */
  async 'POST /api/wind/bag'(req) {
    const { s } = await session(req);
    const st = await statusOf(db, s.uid);
    const have = new Map((await db.query('SELECT gift_id, count FROM backpack_items WHERE user_id = $1 AND count > 0 AND gift_id = ANY($2::text[])', [s.uid, [...WIND_GIFTS]])).rows.map((r) => [r.gift_id, r.count]));
    const items = [];
    for (const p of Object.values(ARENAS).flatMap((a) => Object.values(a.prizes))) {
      const now = prizeNow(p);
      if (!now) continue;
      if (p.kind === 'gift') {
        if (have.has(p.id)) items.push({ key: p.key, kind: p.kind, name: now.name, days: null, count: have.get(p.id) });
        continue;
      }
      const mine = st.items.get(p.id);
      // days null: theirs for good.
      if (mine) items.push({ key: p.key, kind: p.kind, name: now.name, days: mine.until === null ? null : Math.max(1, Math.ceil((mine.until - st.now) / 86_400_000)), count: null });
    }
    return { items: items.sort((x, y) => Number(y.kind === 'gift') - Number(x.kind === 'gift')) };
  },

  async 'POST /api/wind/people'(req) {
    const { s } = await session(req);
    return { people: await peopleWith(s.uid) };
  },

  async 'POST /api/wind/find'(req) {
    const { b, s } = await session(req);
    limit(`lookup:${s.uid}`, 30, 'Çok fazla arama, biraz bekle');
    return { person: personOut(await personOf(s.uid, b.no)) };
  },

  async 'POST /api/wind/give'(req) {
    const { b, s } = await session(req);
    limit(`shopgift:${s.uid}`, 10, 'Çok hızlı hediye gönderiyorsun, biraz bekle');
    if (!Number.isSafeInteger(b.prize) || b.prize <= 0) throw new HttpError(400, 'Geçersiz ödül');
    const to = await personOf(s.uid, b.to);
    const ref = `wind:${b.prize}`;
    let item = null;
    const done = await tx(async (c) => {
      // Both accounts in id order first, as every gift.
      await c.query('SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[s.uid, to.id]]);
      const p = (await c.query('SELECT p.*, p.created_at > now() - make_interval(mins => $3) AS open, e.user_id AS given_to FROM wind_prizes p LEFT JOIN entitlements e ON e.id = p.given WHERE p.id = $1 AND p.user_id = $2 FOR UPDATE OF p', [b.prize, s.uid, GIVE_MIN])).rows[0];
      if (!p) throw new HttpError(404, 'Ödül bulunamadı');
      if (p.given) {
        if (p.given_to === to.id) return null;
        throw new HttpError(409, 'Bu ödülü az önce gönderdin');
      }
      if (!p.open) throw new HttpError(409, 'Bu ödül çantanda; artık buradan gönderilemez');
      item = rewardItem(p.sku);
      if (!item) throw new HttpError(409, 'Bu ürün artık yok');
      const r = await passItOn(c, { from: s.uid, to: to.id, id: p.entitlement, item, days: p.days, ref });
      await c.query('UPDATE wind_prizes SET given = $2 WHERE id = $1', [p.id, r.id]);
      item = { ...item, days: p.days };
      return r;
    });
    if (done) {
      const me = (await db.query('SELECT id, name FROM users WHERE id = $1', [s.uid])).rows[0];
      tellGift(me, done, item, ref);
    }
    return { name: to.name ?? '' };
  },

  /**
   * The panel's Rüzgâr Gülü: each wheel of a period (today, yesterday, 7d, 30d, month) as real people (the default), the
   * tests or all played it with coins: turns, players, coins taken, coins paid (the JACKPOT among them), what went out as Çarşı items
   * and as gifts, and what all of it makes of what was taken; the JACKPOT now, the prizes and whether the wheel turns.
   * `free`: the day's free turns apart (turns, players, and what they gave), which no wheel's share counts.
   */
  async 'GET /api/admin/wind/summary'(req, url) {
    const a = await auth(req);
    if (a.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const period = url.searchParams.get('period') ?? 'today';
    if (!Object.hasOwn(SUMMARY_PERIODS, period)) throw new HttpError(400, 'Dönem today, yesterday, 7d, 30d ya da month olmalı');
    const who = url.searchParams.get('who') ?? 'real';
    const WHO = { real: `NOT (coalesce(u.public_no::text, '') = ANY($1::text[])) AND ${notCrew('u.id')}`, test: `(u.public_no::text = ANY($1::text[]) OR ${crewSql('u.id')})`, all: 'cardinality($1::text[]) >= 0' };
    if (!Object.hasOwn(WHO, who)) throw new HttpError(400, 'Kimler real, test ya da all olmalı');
    const [from, to] = SUMMARY_PERIODS[period];
    const [rows, funds, gave] = await Promise.all([
      db.query(
        `SELECT w.arena, sum(w.count) AS turns, count(DISTINCT w.user_id) AS players, sum(w.stake) AS stakes, sum(w.coins) AS coins, sum(w.jackpot) AS jackpot,
                count(*) FILTER (WHERE w.jackpot > 0) AS jackpots, sum(w.goods) AS goods, sum(w.gifts) AS gifts
           FROM wind_spins w JOIN users u ON u.id = w.user_id
          WHERE w.state = 'drawn' AND w.free_day IS NULL AND w.created_at >= ${from} AND w.created_at < ${to} AND ${WHO[who]} GROUP BY w.arena`,
        [testIdsOf(live().testIds) ?? []],
      ),
      db.query('SELECT arena, milli FROM wind_funds WHERE crew = false'),
      db.query(
        `SELECT count(*) AS turns, count(DISTINCT w.user_id) AS players, sum(w.coins) AS coins, sum(w.goods) AS goods, sum(w.gifts) AS gifts
           FROM wind_spins w JOIN users u ON u.id = w.user_id
          WHERE w.state = 'drawn' AND w.free_day IS NOT NULL AND w.created_at >= ${from} AND w.created_at < ${to} AND ${WHO[who]}`,
        [testIdsOf(live().testIds) ?? []],
      ),
    ]);
    const by = new Map(rows.rows.map((r) => [r.arena, r]));
    const fund = new Map(funds.rows.map((r) => [r.arena, Number(r.milli)]));
    const n = (x) => Number(x ?? 0);
    const line = (r) => {
      const gifts = Math.round(n(r?.gifts) * GIFT_COST);
      const out = n(r?.coins) + n(r?.goods) + gifts;
      const stakes = n(r?.stakes);
      return { turns: n(r?.turns), players: n(r?.players), stakes, coins: n(r?.coins), jackpot: n(r?.jackpot), jackpots: n(r?.jackpots), goods: n(r?.goods), gifts, out, kept: stakes - out, backPct: stakes ? Math.round((out * 1_000) / stakes) / 10 : null };
    };
    return {
      period,
      who,
      on: gamesOn(),
      housePct: live().windHousePct,
      free: { on: !!live().windFreeOn, turns: n(gave.rows[0].turns), players: n(gave.rows[0].players), coins: n(gave.rows[0].coins), goods: n(gave.rows[0].goods), gifts: Math.round(n(gave.rows[0].gifts) * GIFT_COST) },
      arenas: Object.keys(ARENAS).map((id) => {
        const now = arenaNow(id);
        return {
          id,
          price: ARENAS[id].price,
          open: !!now,
          fund: Math.floor((fund.get(id) ?? seedMilli(id)) / 1_000),
          // What a turn gives back on average with today's prices: 100 less the house's share, or null while it is shut.
          plannedPct: now ? Math.round(backOf(id, now.odds, now.values) * 100) / 100 : null,
          prizes: Object.values(ARENAS[id].prizes).map((p) => {
            const x = prizeNow(p);
            return { id: p.id, kind: p.kind, name: x?.name ?? null, days: p.days ?? null, value: x?.value ?? null };
          }),
          ...line(by.get(id)),
        };
      }),
    };
  },
};
