// Oyun masası on the phone (lib/tables): what the server sends is read defensively, the seats turn the right way, the
// Okey rack never loses a tile, and the server's own views pass through the reader.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { rankText, sortHand, tiltOf } from '@/lib/tables/cards';
import * as board from '@/lib/tables/ludo';
import { chatUnder, roomRow } from '@/lib/tables/room-row';
import { arrangePairs, arrangeRuns, isOkey, moveOnRack, okeyFace, RACK_ROW, RACK_SLOTS, syncRack, tileName, type Rack } from '@/lib/tables/tiles';
import { GAME_IDS, GAME_NAME, isMyTurn, isNews, isSameTable, liesInRoom, matchText, mayHost, oneAtATime, parseBrief, parsePacket, parseTable, placeOf, resultKey, seatAt, signed, type GameTable, type LudoEvent, type LudoTable } from '@/lib/tables/view';
// The server's rules, pure functions: every view they make has to be readable here.
import * as rules from '../../server/api/tables/ludo.mjs';
import { autoPlay, openTable, start, TABLE_GAMES, tableOptions, viewOf } from '../../server/api/tables/rules.mjs';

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
    for (const seats of game === 'pisti' || liesInRoom(game) ? [2, 4] : [4]) {
      test(`${game} (${seats} kişi): elin her adımı okunur, kimse başkasının elini görmez`, () => {
        const options = game === 'pisti' ? { seats, to: 0 } : game === 'ludo' ? { seats, pieces: 2 } : game === 'fiske' ? { seats } : { hands: 3 };
        let t = start(openTable(game, tableOptions(game, options), 'u1'), rnd);
        // Ludo has a die for every move: far more steps than a hand of cards.
        for (let i = 0; i < 4_000 && t.status === 'playing'; i++) {
          const view = parseTable(wire(t, 0), NOW);
          assert.ok(view, `adım ${i}`);
          assert.equal(view.game, game);
          assert.ok(view.pub);
          // Nothing is hidden in Ludo and Fiske: no hand of one's own.
          assert.deepEqual(view.mine && [...view.mine.hand].sort(), liesInRoom(game) ? null : [...t.g.hands[0]].sort());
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

  test('ludo: bozuk parçalar', () => {
    const l = wire(start(openTable('ludo', tableOptions('ludo', { seats: 2, pieces: 2 }), 'u1'), rnd), 0);
    const lp = l.pub as Any;
    assert.ok(parseTable(l, NOW));
    const bad = [{ colors: [0] }, { colors: [0, 0] }, { colors: [0, 9] }, { pieces: null }, { pieces: [[-1, -1]] }, { pieces: [[-1, -1], [-1]] }, { pieces: [[-1, -1], [-2, 0]] }, { pieces: [[-1, 57], [-1, -1]] }, { phase: 'x' }];
    for (const x of bad) assert.equal(parseTable({ ...l, pub: { ...lp, ...x } }, NOW), null, JSON.stringify(x));
    // Three can't sit at it.
    assert.equal(parseTable({ ...l, seats: [null, null, null] }, NOW), null);
    const read = (last: unknown) => {
      const t = parseTable({ ...l, pub: { ...lp, last } }, NOW);
      return t?.game === 'ludo' ? t.pub?.last : undefined;
    };
    const e = { n: 3, seat: 1, die: 4, rolled: true, piece: 0, from: 6, via: 10, to: 13, captured: [{ seat: 0, piece: 1, from: 39 }], note: null };
    assert.deepEqual(read(e), e);
    // An event that can't be read isn't shown; one whose move can't be is only a throw.
    for (const x of [null, 5, { ...e, die: 7 }, { ...e, seat: 2 }, { ...e, n: 0 }]) assert.equal(read(x), null);
    for (const x of [{ ...e, piece: 5 }, { ...e, to: 60 }]) assert.deepEqual(read(x), { ...e, piece: null, from: null, via: null, to: null, captured: [] });
    assert.deepEqual(read({ ...e, via: 70, captured: [{ seat: 5 }, 'x'], note: 'x' }), { ...e, via: null, captured: [], note: null });
  });

  test('paket: özet, masa, kapandı; bozuğu yok sayılır', () => {
    assert.deepEqual(parsePacket({ type: 'gtable', room: 'r', version: 5, brief: null }, NOW), { version: 5, brief: null });
    assert.deepEqual(parsePacket({ type: 'gtable', room: 'r', version: 5, brief: { game: 'okey', status: 'waiting', seats: 4, people: 1, openedBy: 'u1' } }, NOW)?.brief, { game: 'okey', status: 'waiting', seats: 4, people: 1, openedBy: 'u1' });
    const t = start(openTable('pisti', tableOptions('pisti', {}), 'u1'), rnd);
    assert.equal(parsePacket({ type: 'gtable', version: 7, table: wire(t, 0) }, NOW)?.table?.game, 'pisti');
    for (const x of [null, 5, {}, { type: 'gift' }, { type: 'gtable' }, { type: 'gtable', version: 'x', brief: null }, { type: 'gtable', version: 3, table: {} }, { type: 'gtable', version: 3 }]) assert.equal(parsePacket(x, NOW), null);
    assert.equal(parseBrief({ game: 'dama', status: 'waiting' }), null);
    // The next table's brief over a finished one: the old board goes, the same table's stays.
    const old = { game: 'pisti', status: 'over' } as unknown as GameTable;
    const brief = (game: string, status: string) => parseBrief({ game, status, seats: 4, people: 1, openedBy: 'u1' })!;
    assert.equal(isSameTable(old, brief('pisti', 'waiting')), false);
    assert.equal(isSameTable(old, brief('okey', 'playing')), false);
    assert.equal(isSameTable({ ...old, status: 'waiting' } as GameTable, brief('pisti', 'waiting')), true);
    assert.equal(isSameTable({ ...old, status: 'waiting' } as GameTable, brief('pisti', 'playing')), true);
    assert.equal(isSameTable(null, brief('pisti', 'playing')), false);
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
    assert.equal(matchText({ game: 'ludo', pieces: 2 } as GameTable), 'Hızlı, 2 pul');
    assert.equal(matchText({ game: 'ludo', pieces: 4 } as GameTable), 'Klasik, 4 pul');
    assert.equal(signed(-5), '−5');
    assert.equal(signed(4), '4');
  });
});

describe('masa: ludo odanın içinde', () => {
  const src = (p: string) => readFileSync(new URL(`../src/components/${p}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

  test('masa tahtanın bittiği yerde biter; sohbet ve emoji ekranı onun altından başlar', () => {
    const room = src('room/live-room.tsx');
    assert.match(room, /under=\{Math\.max\(0, tableEnd - insets\.top - headerH\)\}/);
    assert.match(room, /onEnd=\{setTableEnd\}/);
    const stage = src('room/fit-stage.tsx');
    assert.match(stage, /const from = Math\.max\(line, under\);/);
    assert.match(stage, /bottom: 0, top: from \}\}>\{overlay\}/);
  });

  test('oyuncunun emojisi mikrofonu olmasa da gider; yazması kapalıysa gitmez', () => {
    const room = src('room/live-room.tsx');
    assert.match(room, /const faceShown = \(\) => amSeated \|\| \(tableOpen && atTableOf\(id\)\);/);
    assert.match(room, /if \(faceShown\(\)\) \{\s+if \(!amSeated && chatBlocked\) return/);
  });

  test('masadaki yer kimin emojisini göstereceğini bilir: ben "me", ötekiler kendi kimliği, bot hiç', () => {
    const kit = src('tables/kit.tsx');
    assert.match(kit, /uid: !s \|\| s\.bot \? null : seat === t\.mySeat \? 'me' : s\.id,/);
    assert.match(kit, /a\.v\.uid === b\.v\.uid/);
  });
});

describe('masa: ludo tahtası', () => {
  const { BASE, FLIGHT, GRID, HOME, LAST, LOOP, SHOW } = board;
  const near = (a: number, b: number, by = 1e-6) => Math.abs(a - b) <= by;
  const event = (x: Partial<LudoEvent>): LudoEvent => ({ n: 1, seat: 0, die: 3, rolled: true, piece: null, from: null, via: null, to: null, captured: [], note: null, ...x });

  test('sayılar sunucununkilerle aynı; uygulama sunucunun bütün oyunlarını tanır', () => {
    assert.deepEqual([board.LOOP, board.LAST, board.HOME, board.BASE, board.SAFE, board.SHOW], [rules.LOOP, rules.LAST, rules.HOME, rules.BASE, rules.SAFE, rules.SHOW]);
    for (const rockets of [4, 8] as const) assert.deepEqual(board.ROCKETS[rockets], rules.rocketsOf({ rockets }));
    for (const n of [2, 4]) assert.deepEqual(board.seatColors(n), rules.seatColors(n));
    assert.deepEqual([...GAME_IDS], Object.keys(TABLE_GAMES));
    for (const g of GAME_IDS) assert.equal(GAME_NAME[g], TABLE_GAMES[g].name);
  });

  test('roketli kareler: masa hangisiyle açıldıysa o çizilir; açan uygulama dört ister', () => {
    const read = (o: Any) => parseTable(wire(start(openTable('ludo', tableOptions('ludo', o), 'u1'), rnd), 0), NOW);
    const count = (o: Any) => {
      const t = read(o);
      return t?.game === 'ludo' ? board.ROCKETS[t.rockets].length : 0;
    };
    assert.deepEqual([count({}), count({ rockets: 4 })], [8, 4]);
    assert.match(readFileSync(new URL('../src/components/tables/opener.tsx', import.meta.url), 'utf8'), /ludo: \{ seats: 4, pieces: 4, rockets: 4 \}/);
  });

  test('zar her atışta baştan döner; birlikte gelen iki atışın ikisi de görülür', () => {
    // On a phone a loop goes round from where its value stands: left on the last picture of the throw before, the die hung
    // still in the air until its number came (23 Dec 2026). A browser starts it over by itself, so nothing showed there.
    const src = readFileSync(new URL('../src/components/tables/ludo.tsx', import.meta.url), 'utf8');
    assert.match(src, /v\.shot\.setValue\(0\);\s+const spin = Animated\.loop\(shots\(v\.shot, SPIN\)\);/);
    assert.equal(src.match(/Animated\.loop\(/g)?.length, 1);
    assert.match(src, /if \(s\.queue\.length && !\(await down\(\)\)\) return;/);
  });

  test('her kare tahtada ve ayrı yerde; komşu kareler bitişik; benim rengim hep sol altta', () => {
    for (let turns = 0; turns < 4; turns++) {
      const at = Array.from({ length: LOOP }, (_, i) => board.loopPoint(i, turns));
      assert.equal(new Set(at.map((p) => `${p.x},${p.y}`)).size, LOOP);
      at.forEach((p, i) => {
        assert.ok(p.x > 0 && p.x < GRID && p.y > 0 && p.y < GRID);
        const q = at[(i + 1) % LOOP];
        assert.ok(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) === 1, `${i}. kareden sonraki bitişik değil`);
      });
    }
    for (let color = 0; color < 4; color++) {
      const turns = board.turnsFor(color);
      assert.equal(board.cornerOf(color, turns), 3);
      for (let i = 0; i < 4; i++) {
        const p = board.piecePoint(color, BASE, i, 4, turns);
        assert.ok(p.x > 0 && p.x < 6 && p.y > 9 && p.y < 15);
      }
      // Its way, square by square, from its start to home: never a jump.
      for (let step = 1; step < HOME; step++) {
        const a = board.piecePoint(color, step - 1, 0, 2, turns);
        const b = board.piecePoint(color, step, 0, 2, turns);
        assert.ok(near(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), 1), `renk ${color}, adım ${step}`);
      }
      // The same square as the server's.
      for (let step = 0; step <= LAST; step++) assert.deepEqual(board.piecePoint(color, step, 0, 2, turns), board.loopPoint(rules.squareOf(color, step) as number, turns));
    }
  });

  test('aynı karedeki pullar yan yana durur, üst üste binmez', () => {
    const at = board.restSpots([0, 1, 2].map((index) => ({ seat: 0, index, color: 0, step: 7 })), 4, 0);
    const spots = [...at.values()];
    assert.equal(new Set(spots.map((p) => `${p.x},${p.y}`)).size, 3);
    for (const p of spots) assert.ok(p.scale < 1);
    // The ones in base stand alone, at their own size.
    assert.ok([...board.restSpots([{ seat: 0, index: 0, color: 0, step: BASE }], 2, 0).values()][0].scale > 1);
  });

  test('pul kare kare zıplar: her karede yere değer, arada havadadır', () => {
    const points = [0, 1, 2, 3].map((x) => ({ x, y: 5 }));
    const h = board.hops(points, [1, 1, 1, 0.8], SHOW.hop);
    const at = (t: board.Track, ms: number) => t.v[t.ms.findIndex((x) => near(x, ms, 0.01))];
    points.forEach((p, i) => {
      assert.ok(near(at(h.x, i * SHOW.hop), p.x, 1e-4));
      assert.ok(near(at(h.lift, i * SHOW.hop), 0, 1e-4));
    });
    assert.ok(Math.max(...h.lift.v) > 0.95 && Math.min(...h.lift.v) > -1e-6);
    assert.ok(near(h.scale.v.at(-1) as number, 0.8, 1e-4));
  });

  test('roket kendi karesinden kalkar, hedefe iner; burnu hep gittiği yöne bakar', () => {
    for (const [a, b] of [[4, 10], [10, 5], [17, 18], [23, 17], [36, 42], [49, 44]]) {
      const from = board.loopPoint(a, 1);
      const to = board.loopPoint(b, 1);
      const f = board.rocketFlight(from, to);
      assert.ok(near(f.x.v[0], from.x, 0.01) && near(f.y.v[0], from.y, 0.01));
      assert.ok(near(f.x.v.at(-1) as number, to.x, 0.01) && near(f.y.v.at(-1) as number, to.y, 0.01), `${a} → ${b}`);
      for (const k of [f.x, f.y, f.nose, f.size]) {
        assert.equal(k.ms.at(-1), FLIGHT.hit);
        assert.ok(k.ms.every((x, i) => !i || x > k.ms[i - 1]) && k.v.every(Number.isFinite));
      }
      // It turns, but never flips over from one moment to the next.
      f.nose.v.forEach((d, i) => assert.ok(!i || Math.abs(d - f.nose.v[i - 1]) < 60, `${a} → ${b}: ${d}`));
      // Up on the way out, down on the way in.
      assert.equal(f.nose.v[0], 0);
      assert.ok(Math.cos(((f.nose.v.at(-1) as number) * Math.PI) / 180) < 0);
      for (const p of f.puffs) assert.ok(p.ms > FLIGHT.lift && p.ms < FLIGHT.hit);
    }
    assert.equal(FLIGHT.end, SHOW.rocket);
    assert.ok(near(board.dropSize().v.at(-1) as number, 1, 0.02));
  });

  test('zar havadan iner, seker ve yerde durur', () => {
    assert.equal(board.dieHeight(0), 1);
    assert.equal(board.dieHeight(1), 0);
    for (let u = 0; u <= 1; u += 0.01) assert.ok(board.dieHeight(u) >= -1e-9 && board.dieHeight(u) <= 1);
  });

  test('ekranın gösterdiği süre sunucunun beklediğiyle aynı (300 hamle)', () => {
    // Its own dice: the other generator's low digits repeat too soon for a six-sided one.
    let last = 7;
    const dice = (n: number) => Math.floor(((last = (last * 48_271) % 2_147_483_647) / 2_147_483_647) * n);
    let t = start(openTable('ludo', tableOptions('ludo', { seats: 4, pieces: 2 }), 'u1'), dice);
    let rockets = 0;
    for (let i = 0; i < 300; i++) {
      if (t.status !== 'playing') t = start(openTable('ludo', tableOptions('ludo', { seats: 4, pieces: 2 }), 'u1'), dice);
      t = autoPlay(t, dice);
      const v = parseTable(wire(t, 0), NOW);
      assert.ok(v?.game === 'ludo');
      if (v.pub?.last?.via !== null) rockets++;
      if (t.status === 'playing') assert.equal(board.showMs(v.pub?.last ?? null), t.pause ?? 0, `hamle ${i}`);
      const line = board.ludoLine(v);
      assert.ok(typeof line === 'string' && !line.includes('undefined') && !line.includes('null'), line);
    }
    assert.ok(rockets > 0);
  });

  test('yazılar: ne olduğunu kısaca söyler', () => {
    const t = (last: LudoEvent | null) => ({ mySeat: 0, seats: [{ id: 'u1', name: 'Ali Can', bot: false }, { id: null, name: 'Bot 2', bot: true }], pub: { last } }) as unknown as LudoTable;
    assert.equal(board.ludoLine(t(null)), '6 atan pulunu yola çıkarır.');
    assert.equal(board.ludoLine(t(event({ piece: 0, from: 5, via: 10, to: 14 }))), 'Roket seni 4 kare ileri uçurdu!');
    assert.equal(board.ludoLine(t(event({ piece: 0, from: 5, via: 10, to: 6 }))), 'Tuzak! Roket seni 4 kare geri attı.');
    assert.equal(board.ludoLine(t(event({ seat: 1, note: 'sixes' }))), 'Bot 2 üçüncü kez 6 attı, sıra geçti.');
    // A plain move needs no words.
    assert.equal(board.ludoLine(t(event({ piece: 0, from: 5, to: 8 }))), '');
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

test('masa açıkken ilk mikrofon sırası görünür: en çok sekiz koltuk, telefona sığar, kısa telefonda daha alçak', () => {
  for (const [mics, shown] of [[5, 5], [8, 4], [9, 4], [10, 5], [15, 5], [25, 5]] as const) {
    for (const width of [320, 360, 390, 430]) {
      const r = roomRow(mics, width, 844);
      if (mics !== 9) assert.equal(r.mics, shown, `${mics} mikrofon`);
      assert.ok(r.mics >= 4 && r.mics <= Math.min(8, mics));
      assert.ok(r.slot * r.mics <= width, 'sıra ekrandan taşmaz');
      assert.ok(r.face >= 30 && r.face < r.slot, 'yüz kendi yerine sığar');
    }
  }
  // Patron koltuğunda biri varsa o da aynı sırada.
  const boss = roomRow(10, 390, 844, true);
  assert.equal(boss.mics, 5);
  assert.ok(boss.slot * 6 <= 390);
  assert.ok(roomRow(10, 360, 640).height < roomRow(10, 360, 844).height - 15);
  assert.ok(chatUnder(640) < chatUnder(844));
});

test('masa açıkken ilk sıranın yerleşimi: Ludo ve Fiske odanın başlığı ile ilk sıranın altında başlar, tam ekran masalar sırayı kendi içinde gösterir', () => {
  const room = readFileSync(new URL('../src/components/room/live-room.tsx', import.meta.url), 'utf8');
  const screen = readFileSync(new URL('../src/components/tables/screen.tsx', import.meta.url), 'utf8');
  assert.ok(room.includes('from={insets.top + headerH + firstRow.height}'));
  assert.ok(room.includes('{tableEnd > 0 && <View style={{ position: \'absolute\', left: 0, right: 0, top: headerH }}>{micsOver(true)}</View>}'));
  assert.ok(room.includes("tableMics.set(inWindow ? micsOver('window') : null)"));
  assert.ok(screen.includes('{t && row && <MicRow row={row} />}'));
  assert.ok(room.includes('const inWindow = tableOpen && !tableEnd;'));
  // Emojiler, ses halkası ve dokunma odanın kendi koltuğundan gelir: sıra ayrı bir çizim değil.
  assert.match(room, /const micsOver = [\s\S]{0,900}renderSeat\(i,/);
  // Odanın kendi koltukları yerinde kalır, yalnız görünmez: masa kapanınca hiçbir şey kaymaz.
  assert.ok(room.includes('hidden={tableEnd > 0}'));
});

test('tam ekran masadan emoji gönderilir: odanın kendi emoji ekranı masanın içinde açılır, masa kapanınca o da kapanır', () => {
  const read = (p: string) => readFileSync(new URL(`../src/components/${p}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const room = read('room/live-room.tsx');
  const screen = read('tables/screen.tsx');
  // Tek emoji ekranı, iki yerde: seçim iki yerde de aynı kurallardan geçer.
  assert.equal(room.split('<EmojiPanel').length - 1, 1);
  assert.ok(room.includes("tableEmoji.set(inWindow && emojiOpen ? emojiPanel('window') : null)"));
  assert.ok(room.includes('emojiOpen && !inWindow && emojiPanel()'), 'arkadaki odada ikinci bir ekran açılmaz');
  // Yüzü görünmeyen kişiye neden gönderemediği söylenir.
  assert.ok(room.includes("if (!faceShown()) return 'Emojin görünsün diye önce bir mikrofona ya da masaya otur.';"));
  assert.match(room, /const closeTable = useSteady\(\(\) => \{\s+setTableOpen\(false\);\s+if \(inWindow\) setEmojiOpen\(false\);/);
  // Düğme yalnız tam ekran masada: Ludo ve Fiske'de odanınki altta durur.
  assert.ok(screen.includes('{t && onEmoji && <Round icon="happy-outline" label="Emoji gönder"'));
  // Telefonun geri tuşu önce emoji ekranını kapatır, sonra masayı.
  assert.match(screen, /onRequestClose=\{\(\) => void \(p\.emoji\?\.get\(\) \? p\.onEmoji\?\.\(false\) : onClose\(\)\)\}/);
});
