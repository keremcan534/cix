// Migration 183 (oyun temizliği, 30 Nov 2026) on a database as the retired games left it: migrations up to 182, then
// rows written the way the deleted modules wrote them (an open room hand-out holding coins, a live round with stakes
// on board, game coins, a game's coin stake, a gift leg of a retired package, an API game's bet with a game-coin leg,
// stored settings of the removed keys), then 183. After it the money checks (money-check.mjs) all pass, the held coins
// are back where they came from, nobody holds game coins, no reason names a retired game, Cömertlik is what it was,
// the tables are gone and the stored settings still load. Migration 241 then brings back only Şanslı hediye's tables,
// empty.
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

import { checkMoney, describeMoney } from '../money-check.mjs';
import { COUNTED_SPEND } from '../wealth-points.mjs';

const PG = { host: process.env.PGHOST ?? '127.0.0.1', port: Number(process.env.PGPORT ?? 5432), user: process.env.POSTGRES_USER ?? 'postgres', password: process.env.POSTGRES_PASSWORD ?? '' };
const DB = `similar_m183_${process.pid}`;
const DIR = path.join(import.meta.dirname, '..', 'migrations');
const MIGRATION = '183_oyun_temizlik.sql';
/** Cömertlik's rule as it was before 183 (wheel.mjs COUNTED_SPEND). */
const OLD_COUNTED = `l.currency = 'coin' AND l.amount < 0 AND l.reason !~ '· tur' AND l.reason !~* '(zar düellosu|zarf|çantası|transfer|jeton gönder)'
        AND l.reason !~ '^(Jeton Noktası satışı|İade:)'`;
const RETIRED = /[şŞ]anslı|[uU]ğurlu|[rR]üzgâr|[yY]örünge|[oO]yun [sS]alonu|jackpot|JACKPOT|[çÇ]antası|· tur/;

let db;
const q = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await q(sql, args))[0];

/** A user with `coins` from one test lot, booked as wallet.mjs books it. */
async function person(name, coins = 0) {
  const { id } = await one('INSERT INTO users (name) VALUES ($1) RETURNING id', [name]);
  if (coins) {
    const lot = await one("INSERT INTO coin_lots (user_id, channel, amount, remaining, lock_hours, ref) VALUES ($1, 'test', $2, $2, 0, 'seed') RETURNING id", [id, coins]);
    await q('UPDATE users SET coins = $2 WHERE id = $1', [id, coins]);
    await q("INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail) VALUES ($1, 'coin', $2, $2, 'Test hazırlığı', 'seed', 'test', $3)", [
      id,
      coins,
      JSON.stringify({ lots: [{ lot: Number(lot.id), channel: 'test', amount: coins, lockHours: 0 }] }),
    ]);
  }
  return id;
}
/** Coins spent from the user's oldest lots with `reason` and `ref` (wallet.mjs spendCoins); returns the parts. */
async function spend(id, amount, reason, ref, detail = {}, counterparty = null) {
  const parts = [];
  let left = amount;
  for (const l of await q('SELECT id, channel, remaining, lock_hours FROM coin_lots WHERE user_id = $1 AND remaining > 0 ORDER BY id', [id])) {
    if (!left) break;
    const take = Math.min(left, Number(l.remaining));
    await q('UPDATE coin_lots SET remaining = remaining - $2 WHERE id = $1', [l.id, take]);
    parts.push({ lot: Number(l.id), channel: l.channel, amount: take, lockHours: l.lock_hours });
    left -= take;
  }
  const { coins } = await one('UPDATE users SET coins = coins - $2 WHERE id = $1 RETURNING coins', [id, amount]);
  await q("INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, counterparty, detail) VALUES ($1, 'coin', $2, $3, $4, $5, 'test', $6, $7)", [
    id,
    -amount,
    coins,
    reason,
    ref,
    counterparty,
    JSON.stringify({ ...detail, lots: parts }),
  ]);
  return parts;
}
/** A game-coin row (core.mjs move). */
async function game(id, amount, reason, ref) {
  const { game_coins: b } = await one('UPDATE users SET game_coins = game_coins + $2 WHERE id = $1 RETURNING game_coins', [id, amount]);
  await q("INSERT INTO ledger (user_id, currency, amount, balance, reason, ref) VALUES ($1, 'game', $2, $3, $4, $5)", [id, amount, b, reason, ref]);
}
const wealth = async (id, rule) => Number((await one(`SELECT coalesce(sum(-l.amount), 0) AS n FROM ledger l WHERE l.user_id = $1 AND ${rule}`, [id])).n);

const ids = {};
before(async () => {
  const root = new pg.Client({ ...PG, database: 'postgres' });
  await root.connect();
  await root.query(`CREATE DATABASE ${DB}`);
  await root.end();
  db = new pg.Pool({ ...PG, database: DB });
  for (const name of fs.readdirSync(DIR).filter((f) => f.endsWith('.sql') && f < MIGRATION).sort()) await db.query(fs.readFileSync(path.join(DIR, name), 'utf8'));

  // An open coin hand-out (lucky-bags.mjs): 1.000 of the sender's 5.000 held in the bag.
  ids.sender = await person('Çantacı', 5_000);
  const parts = await spend(ids.sender, 1_000, 'Jeton çantası: 1.000 jeton', 'bag-ref', { luckyBag: 'coins' });
  await q("INSERT INTO lucky_bags (room, sender, kind, unit_price, units, packets, shares, parts, opens_at, closes_at, ref) VALUES ('oda-x', $1, 'coins', 1, 1000, 5, '{200,200,200,200,200}', $2, now(), now() + interval '1 minute', 'bag-ref')", [
    ids.sender,
    JSON.stringify(parts),
  ]);
  // A live round in the air (rocket-live.mjs): a stake of 500 (100 game coins, 400 coins) still on board, another
  // that already left (paid then); a stake of a finished round stays as it is.
  ids.pilot = await person('Pilot', 2_000);
  await game(ids.pilot, 300, 'Yörünge kazancı', 'casino:old-k');
  await game(ids.pilot, -100, 'Yörünge · tur (500)', 'casino:r1');
  await spend(ids.pilot, 400, 'Uygulama içi: Yörünge · tur (500)', 'casino:r1', { game: 'rocket' });
  await spend(ids.pilot, 250, 'Uygulama içi: Yörünge · tur (250)', 'casino:r2', { game: 'rocket' });
  const fly = await one("INSERT INTO rocket_rounds (crash, house_pct, state, bet_until) VALUES (300, 60, 'fly', now()) RETURNING id");
  await q("INSERT INTO casino_rounds (user_id, ref, game, bet, from_game, detail, outcome, live_round) VALUES ($1, 'r1', 'rocket', 500, 100, 'x', '{}', $2)", [ids.pilot, fly.id]);
  await q("INSERT INTO casino_rounds (user_id, ref, game, bet, from_game, detail, outcome, live_round, cashed) VALUES ($1, 'r2', 'rocket', 250, 0, 'x', '{}', $2, 150)", [ids.pilot, fly.id]);
  // A slot stake in coins (not Cömertlik), a gift leg of a retired package (Cömertlik), a plain shop buy.
  ids.player = await person('Oyuncu', 3_000);
  await spend(ids.player, 700, 'Uygulama içi: Balon Avı · tur (700)', 'casino:s1', { game: 'fish' });
  ids.friend = await person('Alan');
  await spend(ids.player, 300, 'Hediye gönderildi: Gül (Şanslı)', 'lucky:l1-0', { gift: 1 }, ids.friend);
  await spend(ids.player, 200, 'Mağaza: Neon Çerçeve', 'shop-1');
  await spend(ids.player, 100, 'Uygulama içi: Şanslı hediye Gül (Şanslı)', 'lucky:l1-p');
  // An API game's bet of 50 (30 game coins, 20 coins), as game-providers.mjs books it.
  await game(ids.player, 30, 'Rüzgâr Gülü kazancı (Kıyı ×1)', 'wheel:w1-k');
  await q("INSERT INTO game_providers (id, name, launch_url, secret, player_salt) VALUES ('acme', 'Acme', 'https://games.example.com/{token}', $1, $1)", ['s'.repeat(40)]);
  await q("INSERT INTO provider_games (id, provider, code, name) VALUES ('bulmaca', 'acme', 'b1', 'Bulmaca')");
  await game(ids.player, -30, 'Bulmaca · tur (50)', 'gp:acme:t1');
  await spend(ids.player, 20, 'Uygulama içi: Bulmaca · tur (50)', 'gp:acme:t1', { game: 'api:bulmaca' });
  await q("INSERT INTO game_wallet_tx (provider, tx_id, kind, user_id, game, round_id, amount, game_leg, coin_leg) VALUES ('acme', 't1', 'debit', $1, 'bulmaca', 'r1', 50, 30, 20)", [ids.player]);
  ids.room = (await one("INSERT INTO rooms (owner, title, theme) VALUES ($1, 'Oyun odası', 'game') RETURNING id", [ids.player])).id;
  // Stored settings: a retired key, a features_off save with the retired switch, a Cömertlik save with its perk.
  await q("INSERT INTO live_settings (batch, key, value, reason, set_by) VALUES (gen_random_uuid(), 'casino_open', '[\"everyone\"]', 'açık', $1), (gen_random_uuid(), 'features_off', '[\"gifts\", \"games\"]', 'kapat', $1), (gen_random_uuid(), 'features_off', '[\"games\"]', 'kapat', $1)", [ids.player]);
  await q(
    `INSERT INTO level_settings (system, doc) VALUES ('wealth', jsonb_build_object('levels', '[]'::jsonb, 'perks', '[{"key": "badge", "from": 3, "on": true}, {"key": "casino", "from": 2, "on": true}]'::jsonb))`,
  );

  ids.before = { player: await wealth(ids.player, OLD_COUNTED), pilot: await wealth(ids.pilot, OLD_COUNTED), sender: await wealth(ids.sender, OLD_COUNTED) };
  assert.deepEqual(await checkMoney(db, { only: ['balance', 'chain', 'lots', 'moved', 'games'] }), [], 'tohum tutarlı');
  await db.query(fs.readFileSync(path.join(DIR, MIGRATION), 'utf8'));
});

after(async () => {
  await db?.end();
  const root = new pg.Client({ ...PG, database: 'postgres' });
  await root.connect();
  await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await root.end();
});

describe('Göç 183: emekli oyunlar veritabanından çıkar', () => {
  test('para denetimi temiz: bakiye = defter = partiler, API oyununun satırları defterle tutar', async () => {
    const problems = await checkMoney(db);
    assert.deepEqual(problems, [], describeMoney(problems));
  });

  test('bekleyen jeton geri döner: açık çantadaki 1.000 atana, havadaki yakıtın jeton kısmı (400) sahibine', async () => {
    assert.equal(Number((await one('SELECT coins FROM users WHERE id = $1', [ids.sender])).coins), 5_000);
    const back = await one("SELECT amount, reason, detail FROM ledger WHERE user_id = $1 AND ref LIKE 'eski:1:%'", [ids.sender]);
    assert.deepEqual([Number(back.amount), back.reason], [1_000, 'Eski işlem: iade']);
    const lot = await one('SELECT channel, amount, remaining, source_lot FROM coin_lots WHERE id = $1', [back.detail.lots[0].lot]);
    assert.deepEqual([lot.channel, Number(lot.amount), Number(lot.remaining)], ['test', 1_000, 1_000]);
    assert.ok(lot.source_lot, 'iade, çıktığı partiye bağlı (mağaza iadesi izini bulur)');
    // 2.000 − 400 − 250 + 400: the stake that left the round already stays spent.
    assert.equal(Number((await one('SELECT coins FROM users WHERE id = $1', [ids.pilot])).coins), 1_750);
  });

  test('oyun jetonu sıfır, oyun satırı yok; API oyununun bahsi yalnız jeton kısmıyla kalır', async () => {
    assert.equal(Number((await one('SELECT count(*) AS n FROM users WHERE game_coins <> 0')).n), 0);
    assert.equal(Number((await one("SELECT count(*) AS n FROM ledger WHERE currency = 'game'")).n), 0);
    const t = await one("SELECT amount, game_leg, coin_leg FROM game_wallet_tx WHERE tx_id = 't1'");
    assert.deepEqual([t.amount, t.game_leg, t.coin_leg].map(Number), [20, 0, 20]);
  });

  test('hiçbir satırın açıklaması emekli bir oyunu anmaz; API oyununun satırı ve hediye kalır; tutarlar aynı', async () => {
    const rows = await q("SELECT reason, ref, amount, detail FROM ledger WHERE currency = 'coin' ORDER BY id");
    const named = rows.filter((r) => RETIRED.test(r.reason) && !r.ref.startsWith('gp:'));
    assert.deepEqual(named, []);
    const byRef = Object.fromEntries(rows.map((r) => [r.ref, r]));
    assert.equal(byRef['casino:s1'].reason, 'Eski işlem');
    assert.equal(byRef['lucky:l1-0'].reason, 'Hediye gönderildi: Gül');
    assert.equal(byRef['lucky:l1-p'].reason, 'Eski işlem');
    assert.equal(byRef['bag-ref'].reason, 'Eski işlem');
    assert.equal(byRef['shop-1'].reason, 'Mağaza: Neon Çerçeve');
    assert.equal(byRef['gp:acme:t1'].reason, 'Uygulama içi: Bulmaca · tur (50)');
    assert.equal(byRef['gp:acme:t1'].detail.game, 'api:bulmaca');
    assert.equal(byRef['casino:s1'].detail.game, undefined, 'emekli oyunun kimliği detaydan çıkar');
    assert.equal(byRef['bag-ref'].detail.luckyBag, undefined);
    assert.equal(Number(byRef['casino:s1'].amount), -700);
  });

  test('Cömertlik puanı aynı kalır: oyun bahsi ve çanta sayılmaz, emekli paketin hediyesi sayılır', async () => {
    // An API game's stake counts from 12 Dec 2026 (owners; no provider was ever on before): the rule of 183's day.
    const rule = `${COUNTED_SPEND} AND l.ref NOT LIKE 'gp:%'`;
    assert.deepEqual({ player: await wealth(ids.player, rule), pilot: await wealth(ids.pilot, rule), sender: await wealth(ids.sender, rule) }, ids.before);
    assert.equal(ids.before.player, 300 + 200 + 100);
  });

  test('tablolar ve kayıtlı ayarlar gider; Kapalı özellikler ve Cömertlik ayarı okunur kalır; oyun teması sade olur', async () => {
    const left = await q(
      "SELECT relname FROM pg_class WHERE relname IN ('wheel_spins', 'wheel_funds', 'lucky_bags', 'lucky_bag_grabs', 'lucky_bag_entries', 'lucky_sends', 'lucky_config', 'lucky_art', 'lucky_art_rev', 'casino_rounds', 'casino_bank', 'casino_jackpots', 'room_tables', 'rocket_rounds')",
    );
    assert.deepEqual(left, []);
    assert.deepEqual(await q("SELECT key FROM live_settings WHERE key = 'casino_open'"), []);
    assert.deepEqual((await q("SELECT value FROM live_settings WHERE key = 'features_off' ORDER BY id")).map((r) => r.value), [['gifts'], null]);
    const doc = (await one("SELECT doc FROM level_settings WHERE system = 'wealth'")).doc;
    assert.deepEqual(doc.perks.map((p) => p.key), ['badge']);
    assert.equal((await one('SELECT theme FROM rooms WHERE id = $1', [ids.room])).theme, 'chat');
    // The append-only guards are back on.
    await assert.rejects(db.query("UPDATE ledger SET reason = 'x' WHERE id = (SELECT min(id) FROM ledger)"), /değiştirilemez/);
    await assert.rejects(db.query('DELETE FROM live_settings'), /değiştirilemez/);
    // The other tables stay: the API games', the coin lots' channels.
    assert.equal((await q("SELECT relname FROM pg_class WHERE relname IN ('game_wallet_tx', 'game_providers', 'provider_games', 'game_sessions')")).length, 4);
  });

  // Şanslı hediye is back (owners, 11 Dec 2026: only the gifts, none of the old data): migration 241 makes its three
  // tables again, empty; the games and the room hand-outs stay gone, and so does every old row and setting.
  test('göç 241: yalnız Şanslı hediye tabloları boş olarak geri gelir; oyunlar ve çanta gelmez', async () => {
    await db.query(fs.readFileSync(path.join(DIR, '241_sansli_hediye.sql'), 'utf8'));
    const names = async (list) => (await q(`SELECT relname FROM pg_class WHERE relname = ANY($1) ORDER BY relname`, [list])).map((r) => r.relname);
    assert.deepEqual(await names(['lucky_sends', 'lucky_config', 'lucky_art', 'lucky_art_rev']), ['lucky_art', 'lucky_art_rev', 'lucky_config', 'lucky_sends']);
    assert.deepEqual(await names(['wheel_spins', 'wheel_funds', 'lucky_bags', 'lucky_bag_grabs', 'lucky_bag_entries', 'casino_rounds', 'casino_bank', 'casino_jackpots', 'room_tables', 'rocket_rounds']), []);
    for (const t of ['lucky_sends', 'lucky_config', 'lucky_art']) assert.equal(Number((await one(`SELECT count(*) AS n FROM ${t}`)).n), 0, t);
    assert.deepEqual(await q("SELECT key FROM live_settings WHERE key LIKE 'lucky%'"), []);
    // The prize channel is still allowed, and the money checks stay clean.
    assert.match((await one("SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'coin_lots_channel_check'")).d, /ugurlu/);
    assert.deepEqual(await checkMoney(db, { only: ['balance', 'chain', 'lots', 'moved'] }), []);
    // Its undo takes them away again.
    await db.query(fs.readFileSync(path.join(DIR, 'down', '241_sansli_hediye.down.sql'), 'utf8'));
    assert.deepEqual(await names(['lucky_sends', 'lucky_config', 'lucky_art', 'lucky_art_rev']), []);
  });
});
