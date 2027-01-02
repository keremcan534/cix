// A gift that plays over its receivers (lib/seat-fx; owners, 2 Jan 2027): who gets the video, where and when it hits, the
// server's list, and the mark that waits for the hit (lib/mark-store).
import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { fxFileName, parseFxList } from '@/lib/fx-videos-core';
import { HOLD_MS, hitMarks, holdMarks, marksOf, onMarkNews, putMarks, reportMarkEvent, type MarkEvent } from '@/lib/mark-store';
import { serverNow } from '@/lib/sanction-time';
import { SEAT_FX_MAX, hitAt, seatClip, seatFaces } from '@/lib/seat-fx';

const face = (x: number, size = 52) => ({ x, y: 100, w: size, h: size });

describe('alıcının üstünde oynayan hediye', () => {
  test('4 kişiye kadar mikrofondakilerin hepsinde; 5 kişide, kimse mikrofonda değilken ekranın ortasında', () => {
    assert.equal(SEAT_FX_MAX, 4);
    assert.deepEqual(seatFaces(['a'], [face(0)]), [{ uid: 'a', face: face(0) }]);
    assert.equal(seatFaces(['a', 'b', 'c', 'd'], [0, 1, 2, 3].map((i) => face(i)))?.length, 4);
    assert.equal(seatFaces(['a', 'b', 'c', 'd', 'e'], [0, 1, 2, 3, 4].map((i) => face(i))), null);
    assert.deepEqual(seatFaces(['a', 'b'], [null, face(9)]), [{ uid: 'b', face: face(9) }]);
    assert.equal(seatFaces(['a', 'b'], [null, null]), null);
    assert.equal(seatFaces([], []), null);
  });

  test('yeri: 52 yüzde 150 genişlik, ortası yüzün ortası; çok küçük ve çok büyük yüzde sınırlı', () => {
    const c = seatClip(face(200));
    assert.deepEqual([c.width, c.height], [150, 267]);
    assert.ok(Math.abs(c.left + c.width / 2 - 226) <= 1 && Math.abs(c.top + c.height / 2 - 126) <= 1);
    assert.equal(seatClip(face(0, 20)).width, 96);
    assert.equal(seatClip({ x: 0, y: 0, w: 300, h: 200 }).width, 220);
    assert.equal(seatClip(face(0), 1).height, 150);
  });

  test('çarpma anı: paneldeki, yoksa videonun yaklaşık dörtte üçü; videodan uzun yazılmışsa sayılmaz', () => {
    assert.equal(hitAt(3000, 2200), 2200);
    assert.equal(hitAt(3000), 2190);
    assert.equal(hitAt(3000, 9000), 2190);
    assert.equal(hitAt(0), 0);
  });

  test('sunucunun listesi: at seat ve hit okunur; bozuğu ve hediye olmayanı sayılmaz', () => {
    const row = { kind: 'gift', id: 'a1', url: '/api/fx/g/a1.mp4?v=abcdef', bytes: 10, ms: 3000 };
    const seat = (x: object) => parseFxList([{ ...row, ...x }])![0].seat;
    assert.equal(seat({}), undefined);
    assert.deepEqual(seat({ at: 'seat' }), {});
    assert.deepEqual(seat({ at: 'seat', hit: 2200 }), { hit: 2200 });
    assert.deepEqual(seat({ at: 'seat', hit: '2200' }), {});
    assert.equal(seat({ at: 'kenar', hit: 5 }), undefined);
    assert.equal(seat({ kind: 'entry', at: 'seat' }), undefined);
  });

  test('açılış videosu: hediyenin girdisinden ayrı klip olur, telefondaki kopyadan da aynı okunur; bozuğu hediyeyi bozmaz', () => {
    const open = { url: '/api/fx/o/a1.mp4?v=0123456789ab', bytes: 20, ms: 1800 };
    const gift = { kind: 'gift', id: 'a1', url: '/api/fx/g/a1.mp4?v=abcdef', bytes: 10, ms: 3000, at: 'seat', hit: 2200, open };
    const list = parseFxList([gift, { ...gift, id: 'a2', url: '/api/fx/g/a2.mp4?v=abcdef', at: undefined, layer: 'back', open: undefined }])!;
    assert.deepEqual(list.map((v) => [v.kind, v.id, v.opens, v.seat, v.back]), [['gift', 'a1', true, { hit: 2200 }, undefined], ['open', 'a1', undefined, undefined, undefined], ['gift', 'a2', undefined, undefined, true]]);
    assert.equal(fxFileName(list[1]), 'o-a1-0123456789ab.mp4');
    assert.deepEqual(parseFxList(JSON.parse(JSON.stringify(list))), list);
    for (const bad of [{ ...open, url: 'https://x/y.mp4' }, { ...open, bytes: 0 }, 'x']) assert.deepEqual(parseFxList([{ ...gift, open: bad }])!.map((v) => [v.kind, v.opens]), [['gift', undefined]]);
    assert.equal(parseFxList([{ ...gift, at: undefined }])!.length, 1, 'ortada oynayan hediyede açılış yok');
  });
});

describe('iz, hediye çarpınca', () => {
  afterEach(() => mock.timers.reset());
  let n = 0;
  const leave = (to: string, gift = 'k1'): MarkEvent => ({ room: 'o', eventId: ++n, from: 'x', to, news: { role: 'leave', kind: 'kaka', gift, emoji: '💩', until: Date.now() + 3_600_000, minutes: 60 } });
  const brief = (to: string, kind = 'kaka'): MarkEvent => ({ room: 'o', eventId: ++n, from: 'x', to, news: { role: 'brief', kind, gift: 'k1', emoji: '💩', seconds: 10 } });

  test('bekleyen iz çarpınca yapışır, sohbet satırı hemen gelir; başka hediyeninki beklemez', () => {
    const off = holdMarks((e) => e.news.gift === 'k1');
    const lines: number[] = [];
    const unsub = onMarkNews((e) => lines.push(e.eventId));
    const a = leave('h1');
    reportMarkEvent(a);
    assert.deepEqual([marksOf('h1').length, lines], [0, [a.eventId]]);
    hitMarks('k9', ['h1']);
    assert.equal(marksOf('h1').length, 0);
    hitMarks('k1', ['h1', null]);
    assert.equal(marksOf('h1').length, 1);
    // My own send draws before the server's word: it came just after the hit.
    hitMarks('k1', ['h2']);
    reportMarkEvent(leave('h2'));
    assert.equal(marksOf('h2').length, 1);
    reportMarkEvent(leave('h3', 'p8'));
    assert.equal(marksOf('h3').length, 1);
    unsub();
    off();
  });

  test('hiç oynamayan hediyenin izi sonunda yapışır; oda gidince hemen', () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    const off = holdMarks(() => true);
    reportMarkEvent(leave('t1'));
    mock.timers.tick(HOLD_MS - 1);
    assert.equal(marksOf('t1').length, 0);
    mock.timers.tick(1);
    assert.equal(marksOf('t1').length, 1);
    reportMarkEvent(leave('t2'));
    off();
    assert.equal(marksOf('t2').length, 1);
  });

  test('10 saniyelik iz: süresi yapışınca başlar, izsiz okuma silmez, izli okuma yerine geçer', () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    const off = holdMarks(() => true);
    reportMarkEvent(brief('b1', 'kirik-cam'));
    mock.timers.tick(5000);
    hitMarks('k1', ['b1']);
    const [m] = marksOf('b1');
    assert.equal(m.brief, true);
    assert.ok(Math.abs(m.until - serverNow() - 10_000) < 50, `${m.until - serverNow()}`);
    mock.timers.tick(1000);
    putMarks('b1', []);
    assert.equal(marksOf('b1').length, 1, 'sunucu bu izi bilmez');
    putMarks('b1', [{ kind: 'kaka', gift: 'k1', emoji: '💩', until: Date.now() + 60_000 }]);
    assert.deepEqual(marksOf('b1').map((x) => x.kind), ['kaka']);
    off();
  });
});
