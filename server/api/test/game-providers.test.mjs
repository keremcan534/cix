// API oyunları (game-providers.mjs, game-provider-rules.mjs, docs/API_OYUNLARI.md) against a real Postgres: staff add a
// provider (its secret answered once, never in an audit row) and its games; nothing reaches the app until the games
// are switched on (games_on); the app lists what is open (Cömertlik games_min_wealth, an approved agency's owner
// without it) and launches it with a token; the provider's server authenticates, reads the balance, takes bets (game
// coins first, then coins; counted for Cömertlik), pays wins in normal coins (channel 'oyun', capped per round), gives
// bets back (exactly where they came from; a rollback before its bet leaves a tombstone), every call signed and
// idempotent on its txId, also when two copies or a bet and its rollback arrive at once. Closed games and expired
// tokens take no bet but settle what is in flight. A TingU provider calls the same wallet its own way (a form, MD5
// signature, a number for the player). The harness's money checks (`games` among them) run after.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { rnd, startApi } from './harness.mjs';
import { openLine } from './win-line.mjs';
import { checkMoney } from '../money-check.mjs';
import { PANEL_ROUTES } from '../panel.mjs';
import { DEFAULTS, REGISTRY, isBig, validate } from '../live-registry.mjs';
import { launchUrlError, launchUrlOf, ledgerRef, playerOf, signatureError, signatureOf, centsBalance, tinguBodyOf, tinguCentsOf, tinguSignError, tinguSignOf, walletBodyOf } from '../game-provider-rules.mjs';

const PANEL_KEY = 'p'.repeat(64);
const h = startApi({ PANEL_API_KEY: PANEL_KEY });
const { call, signUp } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j.error ?? ''}`);
  return j;
};
const refused = async (p, status, re) => {
  const [st, j] = await p;
  assert.equal(st, status, JSON.stringify(j));
  if (re) assert.match(j.error, re);
  return j;
};
const me = async (s) => (await call('GET', '/api/me', null, s))[1].user;
const topUp = async (s, amount) => {
  for (const pack of [10000, 5000, 1000]) for (; amount >= pack; amount -= pack) await ok(call('POST', '/api/wallet/test-topup', { amount: pack, ref: rnd(6) }, s), 'yükleme');
};
/** Someone past Cömertlik Lv.2 (1000 coins spent in the shop; the tests' games ask Lv.2) with `coins` left. */
async function player(name, coins = 0) {
  const p = await signUp(name);
  await topUp(p.session, coins + 1000);
  for (const [sku, price] of [['fr-silver', 800], ['en-sparkle', 200]]) await ok(call('POST', '/api/shop/buy', { sku, price, ref: rnd(6) }, p.session), sku);
  return p;
}
let staff;
const adminOf = async () => (staff ??= await h.account('Oyun yöneticisi', 'admin'));
const provider = async (body) => ok(call('POST', '/api/admin/games/provider', body, (await adminOf()).session), 'sağlayıcı');
const game = async (body) => ok(call('POST', '/api/admin/games/game', body, (await adminOf()).session), 'oyun');
// Canlı ayar saves are limited per staff member (30 a minute, live-settings.mjs): this file saves more than that, so
// every 25 saves go through another admin account.
let liveAdmin;
let liveSaves = 0;
async function setLive(changes) {
  if (!liveAdmin || liveSaves++ % 25 === 24) liveAdmin = await h.account(`Ayar yöneticisi ${liveSaves}`, 'admin');
  const a = liveAdmin;
  const [, view] = await call('GET', '/api/admin/live-settings', null, a.session);
  const [st, j] = await call('POST', '/api/admin/live-settings', { changes, reason: 'API oyunları testi', baseV: view.v, confirm: true }, a.session);
  assert.ok(st === 200 || j.error === 'Değişiklik yok', `canlı ayar ${j.error ?? ''}`);
}
const launch = (s, id) => call('POST', '/api/games/launch', { game: id }, s);
/** The token a launch put in its address (the test provider's address carries it as ?t=). */
const tokenOf = (url) => new URL(url).searchParams.get('t');

/** [status, json] of a provider's wallet call, signed with `secret` (or as `opts` changes it). */
async function wallet(id, secret, body, { ts = Math.floor(Date.now() / 1000), sig = null, raw = null } = {}) {
  const text = raw ?? JSON.stringify(body);
  const r = await fetch(`${h.base}/api/games/wallet/${id}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-timestamp': String(ts), 'x-signature': sig ?? signatureOf(secret, String(ts), text) },
    body: text,
  });
  return [r.status, await r.json()];
}
const wok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${JSON.stringify(j)}`);
  assert.equal(j.ok, true);
  assert.equal(j.currency, 'COIN');
  return j;
};
const wrefused = async (p, status, error) => {
  const [st, j] = await p;
  assert.deepEqual([st, j.ok, j.error, j.currency], [status, false, error, 'COIN'], JSON.stringify(j));
  return j;
};
const purse = async (uid) => {
  const [u] = await q('SELECT coins, game_coins FROM users WHERE id = $1', [uid]);
  const [l] = await q('SELECT coalesce(sum(remaining), 0) AS lots, (SELECT count(*) FROM ledger WHERE user_id = $1) AS rows FROM coin_lots WHERE user_id = $1', [uid]);
  return { coins: Number(u.coins), game: Number(u.game_coins), lots: Number(l.lots), rows: Number(l.rows) };
};

describe('API oyunları: kurallar', () => {
  test('açılış adresi: https, {token} şart, yalnız bilinen alanlar; değerler kodlanır', () => {
    assert.equal(launchUrlError('https://games.example.com/play?t={token}&g={game}&l={lang}&p={player}&back={lobby}'), null);
    assert.match(launchUrlError('http://games.example.com/?t={token}'), /https/);
    assert.match(launchUrlError('https://games.example.com/play'), /\{token\}/);
    assert.match(launchUrlError('https://games.example.com/?t={token}&u={user}'), /bilinmeyen alan: \{user\}/);
    assert.match(launchUrlError('https://user:pw@games.example.com/?t={token}'), /şifre/);
    assert.match(launchUrlError('https://localhost/?t={token}'), /gerçek bir adres/);
    assert.match(launchUrlError('https://games.example.com/?t={token}&g={game'), /parantez/);
    assert.match(launchUrlError(`https://games.example.com/?t={token}&x=${'a'.repeat(500)}`), /500/);
    assert.equal(launchUrlOf('https://g.example.com/?t={token}&g={game}&b={lobby}', { token: 'a b', game: 'x/y', lobby: 'similarclub://oyunlar' }), 'https://g.example.com/?t=a%20b&g=x%2Fy&b=similarclub%3A%2F%2Foyunlar');
  });

  test('imza: ham gövde üstünde HMAC, 300 sn pencere, büyük-küçük harf fark etmez', () => {
    const now = Date.parse('2026-11-28T12:00:00Z');
    const ts = String(now / 1000);
    const raw = '{"action":"balance","token":"x"}';
    const sig = signatureOf('s3cret', ts, raw);
    assert.match(sig, /^[0-9a-f]{64}$/);
    assert.equal(signatureError({ secret: 's3cret', timestamp: ts, signature: sig, raw, now }), null);
    assert.equal(signatureError({ secret: 's3cret', timestamp: ts, signature: sig.toUpperCase(), raw, now }), null);
    assert.equal(signatureError({ secret: 's3cret', timestamp: ts, signature: sig, raw: `${raw} `, now }), 'bad_signature', 'gövde değişti');
    assert.equal(signatureError({ secret: 'other', timestamp: ts, signature: sig, raw, now }), 'bad_signature');
    assert.equal(signatureError({ secret: 's3cret', timestamp: ts, signature: '', raw, now }), 'bad_signature');
    assert.equal(signatureError({ secret: 's3cret', timestamp: ts, signature: sig, raw, now: now + 301_000 }), 'bad_timestamp');
    assert.equal(signatureError({ secret: 's3cret', timestamp: ts, signature: sig, raw, now: now - 301_000 }), 'bad_timestamp');
    assert.equal(signatureError({ secret: 's3cret', timestamp: 'dün', signature: sig, raw, now }), 'bad_timestamp');
  });

  test('cüzdan gövdesi: eylem, belirteç, işlem ve tur kimlikleri, tam sayı tutar', () => {
    const token = 'a'.repeat(43);
    assert.deepEqual(walletBodyOf({ action: 'balance', token }), { action: 'balance', token, txId: null, roundId: null, amount: null, refTxId: null });
    assert.deepEqual(walletBodyOf({ action: 'debit', token, txId: 't1', roundId: 'r1', amount: 5 }), { action: 'debit', token, txId: 't1', roundId: 'r1', amount: 5, refTxId: null });
    assert.equal(walletBodyOf({ action: 'credit', token, txId: 't2', roundId: 'r1', amount: 0 }).amount, 0, 'kayıp turu 0 ile kapanır');
    assert.equal(walletBodyOf({ action: 'rollback', token, txId: 't3', refTxId: 't1' }).refTxId, 't1');
    for (const bad of [
      null,
      [],
      { action: 'steal', token },
      { action: 'balance', token: 'kısa' },
      { action: 'debit', token, txId: 't1', roundId: 'r1', amount: 0 },
      { action: 'debit', token, txId: 't1', roundId: 'r1', amount: 1.5 },
      { action: 'debit', token, txId: 't1', roundId: 'r1', amount: '5' },
      { action: 'debit', token, txId: 't1', amount: 5 },
      { action: 'debit', token, txId: 'boş luk', roundId: 'r1', amount: 5 },
      { action: 'credit', token, txId: 't1', roundId: 'r1', amount: -1 },
      { action: 'rollback', token, txId: 't1' },
      { action: 'rollback', token, txId: 't1', refTxId: 't1' },
    ]) {
      assert.equal(walletBodyOf(bad), null, JSON.stringify(bad));
    }
  });

  test('Canlı ayarlar › API oyunları: oyunlar kapalı gelir, Cömertlik 10; en düşük ve en yüksek bahis ve tur başına kazanç katı; yükseltmek iki kez sorulur', () => {
    assert.deepEqual([DEFAULTS.games_on, DEFAULTS.games_min_wealth], [0, 10]);
    assert.equal(isBig('games_on', 0, 1), true, 'açmak iki kez sorulur');
    assert.throws(() => validate('games_on', 2));
    assert.deepEqual([DEFAULTS.provider_min_bet, DEFAULTS.provider_max_bet, DEFAULTS.provider_max_win_x], [10, 5_000, 500], 'sahipler: 10–5.000 jeton');
    assert.equal(REGISTRY.provider_min_bet.group, 'API oyunları');
    assert.equal(validate('provider_min_bet', 0), 0, '0: en az yok');
    assert.deepEqual([REGISTRY.provider_max_bet.group, REGISTRY.provider_max_win_x.group], ['API oyunları', 'API oyunları']);
    assert.equal(validate('provider_max_bet', 2_500), 2_500);
    assert.throws(() => validate('provider_max_bet', 0), /1–1\.000\.000/);
    assert.throws(() => validate('provider_max_win_x', 10_001));
    assert.throws(() => validate('provider_max_win_x', 2.5));
    assert.deepEqual([DEFAULTS.games_provider_fee_pct, REGISTRY.games_provider_fee_pct.group], [12, 'API oyunları'], 'TingU komisyonu %12');
    assert.throws(() => validate('games_provider_fee_pct', 51));
    assert.throws(() => validate('games_provider_fee_pct', -1));
    assert.equal(isBig('provider_max_bet', 10_000, 20_000), true);
    assert.equal(isBig('provider_max_bet', 10_000, 5_000), false);
    assert.equal(isBig('provider_max_win_x', 500, 1_000), true);
    assert.equal(isBig('provider_max_win_x', 500, null), false, 'varsayılana dönmek');
  });

  test('oyuncu kimliği sağlayıcıya özel ve geri çözülmez; defter kimliği sunucunun', () => {
    const uid = '7f1d6c1e-2a43-4c1b-9d55-5a3e7b0c9f10';
    assert.match(playerOf('salt-a', uid), /^[0-9a-f]{32}$/);
    assert.equal(playerOf('salt-a', uid), playerOf('salt-a', uid));
    assert.notEqual(playerOf('salt-a', uid), playerOf('salt-b', uid));
    assert.ok(!playerOf('salt-a', uid).includes(uid.slice(0, 8)));
    assert.ok(ledgerRef('acme', 't1').includes(':'), 'istemci ref’i iki nokta taşıyamaz (core.mjs REF)');
  });

  test('TingU imzası: belgedeki örnekle aynı; milisaniye, 300 sn pencere', () => {
    // TingU's own example (Backend Integration Guide): the same raw string and the same X-Sign.
    const fields = { userId: '1004321', gameId: '20001', token: '8f4f26a31c8b60de1d3d83b1a913ff32' };
    const key = 'lW6vlxJFwxjCLUpL7XSUGtCGEMNHf7BI';
    assert.equal(tinguSignOf(key, '1739076120112', fields), '257bd1a5cd483c1db5d5a15d981a132a');
    const now = 1739076120112;
    const sign = '257bd1a5cd483c1db5d5a15d981a132a';
    assert.equal(tinguSignError({ secret: key, timestamp: '1739076120112', sign, fields, now }), null);
    assert.equal(tinguSignError({ secret: key, timestamp: '1739076120112', sign: sign.toUpperCase(), fields, now }), null);
    assert.equal(tinguSignError({ secret: key, timestamp: '1739076120112', sign, fields: { ...fields, userId: '1004322' }, now }), 'bad_signature');
    assert.equal(tinguSignError({ secret: 'x'.repeat(32), timestamp: '1739076120112', sign, fields, now }), 'bad_signature');
    assert.equal(tinguSignError({ secret: key, timestamp: '1739076120112', sign, fields, now: now + 301_000 }), 'bad_timestamp');
    assert.equal(tinguSignError({ secret: key, timestamp: '1739076120', sign, fields, now }), 'bad_timestamp', 'saniye değil milisaniye');
  });

  test('TingU alanları: oyuncu ve oyun sayı; tutar kuruşuyla (iki hane, yuvarlanmaz); tur odayla birlikte', () => {
    assert.deepEqual(
      ['-250', '600.00', '0', '1.5', '0.37', '-0.05', '12.340', '-0', '1.555', '1.', '.5', 'abc', 5].map(tinguCentsOf),
      [-25000, 60000, 0, 150, 37, -5, 1234, 0, null, null, null, null, null],
    );
    assert.deepEqual([centsBalance(123456), centsBalance(37), centsBalance(0), centsBalance(150)], [1234.56, 0.37, 0, 1.5]);
    assert.deepEqual(tinguBodyOf('userinfo', { userId: '1234567890', gameId: '20004', token: 'a'.repeat(43), extra: '' }), { op: 'userinfo', userNum: 1234567890, gameCode: '20004', token: 'a'.repeat(43) });
    assert.deepEqual(tinguBodyOf('balance', { userId: '1234567890', gameId: '20004', roomId: '3', roundId: '77', orderId: 'o-1', amount: '-100' }), {
      op: 'balance',
      userNum: 1234567890,
      gameCode: '20004',
      roundId: '3:77',
      orderId: 'o-1',
      cents: -10000,
    });
    for (const [op, f] of [
      ['balance', { userId: 'x', gameId: '20004', roomId: '0', roundId: '1', orderId: 'o', amount: '1' }],
      ['balance', { userId: '1', gameId: '20004', roomId: '0', roundId: '1', orderId: 'o', amount: '1.505' }],
      ['balance', { userId: '1', gameId: '20004', roomId: '0', roundId: '1', orderId: 'boş luk', amount: '1' }],
      ['reimburse', { userId: '1', gameId: '20004', roomId: '0', roundId: '1', orderId: 'o', amount: '-1' }],
      ['userinfo', { userId: '1', gameId: '20004', token: 'kısa' }],
      ['barrage', { userId: '1', gameId: '20004' }],
    ]) {
      assert.equal(tinguBodyOf(op, f), null, JSON.stringify(f));
    }
  });
});

describe('API oyunları sunucuda', () => {
  const P = 'acme';
  const URL_ = 'https://games.example.com/play?t={token}&g={game}&l={lang}&p={player}&back={lobby}';
  let secret;
  let a;
  test('boş durum: oyunlar kapalı, liste boş, /api/config oyunlardan söz etmez; açılınca söyler', async () => {
    a = await player('Ayşe', 5_000);
    const list = await ok(call('GET', '/api/games', null, a.session));
    assert.deepEqual(list, { games: [], gameCoins: 0, coins: 5_000 });
    const c = await ok(call('GET', '/api/config'));
    assert.deepEqual(Object.keys(c), ['minVersion', 'updateUrl', 'updateUrlIos', 'notice', 'roomRules', 'adminSite', 'videoSeats', 'featuresOff', 'v', 'signIn', 'verify']);
    assert.equal((await me(a.session)).paidGames, undefined);
    // The tests' games: on, at Cömertlik Lv.2 (the players spend 1000 coins in the shop).
    await setLive({ games_on: 1, games_min_wealth: 2, provider_min_bet: 0, provider_max_bet: 10_000 });
    const [, on] = await call('GET', '/api/config');
    assert.equal(on.games, true);
  });

  test('yönetim uçları yalnız yöneticiye; hepsi finans panelinin listesinde', async () => {
    for (const [m, p] of [
      ['GET', '/api/admin/games'],
      ['POST', '/api/admin/games/provider'],
      ['POST', '/api/admin/games/provider/secret'],
      ['POST', '/api/admin/games/game'],
      ['GET', '/api/admin/games/report'],
      ['GET', '/api/admin/games/summary'],
    ]) {
      await refused(call(m, p, m === 'POST' ? { id: P } : null, a.session), 403, /Yönetici/);
      assert.equal((await call(m, p, m === 'POST' ? { id: P } : null))[0], 401);
      assert.ok(PANEL_ROUTES.has(`${m} ${p}`), p);
    }
  });

  test('sağlayıcı: adres denetlenir; anahtar bir kez söylenir, listede ve denetim kaydında hiç görünmez', async () => {
    const s = (await adminOf()).session;
    await refused(call('POST', '/api/admin/games/provider', { id: 'Acme!', name: 'Acme', launchUrl: URL_ }, s), 400, /kimliği/);
    await refused(call('POST', '/api/admin/games/provider', { id: P, name: 'Acme', launchUrl: 'http://games.example.com/?t={token}' }, s), 400, /https/);
    await refused(call('POST', '/api/admin/games/provider', { id: P, name: 'Acme', launchUrl: 'https://games.example.com/?u={user}&t={token}' }, s), 400, /bilinmeyen alan/);
    await refused(call('POST', '/api/admin/games/provider', { id: P, launchUrl: URL_ }, s), 400, /adı gerekli/);
    const made = await provider({ id: P, name: 'Acme Games', launchUrl: URL_, money: true, status: 'on' });
    assert.equal(made.created, true);
    assert.match(made.secret, /^[0-9a-f]{64}$/);
    secret = made.secret;
    assert.equal(made.provider.secret, '••••••••');
    assert.equal(made.provider.walletUrl, `/api/games/wallet/${P}`);
    const changed = await provider({ id: P, name: 'Acme Oyunları' });
    assert.deepEqual([changed.created, changed.secret, changed.provider.name, changed.provider.launchUrl, changed.provider.status], [false, undefined, 'Acme Oyunları', URL_, 'on']);
    const view = await ok(call('GET', '/api/admin/games', null, s));
    // Our own games' providers come with the migrations (Yörünge, orbit.test.mjs; Rüzgâr, wind.test.mjs).
    const [added, ...rest] = view.providers.filter((x) => !['yorunge', 'ruzgar'].includes(x.id));
    assert.deepEqual(rest, []);
    assert.equal(added.secret, '••••••••');
    assert.deepEqual(view.settings, { gamesOn: true, minWealth: 2, minBet: 0, maxBet: 10_000, maxWinX: 500 });
    assert.deepEqual([added.kind, added.ips, view.kinds], ['standard', [], ['standard', 'tingu']]);
    assert.ok(!JSON.stringify(view).includes(secret));
    const rows = await q("SELECT action, detail FROM audit_events WHERE action LIKE 'games.%' ORDER BY id");
    assert.deepEqual(rows.map((r) => r.action), ['games.provider.create', 'games.provider.update']);
    assert.deepEqual([rows[1].detail.before.name, rows[1].detail.after.name], ['Acme Games', 'Acme Oyunları']);
    assert.ok(!JSON.stringify(rows).includes(secret), 'anahtar denetim kaydında yok');
    // A new secret: answered once; the old one stops at once.
    const rot = await ok(call('POST', '/api/admin/games/provider/secret', { id: P }, s));
    assert.match(rot.secret, /^[0-9a-f]{64}$/);
    assert.notEqual(rot.secret, secret);
    const [audit] = await q("SELECT detail FROM audit_events WHERE action = 'games.provider.secret'");
    assert.ok(!JSON.stringify(audit).includes(rot.secret) && !JSON.stringify(audit).includes(secret));
    await refused(call('POST', '/api/admin/games/provider/secret', { id: 'yok' }, s), 404);
    const old = secret;
    secret = rot.secret;
    await wrefused(wallet(P, old, { action: 'balance', token: 'a'.repeat(43) }), 401, 'bad_signature');
  });

  test('oyunlar: geçersiz sağlayıcı, kod ve adres reddedilir; herkese açmak ayrıca onay istemez', async () => {
    const s = (await adminOf()).session;
    await refused(call('POST', '/api/admin/games/game', { id: 'yildiz', provider: 'yok', code: 'x', name: 'X' }, s), 400, /Sağlayıcı bulunamadı/);
    await refused(call('POST', '/api/admin/games/game', { id: 'yildiz', provider: P, code: 'bad code', name: 'X' }, s), 400, /Oyun kodu/);
    await refused(call('POST', '/api/admin/games/game', { id: 'yildiz', provider: P, code: 'star-1', name: 'Yıldız', icon: 'http://x.example.com/a.png' }, s), 400, /https/);
    await refused(call('POST', '/api/admin/games/game', { id: 'yildiz', provider: P, code: 'star-1', name: 'Yıldız', category: 'kumar' }, s), 400, /Kategori/);
    await refused(call('POST', '/api/admin/games/game', { id: 'yildiz', provider: P, code: 'star-1', name: 'Yıldız', launchUrl: 'http://x.example.com/?t={token}' }, s), 400, /https/);
    const made = await game({ id: 'yildiz', provider: P, code: 'star-1', name: 'Yıldız Slot', status: 'on', category: 'slot', icon: 'https://cdn.example.com/star.png' });
    assert.deepEqual([made.created, made.game.chance, made.game.status, made.game.orientation, made.game.launchUrl], [true, true, 'on', 'portrait', null]);
    assert.equal((await game({ id: 'yildiz', sort: 5 })).game.sort, 5);
    await refused(call('POST', '/api/admin/games/game', { id: 'yildiz', provider: 'baska' }, s), 400, /sağlayıcısı değiştirilemez/);
    await refused(call('POST', '/api/admin/games/game', { id: 'yildiz2', provider: P, code: 'star-1', name: 'Kopya' }, s), 409, /bu kodla/);
    await game({ id: 'bulmaca', provider: P, code: 'puzzle-1', name: 'Bulmaca', chance: false, status: 'on', category: 'bulmaca', orientation: 'landscape', sort: 1 });
    await game({ id: 'deneme', provider: P, code: 'beta-1', name: 'Deneme Oyunu', status: 'staff' });
    const [audit] = await q("SELECT detail FROM audit_events WHERE action = 'games.game.create' AND detail->>'game' = 'yildiz'");
    assert.deepEqual([audit.detail.before, audit.detail.after.status, audit.detail.provider], [null, 'on', P]);
  });

  test('liste: açık oyunlar; yöneticide denenenler de; bütün oyunlara tek Cömertlik seviyesi; ajans sahibi seviyesiz, yayıncısı değil', async () => {
    const list = await ok(call('GET', '/api/games', null, a.session));
    assert.deepEqual(list.games, [
      { id: 'bulmaca', name: 'Bulmaca', icon: null, category: 'bulmaca', provider: 'Acme Oyunları', orientation: 'landscape', chance: false, money: true, needLevel: 2, locked: false },
      { id: 'yildiz', name: 'Yıldız Slot', icon: 'https://cdn.example.com/star.png', category: 'slot', provider: 'Acme Oyunları', orientation: 'portrait', chance: true, money: true, needLevel: 2, locked: false },
    ]);
    const admin = await ok(call('GET', '/api/games', null, (await adminOf()).session));
    assert.deepEqual(admin.games.map((g) => g.id), ['deneme', 'bulmaca', 'yildiz'], 'sıraya göre');
    // Below the level no game is shown at all (owners, 12 Dec 2026: "kimse görmeyecek cömertlik 10 değilse").
    const fresh = await signUp('Yeni');
    assert.deepEqual((await ok(call('GET', '/api/games', null, fresh.session))).games, []);
    // An approved agency's streamer still needs the level; its owner plays without it (owners, 12 Dec 2026).
    const host = await signUp('Ajans Yayıncısı');
    const boss = await signUp('Ajans Sahibi');
    const [ag] = await q("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, 'Oyun Ajansı', 1, 'pending', $2) RETURNING id", [`G${rnd(4).toUpperCase()}`, boss.user.id]);
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [host.user.id, ag.id]);
    assert.deepEqual((await ok(call('GET', '/api/games', null, boss.session))).games, [], 'onaysız ajans sayılmaz');
    await refused(launch(boss.session, 'yildiz'), 403, /Oyunlar için Cömertlik Lv\.2 ya da Yankı Lv\.6 gerekli/);
    await q("UPDATE agencies SET status = 'approved' WHERE id = $1", [ag.id]);
    assert.equal((await ok(call('GET', '/api/games', null, boss.session))).games.find((g) => g.id === 'yildiz').locked, false);
    assert.ok((await ok(launch(boss.session, 'yildiz'))).url, 'ajans sahibi seviyesiz açar');
    assert.deepEqual((await ok(call('GET', '/api/games', null, host.session))).games, [], 'yayıncı seviyeye bakılır');
    await refused(launch(host.session, 'yildiz'), 403, /Cömertlik Lv\.2 ya da Yankı Lv\.6 gerekli/);
    // Yankı is enough too (owners, 15 Dec 2026: games_min_charm, default 6; either level): the streamer gets 200 Yankı
    // (Lv.3) from a gift, below 6; at 3 the games open; at 0 Yankı opens nothing.
    const fan = await signUp('Yayıncının hayranı');
    await topUp(fan.session, 1000);
    await ok(call('POST', '/api/gifts/send', { to: host.user.id, giftId: 'g4', count: 1, ref: rnd(6) }, fan.session), 'hediye');
    assert.deepEqual((await ok(call('GET', '/api/games', null, host.session))).games, [], 'Yankı Lv.3 < 6');
    try {
      await setLive({ games_min_charm: 3 });
      assert.deepEqual((await ok(call('GET', '/api/games', null, host.session))).games.map((g) => g.id), ['bulmaca', 'yildiz'], 'Yankı Lv.3 görür');
      assert.ok((await ok(launch(host.session, 'yildiz'))).url, 'Yankı Lv.3 açar');
      await setLive({ games_min_charm: 0 });
      assert.deepEqual((await ok(call('GET', '/api/games', null, host.session))).games, [], '0: Yankı açmaz');
      await refused(launch(host.session, 'yildiz'), 403, /^Oyunlar için Cömertlik Lv\.2 gerekli\./);
    } finally {
      await setLive({ games_min_charm: 6 });
    }
    // Without the level only admins, Coins Bank accounts and approved agency owners (owners, 12 Dec 2026); a moderator needs it.
    const bank = await signUp('Coins Bank');
    await q("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank.user.id]);
    assert.deepEqual((await ok(call('GET', '/api/games', null, bank.session))).games.map((g) => g.id), ['bulmaca', 'yildiz'], 'Coins Bank seviyesiz görür');
    assert.ok((await ok(launch(bank.session, 'yildiz'))).url, 'Coins Bank seviyesiz açar');
    const mod = await signUp('Moderatör');
    await q("UPDATE users SET role = 'moderator' WHERE id = $1", [mod.user.id]);
    assert.deepEqual((await ok(call('GET', '/api/games', null, mod.session))).games, [], 'moderatör seviyeye bakılır');
    // A Test hesabı (Canlı ayarlar › test_ids; owners, 14 Dec 2026) sees the staff games as an admin does, a Coins Bank
    // too, and opens them; off the list, the Coins Bank sees only the open ones again.
    const [{ public_no: bankNo }] = await q('SELECT public_no FROM users WHERE id = $1', [bank.user.id]);
    await refused(launch(bank.session, 'deneme'), 409, /Deneme Oyunu şu an kapalı/);
    await setLive({ test_ids: String(bankNo) });
    try {
      assert.deepEqual((await ok(call('GET', '/api/games', null, bank.session))).games.map((g) => g.id), ['deneme', 'bulmaca', 'yildiz'], 'test hesabı denenenleri görür');
      assert.ok((await ok(launch(bank.session, 'deneme'))).url, 'test hesabı deneneni açar');
      assert.deepEqual((await ok(call('GET', '/api/games', null, mod.session))).games, [], 'listede olmayan görmez');
    } finally {
      await setLive({ test_ids: null });
    }
    assert.deepEqual((await ok(call('GET', '/api/games', null, bank.session))).games.map((g) => g.id), ['bulmaca', 'yildiz'], 'listeden çıkınca yalnız açıklar');
  });

  test('açılış: kapalı ve kilitli reddedilir; adres belirteci, kodu, dili, sağlayıcıya özel oyuncuyu ve dönüşü taşır', async () => {
    await refused(launch(a.session, 'yok-boyle'), 404, /bulunamadı/);
    await refused(launch(a.session, 'Bozuk Kimlik'), 400);
    await refused(launch(a.session, 'deneme'), 409, /Deneme Oyunu şu an kapalı/);
    const fresh = await signUp('Kilitli');
    await refused(launch(fresh.session, 'yildiz'), 403, /^Oyunlar için Cömertlik Lv\.2 ya da Yankı Lv\.6 gerekli\. Hediye göndererek/);
    await refused(launch(fresh.session, 'bulmaca'), 403, /Cömertlik Lv\.2 ya da Yankı Lv\.6 gerekli/);
    const r = await ok(launch(a.session, 'yildiz'));
    const u = new URL(r.url);
    assert.equal(u.origin + u.pathname, 'https://games.example.com/play');
    const [salt] = await q('SELECT player_salt FROM game_providers WHERE id = $1', [P]);
    assert.deepEqual(Object.fromEntries(u.searchParams), { t: tokenOf(r.url), g: 'star-1', l: 'tr', p: playerOf(salt.player_salt, a.user.id), back: 'similarclub://oyunlar' });
    assert.match(tokenOf(r.url), /^[A-Za-z0-9_-]{43}$/);
    assert.ok(!r.url.includes(a.user.id), 'bizim kimliğimiz adreste yok');
    assert.equal(r.orientation, 'portrait');
    assert.ok(Math.abs(Date.parse(r.expiresAt) - Date.now() - 6 * 3600_000) < 60_000, '6 saat');
    // Only the token's hash is kept.
    const [row] = await q('SELECT token_hash FROM game_sessions WHERE user_id = $1 AND game = $2', [a.user.id, 'yildiz']);
    assert.notEqual(row.token_hash, tokenOf(r.url));
    // A launch takes no coins.
    assert.equal((await me(a.session)).coins, 5_000);
  });

  test('cüzdan imzası: yanlış anahtar, eski zaman, değişmiş gövde, bilinmeyen sağlayıcı ve belirteç reddedilir', async () => {
    const token = tokenOf((await ok(launch(a.session, 'yildiz'))).url);
    const body = { action: 'balance', token };
    await wrefused(wallet(P, 'b'.repeat(64), body), 401, 'bad_signature');
    await wrefused(wallet(P, secret, body, { ts: Math.floor(Date.now() / 1000) - 301 }), 401, 'bad_timestamp');
    await wrefused(wallet(P, secret, body, { ts: Math.floor(Date.now() / 1000) + 301 }), 401, 'bad_timestamp');
    const raw = JSON.stringify(body);
    const ts = String(Math.floor(Date.now() / 1000));
    await wrefused(wallet(P, secret, null, { raw: raw.replace('balance', 'debit '), sig: signatureOf(secret, ts, raw), ts }), 401, 'bad_signature');
    await wrefused(wallet('yok', secret, body), 404, 'unknown_provider');
    await wrefused(wallet('ACME', secret, body), 404, 'unknown_provider');
    await wrefused(wallet(P, secret, null, { raw: '{bozuk' }), 400, 'bad_request');
    await wrefused(wallet(P, secret, { action: 'balance', token: 'z'.repeat(43) }), 403, 'token_invalid');
    await wrefused(wallet(P, secret, { action: 'debit', token, txId: 'x', roundId: 'r', amount: 0 }), 400, 'bad_request');
    // The same address with another method is no route.
    assert.equal((await fetch(`${h.base}/api/games/wallet/${P}`)).status, 404);
    assert.equal((await me(a.session)).coins, 5_000);
  });

  let token;
  test('authenticate ve balance: oyuncu sağlayıcıya özel, ad maskeli, bakiye bir bahsin alabileceği', async () => {
    token = tokenOf((await ok(launch(a.session, 'yildiz'))).url);
    await h.credit(a.user.id, 30, { currency: 'game' });
    const [salt] = await q('SELECT player_salt FROM game_providers WHERE id = $1', [P]);
    const auth = await wok(wallet(P, secret, { action: 'authenticate', token }));
    assert.deepEqual(auth, { ok: true, player: playerOf(salt.player_salt, a.user.id), name: 'Ayş**', balance: 5_030, currency: 'COIN', game: 'star-1' });
    assert.deepEqual(await wok(wallet(P, secret, { action: 'balance', token })), { ok: true, balance: 5_030, currency: 'COIN' });
  });

  test('bahis ve kazanç: önce oyun jetonu sonra jeton; kazanç normal jeton; harcama Cömertlik sayılır; aynı işlem bir kez, farklısı çakışma', async () => {
    const before = await purse(a.user.id);
    const bet = await wok(wallet(P, secret, { action: 'debit', token, txId: 'd1', roundId: 'r1', amount: 100 }));
    assert.deepEqual(bet, { ok: true, balance: 4_930, currency: 'COIN', txId: 'd1' });
    let now = await purse(a.user.id);
    assert.deepEqual([now.game, now.coins, now.lots], [0, before.coins - 70, before.lots - 70], '30 oyun jetonu, 70 jeton');
    const legs = await q("SELECT currency, amount, reason, ref, channel FROM ledger WHERE user_id = $1 AND ref = 'gp:acme:d1' ORDER BY currency", [a.user.id]);
    assert.deepEqual(
      legs.map((x) => [x.currency, Number(x.amount)]),
      [
        ['coin', -70],
        ['game', -30],
      ],
    );
    assert.match(legs[0].reason, /^Uygulama içi: Yıldız Slot · tur/);
    // The same call again: its stored answer, nothing more moves.
    assert.deepEqual(await wok(wallet(P, secret, { action: 'debit', token, txId: 'd1', roundId: 'r1', amount: 100 })), bet);
    await wrefused(wallet(P, secret, { action: 'debit', token, txId: 'd1', roundId: 'r1', amount: 101 }), 409, 'tx_conflict');
    await wrefused(wallet(P, secret, { action: 'credit', token, txId: 'd1', roundId: 'r1', amount: 0 }), 409, 'tx_conflict');
    assert.equal((await purse(a.user.id)).rows, now.rows);
    // A win: normal coins (channel 'oyun'); again the same answer.
    const win = await wok(wallet(P, secret, { action: 'credit', token, txId: 'c1', roundId: 'r1', amount: 250 }));
    assert.equal(win.balance, 4_930 + 250);
    assert.deepEqual(await wok(wallet(P, secret, { action: 'credit', token, txId: 'c1', roundId: 'r1', amount: 250 })), win);
    now = await purse(a.user.id);
    assert.deepEqual([now.game, now.coins, now.lots], [0, before.coins - 70 + 250, before.lots - 70 + 250], 'kazanç normal jeton');
    const [lot] = await q("SELECT channel, amount FROM coin_lots WHERE user_id = $1 AND ref = 'gp:acme:c1'", [a.user.id]);
    assert.deepEqual([lot.channel, Number(lot.amount)], ['oyun', 250]);
    const [winRow] = await q("SELECT reason, channel FROM ledger WHERE user_id = $1 AND ref = 'gp:acme:c1'", [a.user.id]);
    assert.deepEqual([winRow.reason, winRow.channel], ['Yıldız Slot kazancı', 'oyun']);
    // The bet's purchased coins count for Cömertlik (owners, 12 Dec 2026); the 30 game coins never were coins.
    assert.equal((await me(a.session)).wealthXp, 1_070);
    // A win of a round with no bet, or past the cap, is refused.
    await wrefused(wallet(P, secret, { action: 'credit', token, txId: 'c2', roundId: 'yok', amount: 10 }), 409, 'round_not_found');
    await setLive({ provider_max_win_x: 3 });
    await wrefused(wallet(P, secret, { action: 'credit', token, txId: 'c3', roundId: 'r1', amount: 51 }), 409, 'win_limit');
    await wok(wallet(P, secret, { action: 'credit', token, txId: 'c4', roundId: 'r1', amount: 50 }), '3 × 100 = 300');
    // The bet limit, and not enough to bet.
    await setLive({ provider_max_bet: 1_000, provider_max_win_x: null });
    await wrefused(wallet(P, secret, { action: 'debit', token, txId: 'd2', roundId: 'r2', amount: 1_001 }), 409, 'bet_limit');
    await setLive({ provider_max_bet: 10_000 });
    const poor = await wrefused(wallet(P, secret, { action: 'debit', token, txId: 'd3', roundId: 'r3', amount: 9_000 }), 402, 'insufficient_funds');
    assert.equal(poor.balance, 300 + before.coins - 70);
    assert.equal((await q("SELECT count(*)::int AS n FROM game_wallet_tx WHERE tx_id IN ('c2', 'c3', 'd2', 'd3')"))[0].n, 0, 'reddedilen yazılmaz');
  });

  // Kazanç duyurusu (win-news.mjs; owners, 14 Dec 2026): a win paid now, from the floor up, goes to every room once,
  // with the game's name and the multiple over the round's stakes; a replay, a win under the floor, the games' switch
  // off and a Test hesabı don't.
  // Who sees it (owners, 15 Dec 2026): Cömertlik or Yankı 6 (win_news_games_see_*); the winner, staff and an approved
  // agency's owner whatever their level. The watcher has none: it hears the win only with the level off.
  test('kazanç duyurusu: eşiği geçen kazanç bütün odalara bir kez, oyun adı ve katıyla', async () => {
    const w = await player('Duyurulu Oyuncu', 1_000);
    const watcher = await signUp('Oyun İzleyicisi');
    const line = await openLine(h, watcher.session);
    const mine = await openLine(h, w.session);
    const boss = await signUp('Duyuru Ajans Sahibi');
    await q("INSERT INTO agencies (code, name, level, status, owner_id) VALUES ($1, 'Duyuru Ajansı', 1, 'approved', $2)", [`D${rnd(4).toUpperCase()}`, boss.user.id]);
    const bossLine = await openLine(h, boss.session);
    const staffLine = await openLine(h, (await adminOf()).session);
    const t = tokenOf((await ok(launch(w.session, 'yildiz'))).url);
    try {
      await setLive({ win_news_games_min_coins: 500 });
      await wok(wallet(P, secret, { action: 'debit', token: t, txId: 'wn-d0', roundId: 'wn-r0', amount: 100 }));
      await wok(wallet(P, secret, { action: 'credit', token: t, txId: 'wn-c0', roundId: 'wn-r0', amount: 600 }));
      assert.deepEqual(await line.wins(), [], 'Cömertlik ve Yankı 6 altı görmez');
      assert.equal((await mine.wins()).length, 1, 'kazanan kendi bandını görür');
      assert.equal((await bossLine.wins()).length, 1, 'onaylı ajans sahibi görür');
      assert.equal((await staffLine.wins()).length, 1, 'yönetici görür');
      await setLive({ win_news_games_see_wealth: 0 });
      await wok(wallet(P, secret, { action: 'debit', token: t, txId: 'wn-d1', roundId: 'wn-r1', amount: 100 }));
      await wok(wallet(P, secret, { action: 'credit', token: t, txId: 'wn-c1', roundId: 'wn-r1', amount: 600 }));
      await wok(wallet(P, secret, { action: 'credit', token: t, txId: 'wn-c1', roundId: 'wn-r1', amount: 600 }), 'tekrar');
      const got = await line.wins();
      assert.deepEqual(got, [
        {
          type: 'win',
          id: `g${P}:wn-c1`,
          kind: 'game',
          from: { id: w.user.id, name: 'Duyurulu Oyuncu', avatar: null },
          gift: null,
          game: { name: 'Yıldız Slot', icon: 'https://cdn.example.com/star.png' },
          mult: 6,
          coins: 600,
          level: null,
          room: null,
        },
      ]);
      await wok(wallet(P, secret, { action: 'debit', token: t, txId: 'wn-d2', roundId: 'wn-r2', amount: 100 }));
      await wok(wallet(P, secret, { action: 'credit', token: t, txId: 'wn-c2', roundId: 'wn-r2', amount: 400 }));
      assert.deepEqual(await line.wins(), [], 'eşik altı');
      await setLive({ win_news_games_on: 0 });
      await wok(wallet(P, secret, { action: 'debit', token: t, txId: 'wn-d3', roundId: 'wn-r3', amount: 100 }));
      await wok(wallet(P, secret, { action: 'credit', token: t, txId: 'wn-c3', roundId: 'wn-r3', amount: 900 }));
      assert.deepEqual(await line.wins(), [], 'oyun duyurusu kapalı');
      await setLive({ win_news_games_on: null });
      const [{ public_no: no }] = await q('SELECT public_no FROM users WHERE id = $1', [w.user.id]);
      await setLive({ test_ids: String(no) });
      await wok(wallet(P, secret, { action: 'debit', token: t, txId: 'wn-d4', roundId: 'wn-r4', amount: 100 }));
      await wok(wallet(P, secret, { action: 'credit', token: t, txId: 'wn-c4', roundId: 'wn-r4', amount: 900 }));
      assert.deepEqual(await line.wins(), [], 'test hesabı');
      // Oyun merkezi's winners line (GET /api/games/wins): the announced ones of 24 hours, newest first; none of a Test
      // hesabı (the list is read now); none for someone the games aren't shown to, none while game news is off.
      const wins = async (sess) => (await ok(call('GET', '/api/games/wins', null, sess))).wins;
      assert.deepEqual(await wins(w.session), [], 'test hesabının kazançları görünmez');
      await setLive({ test_ids: null });
      const got2 = await wins(w.session);
      assert.deepEqual(got2.map((x) => [x.name, x.game, x.coins]), [['Duyurulu Oyuncu', 'Yıldız Slot', 900], ['Duyurulu Oyuncu', 'Yıldız Slot', 900], ['Duyurulu Oyuncu', 'Yıldız Slot', 600], ['Duyurulu Oyuncu', 'Yıldız Slot', 600]]); // wn-c0 too (seen by its watchers, below level 6 or not)
      assert.equal(got2[0].icon, 'https://cdn.example.com/star.png');
      assert.deepEqual(await wins(watcher.session), [], 'oyunlar gösterilmeyene boş');
      await setLive({ win_news_games_on: 0 });
      assert.deepEqual(await wins(w.session), [], 'oyun duyurusu kapalıyken boş');
    } finally {
      await setLive({ test_ids: null, win_news_games_min_coins: null, win_news_games_on: null, win_news_games_see_wealth: null });
      for (const l of [line, mine, bossLine, staffLine]) l.close();
    }
  });

  test('ödül jetonu bahse girmez (yalnız mağazada) ve bakiyede görünmez', async () => {
    const b = await player('Bahar');
    const t = tokenOf((await ok(launch(b.session, 'yildiz'))).url);
    await h.credit(b.user.id, 500, { channel: 'odul' });
    assert.deepEqual(await wok(wallet(P, secret, { action: 'balance', token: t })), { ok: true, balance: 0, currency: 'COIN' });
    await wrefused(wallet(P, secret, { action: 'debit', token: t, txId: 'odul-1', roundId: 'r1', amount: 100 }), 402, 'insufficient_funds');
  });

  test('kapalı oyun ve süresi dolmuş belirteç bahis almaz; kazanç ve geri ödeme yine işler', async () => {
    await wok(wallet(P, secret, { action: 'debit', token, txId: 'd10', roundId: 'r10', amount: 10 }));
    await wok(wallet(P, secret, { action: 'debit', token, txId: 'd11', roundId: 'r11', amount: 10 }));
    const s = (await adminOf()).session;
    await ok(call('POST', '/api/admin/games/game', { id: 'yildiz', status: 'off' }, s));
    const before = await purse(a.user.id);
    await wrefused(wallet(P, secret, { action: 'debit', token, txId: 'd12', roundId: 'r12', amount: 10 }), 409, 'game_closed');
    await wrefused(wallet(P, secret, { action: 'authenticate', token }), 409, 'game_closed');
    assert.deepEqual(await purse(a.user.id), before, 'hiçbir şey kımıldamadı');
    await wok(wallet(P, secret, { action: 'credit', token, txId: 'c10', roundId: 'r10', amount: 20 }), 'kapalı oyunda süren tur kapanır');
    await game({ id: 'yildiz', status: 'on' });
    await q("UPDATE game_sessions SET expires_at = now() - interval '1 minute' WHERE token_hash = $1", [crypto.createHash('sha256').update(token).digest('hex')]);
    await wrefused(wallet(P, secret, { action: 'debit', token, txId: 'd13', roundId: 'r13', amount: 10 }), 403, 'token_expired');
    await wrefused(wallet(P, secret, { action: 'authenticate', token }), 403, 'token_expired');
    await wok(wallet(P, secret, { action: 'balance', token }), 'bakiye okunur');
    await wok(wallet(P, secret, { action: 'rollback', token, txId: 'b11', refTxId: 'd11' }), 'süresi dolmuşta geri ödeme');
    // The provider switched off: no bet with a fresh token either.
    token = tokenOf((await ok(launch(a.session, 'yildiz'))).url);
    await provider({ id: P, status: 'off' });
    await wrefused(wallet(P, secret, { action: 'debit', token, txId: 'd14', roundId: 'r14', amount: 10 }), 409, 'game_closed');
    await provider({ id: P, status: 'on' });
    await wok(wallet(P, secret, { action: 'debit', token, txId: 'd16', roundId: 'r16', amount: 10 }));
    // The games switched off: none listed or opened, no bet; a round in flight still settles.
    await setLive({ games_on: 0 });
    assert.deepEqual((await ok(call('GET', '/api/games', null, a.session))).games, []);
    assert.equal((await call('GET', '/api/config'))[1].games, undefined);
    await refused(launch(a.session, 'yildiz'), 409, /şu an kapalı/);
    await wrefused(wallet(P, secret, { action: 'debit', token, txId: 'd17', roundId: 'r17', amount: 10 }), 409, 'game_closed');
    await wok(wallet(P, secret, { action: 'credit', token, txId: 'c16', roundId: 'r16', amount: 0 }), 'kapalıyken süren tur kapanır');
    await setLive({ games_on: 1 });
  });

  test('geri ödeme: tam geldiği yere (oyun jetonu, jeton partileri); tekrarı aynı cevap; kazançlı turda yok; önce gelirse işaret kalır', async () => {
    const b = await player('Bora', 2_000);
    await h.credit(b.user.id, 40, { currency: 'game' });
    const t = tokenOf((await ok(launch(b.session, 'yildiz'))).url);
    const start = await purse(b.user.id);
    const lotsBefore = await q('SELECT id, remaining FROM coin_lots WHERE user_id = $1 ORDER BY id', [b.user.id]);
    await wok(wallet(P, secret, { action: 'debit', token: t, txId: 'bd1', roundId: 'br1', amount: 540 }));
    const back = await wok(wallet(P, secret, { action: 'rollback', token: t, txId: 'bb1', refTxId: 'bd1', roundId: 'br1' }));
    assert.equal(back.balance, 2_040);
    const end = await purse(b.user.id);
    assert.deepEqual([end.coins, end.game, end.lots], [start.coins, start.game, start.lots]);
    assert.deepEqual(await q('SELECT id, remaining FROM coin_lots WHERE user_id = $1 ORDER BY id', [b.user.id]), lotsBefore, 'aynı partilere');
    assert.deepEqual(await wok(wallet(P, secret, { action: 'rollback', token: t, txId: 'bb1', refTxId: 'bd1', roundId: 'br1' })), back, 'tekrarı aynı cevap');
    const rows = (await purse(b.user.id)).rows;
    await wok(wallet(P, secret, { action: 'rollback', token: t, txId: 'bb2', refTxId: 'bd1' }), 'ikinci geri ödeme: tamam, bir şey dönmez');
    assert.equal((await purse(b.user.id)).rows, rows);
    await wrefused(wallet(P, secret, { action: 'credit', token: t, txId: 'bc1', roundId: 'br1', amount: 10 }), 409, 'round_not_found');
    // A round with a win (0 too): its bets stay.
    await wok(wallet(P, secret, { action: 'debit', token: t, txId: 'bd2', roundId: 'br2', amount: 100 }));
    await wok(wallet(P, secret, { action: 'credit', token: t, txId: 'bc2', roundId: 'br2', amount: 0 }));
    await wrefused(wallet(P, secret, { action: 'rollback', token: t, txId: 'bb3', refTxId: 'bd2' }), 409, 'round_settled');
    // A rollback of someone else's bet, or of a win, is a conflict.
    await wrefused(wallet(P, secret, { action: 'rollback', token: t, txId: 'bb4', refTxId: 'd1' }), 409, 'tx_conflict');
    await wrefused(wallet(P, secret, { action: 'rollback', token: t, txId: 'bb5', refTxId: 'bc2' }), 409, 'tx_conflict');
    // A rollback before its bet: ok, and the bet that comes late is refused with nothing moved.
    const mid = await purse(b.user.id);
    await wok(wallet(P, secret, { action: 'rollback', token: t, txId: 'bb6', refTxId: 'bd-late', roundId: 'br3' }));
    await wrefused(wallet(P, secret, { action: 'debit', token: t, txId: 'bd-late', roundId: 'br3', amount: 100 }), 409, 'tx_rolled_back');
    await wrefused(wallet(P, secret, { action: 'debit', token: t, txId: 'bd-late', roundId: 'br3', amount: 100 }), 409, 'tx_rolled_back');
    await wok(wallet(P, secret, { action: 'rollback', token: t, txId: 'bb7', refTxId: 'bd-late' }), 'işaretli bahsin geri ödemesi de tamam');
    assert.deepEqual(await purse(b.user.id), { ...mid, rows: mid.rows });
    const [tomb] = await q("SELECT kind, state, amount FROM game_wallet_tx WHERE tx_id = 'bd-late'");
    assert.deepEqual([tomb.kind, tomb.state, Number(tomb.amount)], ['debit', 'tombstone', 0]);
    // The money check sees a row that says more than its ledger rows moved (put back right after).
    assert.deepEqual(await checkMoney(h.sql, { only: ['games'] }), []);
    await q("UPDATE game_wallet_tx SET game_leg = game_leg + 1, amount = amount + 1 WHERE tx_id = 'bb1'");
    const [problem] = await checkMoney(h.sql, { only: ['games'] });
    assert.deepEqual([problem?.code, problem?.count, problem?.rows[0].tx_id], ['games', 1, 'bb1']);
    await q("UPDATE game_wallet_tx SET game_leg = game_leg - 1, amount = amount - 1 WHERE tx_id = 'bb1'");
  });

  test('aynı anda: aynı bahis 8 kez bir kez alınır; bahis ile geri ödemesi yarışınca para yerinde kalır', async () => {
    const c = await player('Cem', 3_000);
    const t = tokenOf((await ok(launch(c.session, 'yildiz'))).url);
    const start = await purse(c.user.id);
    const same = await Promise.all(Array.from({ length: 8 }, () => wallet(P, secret, { action: 'debit', token: t, txId: 'cd1', roundId: 'cr1', amount: 300 })));
    assert.deepEqual(new Set(same.map(([st, j]) => `${st} ${j.balance}`)), new Set([`200 ${start.coins - 300}`]));
    assert.equal((await purse(c.user.id)).coins, start.coins - 300, 'bir kez');
    assert.equal((await q("SELECT count(*)::int AS n FROM ledger WHERE ref = 'gp:acme:cd1'"))[0].n, 1);
    for (let i = 0; i < 12; i++) {
      const [d, r] = await Promise.all([
        wallet(P, secret, { action: 'debit', token: t, txId: `race-${i}`, roundId: `rr-${i}`, amount: 50 }),
        wallet(P, secret, { action: 'rollback', token: t, txId: `race-b-${i}`, refTxId: `race-${i}` }),
      ]);
      assert.equal(r[0], 200, JSON.stringify(r[1]));
      const [row] = await q('SELECT state FROM game_wallet_tx WHERE tx_id = $1', [`race-${i}`]);
      if (d[0] === 200) assert.equal(row.state, 'rolled_back', 'bahis önce: geri ödendi');
      else assert.deepEqual([d[0], d[1].error, row.state], [409, 'tx_rolled_back', 'tombstone'], 'geri ödeme önce: bahis alınmadı');
    }
    assert.equal((await purse(c.user.id)).coins, start.coins - 300, 'yarışlar sonunda yalnız ilk bahis');
  });

  test('ücretsiz sağlayıcı (money false): yalnız authenticate', async () => {
    await provider({ id: 'freeplay', name: 'Free Play', launchUrl: 'https://free.example.com/?t={token}', money: false, status: 'on' });
    const [row] = await q("SELECT secret FROM game_providers WHERE id = 'freeplay'");
    await game({ id: 'kelime', provider: 'freeplay', code: 'words', name: 'Kelime', chance: false, status: 'on' });
    const list = await ok(call('GET', '/api/games', null, a.session));
    assert.deepEqual(list.games.find((g) => g.id === 'kelime').money, false);
    const t = tokenOf((await ok(launch(a.session, 'kelime'))).url);
    const auth = await wok(wallet('freeplay', row.secret, { action: 'authenticate', token: t }));
    assert.equal(auth.balance, 0, 'ücretsiz sağlayıcı bakiyeyi görmez');
    for (const body of [
      { action: 'balance', token: t },
      { action: 'debit', token: t, txId: 'f1', roundId: 'fr', amount: 1 },
      { action: 'credit', token: t, txId: 'f2', roundId: 'fr', amount: 1 },
      { action: 'rollback', token: t, txId: 'f3', refTxId: 'f1' },
    ]) {
      await wrefused(wallet('freeplay', row.secret, body), 403, 'wallet_off');
    }
    // A token is the provider's own: another provider's call with it finds nothing.
    await wrefused(wallet(P, secret, { action: 'balance', token: t }), 403, 'token_invalid');
  });

  test('rapor: oyun başına tur, oyuncu, bahis (jeton kısmı), kazanç, net, geri ödeme', async () => {
    const r = await ok(call('GET', '/api/admin/games/report', null, (await adminOf()).session));
    const rows = await q("SELECT kind, state, amount, coin_leg, user_id, round_id FROM game_wallet_tx WHERE game = 'yildiz' AND state <> 'tombstone'");
    const bets = rows.filter((x) => x.kind === 'debit' && x.state === 'ok');
    const stakes = bets.reduce((n, x) => n + Number(x.amount), 0);
    const payouts = rows.filter((x) => x.kind === 'credit').reduce((n, x) => n + Number(x.amount), 0);
    const y = r.periods.today.games.find((g) => g.id === 'yildiz');
    assert.deepEqual(y, {
      id: 'yildiz',
      name: 'Yıldız Slot',
      provider: P,
      rounds: new Set(bets.map((x) => `${x.user_id} ${x.round_id}`)).size,
      players: new Set(bets.map((x) => x.user_id)).size,
      stakes,
      stakesCoins: bets.reduce((n, x) => n + Number(x.coin_leg), 0),
      payouts,
      net: stakes - payouts,
      rollbacks: (await q("SELECT count(*)::int AS n FROM game_wallet_tx WHERE game = 'yildiz' AND kind = 'rollback' AND amount > 0"))[0].n,
    });
    assert.ok(y.stakes > 0 && y.payouts > 0 && y.rollbacks > 0);
    assert.equal(r.periods.kept.stakes, r.periods.today.stakes);
    assert.deepEqual(Object.keys(r.periods), ['today', 'week', 'month', 'kept']);
    assert.equal(r.periods.today.games.find((g) => g.id === 'bulmaca').stakes, 0);
  });

  test('özet (panel karesi): dönem, gün, oyun, en çok oynayanlar, son işlemler; test hesapları ayrı', async () => {
    const s = (await adminOf()).session;
    const sum = async (qs = '') => ok(call('GET', `/api/admin/games/summary${qs}`, null, s), qs);
    const rows = await q(
      `SELECT t.kind, t.state, coalesce(t.cents, t.amount * 100)::bigint AS c, t.user_id, t.round_id, t.game, u.public_no
         FROM game_wallet_tx t JOIN users u ON u.id = t.user_id
        WHERE t.created_at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')`,
    );
    const bets = rows.filter((x) => x.kind === 'debit' && x.state === 'ok');
    const stakes = bets.reduce((n, x) => n + Number(x.c), 0);
    const payouts = rows.filter((x) => x.kind === 'credit').reduce((n, x) => n + Number(x.c), 0);
    const r = await sum();
    assert.deepEqual([r.period, r.who, r.testIds], ['today', 'real', 0]);
    assert.deepEqual(r.totals, {
      rounds: new Set(bets.map((x) => `${x.user_id} ${x.round_id}`)).size,
      players: new Set(bets.map((x) => x.user_id)).size,
      stakes: stakes / 100,
      payouts: payouts / 100,
      net: (stakes - payouts) / 100,
      fee: stakes > payouts ? Math.round((stakes - payouts) * 0.12) / 100 : 0,
      kept: (stakes - payouts - (stakes > payouts ? Math.round((stakes - payouts) * 0.12) : 0)) / 100,
      rtp: Math.round((payouts * 1000) / stakes) / 10,
      wins: rows.filter((x) => x.kind === 'credit' && Number(x.c) > 0).length,
      refunds: rows.filter((x) => x.kind === 'rollback' && Number(x.c) > 0).length,
      refunded: rows.filter((x) => x.kind === 'rollback').reduce((n, x) => n + Number(x.c), 0) / 100,
      refused: rows.filter((x) => x.state === 'tombstone').length,
    });
    assert.ok(r.totals.stakes > 0 && r.totals.refunds > 0 && r.totals.refused > 0);
    assert.equal(r.test.stakes, 0, 'test hesabı listesi boş');
    // TingU's share (Canlı ayarlar › games_provider_fee_pct, 12 % by default) of what stayed; none of a loss.
    assert.equal(r.feePct, 12);
    for (const x of [r.totals, ...r.days, ...r.games, ...r.top]) {
      assert.equal(x.fee, x.net > 0 ? Math.round(x.net * 12) / 100 : 0, JSON.stringify(x));
      assert.equal(Math.round((x.fee + x.kept) * 100), Math.round(x.net * 100));
    }
    await setLive({ games_provider_fee_pct: 20 });
    try {
      const f = await sum();
      assert.equal(f.feePct, 20);
      assert.equal(f.totals.fee, r.totals.net > 0 ? Math.round(r.totals.net * 20) / 100 : 0);
    } finally {
      await setLive({ games_provider_fee_pct: null });
    }
    // Today is one day; the games and the day add up to the total; the report says the same for today.
    assert.deepEqual(r.days.map((d) => d.stakes), [r.totals.stakes]);
    assert.match(r.days[0].day, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(r.games.reduce((n, g) => n + g.stakes * 100, 0) / 100, r.totals.stakes);
    const y = r.games.find((g) => g.id === 'yildiz');
    const rep = (await ok(call('GET', '/api/admin/games/report', null, s))).periods.today.games.find((g) => g.id === 'yildiz');
    assert.deepEqual([y.name, y.stakes, y.payouts, y.net, y.rounds], [rep.name, rep.stakes, rep.payouts, rep.net, rep.rounds]);
    assert.equal(typeof y.provider, 'string');
    // Every game that is on has its line, played or not: the played first, then the unplayed by name, at zero; a
    // staff-only game that nobody played has none; a played game that is now closed keeps its line, `on` false.
    const b = r.games.find((g) => g.id === 'bulmaca');
    assert.deepEqual([b.on, b.rounds, b.stakes, b.payouts, b.net, b.fee, b.kept, b.rtp], [true, 0, 0, 0, 0, 0, 0, null]);
    const firstIdle = r.games.findIndex((g) => !g.rounds && !g.stakes);
    assert.ok(firstIdle > 0 && r.games.slice(firstIdle).every((g) => !g.stakes && g.on), 'oynanmayanlar sonda');
    const idleNames = r.games.slice(firstIdle).map((g) => g.name);
    assert.deepEqual(idleNames, [...idleNames].sort((a, z) => a.localeCompare(z, 'tr')));
    assert.ok(!r.games.some((g) => g.id === 'deneme'), 'yalnız personele açık, oynanmamış');
    assert.equal(y.on, true);
    await ok(call('POST', '/api/admin/games/game', { id: 'yildiz', status: 'off' }, s));
    try {
      const closed = (await sum()).games.find((g) => g.id === 'yildiz');
      assert.deepEqual([closed.on, closed.stakes], [false, y.stakes]);
    } finally {
      await ok(call('POST', '/api/admin/games/game', { id: 'yildiz', status: 'on' }, s));
    }
    // People by their app ID and name, never our id; the biggest player first.
    const top = r.top[0];
    assert.deepEqual(Object.keys(top).slice(0, 2), ['publicNo', 'name']);
    assert.match(top.publicNo, /^\d+$/);
    assert.ok(r.top.every((p, i) => !i || r.top[i - 1].stakes >= p.stakes));
    assert.ok(!JSON.stringify(r).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/), 'sunucu kimliği yok');
    // The latest calls, 50 a page, newest first.
    assert.equal(r.recent.rows.length, Math.min(50, rows.length));
    assert.equal(r.recent.more, rows.length > 50);
    assert.ok(r.recent.rows.every((x, i) => !i || Date.parse(r.recent.rows[i - 1].at) >= Date.parse(x.at)));
    assert.ok(r.recent.rows.some((x) => x.kind === 'debit') && r.recent.rows.every((x) => ['debit', 'credit', 'rollback', 'refused'].includes(x.kind)));
    if (rows.length > 50) assert.equal((await sum('?page=2')).recent.rows.length, Math.min(50, rows.length - 50));
    // Every period answers, its days in order; yesterday has nothing (the rows are today's).
    for (const p of ['yesterday', '7d', '30d', 'month']) {
      const x = await sum(`?period=${p}`);
      assert.equal(x.period, p);
      assert.ok(Date.parse(x.from) < Date.parse(x.to));
      assert.ok(x.days.length >= 1 && x.days.length <= 31, p);
    }
    const yest = await sum('?period=yesterday');
    assert.deepEqual([yest.totals.stakes, yest.days.length, yest.recent.rows.length], [0, 1, 0]);
    assert.equal((await sum('?period=7d')).days.length, 7);
    assert.equal((await sum('?period=7d')).totals.stakes, r.totals.stakes);
    // A Test hesabı (Canlı ayarlar › test_ids) is apart: out of the real figures, in its own, both in everyone's.
    const no = String(top.publicNo);
    await setLive({ test_ids: no });
    try {
      const real = await sum();
      const test = await sum('?who=test');
      const all = await sum('?who=all');
      assert.equal(real.testIds, 1);
      assert.equal(real.test.stakes, top.stakes);
      assert.equal(real.totals.stakes, Math.round((r.totals.stakes - top.stakes) * 100) / 100);
      assert.deepEqual(test.top.map((p) => p.publicNo), [no]);
      assert.ok(test.recent.rows.every((x) => x.publicNo === no));
      assert.ok(!real.top.some((p) => p.publicNo === no));
      assert.equal(all.totals.stakes, r.totals.stakes);
    } finally {
      await setLive({ test_ids: null });
    }
    for (const qs of ['?period=week', '?period=constructor', '?who=x', '?page=0', '?page=abc']) await refused(call('GET', `/api/admin/games/summary${qs}`, null, s), 400);
  });

  test('finans paneli: kendi anahtarıyla okur ve değiştirir, denetim kaydında panel kullanıcısı', async () => {
    const who = { id: 3, email: 'oyun@panel.test', name: 'Oyun Sorumlusu', role: 'operations_manager' };
    const panel = (method, path, body) =>
      fetch(h.base + path, {
        method,
        headers: { 'content-type': 'application/json', 'x-panel-key': PANEL_KEY, 'x-panel-user': Buffer.from(JSON.stringify(who)).toString('base64url') },
        body: body ? JSON.stringify(body) : undefined,
      }).then(async (r) => [r.status, await r.json()]);
    assert.equal((await ok(panel('GET', '/api/admin/games'))).providers.filter((x) => !['yorunge', 'ruzgar'].includes(x.id)).length, 2);
    await ok(panel('POST', '/api/admin/games/game', { id: 'bulmaca', sort: 9 }));
    const [row] = await q("SELECT detail FROM audit_events WHERE action = 'games.game.update' ORDER BY id DESC LIMIT 1");
    assert.deepEqual(row.detail.panelUser, who);
    assert.deepEqual([row.detail.before.sort, row.detail.after.sort], [1, 9]);
  });

  test('verilerimin kopyası oynadıklarımı taşır; hesap silinince oyun kayıtları gider, defter kalır', async () => {
    const d = await player('Deniz', 1_000);
    const t = tokenOf((await ok(launch(d.session, 'yildiz'))).url);
    await wok(wallet(P, secret, { action: 'debit', token: t, txId: 'dd1', roundId: 'dr1', amount: 100 }));
    await wok(wallet(P, secret, { action: 'credit', token: t, txId: 'dc1', roundId: 'dr1', amount: 40 }));
    const copy = await ok(call('GET', '/api/me/export', null, d.session));
    assert.deepEqual(
      copy.games.apiGames.map((x) => [x.kind, x.txId, x.amount, x.gameCoins, x.coins, x.state]),
      [
        ['debit', 'dd1', 100, 0, 100, 'ok'],
        ['credit', 'dc1', 40, 0, 40, 'ok'],
      ],
    );
    assert.deepEqual(copy.games.apiLaunches.map((x) => [x.provider, x.game]), [[P, 'yildiz']]);
    assert.ok(!JSON.stringify(copy).includes(t), 'belirteç kopyada yok');
    const ledger = (await q('SELECT count(*)::int AS n FROM ledger WHERE user_id = $1', [d.user.id]))[0].n;
    await ok(call('DELETE', '/api/me', null, d.session), 'hesap silme');
    assert.deepEqual(
      [(await q('SELECT count(*)::int AS n FROM game_sessions WHERE user_id = $1', [d.user.id]))[0].n, (await q('SELECT count(*)::int AS n FROM game_wallet_tx WHERE user_id = $1', [d.user.id]))[0].n],
      [0, 0],
    );
    assert.equal((await q('SELECT count(*)::int AS n FROM ledger WHERE user_id = $1', [d.user.id]))[0].n, ledger, 'defter olduğu gibi');
    await wrefused(wallet(P, secret, { action: 'credit', token: t, txId: 'dc2', roundId: 'dr1', amount: 1 }), 403, 'token_invalid');
  });

  // The provider 'bedava' of the two tests below: free at first, open to everyone, with a game of chance open to everyone.
  const setFree = async (body) => call('POST', '/api/admin/games/provider', { id: 'bedava', ...body }, (await adminOf()).session);
  test('sağlayıcıyı jetonla oynanır yapmak ve herkese açmak ayrıca onay istemez', async () => {
    await provider({ id: 'bedava', name: 'Bedava Oyunlar', launchUrl: 'https://free.example.com/?t={token}', money: false, status: 'on' });
    await game({ id: 'kart', provider: 'bedava', code: 'cards', name: 'Kart Oyunu', status: 'on' });
    assert.equal((await ok(setFree({ money: true }))).provider.money, true);
    const [audit] = await q("SELECT detail FROM audit_events WHERE action = 'games.provider.update' AND detail->>'provider' = 'bedava' ORDER BY id DESC LIMIT 1");
    assert.deepEqual([audit.detail.before.money, audit.detail.after.money, audit.detail.after.status], [false, true, 'on']);
  });

  test('jetonla oynanan sağlayıcı kapatılmadan ve süren turları kapanmadan jetonsuz yapılamaz (kazanç ve iade gelemezdi)', async () => {
    const [{ secret: key }] = await q("SELECT secret FROM game_providers WHERE id = 'bedava'");
    const e = await player('Ece', 1_000);
    const t = tokenOf((await ok(launch(e.session, 'kart'))).url);
    const pay = (body) => wok(wallet('bedava', key, { token: t, ...body }), body.txId);
    await pay({ action: 'debit', txId: 'ed1', roundId: 'er1', amount: 100 });
    // Not open: a bet given back, a round closed with a win of 0, a bet older than a day.
    await pay({ action: 'debit', txId: 'ed2', roundId: 'er2', amount: 50 });
    await pay({ action: 'rollback', txId: 'eb2', refTxId: 'ed2' });
    await pay({ action: 'debit', txId: 'ed3', roundId: 'er3', amount: 50 });
    await pay({ action: 'credit', txId: 'ec3', roundId: 'er3', amount: 0 });
    await pay({ action: 'debit', txId: 'ed4', roundId: 'er4', amount: 50 });
    await q("UPDATE game_wallet_tx SET created_at = now() - interval '25 hours' WHERE provider = 'bedava' AND tx_id = 'ed4'");
    const money = async () => (await q("SELECT money FROM game_providers WHERE id = 'bedava'"))[0].money;
    // Still open (to everyone or to staff): a bet in flight would land on a free provider.
    for (const status of ['on', 'staff']) {
      await ok(setFree({ status }));
      await refused(setFree({ money: false }), 409, /önce durumunu Kapalı yapıp kaydedin/);
      await refused(setFree({ money: false, status: 'off' }), 409, /önce durumunu Kapalı yapıp kaydedin/);
    }
    // Closed, with a round still open: its win and its rollback would be refused (wallet_off).
    await ok(setFree({ status: 'off' }));
    const j = await refused(setFree({ money: false, confirm: true }), 409, /son 24 saatte açılıp henüz kapanmamış 1 tur var.*Turlar kapanınca yeniden deneyin/);
    assert.deepEqual([j.code, j.rounds, await money()], ['rounds_open', 1, true]);
    // The round closes (a loss: a win of 0): now it turns free, and says so in its audit row.
    await pay({ action: 'credit', txId: 'ec1', roundId: 'er1', amount: 0 });
    assert.equal((await ok(setFree({ money: false }))).provider.money, false);
    const [audit] = await q("SELECT detail FROM audit_events WHERE action = 'games.provider.update' AND detail->>'provider' = 'bedava' ORDER BY id DESC LIMIT 1");
    assert.deepEqual([audit.detail.before.money, audit.detail.after.money, audit.detail.after.status], [true, false, 'off']);
    // Nothing moved from the refusals: the player's coins are what the bets and the rollback left.
    assert.equal((await me(e.session)).coins, 1_000 - 100 - 50 - 50);
  });
});

describe('API oyunları: TingU', () => {
  const T = 'tingu';
  const KEY = 'K'.repeat(16) + 'k'.repeat(16);
  const IP = '52.76.101.48';
  const GAME_URL = 'https://h5-demo.tingu.net/zeus/index.html?user_id={player}&token={token}&merchant=similar&game_id={game}&language={lang}&show_share=false';
  /** [status, json] of a TingU call, signed with `key` as TingU signs (or as `opts` changes it), from TingU's address. */
  async function tingu(op, fields, { key = KEY, ts = Date.now(), sign = null, ip = IP } = {}) {
    const f = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, String(v)]));
    const r = await fetch(`${h.base}/api/games/wallet/${T}/${op}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-timestamp': String(ts), 'x-sign': sign ?? tinguSignOf(key, String(ts), f), ...(ip ? { 'x-forwarded-for': ip } : {}) },
      body: new URLSearchParams(f).toString(),
    });
    return [r.status, await r.json()];
  }
  const tok = async (p, what = '') => {
    const [st, j] = await p;
    assert.deepEqual([st, j.code, j.message], [200, 200, 'success'], `${what} ${JSON.stringify(j)}`);
    return j.data;
  };
  const tno = async (p, code, message) => {
    const [st, j] = await p;
    assert.deepEqual([st, j.code, j.message, j.data], [200, code, message, null], JSON.stringify(j));
  };
  let u;
  let num;
  let token;
  const bal = (orderId, amount, roundId = '1', extra = {}) => ({ userId: num, gameId: '20004', roomId: '0', roundId, orderId, amount, ...extra });

  test('yönetim: TingU sağlayıcısı, anahtarı TingU’nun (girilir, hiç söylenmez), IP listesi; oyun kendi adresiyle', async () => {
    await setLive({ games_on: 1, games_min_wealth: 2, provider_min_bet: 0, provider_max_bet: 10_000 });
    const s = (await adminOf()).session;
    await refused(call('POST', '/api/admin/games/provider', { id: T, name: 'TingU', kind: 'tingu', launchUrl: 'https://h5-demo.tingu.net/?t={token}', secret: 'kısa' }, s), 400, /Anahtar 16–200/);
    await refused(call('POST', '/api/admin/games/provider', { id: T, name: 'TingU', kind: 'tingu', launchUrl: 'https://h5-demo.tingu.net/?t={token}', ips: ['yok'] }, s), 400, /Geçersiz IP/);
    const made = await provider({ id: T, name: 'TingU', kind: 'tingu', launchUrl: 'https://h5-demo.tingu.net/?t={token}', secret: KEY, ips: [IP, '52.76.7.87'], money: true, status: 'on' });
    assert.deepEqual([made.created, made.secret, made.provider.kind, made.provider.ips], [true, undefined, 'tingu', [IP, '52.76.7.87']]);
    await refused(call('POST', '/api/admin/games/provider', { id: T, kind: 'standard' }, s), 400, /türü değiştirilemez/);
    await refused(call('POST', '/api/admin/games/provider/secret', { id: T }, s), 400, /anahtarı girin/);
    const rot = await ok(call('POST', '/api/admin/games/provider/secret', { id: T, secret: KEY }, s));
    assert.equal(rot.secret, undefined, 'girilen anahtar geri söylenmez');
    const rows = await q("SELECT detail FROM audit_events WHERE action LIKE 'games.provider.%' AND detail->>'provider' = $1", [T]);
    assert.ok(!JSON.stringify(rows).includes(KEY), 'anahtar denetim kaydında yok');
    assert.ok(!JSON.stringify(await ok(call('GET', '/api/admin/games', null, s))).includes(KEY));
    const g = await game({ id: 'zeus', provider: T, code: '20004', name: 'Zeus', category: 'slot', launchUrl: GAME_URL, status: 'on' });
    assert.equal(g.game.launchUrl, GAME_URL);
  });

  test('açılış: oyunun kendi adresi; oyuncu 10 haneli bir sayı, her açılışta aynı, bizim kimliğimiz değil', async () => {
    u = await player('Zeynep', 2_000);
    const r = await ok(launch(u.session, 'zeus'));
    const url = new URL(r.url);
    assert.equal(url.origin + url.pathname, 'https://h5-demo.tingu.net/zeus/index.html');
    const p = Object.fromEntries(url.searchParams);
    assert.deepEqual([p.merchant, p.game_id, p.language, p.show_share], ['similar', '20004', 'tr', 'false']);
    assert.match(p.user_id, /^\d{10}$/);
    num = p.user_id;
    token = p.token;
    assert.equal(new URL((await ok(launch(u.session, 'zeus'))).url).searchParams.get('user_id'), num, 'aynı sayı');
    assert.ok(!r.url.includes(u.user.id));
    const [{ n }] = await q('SELECT count(*)::int AS n FROM game_players WHERE user_id = $1', [u.user.id]);
    assert.equal(n, 1);
  });

  test('userinfo: imza, zaman ve adres denetlenir; sayı, maskeli ad, genel avatar, bakiye', async () => {
    const f = { userId: num, gameId: '20004', token, extra: '' };
    assert.deepEqual(await tok(tingu('userinfo', f)), { id: Number(num), nickname: 'Zey**', avatar: '', balance: 2_000 });
    // A Yalnız yöneticiler game: a Test hesabı (test_ids) gets its userinfo too, as at the launch (TingU, 14 Dec 2026:
    // its tester's userinfo said game_closed). Off the list, closed.
    await q("UPDATE provider_games SET status = 'staff' WHERE id = 'zeus'");
    try {
      await tno(tingu('userinfo', f), 400, 'game_closed');
      const [{ public_no: no }] = await q('SELECT public_no FROM users WHERE id = $1', [u.user.id]);
      await setLive({ test_ids: String(no) });
      assert.equal((await tok(tingu('userinfo', f), 'test hesabı')).balance, 2_000);
    } finally {
      await setLive({ test_ids: null });
      await q("UPDATE provider_games SET status = 'on' WHERE id = 'zeus'");
    }
    await tno(tingu('userinfo', f, { key: 'x'.repeat(32) }), 401, 'bad_signature');
    await tno(tingu('userinfo', f, { ts: Date.now() - 301_000 }), 401, 'bad_timestamp');
    await tno(tingu('userinfo', f, { ip: '1.2.3.4' }), 401, 'bad_signature');
    await tno(tingu('userinfo', f, { ip: null }), 401, 'bad_signature');
    await tno(tingu('userinfo', { ...f, userId: '1000000001' }), 402, 'token_invalid');
    await tno(tingu('userinfo', { ...f, gameId: '20001' }), 402, 'token_invalid');
    await tno(tingu('userinfo', { ...f, token: 'z'.repeat(43) }), 402, 'token_invalid');
    await tno(tingu('userinfo', { userId: num, gameId: '20004' }), 400, 'bad_request');
    // Our own wallet's address takes nothing from a TingU provider, nor TingU's from ours; TingU's barrage is not here.
    await wrefused(wallet(T, KEY, { action: 'balance', token }), 404, 'unknown_provider');
    assert.equal((await fetch(`${h.base}/api/games/wallet/acme/userinfo`, { method: 'POST' })).status, 404);
    assert.equal((await fetch(`${h.base}/api/games/wallet/${T}/barrage`, { method: 'POST' })).status, 404);
  });

  test('balance: eksi tutar harcama, artı tutar normal jeton kazanç; aynı orderId bir kez; yetmezse 403', async () => {
    const a1 = await tok(tingu('balance', bal('o-1', '-300')));
    assert.deepEqual([a1.balance, a1.orderId], [1_700, 'o-1']);
    assert.ok(a1.incrId > 0);
    const again = await tok(tingu('balance', bal('o-1', '-300')));
    assert.equal(again.balance, 1_700, 'tekrarı bir kez düşer');
    assert.ok(again.incrId > a1.incrId, 'incrId hep büyür');
    await tno(tingu('balance', bal('o-1', '-301')), 400, 'tx_conflict');
    const w = await tok(tingu('balance', bal('o-2', '900.00')));
    assert.equal(w.balance, 2_600);
    const [lot] = await q("SELECT channel FROM coin_lots WHERE user_id = $1 AND ref = 'gp:tingu:o-2'", [u.user.id]);
    assert.equal(lot.channel, 'oyun');
    assert.equal((await me(u.session)).coins, 2_600);
    // A bonus on its own round (Fishing Tycoon's lucky cat, its Kumbara): paid when the player ever staked with TingU,
    // under that whole cap (all stakes × 500); someone who never staked there gets nothing.
    assert.equal((await tok(tingu('balance', bal('o-3', '10', '99')))).balance, 2_610);
    await tno(tingu('balance', bal('o-3b', '1000000', '98')), 400, 'win_limit');
    await tno(tingu('balance', bal('o-4', '-9000', '2')), 403, 'insufficient_funds');
    await tno(tingu('balance', bal('o-5', '-1.555', '2')), 400, 'bad_request');
    // A room's round is its own: round 1 of room 5 is not round 1 of room 0 (a bonus round, paid like o-3).
    assert.equal((await tok(tingu('balance', bal('o-6', '10', '1', { roomId: '5' })))).balance, 2_620);
    // Kumbara: yesterday's shots paid in today's new launch, before any shot in it (owners, 17 Dec 2026).
    await ok(launch(u.session, 'zeus'));
    await q("UPDATE game_wallet_tx SET created_at = created_at - interval '3 days' WHERE user_id = $1", [u.user.id]);
    assert.equal((await tok(tingu('balance', bal('o-6b', '9', '97')))).balance, 2_629);
    const fresh = await player('Hiç Oynamamış', 100);
    const fnum = new URL((await ok(launch(fresh.session, 'zeus'))).url).searchParams.get('user_id');
    await tno(tingu('balance', { ...bal('o-6c', '10', '96'), userId: fnum }), 400, 'round_not_found');
    // A player number nobody has, or a game they never opened.
    await tno(tingu('balance', { ...bal('o-7', '-1'), userId: '1000000001' }), 402, 'token_invalid');
    await tno(tingu('balance', { ...bal('o-8', '-1'), gameId: '20001' }), 402, 'token_invalid');
    // Spent coins count for Cömertlik: 1000 in the shop and 300 here, all purchased.
    assert.equal((await me(u.session)).wealthXp, 1_300);
  });

  test('reimburse: harcama geri verilir (bir kez); kazanç ya da bilinmeyen kayıp: kural', async () => {
    await tok(tingu('balance', bal('r-1', '-200', '10')));
    let coins = (await me(u.session)).coins;
    await tok(tingu('reimburse', bal('r-1', '200', '10')), 'harcama iadesi');
    assert.equal((await me(u.session)).coins, coins + 200);
    await tok(tingu('reimburse', bal('r-1', '200', '10')), 'ikincisi bir şey yapmaz');
    assert.equal((await me(u.session)).coins, coins + 200);
    assert.equal((await me(u.session)).wealthXp, 1_300, 'geri verilen harcama Cömertlik’ten düşer');
    // A win that arrived: nothing to do.
    coins = (await me(u.session)).coins;
    await tok(tingu('reimburse', bal('o-2', '900', '1')));
    assert.equal((await me(u.session)).coins, coins);
    // Never seen, with a bet standing in its round: a win that never arrived, paid now (normal coins, under the cap).
    await tok(tingu('balance', bal('r-2', '-100', '11')));
    coins = (await me(u.session)).coins;
    await tok(tingu('reimburse', bal('r-3', '150', '11')));
    assert.equal((await me(u.session)).coins, coins + 150);
    const [row] = await q("SELECT kind, amount FROM game_wallet_tx WHERE provider = $1 AND tx_id = 'r-3'", [T]);
    assert.deepEqual([row.kind, Number(row.amount)], ['credit', 150]);
    // Never seen, no bet in its round: a bet that timed out before it came. Marked; the late copy is refused.
    coins = (await me(u.session)).coins;
    await tok(tingu('reimburse', bal('r-4', '50', '12')));
    await tno(tingu('balance', bal('r-4', '-50', '12')), 400, 'tx_rolled_back');
    assert.equal((await me(u.session)).coins, coins, 'hiçbir şey kımıldamadı');
    assert.deepEqual(await checkMoney(h.sql, { only: ['games'] }), []);
  });

  test('oyun kuruşu: bakiye iki haneli; jeton tam kalır, 1 jetonun altı kuruşta bekler; iade kuruşuyla döner', async () => {
    const coins = async () => (await me(u.session)).coins;
    const cents = async () => Number((await q('SELECT game_cents FROM users WHERE id = $1', [u.user.id]))[0].game_cents);
    const c0 = await coins();
    assert.equal(await cents(), 0);
    // A bet of 2,50: 3 coins, 50 wait.
    assert.equal((await tok(tingu('balance', bal('c-1', '-2.50', '30')))).balance, c0 - 2.5);
    assert.deepEqual([await coins(), await cents()], [c0 - 3, 50]);
    // Wins of 0,37 and 1,25: 87 wait, then 2 whole coins go in as normal coins and 12 wait.
    assert.equal((await tok(tingu('balance', bal('c-2', '0.37', '30')))).balance, c0 - 2.13);
    assert.deepEqual([await coins(), await cents()], [c0 - 3, 87]);
    assert.equal((await tok(tingu('balance', bal('c-3', '1.25', '30')))).balance, c0 - 0.88);
    assert.deepEqual([await coins(), await cents()], [c0 - 1, 12]);
    const [lot] = await q("SELECT channel, amount FROM coin_lots WHERE user_id = $1 AND ref = 'gp:tingu:c-3'", [u.user.id]);
    assert.deepEqual([lot.channel, Number(lot.amount)], ['oyun', 2]);
    // A bet below what waits takes no coin and writes no coin row.
    assert.equal((await tok(tingu('balance', bal('c-4', '-0.10', '31')))).balance, c0 - 0.98);
    assert.deepEqual([await coins(), await cents()], [c0 - 1, 2]);
    assert.equal((await q("SELECT count(*)::int AS n FROM ledger WHERE ref = 'gp:tingu:c-4'"))[0].n, 0);
    // Given back: 0,10 back to what waits.
    await tok(tingu('reimburse', bal('c-4', '0.10', '31')));
    assert.deepEqual([await coins(), await cents()], [c0 - 1, 12]);
    // What a bet left waiting spent since: its whole coin does not come back, its 100 go to what waits instead.
    await tok(tingu('balance', bal('c-5', '-0.95', '32')));
    assert.deepEqual([await coins(), await cents()], [c0 - 2, 17]);
    await tok(tingu('balance', bal('c-6', '-0.17', '33')));
    assert.deepEqual([await coins(), await cents()], [c0 - 2, 0]);
    await tok(tingu('reimburse', bal('c-5', '0.95', '32')));
    assert.deepEqual([await coins(), await cents()], [c0 - 2, 95], 'toplam: 0,12 − 0,17');
    // What waits would pass 99: its whole coin comes as a normal coin (ref …:k).
    await tok(tingu('balance', bal('c-7', '-0.50', '34')));
    await tok(tingu('balance', bal('c-8', '-0.60', '35')));
    assert.deepEqual([await coins(), await cents()], [c0 - 3, 85]);
    await tok(tingu('reimburse', bal('c-7', '0.50', '34')));
    assert.deepEqual([await coins(), await cents()], [c0 - 2, 35]);
    assert.equal((await q("SELECT count(*)::int AS n FROM ledger WHERE user_id = $1 AND ref = 'gp:tingu:c-7:iade:k' AND amount = 1", [u.user.id]))[0].n, 1);
    // The game reads it all with two decimals; the app and everything else whole coins.
    assert.equal((await tok(tingu('userinfo', { userId: num, gameId: '20004', token, extra: '' }))).balance, c0 - 1.65);
    assert.deepEqual(await checkMoney(h.sql, { only: ['games', 'gamecents', 'lots', 'balance', 'chain'] }), []);
  });

  test('bahis basamakları TingU’nun: en düşük ile en yüksek arası her tutar (iki hane) alınır, dışı reddedilir', async () => {
    await setLive({ provider_min_bet: null, provider_max_bet: null });
    await tno(tingu('balance', bal('m-1', '-9.99', '40')), 400, 'bet_limit');
    await tno(tingu('balance', bal('m-2', '-5000.01', '40')), 400, 'bet_limit');
    await tok(tingu('balance', bal('m-3', '-10', '40')), 'en düşük');
    await tok(tingu('balance', bal('m-4', '-12.34', '41')), 'aradaki kuruşlu tutar');
    await setLive({ provider_min_bet: 3, provider_max_bet: 20 });
    await tno(tingu('balance', bal('m-5', '-20.01', '42')), 400, 'bet_limit');
    await tok(tingu('balance', bal('m-6', '-3', '42')), 'panelden değişen en düşük');
    await setLive({ provider_min_bet: 0, provider_max_bet: 10_000 });
    assert.deepEqual(await checkMoney(h.sql, { only: ['games', 'gamecents'] }), []);
  });

  test('kapalıyken yeni harcama yok, süren tur kapanır; süresi dolan açılışta da kazanç gelir', async () => {
    await tok(tingu('balance', bal('k-1', '-100', '20')));
    await setLive({ games_on: 0 });
    await tno(tingu('balance', bal('k-2', '-100', '21')), 400, 'game_closed');
    await tno(tingu('userinfo', { userId: num, gameId: '20004', token, extra: '' }), 400, 'game_closed');
    await tok(tingu('balance', bal('k-3', '120', '20')), 'kapalıyken süren tur');
    await setLive({ games_on: 1 });
    await q("UPDATE game_sessions SET expires_at = now() - interval '1 minute' WHERE user_id = $1", [u.user.id]);
    await tno(tingu('balance', bal('k-4', '-100', '22')), 402, 'token_expired');
    await tno(tingu('userinfo', { userId: num, gameId: '20004', token, extra: '' }), 402, 'token_expired');
  });

  test('hesap silinince oyuncu sayısı da gider; verilerimin kopyasında sayı var', async () => {
    const copy = await ok(call('GET', '/api/me/export', null, u.session));
    assert.deepEqual(copy.games.apiPlayerNumbers.map((x) => [x.provider, x.number]), [[T, num]]);
    assert.equal(copy.account.balances.gameCents, 1, 'oyun kuruşu da kopyada (0,35 + 12 − 12,34)');
    await ok(call('DELETE', '/api/me', null, u.session), 'hesap silme');
    assert.equal((await q('SELECT count(*)::int AS n FROM game_players WHERE user_id = $1', [u.user.id]))[0].n, 0);
    await tno(tingu('balance', bal('z-1', '10', '20')), 402, 'token_invalid');
  });
});
