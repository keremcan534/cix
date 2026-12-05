// Oyun masası on the phone (lib/tables): what the server sends is read defensively, the seats turn the right way, the
// Okey rack never loses a tile, and the server's own views pass through the reader.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { rankText, sortHand, tiltOf } from '@/lib/tables/cards';
import { arrangePairs, arrangeRuns, isOkey, moveOnRack, okeyFace, RACK_ROW, RACK_SLOTS, syncRack, tileName, type Rack } from '@/lib/tables/tiles';
import { GAME_IDS, isMyTurn, isNews, matchText, mayHost, oneAtATime, parseBrief, parsePacket, parseTable, placeOf, resultKey, seatAt, signed, type GameTable } from '@/lib/tables/view';
// The server's rules, pure functions: every view they make has to be readable here.
import { autoPlay, openTable, start, tableOptions, viewOf } from '../../server/api/tables/rules.mjs';

const NOW = 1_000_000;
type Any = Record<string, unknown>;
/** The answer server/api/tables.mjs `shared` + `forSeat` makes, as it comes off the network. */
function wire(t: Any, seat: number, over: Any = {}): Any {
  const seats = t.seats as (string | null)[];
  return JSON.parse(
    JSON.stringify({
      room: 'r1',
      version: 7,
      game: t.game,
      opts: t.opts,
      status: t.status,
      turn: t.turn,
      hand: t.hand,
      scores: t.scores,
      done: t.done,
      winners: t.winners,
      seats: seats.map((s, i) => (s ? { id: s, name: 'A', avatarUrl: null } : { bot: true, name: `Bot ${i + 1}` })),
      openedBy: 'u1',
      turnMs: 20_000,
      leftMs: 12_000,
      mySeat: seat,
      ...viewOf(t, seat),
      ...over,
    }),
  );
}
let seed = 1;
const rnd = (n: number) => {
  seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff;
  return seed % n;
};

describe('masa: sunucunun cevabı', () => {
  for (const game of GAME_IDS) {
    for (const seats of game === 'pisti' ? [2, 4] : [4]) {
      test(`${game} (${seats} kişi): elin her adımı okunur, kimse başkasının elini görmez`, () => {
        let t = start(openTable(game, tableOptions(game, game === 'pisti' ? { seats, to: 0 } : { hands: 3 }), 'u1'), rnd);
        for (let i = 0; i < 400 && t.status === 'playing'; i++) {
          const view = parseTable(wire(t, 0), NOW);
          assert.ok(view, `adım ${i}`);
          assert.equal(view.game, game);
          assert.ok(view.pub);
          assert.deepEqual(view.mine && [...view.mine.hand].sort(), [...t.g.hands[0]].sort());
          const watcher = parseTable(wire(t, -1), NOW);
          assert.equal(watcher?.mine, null);
          t = autoPlay(t, rnd);
        }
        assert.equal(t.status, 'over');
        assert.ok(parseTable(wire(t, 0), NOW));
      });
    }
  }

  test('oturulan, boş ve bot koltuklar; süre bu telefonun saatine çevrilir', () => {
    const t = openTable('okey', tableOptions('okey', {}), 'u1');
    const v = parseTable(wire({ ...t }, 0, { seats: [{ id: 'u1', name: 'Ali', avatarUrl: 'javascript:1' }, null, { bot: true }, { id: 5 }], pub: null, mine: null, leftMs: 4_000 }), NOW);
    assert.deepEqual(v?.seats, [{ id: 'u1', name: 'Ali', avatarUrl: null, bot: false }, null, { id: null, name: 'Bot 3', avatarUrl: null, bot: true }, null]);
    assert.equal(v?.endsAt, NOW + 4_000);
    assert.equal(v?.pub, null);
    assert.equal(parseTable(wire(t, 0, { pub: null, mine: null, leftMs: null }), NOW)?.endsAt, null);
  });

  test('bozuk ya da tanınmayan cevap masa sayılmaz, uygulamayı düşürmez', () => {
    const t = start(openTable('batak', tableOptions('batak', {}), 'u1'), rnd);
    const good = wire(t, 0);
    assert.ok(parseTable(good, NOW));
    const pub = good.pub as Any;
    const bad: unknown[] = [
      null, undefined, 3, 'x', [], {},
      { ...good, game: 'satranç' }, { ...good, game: 'toString' }, { ...good, status: 'x' }, { ...good, version: 'a' }, { ...good, version: -1 },
      { ...good, room: 5 }, { ...good, seats: null }, { ...good, seats: [null] }, { ...good, seats: [null, null] }, { ...good, seats: Array(9).fill(null) },
      { ...good, pub: { ...pub, trick: [{ seat: 9, card: 1 }] } }, { ...good, pub: { ...pub, trick: 5 } }, { ...good, pub: { ...pub, tricks: [0] } },
      { ...good, pub: { ...pub, bids: ['a', 0, 0, 0] } }, { ...good, pub: { ...pub, counts: null } }, { ...good, pub: { ...pub, phase: 'x' } },
    ];
    for (const x of bad) assert.equal(parseTable(x, NOW), null, JSON.stringify(x)?.slice(0, 80));
    // A card that doesn't exist in my own hand: the table is shown, my hand isn't.
    assert.equal(parseTable({ ...good, mine: { hand: [99], legal: [] } }, NOW)?.mine, null);
    // Numbers out of range fall back rather than throw.
    const odd = parseTable({ ...good, turn: 9, mySeat: 8, scores: ['x'], winners: 'x', leftMs: -5, turnMs: 0, opts: null }, NOW);
    assert.deepEqual([odd?.turn, odd?.mySeat, odd?.scores, odd?.winners, odd?.endsAt, odd?.turnMs], [0, -1, [0, 0, 0, 0], [], null, 20_000]);
  });

  test('okey ve pişti: bozuk parçalar', () => {
    const o = wire(start(openTable('okey', tableOptions('okey', {}), 'u1'), rnd), 0);
    const op = o.pub as Any;
    for (const pub of [{ ...op, indicator: 300 }, { ...op, discards: [[], []] }, { ...op, discards: [[], [], [], ['a']] }, { ...op, phase: 'x' }, 5, []]) {
      const v = parseTable({ ...o, pub }, NOW);
      assert.ok(v === null || v.pub === null);
    }
    const finish = parseTable({ ...o, pub: { ...op, finish: { seat: 1, kind: 'sets', okey: true, points: 4, melds: 'x' } } }, NOW);
    assert.deepEqual(finish?.game === 'okey' && finish.pub?.finish, { seat: 1, kind: 'sets', okey: true, points: 4, melds: [] });
    const p = wire(start(openTable('pisti', tableOptions('pisti', {}), 'u1'), rnd), 0);
    const pp = p.pub as Any;
    for (const pub of [{ ...pp, pile: ['x'] }, { ...pp, counts: [1] }, { ...pp, taken: [1] }, { ...pp, pisti: null }]) assert.equal(parseTable({ ...p, pub }, NOW), null);
  });

  test('paket: özet, masa, kapandı; bozuğu yok sayılır', () => {
    assert.deepEqual(parsePacket({ type: 'gtable', room: 'r', version: 5, brief: null }, NOW), { version: 5, brief: null });
    assert.deepEqual(parsePacket({ type: 'gtable', room: 'r', version: 5, brief: { game: 'okey', status: 'waiting', seats: 4, people: 1, openedBy: 'u1' } }, NOW)?.brief, { game: 'okey', status: 'waiting', seats: 4, people: 1, openedBy: 'u1' });
    const t = start(openTable('pisti', tableOptions('pisti', {}), 'u1'), rnd);
    assert.equal(parsePacket({ type: 'gtable', version: 7, table: wire(t, 0) }, NOW)?.table?.game, 'pisti');
    for (const x of [null, 5, {}, { type: 'gift' }, { type: 'gtable' }, { type: 'gtable', version: 'x', brief: null }, { type: 'gtable', version: 3, table: {} }, { type: 'gtable', version: 3 }]) assert.equal(parsePacket(x, NOW), null);
    assert.equal(parseBrief({ game: 'dama', status: 'waiting' }), null);
    // A game this version doesn't know: no table in this room, for this phone.
    assert.deepEqual(parsePacket({ type: 'gtable', version: 5, brief: { game: 'yeni', status: 'waiting' } }, NOW), { version: 5, brief: null });
  });
});

describe('masa: koltuklar ve sıra', () => {
  test('sıradaki oyuncu sağımda oturur; iki kişilikte karşımda', () => {
    assert.deepEqual([0, 1, 2, 3].map((s) => placeOf(s, 0, 4)), ['bottom', 'right', 'top', 'left']);
    assert.deepEqual([0, 1, 2, 3].map((s) => placeOf(s, 2, 4)), ['top', 'left', 'bottom', 'right']);
    assert.deepEqual([placeOf(0, 1, 2), placeOf(1, 1, 2)], ['top', 'bottom']);
    // A watcher sees seat 0 at the bottom.
    assert.equal(placeOf(0, -1, 4), 'bottom');
    for (let me = 0; me < 4; me++) for (let s = 0; s < 4; s++) assert.equal(seatAt(placeOf(s, me, 4), me, 4), s);
    assert.equal(seatAt('left', 0, 2), -1);
  });

  test('sıra bende mi, masayı kim yönetir', () => {
    const base = { status: 'playing', turn: 1, mySeat: 1, openedBy: 'u1', seats: [{ id: 'u1' }, { id: 'u2' }, null, null] } as unknown as GameTable;
    assert.equal(isMyTurn(base), true);
    assert.equal(isMyTurn({ ...base, turn: 0 }), false);
    assert.equal(isMyTurn({ ...base, mySeat: -1, turn: -1 }), false);
    assert.equal(mayHost(base, 'u1', false), true);
    assert.equal(mayHost(base, 'u2', false), false);
    assert.equal(mayHost(base, 'u9', true), true);
    assert.equal(mayHost(base, null, false), false);
    // The opener left: whoever sits first.
    assert.equal(mayHost({ ...base, seats: [null, { id: 'u2' }, null, null] } as unknown as GameTable, 'u2', false), true);
  });

  test('aynı masa ikinci kez gelince masa yeniden çizilmez', () => {
    const t = { version: 7, mySeat: 1, status: 'playing' } as unknown as GameTable;
    // A move's answer after its packet, the 25 s read: the same.
    assert.equal(isNews(t, 7, { ...t }), false);
    assert.equal(isNews(t, 7, { ...t, version: 8 }), true);
    assert.equal(isNews(t, 7, { ...t, version: 6 }), false);
    // Only the brief was known, or I sat down: news.
    assert.equal(isNews(null, 7, { ...t }), true);
    assert.equal(isNews(t, 7, { ...t, mySeat: -1 }), true);
  });

  test('el sonu penceresi biri kalkınca ya da oturunca kapanıp yeniden açılmaz', () => {
    const at = (status: GameTable['status'], hand: number, version: number) => ({ status, hand, version });
    assert.equal(resultKey(null, at('playing', 3, 40)), null);
    const key = resultKey(null, at('over', 3, 41));
    assert.equal(key, '3-41');
    // Someone gets up or sits down while the result is shown: new versions of the same finished hand.
    assert.equal(resultKey(key, at('over', 3, 42)), key);
    assert.equal(resultKey(resultKey(key, at('over', 3, 42)), at('over', 3, 43)), key);
    // The next hand: no result while it is played, then one of its own.
    assert.equal(resultKey(key, at('playing', 4, 44)), null);
    assert.equal(resultKey(null, at('over', 4, 60)), '4-60');
    // A phone that missed the hand in between (in the background) still gets a new one.
    assert.equal(resultKey(key, at('over', 4, 60)), '4-60');
    assert.equal(resultKey('31-9', at('over', 3, 60)), '3-60');
    // A new match starts again at hand 1: hand 1 over again after it was played is a new result.
    const first = resultKey(null, at('over', 1, 10));
    assert.equal(resultKey(resultKey(first, at('playing', 1, 11)), at('over', 1, 30)), '1-30');
    assert.equal(resultKey(key, null), null);
  });

  test('hamleler tek tek gider: cevap gelmeden ikinci dokunuş gönderilmez', async () => {
    const sent: number[] = [];
    let answer: (ok: boolean) => void = () => {};
    const move = oneAtATime((n: number) => {
      sent.push(n);
      return new Promise<boolean>((r) => (answer = r));
    });
    const first = move(1);
    // The pile tapped again before the answer: not sent, and no error to show.
    assert.equal(await move(2), false);
    assert.deepEqual(sent, [1]);
    answer(true);
    assert.equal(await first, true);
    const next = move(3);
    assert.deepEqual(sent, [1, 3]);
    answer(false);
    assert.equal(await next, false);
    // A move that failed on the way lets the next one go.
    let tries = 0;
    const flaky = oneAtATime(async () => {
      if (++tries === 1) throw new Error('ağ');
      return true;
    });
    await assert.rejects(flaky());
    assert.equal(await flaky(), true);
  });

  test('yazılar', () => {
    assert.equal(matchText({ game: 'pisti', to: 0 } as GameTable), 'Tek el');
    assert.equal(matchText({ game: 'pisti', to: 51 } as GameTable), '51 puana');
    assert.equal(matchText({ game: 'okey', hand: 2, hands: 5 } as GameTable), '2. el / 5');
    assert.equal(signed(-5), '−5');
    assert.equal(signed(4), '4');
  });
});

describe('masa: okey ıstakası', () => {
  const tiles = (r: Rack) => r.filter((x): x is number => x !== null).sort((a, b) => a - b);
  const hand = () => {
    const all = Array.from({ length: 106 }, (_, i) => i);
    return Array.from({ length: 15 }, () => all.splice(rnd(all.length), 1)[0]);
  };

  test('dizmek, taşımak ve eşitlemek taş kaybettirmez (300 rastgele el)', () => {
    for (let i = 0; i < 300; i++) {
      const h = hand();
      const okey = okeyFace(rnd(104));
      const sorted = [...h].sort((a, b) => a - b);
      let rack = rnd(2) ? arrangeRuns(h, okey) : arrangePairs(h, okey);
      assert.equal(rack.length, RACK_SLOTS);
      assert.deepEqual(tiles(rack), sorted);
      for (let k = 0; k < 30; k++) rack = moveOnRack(rack, rnd(RACK_SLOTS), rnd(RACK_SLOTS + 2) - 1);
      assert.deepEqual(tiles(rack), sorted);
      const less = h.slice(1);
      assert.deepEqual(tiles(syncRack(rack, less)), [...less].sort((a, b) => a - b));
      const more = [...less, h[0]];
      assert.deepEqual(tiles(syncRack(syncRack(rack, less), more)), sorted);
    }
  });

  test('seri ve grup yan yana gelir, okeyler sonda', () => {
    // Sarı 3-4-5 and 9 in three colours; the okey is mavi 2 (indicator mavi 1).
    const okey = okeyFace(13);
    const h = [4, 2, 3, 8, 21, 34, 14, 50];
    assert.ok(isOkey(14, okey));
    const rack = arrangeRuns(h, okey);
    const row = rack.slice(0, RACK_ROW);
    assert.deepEqual(row.slice(0, 3), [2, 3, 4]);
    assert.deepEqual(row.slice(4, 7), [8, 21, 34]);
    assert.equal(tiles(rack).length, 8);
    assert.equal(rack.filter((x) => x !== null).at(-1), 14);
    assert.match(tileName(14, okey), /okey/);
    assert.equal(tileName(104), 'Sahte okey');
  });

  test('bir seri ve 12 dağınık taş: seri yine ayrı durur', () => {
    // Siyah 9-10-11 (tiles 34, 35, 36) and twelve tiles that make nothing; the okey is kırmızı 13 (indicator kırmızı 12).
    const okey = okeyFace(50);
    const loose = [2, 7, 7 + 52, 16, 21, 23, 24, 27, 30, 31, 42, 45];
    const rack = arrangeRuns([...loose, 34, 35, 36], okey);
    assert.deepEqual(rack.slice(0, 4), [34, 35, 36, null]);
    assert.deepEqual(tiles(rack), [...loose, 34, 35, 36].sort((a, b) => a - b));
  });

  test('gösterge 13 ise okey 1’dir', () => assert.equal(okeyFace(12), 1));
});

describe('masa: kartlar', () => {
  test('el renk renk, koz başta, büyükten küçüğe', () => {
    const hand = sortHand([1, 0, 12, 40, 39, 27], 0);
    assert.deepEqual(hand, [0, 12, 1, 39, 40, 27]);
    assert.equal(rankText(0), 'A');
    assert.equal(rankText(9), '10');
    for (let c = 0; c < 52; c++) assert.ok(Math.abs(tiltOf(c)) <= 10);
  });
});
