/// <reference types="node" />
// A gift to many people looks the same on every phone in the room (owners, 22 Dec 2026: the sender saw "14 kişiye
// Kahve", everyone else one line per person). The server says a gift per person; lib/gift-batch puts one send back
// together before the room draws it.
import { register } from 'node:module';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

const { BATCH_WAIT_MS, LOOSE_WAIT_MS, giftGather } = await import('@/lib/gift-batch');
const { mergeFeed } = await import('@/lib/chat-feed');
type FeedMsg = import('@/lib/chat-feed').FeedMsg;
const read = (p: string) => fs.readFileSync(path.resolve(import.meta.dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');

const PEOPLE = Array.from({ length: 14 }, (_, i) => `u${i + 1}`);
let shown: { from: string; to: string[]; giftId: string; count: number }[];
let gather: ReturnType<typeof giftGather>;
beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  shown = [];
  gather = giftGather();
  gather.draws((from, to, giftId, count) => shown.push({ from, to, giftId, count }));
});
afterEach(() => mock.timers.reset());
const piece = (to: string, batch?: { id: string; n: number }, extra = {}) => gather.add({ from: 'artemis', to: [to], giftId: 'kahve', count: 1, ...(batch && { batch }), ...extra });
/** The lines the room's chat shows for what was drawn, as live-room showGift adds them. */
const lines = () =>
  shown.reduce<FeedMsg[]>(
    (l, g, i) => mergeFeed(l, [{ id: `m${i}`, system: true, text: `x${g.count}`, at: Date.now(), gift: { fromId: g.from, toIds: g.to, emoji: '☕', name: 'Kahve', count: g.count, giftId: g.giftId } }]),
    [],
  );

describe('toplu hediye, odadaki öbür telefonlarda', () => {
  test('14 kişiye gönderim tek satırdır ve son kişi gelir gelmez çıkar', () => {
    PEOPLE.forEach((u) => (piece(u, { id: 'toplu-0001', n: 14 }), mock.timers.tick(150)));
    assert.deepEqual(shown, [{ from: 'artemis', to: PEOPLE, giftId: 'kahve', count: 1 }]);
    assert.equal(lines().length, 1);
    assert.equal(lines()[0].gift!.toIds.length, 14);
  });
  test('yavaş internette araya saniyeler girse de bölünmez', () => {
    PEOPLE.forEach((u, i) => (piece(u, { id: 'toplu-0002', n: 14 }), mock.timers.tick(i === 6 ? 6_000 : 900)));
    assert.equal(shown.length, 1);
  });
  test('aynı kişilere yeniden gönderim aynı satırı ×2 yapar', () => {
    for (const id of ['toplu-0003', 'toplu-0004']) PEOPLE.forEach((u) => piece(u, { id, n: 14 }));
    assert.equal(shown.length, 2);
    assert.equal(lines().length, 1);
    assert.equal(lines()[0].gift!.count, 2);
  });
  test('birine gitmediyse kalanlar yine tek satır, beklemeden sonra', () => {
    PEOPLE.slice(0, 11).forEach((u) => piece(u, { id: 'toplu-0005', n: 14 }));
    mock.timers.tick(BATCH_WAIT_MS - 1);
    assert.equal(shown.length, 0);
    mock.timers.tick(1);
    assert.deepEqual(shown.map((s) => s.to.length), [11]);
  });
  test('tek kişiye hediye hiç beklemez', () => {
    piece('u1', { id: 'tekli-0001', n: 1 });
    assert.deepEqual(shown.map((s) => s.to), [['u1']]);
  });
  test('iki kişinin ya da iki hediyenin gönderimi karışmaz', () => {
    for (const u of PEOPLE.slice(0, 3)) {
      piece(u, { id: 'toplu-0006', n: 3 });
      piece(u, { id: 'toplu-0007', n: 3 }, { from: 'eysan', giftId: 'gul' });
    }
    assert.deepEqual(shown.map((s) => [s.from, s.giftId, s.to.length]), [['artemis', 'kahve', 3], ['eysan', 'gul', 3]]);
  });
  test('aynı haber iki kez gelirse kişi bir kez sayılır', () => {
    piece('u1', { id: 'toplu-0008', n: 2 });
    piece('u1', { id: 'toplu-0008', n: 2 });
    assert.equal(shown.length, 0);
    piece('u2', { id: 'toplu-0008', n: 2 });
    assert.deepEqual(shown.map((s) => s.to), [['u1', 'u2']]);
  });
});

describe('eski sürümden gönderilen (işaretsiz) hediyeler', () => {
  test('art arda gelenler tek satırda toplanır', () => {
    PEOPLE.forEach((u) => (piece(u), mock.timers.tick(200)));
    assert.equal(shown.length, 0);
    mock.timers.tick(LOOSE_WAIT_MS);
    assert.deepEqual(shown.map((s) => s.to.length), [14]);
  });
  test('aynı kişiye tekrar gelen yeni gönderimdir', () => {
    piece('u1');
    piece('u1');
    mock.timers.tick(LOOSE_WAIT_MS);
    assert.deepEqual(shown.map((s) => s.to), [['u1'], ['u1']]);
    assert.equal(lines()[0].gift!.count, 2);
  });
  test('farklı adet ayrı gönderimdir', () => {
    piece('u1');
    piece('u2', undefined, { count: 5 });
    mock.timers.tick(LOOSE_WAIT_MS);
    assert.deepEqual(shown.map((s) => s.count), [1, 5]);
  });
});

describe('oda kapanınca ve arka planda', () => {
  test('odadan çıkınca bekleyenler çizilmez', () => {
    piece('u1');
    gather.clear();
    mock.timers.tick(60_000);
    assert.deepEqual(shown, []);
  });
  test('zamanlayıcı durduysa sıradaki haber gecikmiş gönderimi çizer', () => {
    // The phone's timers stand still in the background; only the clock goes on.
    mock.timers.reset();
    mock.timers.enable({ apis: ['setTimeout'] });
    const clock = mock.method(Date, 'now', () => 2_000_000);
    piece('u1');
    clock.mock.mockImplementation(() => 2_030_000);
    piece('u9', { id: 'tekli-0009', n: 1 }, { from: 'eysan' });
    clock.mock.restore();
    assert.deepEqual(shown.map((s) => s.from), ['artemis', 'eysan']);
  });
});

describe('bağlantılar', () => {
  test('gönderen telefon her isteğe aynı işareti koyar; oda haberi toplayıcıdan geçer', () => {
    const room = read('src/components/room/live-room.tsx');
    assert.match(room, /const batch = \{ id: api\.newRef\(\), n: toIds\.length \};/);
    assert.match(room, /liveBackpackGift\(uid, gift\.id, count, id, batch\)/);
    assert.match(room, /liveGift\(uid, gift\.id, count, id, undefined, gift\.price, batch\)/);
    assert.match(room, /gather\.add\(\{ from, to, giftId: msg\.giftId, count: msg\.count, batch: msg\.batch \}\)/);
  });
});
