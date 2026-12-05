// The "read the room again" packet (live.mjs announceRoom, { type: 'room' }) against a real Postgres and a fake
// LiveKit. Every phone in the room reads the room again on one (the room, its events and its staff: about three
// requests each), so a room hears at most one per ROOM_PACKET_MS: the first at once, all asked for within the window as
// one more at its end, after the last of them. A Patron koltuğu holder's fast combo (each gift extends the sitting) was
// one packet per gift. Another room never waits for this one's window. (harness.mjs runs every other file with 0: each
// one at once.)
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

/** Every call to the fake LiveKit, with when it arrived. */
const lkCalls = [];
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    lkCalls.push({ method: req.url.split('/').pop(), body: JSON.parse(body || '{}'), at: Date.now() });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  });
});
// A port the system gives: a fixed one above 32768 may be an outgoing connection's on Linux.
await new Promise((r) => lk.listen(0, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const GAP = 1500;
const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${lk.address().port}`, ROOM_PACKET_MS: String(GAP) });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(20);
  }
  return false;
};
/** The 'room' packets sent to server room `id` from call `from` on, each with when LiveKit got it. */
const roomPackets = (id, from) =>
  lkCalls
    .slice(from)
    .filter((c) => c.method === 'SendData' && c.body.room === `oda-${id}` && JSON.parse(Buffer.from(c.body.data, 'base64').toString('utf8')).type === 'room');
const openRoom = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Paket ${rnd(2)}` }, owner.session), 'oda')).room.id;

describe("Odayı yeniden okut paketi ('room')", () => {
  test('Patron koltuğu: sahibinin hızlı kombosu pencere başına en çok bir paket; sonuncusu son hediyeden sonra', async () => {
    const owner = await signUp('Kombo Odası');
    const a = await signUp('Kombocu');
    const room = await openRoom(owner);
    // Lv.3, where the Patron koltuğu opens (as boss-seat.test.mjs).
    await h.sql.query('UPDATE users SET room_xp = 10000 WHERE id = $1', [owner.user.id]);
    await ok(call('POST', '/api/rooms/update', { id: room, rules: { bossSeat: true, bossMode: 'auto' } }, owner.session), 'patron koltuğu');
    await h.credit(a.user.id, 50_000);
    const gift = (giftId, count) => ok(call('POST', '/api/gifts/send', { to: owner.user.id, giftId, count, room, ref: rnd(6) }, a.session), `hediye ${giftId}`);
    await gift('h4', 10); // 39.990: sits down
    const sat = (await ok(call('GET', `/api/room?id=${room}`, null, a.session), 'oda')).room.bossSeat;
    assert.equal(sat.holder.id, a.user.id);
    // Quiet for two windows: what sitting down announced is out, the combo starts on a quiet room.
    await sleep(2 * GAP);

    const from = lkCalls.length;
    const N = 12;
    const start = Date.now();
    let lastStart = start;
    for (let i = 0; i < N; i++) {
      lastStart = Date.now();
      await gift('g1', 1); // each one extends the sitting by 10 minutes
    }
    const span = Date.now() - start;
    // The window's end, and a margin: nothing more comes after it.
    await sleep(GAP + 600);
    const got = roomPackets(room, from);
    assert.ok(got.length >= 2, `ilki hemen, kalanı pencerenin sonunda: ${got.length}`);
    assert.ok(got.length <= 1 + Math.ceil(span / GAP), `${N} hediye ${span} ms'de: ${got.length} paket`);
    assert.ok(got[0].at - start < GAP / 2, 'ilk paket hemen gider');
    for (let i = 1; i < got.length; i++) assert.ok(got[i].at - got[i - 1].at >= GAP - 50, `iki paket arası en az ${GAP} ms: ${got[i].at - got[i - 1].at}`);
    assert.ok(got.at(-1).at >= lastStart, 'sonuncusu son hediyeden sonra: telefonlar son hâli okur');

    // What the phones read after it: every extension is in.
    const seen = (await ok(call('GET', `/api/room?id=${room}`, null, owner.session), 'oda')).room.bossSeat;
    assert.equal(seen.spent, 39_990 + N * 10);
    assert.equal(Date.parse(seen.until) - Date.parse(sat.until), N * 10 * 60_000);
  });

  test('başka oda beklemez; sessiz geçen bir pencereden sonraki değişiklik yine hemen gider', async () => {
    const o1 = await signUp('Birinci Oda');
    const o2 = await signUp('İkinci Oda');
    const r1 = await openRoom(o1);
    const r2 = await openRoom(o2);
    const slow = (o, id, on) => ok(call('POST', '/api/rooms/update', { id, rules: { slowMode: on } }, o.session), 'yavaş mod');
    await sleep(GAP + 200);

    let from = lkCalls.length;
    let t = Date.now();
    await slow(o1, r1, true); // at once
    await slow(o1, r1, false); // at the end of r1's window
    await slow(o2, r2, true); // at once: r1's window isn't r2's
    assert.ok(await until(() => roomPackets(r1, from).length === 2, GAP + 1500), 'ikinci değişiklik pencerenin sonunda gider');
    const p1 = roomPackets(r1, from);
    const p2 = roomPackets(r2, from);
    assert.equal(p2.length, 1);
    assert.ok(p2[0].at - t < GAP / 2, 'başka oda hemen duyar');
    assert.ok(p1[0].at - t < GAP / 2, 'ilk değişiklik hemen');
    assert.ok(p1[1].at - p1[0].at >= GAP - 50, 'ikincisi pencerenin sonunda');

    // A whole quiet window: the next change goes at once again, and alone.
    await sleep(GAP + 200);
    from = lkCalls.length;
    t = Date.now();
    await slow(o1, r1, true);
    assert.ok(await until(() => roomPackets(r1, from).length === 1, GAP / 2), 'sessiz pencereden sonra hemen');
    assert.ok(roomPackets(r1, from)[0].at - t < GAP / 2);
    await sleep(GAP + 200);
    assert.equal(roomPackets(r1, from).length, 1, 'tek değişikliğe tek paket');
  });
});
