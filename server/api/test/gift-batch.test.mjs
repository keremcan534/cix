// One send to many people goes out as one request per person; `batch` ({ id, n }) ties their room packets together, so
// every phone draws one line ("14 kişiye Kahve"; owners, 22 Dec 2026). It is only a mark: no price, count or person
// depends on it, and a wrong or missing one never refuses a gift.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { startApi } from './harness.mjs';

const lkCalls = [];
const LK_PORT = 26000 + (process.pid % 900);
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    lkCalls.push({ method: req.url.split('/').pop(), body: JSON.parse(body || '{}') });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  });
});
await new Promise((r) => lk.listen(LK_PORT, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}`, TEST_TOPUP_DAILY: '100000000' });
const { call, signUp } = h;
const rnd = () => Math.random().toString(36).slice(2, 12);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
/** The room's gift packets since `from`, once there are `n`. */
const gifts = async (from, n) => {
  let list = [];
  for (const end = Date.now() + 4000; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) {
    list = lkCalls
      .slice(from)
      .filter((c) => c.method === 'SendData')
      .map((c) => JSON.parse(Buffer.from(c.body.data, 'base64').toString('utf8')))
      .filter((p) => p.type === 'gift');
    if (list.length >= n) return list;
  }
  return list;
};

let ali, others, room;
const send = (to, extra) => ok(call('POST', '/api/gifts/send', { to: to.user.id, giftId: 'g2', count: 1, room, ref: `toplu-${rnd()}`, ...extra }, ali.session), 'hediye');

describe('toplu gönderim işareti', () => {
  before(async () => {
    ali = await signUp('Toplu Ali');
    others = await Promise.all(['Bir', 'İki', 'Üç'].map((n) => signUp(`Toplu ${n}`)));
    room = (await ok(call('POST', '/api/rooms', { title: 'Toplu oda' }, others[0].session), 'oda')).room.id;
    await ok(call('POST', '/api/wallet/test-topup', { amount: 100_000, ref: `yukle-${rnd()}` }, ali.session), 'yükleme');
  });
  test('bir gönderimin her haberi aynı işareti taşır; jeton kişi başı aynen düşer', async () => {
    const at = lkCalls.length;
    const batch = { id: `parti-${rnd()}`, n: 3 };
    const totals = [];
    for (const o of others) totals.push((await send(o, { batch })).total);
    const list = await gifts(at, 3);
    assert.deepEqual(list.map((p) => p.batch), [batch, batch, batch]);
    assert.deepEqual(list.map((p) => p.to).sort(), others.map((o) => o.user.id).sort());
    assert.ok(totals[0] > 0 && totals.every((t) => t === totals[0]));
  });
  test('işaretsiz (eski sürüm) ya da bozuk işaretli hediye yine gider, işaret odaya geçmez', async () => {
    const at = lkCalls.length;
    const bad = [undefined, null, 'x', [], { id: 'k', n: 3 }, { id: `parti-${rnd()}`, n: 0 }, { id: `parti-${rnd()}`, n: 1.5 }, { id: `parti-${rnd()}`, n: 5000 }, { id: '<b>kötü</b>', n: 2 }];
    for (const batch of bad) await send(others[0], { batch });
    const list = await gifts(at, bad.length);
    assert.equal(list.length, bad.length);
    assert.ok(list.every((p) => !('batch' in p)));
  });
  test('Çantam’dan toplu gönderim de aynı işareti taşır', async () => {
    await h.sql.query('INSERT INTO backpack_items (user_id, gift_id, count) VALUES ($1, $2, 5) ON CONFLICT (user_id, gift_id) DO UPDATE SET count = 5', [ali.user.id, 'g2']);
    const at = lkCalls.length;
    const batch = { id: `parti-${rnd()}`, n: 2 };
    for (const o of others.slice(0, 2)) await ok(call('POST', '/api/backpack/send', { to: o.user.id, giftId: 'g2', count: 1, room, ref: `canta-${rnd()}`, batch }, ali.session), 'çanta');
    assert.deepEqual((await gifts(at, 2)).map((p) => p.batch), [batch, batch]);
  });
});
