// Kazanç duyurusu (win-news.mjs, win-news-rules.mjs) against a real Postgres and a fake LiveKit: a big Şanslı win and a
// room's rocket launch go, once, to every live line opened with ?wins=1 (the winner's own too) whose owner is of the
// winner's country (a launch: the room owner's) and in no block with the winner; an older app's line never gets one.
// Both floors of a Şanslı win, the switches, a hidden name ("Bir kullanıcı"), a Test hesabı (never announced), a room
// named only when anyone could see them in it; a rocket only from a room anyone may enter. The game wins:
// game-providers.test.mjs "kazanç duyurusu".
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { openLine } from './win-line.mjs';
import { ODDS_TOTAL } from '../lucky-rules.mjs';
import { DEFAULTS } from '../live-registry.mjs';
import { WIN_NEWS_AMOUNTS, gameMult, gameWinNews, luckyWinNews, rocketNews } from '../win-news-rules.mjs';

const LK_PORT = 27000 + ((process.pid + 450) % 900);
const lk = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => res.writeHead(200, { 'content-type': 'application/json' }).end('{}'));
});
await new Promise((r) => lk.listen(LK_PORT, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

// Sure wins (×100 every time) make the announcements testable: far above the server's own return cap.
const h = startApi({ LUCKY_MAX_RETURN_PCT: '100000', LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}`, ROCKET_SWEEP_MS: '200', ROCKET_GRACE_S: '1', TEST_TOPUP_DAILY: '10000000' });
const { call, signUp } = h;
const q = async (s, p) => (await h.sql.query(s, p)).rows;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const topUp = async (s, coins) => {
  for (let n = 0; n < coins; n += 10_000) await ok(call('POST', '/api/wallet/test-topup', { amount: 10_000, ref: rnd(6) }, s.session), 'yükleme');
};
const send = (s, to, room = null) => ok(call('POST', '/api/lucky/send', { giftId: 'lk3', to: [to.user.id], count: 1, ref: rnd(8), ...(room ? { room } : {}) }, s.session), 'şanslı');

describe('Kazanç duyurusu: kurallar (saf)', () => {
  const s = { winNewsOn: 1, winNewsLuckyMinX: 50, winNewsLuckyMinCoins: 10_000, winNewsGamesOn: 1, winNewsGamesMinCoins: 10_000, winNewsRocketOn: 1, winNewsRocketMinLevel: 2 };
  test('Şanslı: kat ve jeton birlikte; oyun ve roket kendi anahtarı ve eşiğiyle; ana anahtar hepsini kapatır', () => {
    assert.equal(luckyWinNews({ best: 50, payout: 25_000 }, s), true);
    assert.equal(luckyWinNews({ best: 200, payout: 4_000 }, s), false, 'ucuz paketin büyük katı');
    assert.equal(luckyWinNews({ best: 20, payout: 20_000 }, s), false, 'kat altı');
    assert.equal(luckyWinNews({ best: 50, payout: 25_000 }, { ...s, winNewsOn: 0 }), false);
    assert.equal(gameWinNews(10_000, s), true);
    assert.equal(gameWinNews(9_999, s), false);
    assert.equal(gameWinNews(50_000, { ...s, winNewsGamesOn: 0 }), false);
    assert.equal(rocketNews(2, s), true);
    assert.equal(rocketNews(1, s), false);
    assert.equal(rocketNews(5, { ...s, winNewsRocketOn: 0 }), false);
    assert.equal(rocketNews(5, { ...s, winNewsOn: 0 }), false);
  });
  test('oyun katı: kazanç / bahis, tam sayı; ×2 altı ya da bilinmeyen bahis: yok', () => {
    assert.equal(gameMult(25_000, 1_000), 25);
    assert.equal(gameMult(1_999, 1_000), null);
    assert.equal(gameMult(5_000, 0), null);
    assert.equal(gameMult(5_000, null), null);
  });
  test('varsayılanlar: açık; Şanslı 50 kat ve 10.000 jeton; oyun 10.000; roket her seviye', () => {
    assert.deepEqual(
      Object.keys(WIN_NEWS_AMOUNTS).map((k) => [k, DEFAULTS[k]]),
      [
        ['win_news_on', 1],
        ['win_news_lucky_min_x', 50],
        ['win_news_lucky_min_coins', 10_000],
        ['win_news_games_on', 1],
        ['win_news_games_min_coins', 10_000],
        ['win_news_rocket_on', 1],
        ['win_news_rocket_min_level', 1],
      ],
    );
  });
});

describe('Kazanç duyurusu', () => {
  let admin;
  let winner;
  let to;
  let watcher;
  before(async () => {
    admin = await h.account('Duyuru Yöneticisi', 'admin');
    await h.setLive({ lucky_gifts_on: 1, lucky_min_wealth: 0 });
    const [, cur] = await call('GET', '/api/admin/lucky', null, admin.session);
    const config = structuredClone(cur.config);
    config.gifts.find((g) => g.id === 'lk3').tiers = [
      { mult: 0, weight: 0 },
      { mult: 100, weight: ODDS_TOTAL },
    ];
    await ok(call('POST', '/api/admin/lucky/config', { config, version: cur.version }, admin.session), 'şanslı ayarı');
    winner = await signUp('Kazanan Deniz');
    to = await signUp('Alan Ece');
    watcher = await signUp('İzleyen Mert');
    await topUp(winner, 20_000);
  });

  test('büyük Şanslı kazancı herkese (kazananın kendisine de) bir kez gider; eski uygulamanın hattına gitmez', async () => {
    const line = await openLine(h, watcher.session);
    const mine = await openLine(h, winner.session);
    const old = await openLine(h, watcher.session, 'global=1');
    const { send: s } = await send(winner, to);
    const [w] = await line.wins();
    assert.deepEqual(w, {
      type: 'win',
      id: `l${s.id}`,
      kind: 'gift',
      from: { id: winner.user.id, name: 'Kazanan Deniz', avatar: null },
      gift: { id: 'lk3', name: 'Altın Nal', emoji: w.gift.emoji, icon: null },
      game: null,
      mult: 100,
      coins: 50_000,
      level: null,
      room: null,
    });
    assert.equal((await mine.wins()).length, 1, 'kazananın telefonu da gösterir');
    assert.deepEqual(await old.wins(), [], 'wins=1 istemeyen hat');
    for (const l of [line, mine, old]) l.close();
  });

  test('eşikler ve anahtar: altında ya da kapalıyken gitmez', async () => {
    const line = await openLine(h, watcher.session);
    try {
      await h.setLive({ win_news_lucky_min_coins: 60_000 });
      await send(winner, to);
      assert.deepEqual(await line.wins(), [], 'jeton altı');
      await h.setLive({ win_news_lucky_min_coins: null, win_news_lucky_min_x: 200 });
      await send(winner, to);
      assert.deepEqual(await line.wins(), [], 'kat altı');
      await h.setLive({ win_news_lucky_min_x: null, win_news_on: 0 });
      await send(winner, to);
      assert.deepEqual(await line.wins(), [], 'kapalı');
      await h.setLive({ win_news_on: null });
      await send(winner, to);
      assert.equal((await line.wins()).length, 1, 'yeniden açık');
    } finally {
      line.close();
    }
  });

  test('gizli ad "Bir kullanıcı"; engel ve başka ülke duymaz; test hesabı duyurulmaz', async () => {
    const line = await openLine(h, watcher.session);
    const az = await signUp('Bakü İzleyici');
    await q("INSERT INTO profile_extras (user_id, country) VALUES ($1, 'AZ') ON CONFLICT (user_id) DO UPDATE SET country = 'AZ'", [az.user.id]);
    const far = await openLine(h, az.session);
    try {
      await q('INSERT INTO privacy_settings (user_id, global_hide_name) VALUES ($1, true) ON CONFLICT (user_id) DO UPDATE SET global_hide_name = true', [winner.user.id]);
      await send(winner, to);
      const [w] = await line.wins();
      assert.deepEqual(w.from, { id: null, name: null, avatar: null });
      assert.deepEqual(await far.wins(), [], 'başka ülke');
      await q('UPDATE privacy_settings SET global_hide_name = false WHERE user_id = $1', [winner.user.id]);

      await q('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [watcher.user.id, winner.user.id]);
      await send(winner, to);
      assert.deepEqual(await line.wins(), [], 'engellediğim');
      await q('DELETE FROM blocks WHERE blocker = $1', [watcher.user.id]);

      const [{ public_no: no }] = await q('SELECT public_no FROM users WHERE id = $1', [winner.user.id]);
      await h.setLive({ test_ids: String(no) });
      await send(winner, to);
      assert.deepEqual(await line.wins(), [], 'test hesabı');
      await h.setLive({ test_ids: null });
    } finally {
      line.close();
      far.close();
    }
  });

  test('oda: herkesin girebildiği odadaysa adı gider; şifreliyse gitmez', async () => {
    const owner = await signUp('Oda Sahibi');
    const room = (await ok(call('POST', '/api/rooms', { title: 'Gece Sohbeti' }, owner.session), 'oda')).room.id;
    const line = await openLine(h, watcher.session);
    try {
      await send(winner, to, room);
      const [w] = await line.wins();
      assert.deepEqual(w.room, { id: room, title: 'Gece Sohbeti' });
      await q("UPDATE rooms SET password_hash = 'x' WHERE id = $1", [room]);
      await send(winner, to, room);
      const [w2] = await line.wins();
      assert.equal(w2.room, null, 'şifreli oda adı gitmez');
    } finally {
      line.close();
    }
  });

  test('roket patlayınca bütün odalara: oda ve seviye; roket anahtarı kapalıyken gitmez', async () => {
    const SMALL = { enabled: true, levels: [1_000, 2_000, 3_000, 4_000, 5_000].map((goal) => ({ goal, prizes: [{ kind: 'coins', amount: 100, winners: 1 }] })) };
    const view = await ok(call('GET', '/api/admin/rocket', null, admin.session), 'roket');
    await ok(call('POST', '/api/admin/rocket/config', { config: SMALL, version: view.version }, admin.session), 'roket ayarı');
    const owner = await signUp('Roket Sahibi');
    const room = (await ok(call('POST', '/api/rooms', { title: 'Roket Odası' }, owner.session), 'oda')).room.id;
    const donor = await signUp('Bağışçı');
    await topUp(donor, 10_000);
    const line = await openLine(h, watcher.session);
    try {
      for (const n of [1, 2]) await ok(call('POST', '/api/gifts/send', { to: owner.user.id, giftId: 'g5', count: 1, room, ref: rnd(6) }, donor.session), `hediye ${n}`);
      const w = await line.next('win');
      assert.deepEqual(w, { type: 'win', id: w.id, kind: 'rocket', from: null, gift: null, game: null, mult: null, coins: 0, level: 1, room: { id: room, title: 'Roket Odası' } });
      assert.match(w.id, /^r\d+$/);
      await h.setLive({ win_news_rocket_on: 0 });
      await ok(call('POST', '/api/gifts/send', { to: owner.user.id, giftId: 'g5', count: 5, room, ref: rnd(6) }, donor.session), 'hediye 2');
      assert.ok((await q('SELECT count(*)::int AS n FROM room_rocket_launches WHERE room_id = $1', [room]))[0].n >= 2, 'ikinci seviye kalktı');
      assert.deepEqual(await line.wins(), [], 'roket duyurusu kapalı');
    } finally {
      await h.setLive({ win_news_rocket_on: null }).catch(() => {});
      line.close();
    }
  });
});
