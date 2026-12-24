// Şanslı hediye on an iPhone (lucky.mjs luckyFor; owners, 24 Dec 2026): off in the first App Store version. The same
// person on Android has it as before; on an iPhone there is no config field, no package, and a send moves nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const IPHONE = 'SimilarClub/106 CFNetwork/3860.700.1 Darwin/25.6.0';
const ANDROID = 'okhttp/4.12.0';
const ask = async (ua, method, path, body, session) => {
  const r = await fetch(`${h.base}${path}`, {
    method,
    headers: { 'user-agent': ua, 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return [r.status, await r.json()];
};

test('Şanslı açıkken iPhone’da kapalı, Android’de aynen açık', async () => {
  const a = await h.signUp('Telefonlu Gönderen');
  const b = await h.signUp('Telefonlu Alan');
  await h.sql.query("UPDATE users SET birth_date = '1990-01-01' WHERE id = $1", [a.user.id]);
  assert.equal((await h.call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, a.session))[0], 200);
  await h.setLive({ lucky_gifts_on: 1, lucky_min_wealth: 0 });
  const coins = async () => (await h.call('GET', '/api/me', null, a.session))[1].user.coins;
  const body = () => ({ giftId: 'lk1', to: [b.user.id], count: 1, ref: rnd(8) });

  assert.equal('luckyGifts' in (await ask(IPHONE, 'GET', '/api/config'))[1], false);
  assert.deepEqual((await ask(IPHONE, 'GET', '/api/lucky', null, a.session))[1], { version: 0, active: false, gifts: [] });
  const [st, j] = await ask(IPHONE, 'POST', '/api/lucky/send', body(), a.session);
  assert.deepEqual([st, j.code], [409, 'lucky_closed']);
  assert.equal(await coins(), 1000, 'iPhone’dan gönderim jeton düşürmez');

  assert.equal((await ask(ANDROID, 'GET', '/api/config'))[1].luckyGifts, true);
  const [, info] = await ask(ANDROID, 'GET', '/api/lucky', null, a.session);
  assert.deepEqual([info.active, info.gifts.length], [true, 4]);
  const [ok, sent] = await ask(ANDROID, 'POST', '/api/lucky/send', body(), a.session);
  assert.equal(ok, 200, JSON.stringify(sent));
});
