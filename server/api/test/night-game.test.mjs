// Gecenin oyunu (game-provider-rules.mjs nightGame, game-providers.mjs GET /api/games `night`): the open game most real
// people played in the Turkish day that just ended. People count, not coins or rounds; today's plays, a bet given back and
// test accounts don't; it stays the same all day.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi, rnd } from './harness.mjs';
import { nightDay, nightGame, nightSpan, signatureOf } from '../game-provider-rules.mjs';

describe('Gecenin oyunu: kural', () => {
  test('gün Türkiye saatiyle 00.00’da değişir; ondan önceki 24 saat sayılır', () => {
    const day = nightDay(Date.parse('2026-12-22T21:00:00Z')); // 23 Dec 00.00 in Türkiye
    assert.equal(nightDay(Date.parse('2026-12-22T20:59:59.999Z')), day - 1);
    assert.equal(nightDay(Date.parse('2026-12-23T20:59:59.999Z')), day);
    assert.deepEqual(nightSpan(day).map((d) => d.toISOString()), ['2026-12-21T21:00:00.000Z', '2026-12-22T21:00:00.000Z']);
  });

  test('en çok kişi; eşitlikte ve kimse oynamadıysa sırayla; kapanan oyun seçilmez', () => {
    const ids = ['a', 'b', 'c'];
    for (const day of [0, 1, 2]) assert.equal(nightGame(ids, new Map([['a', 2], ['b', 5]]), day), 'b');
    assert.deepEqual([0, 1, 2].map((d) => nightGame(ids, new Map([['a', 3], ['c', 3]]), d)), ['a', 'c', 'a']);
    assert.deepEqual([0, 1, 2, 3].map((d) => nightGame(ids, new Map(), d)), ['a', 'b', 'c', 'a']);
    assert.equal(nightGame(['a', 'c'], new Map([['a', 1], ['b', 9]]), 0), 'a');
    assert.equal(nightGame([], new Map([['a', 1]]), 0), null);
  });
});

describe('Gecenin oyunu sunucuda', () => {
  const h = startApi();
  const { call, signUp } = h;
  const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
  const ok = async (p) => {
    const [st, j] = await p;
    assert.equal(st, 200, j.error);
    return j;
  };

  test('dün en çok kişinin oynadığı; bugünkü oyun, iade ve test hesabı sayılmaz; gün içinde değişmez', async () => {
    const admin = await h.account('Oyun yöneticisi', 'admin');
    const setLive = async (changes) => {
      const [, view] = await call('GET', '/api/admin/live-settings', null, admin.session);
      await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'gecenin oyunu testi', baseV: view.v, confirm: true }, admin.session));
    };
    await setLive({ games_on: 1, games_min_wealth: 0 });
    const made = await ok(call('POST', '/api/admin/games/provider', { id: 'gece', name: 'Gece', launchUrl: 'https://g.example.com/?t={token}', money: true, status: 'on' }, admin.session));
    const secret = made.secret;
    for (const [id, status] of [['az', 'on'], ['cok', 'on'], ['bugun', 'on'], ['deneme', 'staff']])
      await ok(call('POST', '/api/admin/games/game', { id, provider: 'gece', code: id, name: id, category: 'slot', status }, admin.session));

    const send = async (body) => {
      const text = JSON.stringify(body);
      const ts = String(Math.floor(Date.now() / 1000));
      const r = await fetch(`${h.base}/api/games/wallet/gece`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-timestamp': ts, 'x-signature': signatureOf(secret, ts, text) }, body: text });
      const j = await r.json();
      assert.equal(r.status, 200, JSON.stringify(j));
    };
    let n = 0;
    /** One bet of `p` in `game`, `back`: given back after. Its rows are moved into yesterday unless `today`. */
    const play = async (p, game, { amount = 10, back = false, today = false } = {}) => {
      const t = new URL((await ok(call('POST', '/api/games/launch', { game }, p.session))).url).searchParams.get('t');
      const txId = `n-${++n}`;
      await send({ action: 'debit', token: t, txId, roundId: `r-${n}`, amount });
      if (back) await send({ action: 'rollback', token: t, txId: `b-${n}`, refTxId: txId, roundId: `r-${n}` });
      if (!today) await q('UPDATE game_wallet_tx SET created_at = $2 WHERE tx_id = $1', [txId, new Date(nightSpan(nightDay())[1].getTime() - 3_600_000)]);
    };
    const people = [];
    for (let i = 0; i < 6; i++) {
      const p = await signUp(`Oyuncu ${i}`);
      await ok(call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, p.session));
      people.push(p);
    }
    const [a, b, c, d, e, tester] = people;
    // One person's many big bets are one person; two people win over them.
    for (let i = 0; i < 4; i++) await play(a, 'az', { amount: 100 });
    await play(b, 'cok');
    await play(c, 'cok');
    // Not counted: a bet given back, a Test hesabı, and today's plays.
    await play(d, 'az', { back: true });
    await play(tester, 'az');
    for (const p of [a, b, c, d, e]) await play(p, 'bugun', { today: true });
    const [{ public_no: no }] = await q('SELECT public_no FROM users WHERE id = $1', [tester.user.id]);
    await setLive({ test_ids: String(no) });

    const list = async (p) => ok(call('GET', '/api/games', null, p.session));
    assert.equal((await list(e)).night, 'cok');
    assert.equal((await list(admin)).night, 'cok', 'yönetici de aynısını görür');
    // The same all day, whatever is played now.
    for (const p of [a, d, e]) await play(p, 'az');
    assert.equal((await list(e)).night, 'cok');
    // Closed: the next most played one.
    await q("UPDATE provider_games SET status = 'off' WHERE id = 'cok'");
    assert.equal((await list(e)).night, 'az');
    // Someone the games aren't shown to hears nothing of it (the level rules are as they were).
    await setLive({ games_min_wealth: 10 });
    assert.deepEqual(Object.keys(await list(e)).sort(), ['coins', 'gameCoins', 'games']);
    assert.deepEqual((await list(e)).games, []);
  });
});
