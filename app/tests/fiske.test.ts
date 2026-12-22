// Fiske on the phone (lib/tables/fiske): the numbers it draws by are the server's, the way it plays a shot is the way the
// server worked it out, what the aim line promises is what happens, and a live aim from another phone is read defensively.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { newPeerBudget } from '@/lib/live/peer-budget';
import { parseSignal } from '@/lib/live/room-bus';
import * as board from '@/lib/tables/fiske';
import { liesInRoom, matchText, parseTable, type FiskeEvent, type FiskeTable, type GameTable } from '@/lib/tables/view';
import * as rules from '../../server/api/tables/fiske.mjs';
import * as shots from '../../server/api/tables/fiske-shot.mjs';
import { autoPlay, openTable, start, viewOf } from '../../server/api/tables/rules.mjs';

let last = 11;
const dice = (n: number) => Math.floor(((last = (last * 48_271) % 2_147_483_647) / 2_147_483_647) * n);
type Any = Record<string, any>;
function read(t: Any, seat = 0, over: Any = {}): FiskeTable | null {
  const seats = (t.seats as (string | null)[]).map((s, i) => (s ? { id: s, name: 'Ali Can' } : { bot: true, name: `Bot ${i + 1}` }));
  const raw = { room: 'r1', version: 3, game: 'fiske', opts: t.opts, status: t.status, turn: t.turn, hand: t.hand, scores: t.scores, done: t.done, winners: t.winners, seats, openedBy: 'u1', turnMs: 20_000, leftMs: null, mySeat: seat, ...viewOf(t, seat), ...over };
  return parseTable(JSON.parse(JSON.stringify(raw)), 1_000) as FiskeTable | null;
}
const begin = (seats: number): Any => start(openTable('fiske', { seats }, 'u1'), dice);
describe('fiske: sunucuyla aynı ölçüler', () => {
  test('tahta, pullar, çizgi, süreler', () => {
    const [app, shot, rule]: Any[] = [{ ...board }, { ...shots }, { ...rules }];
    for (const k of ['SIDE', 'PIECE', 'STRIKER', 'POCKET', 'DISK'] as const) assert.equal(app[k], shot[k], k);
    for (const k of ['EACH', 'RED', 'LINE', 'LINE_FROM', 'LINE_TO'] as const) assert.equal(app[k], rule[k], k);
    assert.deepEqual(board.SHOW, rules.SHOW);
    assert.deepEqual(board.HOLES.map((h) => [h.x, h.y]), shots.HOLES);
    const src = (p: string) => readFileSync(new URL(`../../server/api/tables/${p}`, import.meta.url), 'utf8');
    assert.match(src('fiske.mjs'), new RegExp(`const SOFT = ${board.SOFT};`));
    assert.match(src('fiske-shot.mjs'), new RegExp(`const EDGE = ${board.EDGE};`));
  });
  test('kenarlar, çevirme, diskin boş yerleri, başlangıç dizilişi', () => {
    for (const seats of [2, 4]) for (let s = 0; s < seats; s++) assert.equal(board.sideOf(s, seats), rules.sideOf(s, seats));
    for (let k = -4; k < 5; k++) {
      const p = board.turned({ x: 120, y: 730 }, k);
      assert.deepEqual([p.x, p.y], rules.turned([120, 730], k));
    }
    // My own side is at the bottom, whichever seat is mine; the one opposite is at the top.
    for (const seats of [2, 4]) for (let me = 0; me < seats; me++) {
      const turns = board.turnsFor(me, seats);
      assert.equal(board.sideSeen(me, seats, turns), 0);
      assert.equal(board.sideSeen((me + seats / 2) % seats, seats, turns), 2);
    }
    assert.equal(board.sideSeen(1, 4, board.turnsFor(0, 4)), 1, 'sıradaki sağımda');
    for (let i = 0; i < 40; i++) {
      const at = Array.from({ length: 19 }, () => (dice(4) ? [30 + dice(940), 30 + dice(940)] : null));
      const free = board.freeOn(at.map((p) => p && { x: p[0], y: p[1] }));
      assert.deepEqual(free, rules.freeOn(at, 0));
      const x = board.nearestFree(free, 200 + dice(600));
      assert.ok(x >= board.LINE_FROM && x <= board.LINE_TO && (!free.length || free.some(([a, b]) => x >= a - 0.06 && x <= b + 0.06)));
    }
    rules.rack(0).forEach((p: number[], i: number) => assert.ok(Math.hypot(board.RACK[i].x - p[0], board.RACK[i].y - p[1]) < 0.2, `${i}`));
  });
});

describe('fiske: vuruşun oynatılması', () => {
  test('pullar eski yerinden çıkar, sunucunun dediği yerde durur; süre sunucunun beklediği kadar', () => {
    let shown = 0;
    for (const seats of [2, 4]) {
      for (let k = 0; k < 4; k++) {
        let old = begin(seats);
        for (let i = 0; old.status === 'playing'; i++) {
          assert.ok(i < 300);
          const t: Any = autoPlay(old, dice);
          const seat = dice(seats);
          const turns = board.turnsFor(seat, seats);
          const v = read(t, seat);
          const e = v?.pub?.last;
          assert.ok(v?.pub && e, `vuruş ${i}`);
          const was = old.g.at.map((p: number[] | null) => p && board.turned({ x: p[0], y: p[1] }, turns));
          const at = board.before(v.pub, turns);
          for (let j = 0; j < 19; j++) assert.ok((!at[j] && !was[j]) || Math.hypot(at[j]!.x - was[j].x, at[j]!.y - was[j].y) < 0.6, `pul ${j} vuruştan önce`);
          const now = board.seen(v.pub, turns);
          // The red one as the last table had it, unless the striker in a pocket says something else happened too.
          if (e.note !== 'foul') assert.deepEqual(board.redBefore(v.pub), { team: old.g.red.team, wait: old.g.red.wait }, `kırmızı ${i} ${e.note}`);
          const back = new Set(e.back.map((b) => b[0]));
          for (const w of board.waysOf(e, turns)) {
            for (let j = 1; j < w.ms.length; j++) assert.ok(w.ms[j] > w.ms[j - 1], 'zaman hep ileri');
            assert.ok([...w.x, ...w.y].every((q) => q >= 20 && q <= 980));
            assert.ok(w.ms[w.ms.length - 1] <= e.ms + 1);
            const hole = e.sunk.find((s) => s[0] === w.i);
            const [x, y] = [w.x[w.x.length - 1], w.y[w.y.length - 1]];
            if (hole) {
              const h = board.turned(board.HOLES[hole[2]], turns);
              assert.ok(Math.hypot(h.x - x, h.y - y) < 60, 'deliğin ağzında biter');
            } else if (w.i < board.DISK && !back.has(w.i)) assert.ok(now[w.i] && Math.hypot(now[w.i]!.x - x, now[w.i]!.y - y) < 0.8, `pul ${w.i} durduğu yerde`);
          }
          if (t.status === 'playing') assert.equal(board.showMs(e), t.pause, `vuruş ${i}`);
          const line = board.fiskeLine(v);
          assert.ok(!/undefined|null|NaN/.test(line), line);
          shown++;
          old = t;
        }
      }
    }
    assert.ok(shown > 100, `${shown}`);
  });
  test('işaretler arası yol sunucunun fiziğiyle aynı', () => {
    for (const [far, all] of [[400, 0.3], [90, 0.4], [10, 0.05], [700, 0.9]]) {
      for (const part of [0.1, 0.35, 0.8]) assert.ok(Math.abs(board.along(far, all, all * part, shots.SLOW) - shots.along(far, all, all * part)) < 1e-9);
      assert.ok(Math.abs(board.along(far, all, all, shots.SLOW) - far) < 1e-6);
    }
  });
});

describe('fiske: nişan', () => {
  test('çizginin gösterdiği ilk çarpma gerçekten olur', () => {
    let pieces = 0;
    let edges = 0;
    for (let i = 0; i < 300; i++) {
      const at: ({ x: number; y: number } | null)[] = Array(19).fill(null);
      for (let j = 0; j < 5; j++) at[j] = { x: 100 + dice(800), y: 80 + dice(600) };
      if (at.some((p, a) => p && at.some((q, b) => q && a < b && Math.hypot(p.x - q.x, p.y - q.y) < 2 * board.PIECE + 2))) continue;
      const x = board.LINE_FROM + dice(568);
      const a = dice(1_600) / 10 - 80;
      const s = board.sightOf(at, { x, y: board.LINE }, a);
      const d = board.headOf(a);
      const r: Any = shots.shoot(at.map((p) => p && [p.x, p.y]), [x, board.LINE], d.x * 2_600, d.y * 2_600);
      const own: number[] = r.ways.find((w: any) => w[0] === board.DISK)[1];
      // Into a pocket on the way: no hit at all.
      if (r.sunk.some((q: any) => q.i === board.DISK && q.ms === own[own.length - 3]) && own.length === 6) continue;
      assert.ok(Math.hypot(own[4] - s.at.x, own[5] - s.at.y) < 9, `${i}: ${own.slice(3, 6)} / ${JSON.stringify(s)}`);
      if (s.piece === null) edges++;
      else {
        pieces++;
        const way: number[] | undefined = r.ways.find((w: any) => w[0] === s.piece)?.[1];
        // A full hit sends the piece where the short line points.
        if (way && s.full > 0.5 && Math.hypot(way[4] - way[1], way[5] - way[2]) > 60) {
          const far = Math.hypot(way[4] - way[1], way[5] - way[2]);
          assert.ok((way[4] - way[1]) * s.go!.x + (way[5] - way[2]) * s.go!.y > far * 0.97, `${i}`);
        }
      }
    }
    assert.ok(pieces > 60 && edges > 40, `${pieces} ${edges}`);
  });
  test('çekiş: geri çekilen yönün tersine, uzaklık kadar güçlü; azıcık çekiş vuruş değildir', () => {
    assert.deepEqual(board.pullOf(0, 5, 118), { a: 0, p: 0 });
    assert.deepEqual(board.pullOf(0, 118, 118), { a: 0, p: 100 });
    assert.deepEqual(board.pullOf(0, 400, 118), { a: 0, p: 100 });
    const left = board.pullOf(60, 60, 118);
    assert.ok(left.a === -45 && left.p > 50 && left.p < 100);
    assert.equal(board.pullOf(-60, 60, 118).a, 45);
    assert.ok(board.pullOf(0, board.DEAD + 0.1, 118).p >= board.SOFT);
  });
  test('başka telefonun nişanı: yalnız sayılar okunur, bozuğu yok sayılır', () => {
    assert.deepEqual(parseSignal({ t: 'aim', x: 400.5, a: -30, p: 0, extra: 1 }), { t: 'aim', x: 400.5, a: -30, p: 0 });
    for (const bad of [{}, { x: 'a', a: 0, p: 1 }, { x: 400, a: 9_999, p: 1 }, { x: 400, a: 0, p: 101 }, { x: NaN, a: 0, p: 5 }, { x: -1, a: 0, p: 5 }]) assert.equal(parseSignal({ t: 'aim', ...bad }), null);
    const take = newPeerBudget();
    // Ten a second is what a phone sends; a flood is cut.
    let through = 0;
    for (let i = 0; i < 100; i++) if (take('u2', 'aim', i * 100)) through++;
    assert.equal(through, 100);
    through = 0;
    for (let i = 0; i < 1_000; i++) if (take('u3', 'aim', 20_000)) through++;
    assert.ok(through < 40, `${through}`);
  });
});

describe('fiske: sunucunun cevabı', () => {
  test('bozuk parçalar masayı ya da uygulamayı düşürmez', () => {
    let t = begin(2);
    while (!t.g.last || t.status !== 'playing') t = t.status === 'playing' ? autoPlay(t, dice) : begin(2);
    const good = viewOf(t, 0).pub as Any;
    const pub = (x: Any) => read(t, 0, { pub: { ...good, ...x }, mine: null });
    assert.ok(pub({})?.pub?.last);
    for (const x of [{ light: 2 }, { at: [] }, { at: null }, { at: [...good.at.slice(1), [5]] }, { at: [...good.at.slice(1), [5, 2_000]] }, { at: [...good.at.slice(1), 'x'] }]) assert.equal(pub(x), null, JSON.stringify(x));
    // A shot that can't be drawn isn't shown; the board is.
    const e = good.last;
    for (const x of [5, null, { ...e, seat: 2 }, { ...e, ms: -1 }, { ...e, ways: 5 }, { ...e, ways: [[0, [1, 2]]] }, { ...e, ways: [[25, [0, 1, 1]]] }, { ...e, ways: [[0, [5, 1, 1, 2, 1, 1]]] }, { ...e, sunk: [[1, 2, 7]] }, { ...e, hits: 'x' }, { ...e, back: [[19, 1, 1]] }]) {
      const v = pub({ last: x });
      assert.ok(v?.pub && v.pub.last === null, JSON.stringify(x)?.slice(0, 80));
    }
    assert.deepEqual(pub({ red: 'x', n: -2 })?.pub?.red, { team: null, wait: false, back: 0 });
    assert.equal(read({ ...t, seats: [null, null, null] }), null);
  });
  test('kalan pullar, renkler ve yazılar', () => {
    const t = begin(2);
    const v = read(t)!;
    assert.deepEqual([board.leftOf(v.pub!, 0), board.leftOf(v.pub!, 1)], [9, 9]);
    assert.deepEqual([board.kindOf(v.pub!.light, v.pub!), board.kindOf(1 - v.pub!.light, v.pub!)], [0, 1]);
    assert.deepEqual([matchText(v as GameTable), matchText(read(begin(4)) as GameTable)], ['2 kişi', '4 kişi, eşli']);
    assert.deepEqual([liesInRoom('fiske'), liesInRoom('ludo'), liesInRoom('okey')], [true, true, false]);
    const say = (x: Partial<FiskeEvent>) => board.fiskeLine({ ...v, seats: [{ name: 'Ali Can', bot: false }, { name: 'Bot 2', bot: true }], pub: { ...v.pub, last: { seat: 0, note: null, run: 0, back: [], ...x } } } as unknown as FiskeTable);
    assert.equal(say({ note: 'red' }), 'Kırmızı girdi! Şimdi kendi pulunu sok.');
    assert.equal(say({ note: 'red', seat: 1 }), 'Bot 2 kırmızıyı soktu, şimdi kendi pulunu sokmalı.');
    assert.equal(say({ note: 'foul' }), 'Disk deliğe düştü, sıra geçti.');
    assert.equal(say({ note: 'foul', back: [[1, 500, 500]] }), 'Disk deliğe düştü, bir pul geri döndü.');
    assert.deepEqual([say({ run: 1 }), say({ run: 3 })], ['', 'Üst üste 3!']);
  });
});
