// Our own built-in games retired (the owners, 28 Nov 2026; live-registry.mjs builtinGamesOn): the API's default, without
// BUILTIN_GAMES=1, shuts every game of SWITCH_GAMES (Oyun Salonu with Yörünge and Pachinko, Rüzgâr Gülü, Şanslı
// hediyeler, the free room tables) for everyone, admins included, whatever Canlı ayarlar say. Every read hides them, for
// older APKs too (/api/config gamesOff, /api/casino, /api/wheel, /api/lucky, /api/casino/rocket, /api/me paidGames),
// every write refuses them with nothing moved, and saving the three switches changes nothing (their help says so). What
// was in flight when the games were retired settles: a dealt hand is played out, Yörünge's fuel goes back at the start.
// Oda roketi and Şanslı çanta are not touched.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { GAMES as CASINO_GAMES } from '../casino-rules.mjs';
import { REGISTRY, SWITCH_GAMES, builtinGamesOn, impactOf, snapshotOf } from '../live-registry.mjs';

// The default: no BUILTIN_GAMES. Yörünge's betting window is long, so a fuel taken before the restart is still waiting.
const h = startApi({ BUILTIN_GAMES: undefined, ROCKET_BET_MS: '60000' });
const { call, signUp } = h;
const IDS = SWITCH_GAMES.map((g) => g.id);
const me = async (s) => (await call('GET', '/api/me', null, s))[1].user;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j.error ?? ''}`);
  return j;
};
const refused = async (p, status, re) => {
  const [st, j] = await p;
  assert.equal(st, status, j.error);
  if (re) assert.match(j.error, re);
  return j;
};
const topUp = async (s, amount) => {
  for (const pack of [10000, 5000, 1000]) for (; amount >= pack; amount -= pack) await ok(call('POST', '/api/wallet/test-topup', { amount: pack, ref: rnd(6) }, s), 'yükleme');
};
/** An adult past Cömertlik Lv.2 (1000 coins spent in the shop) with `coins` left. */
async function player(name, coins, role = 'user') {
  const p = await signUp(name);
  await h.sql.query("UPDATE users SET birth_date = '1990-01-01', role = $2 WHERE id = $1", [p.user.id, role]);
  await topUp(p.session, coins + 1000);
  for (const [sku, price] of [['fr-silver', 800], ['en-sparkle', 200]]) await ok(call('POST', '/api/shop/buy', { sku, price, ref: rnd(6) }, p.session), sku);
  return p;
}
const ledgerRows = async (id) => Number((await h.sql.query('SELECT count(*) AS n FROM ledger WHERE user_id = $1', [id])).rows[0].n);
const roomOf = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session), 'oda')).room.id;
const act = (s, room, action, extra = {}) => call('POST', '/api/rooms/table', { room, action, ...extra }, s);
const SETTINGS = '/api/admin/live-settings';
async function save(admin, changes) {
  const [, view] = await call('GET', SETTINGS, null, admin.session);
  return ok(call('POST', SETTINGS, { changes, reason: 'Emekli oyun testi', baseV: view.v, confirm: true }, admin.session), 'canlı ayar');
}

describe('Yerleşik oyunlar emekli: kurallar', () => {
  test('yalnız BUILTIN_GAMES=1 açar; kapalıyken kayıtlı ayar ne olursa olsun bütün oyunlar Kapalı oyunlar’da', () => {
    assert.equal(builtinGamesOn({}), false);
    assert.equal(builtinGamesOn({ BUILTIN_GAMES: '0' }), false);
    assert.equal(builtinGamesOn({ BUILTIN_GAMES: 'true' }), false);
    assert.equal(builtinGamesOn({ BUILTIN_GAMES: '1' }), true);
    assert.deepEqual([...snapshotOf([], {}).casinoOff], IDS);
    assert.deepEqual([...snapshotOf([{ key: 'casino_off', value: ['fish'] }], {}).casinoOff], IDS, 'kayıtlı liste etkisiz');
    assert.deepEqual([...snapshotOf([{ key: 'casino_off', value: ['fish'] }], { BUILTIN_GAMES: '1' }).casinoOff], ['fish']);
    assert.deepEqual([...snapshotOf([], { BUILTIN_GAMES: '1' }).casinoOff], []);
    // Every Oyun Salonu game (Yörünge, Pachinko), Rüzgâr Gülü, Şanslı hediyeler and the room tables.
    for (const id of [...CASINO_GAMES.map((g) => g.id), 'rocket', 'bilye', 'wheel', 'lucky', 'ludo', 'cards', 'xox', 'four']) assert.ok(IDS.includes(id), id);
    // This process runs without BUILTIN_GAMES: the three switches say they do nothing now.
    for (const k of ['casino_off', 'games_staff', 'casino_open']) {
      assert.match(REGISTRY[k].help, /Şu an etkisiz: yerleşik oyunlar sunucuda emekliye ayrıldı/, k);
      assert.match(impactOf(k, [], ['everyone'].filter(() => k === 'casino_open')), /emekliye ayrıldı/, k);
    }
  });
});

describe('Yerleşik oyunlar emekli: sunucuda (varsayılan)', () => {
  let admin;
  let other;
  let purse;
  let room;
  test('okumalar: /api/config bütün oyunları kapalı yazar; Oyun Salonu, Yörünge, Rüzgâr Gülü, Şanslı rafı kapalı; paidGames false', async () => {
    admin = await player('Yönetici', 30_000, 'admin');
    other = await player('Bora', 1_000);
    // Game coins won before the retirement stay with the person.
    await h.credit(admin.user.id, 5_000, { currency: 'game' });
    const c = await ok(call('GET', '/api/config'));
    assert.deepEqual(c.gamesOff, IDS);
    assert.deepEqual(c.gamesStaff, []);
    for (const s of [admin.session, other.session]) {
      const casino = await ok(call('GET', '/api/casino', null, s));
      assert.ok(casino.games.length > 0 && casino.games.every((g) => g.active === false), 'Oyun Salonu');
      assert.equal((await ok(call('GET', '/api/wheel', null, s))).active, false);
      const lucky = await ok(call('GET', '/api/lucky', null, s));
      assert.deepEqual([lucky.active, lucky.gifts], [false, []]);
      const rocket = await ok(call('GET', '/api/casino/rocket', null, s));
      assert.equal(rocket.game.active, false);
      assert.equal(rocket.round, null, 'kimse bakmıyormuş gibi: tur açılmaz');
      assert.equal((await me(s)).paidGames, false, 'eski APK’lar Oyun Salonu’nu ve çarkı gizler');
    }
    const u = await me(admin.session);
    purse = { coins: u.coins, gameCoins: u.gameCoins, rows: await ledgerRows(admin.user.id) };
    assert.equal(purse.gameCoins, 5_000);
  });

  test('yazmalar: jetonu olan yönetici de oynayamaz (tur, çark, yakıt, Şanslı, masa); hiçbir şey kımıldamaz', async () => {
    const s = admin.session;
    await refused(call('POST', '/api/casino/play', { game: 'jackpot', bet: 250, ref: rnd(8) }, s), 409, /Hazine Kulesi şu an kapalı/);
    await refused(call('POST', '/api/casino/play', { game: 'bilye', bet: 250, pick: 'orta', ref: rnd(8) }, s), 409, /Pachinko şu an kapalı/);
    await refused(call('POST', '/api/wheel/spin', { tier: 'kiyi', count: 1, ref: rnd(8) }, s), 409, /Rüzgâr Gülü şu an kapalı/);
    await refused(call('POST', '/api/casino/rocket/bet', { round: 1, bet: 250, ref: rnd(8) }, s), 409, /Yörünge şu an kapalı/);
    const l = await refused(call('POST', '/api/lucky/send', { giftId: 'lk1', to: [other.user.id], count: 1, ref: rnd(8) }, s), 409, /Şanslı hediyeler şu an kapalı/);
    assert.equal(l.code, 'lucky_closed');
    room = await roomOf(admin);
    await refused(act(s, room, 'open', { game: 'xox' }), 409, /XOX şu an kapalı/);
    await refused(act(s, room, 'open', { game: 'ludo' }), 409, /Ludo şu an kapalı/);
    const u = await me(s);
    assert.deepEqual({ coins: u.coins, gameCoins: u.gameCoins, rows: await ledgerRows(admin.user.id) }, purse, 'jeton, oyun jetonu ve defter aynı');
    assert.equal(Number((await h.sql.query('SELECT count(*) AS n FROM casino_rounds')).rows[0].n), 0);
    assert.equal(Number((await h.sql.query('SELECT count(*) AS n FROM room_tables')).rows[0].n), 0);
  });

  test('Canlı ayarlar kaydedilir ama hiçbir oyunu açmaz: Kapalı oyunlar boş, herkese açık, yöneticilere açık', async () => {
    const view = await ok(call('GET', SETTINGS, null, admin.session));
    const setting = (k) => view.settings.find((x) => x.key === k);
    assert.deepEqual(setting('casino_off').effective, IDS, 'yürürlükteki değer: hepsi kapalı');
    for (const k of ['casino_off', 'games_staff', 'casino_open']) assert.match(setting(k).help, /Şu an etkisiz/, k);
    const [, dry] = await call('POST', SETTINGS, { changes: { casino_off: ['fish'] }, reason: 'Emekli oyun testi', baseV: view.v, dryRun: true }, admin.session);
    assert.match(dry.preview[0].impact, /emekliye ayrıldı/);
    await save(admin, { casino_off: ['fish'] });
    await save(admin, { casino_off: [], casino_open: ['everyone'], games_staff: ['wheel'] });
    const c = await ok(call('GET', '/api/config'));
    assert.deepEqual(c.gamesOff, IDS, 'hâlâ hepsi kapalı');
    assert.deepEqual((await ok(call('GET', '/api/casino', null, admin.session))).games.filter((g) => g.active), []);
    await refused(call('POST', '/api/casino/play', { game: 'fish', bet: 250, pick: 'clown', ref: rnd(8) }, admin.session), 409, /Balon Avı şu an kapalı/);
    await refused(call('POST', '/api/wheel/spin', { tier: 'kiyi', count: 1, ref: rnd(8) }, admin.session), 409, /Rüzgâr Gülü şu an kapalı/);
    assert.equal((await me(admin.session)).paidGames, false);
    const u = await me(admin.session);
    assert.deepEqual([u.coins, u.gameCoins], [purse.coins, purse.gameCoins], 'oyun jetonu yerinde');
    await save(admin, { casino_open: null, games_staff: null });
  });

  test('Oda roketi ve Şanslı çanta dokunulmadı: çanta atılır', async () => {
    await ok(call('POST', '/api/lucky-bags', { room, kind: 'coins', amount: 1000, packets: 5, followersOnly: false, delay: 0, ref: rnd(6) }, admin.session), 'çanta');
    await ok(call('GET', '/api/admin/rocket', null, admin.session), 'oda roketi ayarı');
  });
});

describe('Yerleşik oyunlar emekli: emekliye ayrılırken süren işler', () => {
  test('dağıtılmış el oynanır ve kapanır, yeni el ve yeni oyuncu yok; Yörünge’de bekleyen yakıt yeniden başlarken iade', async () => {
    // Before the retirement: the games on, a XOX hand dealt and a Yörünge fuel on board.
    h.env.BUILTIN_GAMES = '1';
    await h.restart();
    const owner = await player('Masa sahibi', 5_000);
    const x = await signUp('Xavi');
    const y = await signUp('Yeşim');
    const room = await roomOf(owner);
    await ok(act(owner.session, room, 'open', { game: 'xox' }), 'masa');
    assert.equal((await ok(act(x.session, room, 'join'))).table.status, 'playing');
    const view = await ok(call('GET', '/api/casino/rocket', null, owner.session), 'Yörünge');
    assert.equal(view.round.phase, 'bet');
    const before = await me(owner.session);
    await ok(call('POST', '/api/casino/rocket/bet', { round: view.round.id, bet: 250, ref: rnd(8) }, owner.session), 'yakıt');
    assert.equal((await me(owner.session)).coins + (await me(owner.session)).gameCoins, before.coins + before.gameCoins - 250);

    // The deploy that retires them (BUILTIN_GAMES unset): the fuel waiting for its launch goes back at the start.
    delete h.env.BUILTIN_GAMES;
    await h.restart();
    const after = await me(owner.session);
    assert.deepEqual([after.coins, after.gameCoins], [before.coins, before.gameCoins], 'yakıt geldiği yere döndü');
    assert.equal(Number((await h.sql.query("SELECT count(*) AS n FROM rocket_rounds WHERE state = 'void'")).rows[0].n), 1);
    assert.equal((await ok(call('GET', '/api/casino/rocket', null, owner.session))).round, null, 'yeni tur açılmaz');
    // The dealt hand: the player whose turn it is moves; nobody new sits; the opener closes it; no new table.
    await refused(act(y.session, room, 'join'), 409, /XOX şu an kapalı/);
    await ok(act(owner.session, room, 'move', { move: { cell: 4 } }), 'hamle');
    await ok(act(owner.session, room, 'close'), 'kapat');
    await refused(act(owner.session, room, 'open', { game: 'xox' }), 409, /XOX şu an kapalı/);
  });
});
