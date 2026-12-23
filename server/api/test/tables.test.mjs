// Oyun masası (tables.mjs, tables/) against a real Postgres and a fake LiveKit: the four games' rules, bots that always
// play a legal move, only staff open a table, only people in the room sit, hands only to their owner, bans and blocks,
// turns and times, a bot taking a seat and giving it back, two moves at once, the switch, account deletion.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';
import * as batak from '../tables/batak.mjs';
import * as fiske from '../tables/fiske.mjs';
import { DISK, HOLES, PIECE, SIDE, shoot, STRIKER } from '../tables/fiske-shot.mjs';
import * as ludo from '../tables/ludo.mjs';
import * as okey from '../tables/okey.mjs';
import * as pisti from '../tables/pisti.mjs';
import { MISSES, TABLE_GAMES, autoPlay, botMs, knownTable, leave, openTable, people, play, sameClock, sit, start, tableOptions, viewOf } from '../tables/rules.mjs';

const dice = (n) => crypto.randomInt(n);

// --- Rules --------------------------------------------------------------------------------------------------------
/** Tile `n` of colour `c` (0–3), from the first or the second set. */
const tile = (c, n, set = 0) => set * 52 + c * 13 + n - 1;
const [KUPA, KARO, SINEK, MACA] = [0, 1, 2, 3];
/** Rank as people say it: 1 = As, 11 Vale, 12 Kız, 13 Papaz. */
const card = (suit, rank) => suit * 13 + rank - 1;

describe('Okey kuralları', () => {
  // The indicator is sarı 4: the okey is sarı 5.
  const OKEY = okey.okeyOf(tile(0, 4));
  test('okey taşı göstergenin bir üstü; 13 göstergesinde 1; sahte okey onun yerine geçer', () => {
    assert.equal(OKEY, 0 * 14 + 5);
    assert.equal(okey.okeyOf(tile(2, 13)), 2 * 14 + 1);
    assert.ok(okey.isWild(tile(0, 5, 1), OKEY));
    assert.ok(!okey.isWild(104, OKEY));
    assert.equal(okey.faceOf(104, OKEY), OKEY);
  });

  const run = (c, from, to, set = 0) => Array.from({ length: to - from + 1 }, (_, i) => tile(c, from + i, set));
  const group = (n, colours, set = 0) => colours.map((c) => tile(c, n, set));
  test('seri ve gruplarla biter; 12-13-1 olur, 13-1-2 olmaz', () => {
    const hand = [...run(1, 1, 5), ...run(2, 7, 9), ...group(10, [0, 1, 2]), ...group(6, [0, 1, 3])];
    assert.equal(okey.finishOf(hand, OKEY), 'sets');
    const wrap = [tile(1, 12), tile(1, 13), tile(1, 1), ...run(2, 1, 5), ...group(10, [0, 1, 2]), ...group(6, [0, 1, 3])];
    assert.equal(okey.finishOf(wrap, OKEY), 'sets');
    const over = [tile(1, 13), tile(1, 1), tile(1, 2), ...run(2, 1, 5), ...group(10, [0, 1, 2]), ...group(6, [0, 1, 3])];
    assert.equal(okey.finishOf(over, OKEY), null);
    // The same tile twice isn't a group.
    assert.equal(okey.finishOf([tile(1, 6), tile(1, 6, 1), tile(2, 6), ...run(2, 1, 5), ...group(10, [0, 1, 2]), ...run(3, 7, 9)], OKEY), null);
    assert.equal(okey.finishOf(hand.slice(1), OKEY), null, '14 taş değil');
  });
  test('okey her taşın yerine geçer, sahte okey yalnız okeyin', () => {
    const base = [...run(2, 7, 9), ...group(10, [0, 1, 2]), ...group(6, [0, 1, 3])];
    assert.equal(okey.finishOf([tile(1, 1), tile(1, 2), tile(0, 5), tile(1, 4), tile(1, 5), ...base], OKEY), 'sets');
    assert.equal(okey.finishOf([tile(0, 3), tile(0, 4), 104, tile(0, 6, 1), tile(0, 7), ...base], OKEY), 'sets');
    assert.equal(okey.finishOf([tile(1, 1), tile(1, 2), 104, tile(1, 4), tile(1, 5), ...base], OKEY), null);
  });
  test('yedi çift biter; okeyle de tamamlanır; gösterilen dizilim bütün taşları kapsar', () => {
    const pairs = [1, 3, 6, 8, 10, 12].flatMap((n) => [tile(n % 4, n), tile(n % 4, n, 1)]);
    assert.equal(okey.finishOf([...pairs, tile(3, 2), tile(3, 2, 1)], OKEY), 'pairs');
    assert.equal(okey.finishOf([...pairs, tile(3, 2), tile(0, 5)], OKEY), 'pairs');
    assert.equal(okey.finishOf([...pairs, tile(3, 2), tile(3, 9)], OKEY), null);
    const melds = okey.meldsOf([...pairs, tile(3, 2), tile(0, 5)], OKEY);
    assert.equal(melds.length, 7);
    assert.equal(new Set(melds.flat()).size, 14);
  });
  test('kazanan elde attığı taş bulunur; okey varsa okey atılır ve iki kat yazar', () => {
    const hand = [...run(1, 1, 5), ...run(2, 7, 9), ...group(10, [0, 1, 2]), ...group(6, [0, 1, 3])];
    assert.equal(okey.winningDiscard([...hand, tile(3, 13)], OKEY), tile(3, 13));
    assert.equal(okey.winningDiscard([...hand, tile(0, 5)], OKEY), tile(0, 5));
    const t = { ...start(openTable('okey', tableOptions('okey', {}), 'a'), dice) };
    const g = { ...t.g, indicator: tile(0, 4), hands: [[...hand, tile(0, 5)], t.g.hands[1], t.g.hands[2], t.g.hands[3]] };
    const won = play({ ...t, g }, 'a', { discard: tile(0, 5) }, dice);
    assert.equal(viewOf({ ...t, g }, 0).mine.win, tile(0, 5), 'bitiren taş kendisine söylenir');
    assert.equal(viewOf({ ...t, g }, 1).mine.win, null);
    assert.deepEqual([won.status, won.scores, won.winners, won.done, won.g.finish.points], ['over', [4, 0, 0, 0], [0], false, 4]);
    assert.equal(new Set(viewOf(won, -1).pub.finish.melds.flat()).size, 14, 'biten el herkese açılır');
  });
  test('dağıtım: başlayan 15 taş, ötekiler 14; önce atar, sonra çekilir; yandan çekilen taş yandan gider', () => {
    const t = start(openTable('okey', tableOptions('okey', {}), 'a'), dice);
    assert.deepEqual(t.g.hands.map((x) => x.length), [15, 14, 14, 14]);
    assert.equal(t.g.pile.length, 106 - 57 - 1);
    assert.equal(new Set([...t.g.hands.flat(), ...t.g.pile, t.g.indicator]).size, 106);
    assert.equal(play(t, 'a', { draw: 'pile' }, dice), 'Önce bir taş at');
    const drop = t.g.hands[0].find((x) => okey.winningDiscard(t.g.hands[0], okey.okeyOf(t.g.indicator)) !== x);
    let n = play(t, 'a', { discard: drop }, dice);
    assert.equal(n.turn, 1);
    n = { ...n, seats: ['a', 'b', null, null] };
    assert.equal(play(n, 'b', { discard: n.g.hands[1][0] }, dice), 'Önce taş çek');
    n = play(n, 'b', { draw: 'side' }, dice);
    assert.ok(n.g.hands[1].includes(drop));
    assert.equal(n.g.discards[0].length, 0);
    assert.equal(viewOf(n, 1).mine.drew, drop);
    assert.equal(play(n, 'b', { draw: 'pile' }, dice), 'Önce bir taş at');
    assert.equal(play(n, 'b', { discard: 999 }, dice), 'Bu taş elinde değil');
  });
  test('kapalı taş bitince el kazanansız biter', () => {
    let t = start(openTable('okey', tableOptions('okey', {}), 'a'), dice);
    const hand = [tile(0, 1), tile(1, 4), tile(2, 8), tile(3, 12), tile(0, 10), tile(1, 1), tile(2, 5), tile(3, 9), tile(0, 13), tile(1, 7), tile(2, 2), tile(3, 6), tile(0, 8), tile(1, 11), tile(2, 13)];
    t = { ...t, g: { ...t.g, indicator: tile(3, 1), pile: [], hands: [hand, ...t.g.hands.slice(1)] } };
    const n = play(t, 'a', { discard: hand[0] }, dice);
    assert.deepEqual([n.status, n.scores, n.winners], ['over', [0, 0, 0, 0], []]);
  });
});

describe('Pişti kuralları', () => {
  const table = (g, seats = ['a', 'b']) => ({ ...start({ ...openTable('pisti', tableOptions('pisti', { seats: seats.length }), 'a'), seats }, dice), turn: 0, g: { deck: [], hidden: 0, taken: [[], []], pisti: [0, 0], taker: -1, last: null, round: 1, result: null, ...g } });
  test('aynı sayı yerdekileri alır; tek karta pişti 10, vale üstüne vale 20 yazar; vale hepsini alır', () => {
    let t = play(table({ pile: [card(KUPA, 7)], hands: [[card(KARO, 7), card(MACA, 2)], [card(SINEK, 3), card(SINEK, 4)]] }), 'a', { card: card(KARO, 7) }, dice);
    assert.deepEqual([t.g.pile, t.g.pisti, t.g.last.pisti, t.turn], [[], [10, 0], 10, 1]);
    t = play(table({ pile: [card(KUPA, 11)], hands: [[card(KARO, 11), card(MACA, 2)], [card(SINEK, 3), card(SINEK, 4)]] }), 'a', { card: card(KARO, 11) }, dice);
    assert.deepEqual(t.g.pisti, [20, 0]);
    // A Vale takes one other card without a pişti.
    t = play(table({ pile: [card(KUPA, 9)], hands: [[card(KARO, 11), card(MACA, 2)], [card(SINEK, 3), card(SINEK, 4)]] }), 'a', { card: card(KARO, 11) }, dice);
    assert.deepEqual([t.g.pisti, t.g.taken[0].length], [[0, 0], 2]);
    t = play(table({ pile: [card(KUPA, 9)], hands: [[card(KARO, 8), card(MACA, 2)], [card(SINEK, 3), card(SINEK, 4)]] }), 'a', { card: card(KARO, 8) }, dice);
    assert.equal(t.g.pile.length, 2);
    assert.equal(play(t, 'b', { card: card(KARO, 2) }, dice), 'Bu kart elinde değil');
  });
  test('kart puanları toplam 13; son alan yerdekileri alır; en çok kart 3 puan', () => {
    assert.equal(Array.from({ length: 52 }, (_, i) => pisti.cardPoints(i)).reduce((a, b) => a + b), 13);
    assert.deepEqual([pisti.cardPoints(card(KARO, 10)), pisti.cardPoints(card(SINEK, 2)), pisti.cardPoints(card(MACA, 1)), pisti.cardPoints(card(MACA, 11))], [3, 2, 1, 1]);
    const t = play(table({ pile: [card(KUPA, 10)], taken: [[card(KARO, 10), card(KUPA, 3)], [card(MACA, 11)]], taker: 1, hands: [[card(SINEK, 2)], []] }), 'a', { card: card(SINEK, 2) }, dice);
    assert.equal(t.status, 'over');
    assert.deepEqual([t.g.result.cards, t.g.result.count, t.g.result.most, t.scores], [[3, 1 + 2], [2, 3], [0, 3], [3, 6]]);
  });
  test('dörtlüde karşılıklı oturanlar ortak; hedefe beraberlikte bir el daha', () => {
    const four = (scores) => ({ ...table({ pile: [], hands: [[card(SINEK, 5)], [], [], []], taken: [[card(KUPA, 3), card(KUPA, 4)], [card(KUPA, 5), card(KUPA, 6), card(KARO, 4)]], taker: 0 }, ['a', null, 'c', null]), scores });
    let t = play(four([60, 10, 60, 10]), 'a', { card: card(SINEK, 5) }, dice);
    assert.deepEqual([t.scores, t.done, t.winners], [[60, 10, 60, 10], true, [0, 2]]);
    t = play(four([60, 60, 60, 60]), 'a', { card: card(SINEK, 5) }, dice);
    assert.deepEqual([t.done, t.winners], [false, []]);
  });
  test('açık kart vale olmaz; kapalı üç kart izleyene gösterilmez', () => {
    for (let i = 0; i < 60; i++) {
      const t = start(openTable('pisti', tableOptions('pisti', {}), 'a'), dice);
      assert.notEqual(pisti.rankOf(t.g.pile[3]), 10);
      assert.deepEqual(viewOf(t, -1).pub.pile, [t.g.pile[3]]);
    }
  });
});

describe('Batak kuralları', () => {
  const table = (g) => ({ ...start({ ...openTable('batak', tableOptions('batak', {}), 'a'), seats: ['a', 'b', 'c', 'd'] }, dice), turn: 0, g: { hands: [[], [], [], []], dealer: 3, phase: 'play', bids: [5, 0, 0, 0], bidder: 0, bid: 5, trump: MACA, trick: [], tricks: [0, 0, 0, 0], broken: false, last: null, result: null, ...g } });
  test('ihale: yükseltmeyen söyleyemez, 13 ihaleyi bitirir, kimse söylemezse dağıtan 5 oynar', () => {
    const bid = (over = {}) => ({ ...table({ phase: 'bid', bids: [null, null, null, null], bid: 0, bidder: -1, trump: -1, ...over }), turn: 0 });
    let t = play(bid(), 'a', { bid: 6 }, dice);
    assert.equal(t.turn, 1);
    assert.equal(play(t, 'b', { bid: 6 }, dice), 'Ya pas geç ya da 6 üstü söyle');
    assert.equal(play(bid(), 'a', { bid: 4 }, dice), 'Ya pas geç ya da 5–13 arası söyle');
    assert.equal(play(bid(), 'a', { bid: '6' }, dice), 'Ya pas geç ya da 5–13 arası söyle');
    t = play(t, 'b', { bid: 13 }, dice);
    assert.deepEqual([t.g.phase, t.turn, t.g.bidder], ['trump', 1, 1]);
    t = ['a', 'b', 'c', 'd'].reduce((x, who) => play(x, who, { bid: 0 }, dice), bid());
    assert.deepEqual([t.g.phase, t.g.bidder, t.g.bid, t.turn], ['trump', 3, 5, 3]);
    assert.equal(play(t, 'd', { trump: 4 }, dice), 'Önce koz seç');
    t = play(t, 'd', { trump: KUPA }, dice);
    assert.deepEqual([t.g.phase, t.g.trump, t.turn], ['play', KUPA, 3]);
  });
  test('renge uyulur, büyütülür; yoksa koz; koz da büyütülür; koz çıkmadan kozla çıkılmaz', () => {
    const hand = [card(KUPA, 3), card(KUPA, 13), card(MACA, 2), card(KARO, 4)];
    const at = (trick, extra = {}) => batak.legal({ ...table({}).g, hands: [hand, [], [], []], trick, ...extra }, 0);
    assert.deepEqual(at([]), [card(KUPA, 3), card(KUPA, 13), card(KARO, 4)]);
    assert.deepEqual(at([], { broken: true }), hand);
    assert.deepEqual(at([{ seat: 3, card: card(KUPA, 10) }]), [card(KUPA, 13)]);
    assert.deepEqual(at([{ seat: 3, card: card(KUPA, 1) }]), [card(KUPA, 3), card(KUPA, 13)], 'As geçilmez');
    assert.deepEqual(at([{ seat: 2, card: card(KUPA, 10) }, { seat: 3, card: card(MACA, 5) }]), [card(KUPA, 3), card(KUPA, 13)], 'koz vurulmuş');
    assert.deepEqual(at([{ seat: 3, card: card(SINEK, 10) }]), [card(MACA, 2)]);
    assert.equal(batak.winning([{ seat: 0, card: card(KUPA, 1) }, { seat: 1, card: card(MACA, 2) }, { seat: 2, card: card(KARO, 1) }], MACA).seat, 1);
    const t = table({ hands: [hand, [], [], []] });
    assert.equal(play(t, 'a', { card: card(MACA, 2) }, dice), 'Koz daha çıkmadı; önce başka renk oyna');
  });
  test('puan: ihaleyi alan tutarsa eli kadar, batarsa eksi ihalesi; el almayan da batar', () => {
    const last = (tricks, bid) => {
      const t = table({ tricks, bid, hands: [[card(KUPA, 1)], [], [], []], trick: [{ seat: 1, card: card(KUPA, 5) }, { seat: 2, card: card(KUPA, 6) }, { seat: 3, card: card(KUPA, 7) }] });
      return play(t, 'a', { card: card(KUPA, 1) }, dice);
    };
    assert.deepEqual(last([6, 3, 3, 0], 7).scores, [7, 3, 3, -7]);
    assert.deepEqual(last([4, 5, 3, 0], 6).scores, [-6, 5, 3, -6]);
  });
});

describe('Ludo kuralları', () => {
  const { BASE, DRY, HOME, LAST, LOOP, rocketsOf, SAFE, SHOW, squareOf } = ludo;
  /** The rolls to come: a die as it shows (1–6), then for a rocket 'ileri' or 'geri' and how far (1–6 on, 1–3 back). An unexpected one fails. */
  const rolls = (...xs) => {
    let i = 0;
    return (n) => {
      assert.ok(i < xs.length, 'beklenmeyen zar');
      const x = xs[i++];
      assert.equal(n, typeof x !== 'number' ? 100 : xs[i - 2] === 'geri' ? 3 : 6);
      return typeof x === 'number' ? x - 1 : x === 'ileri' ? 0 : 99;
    };
  };
  const none = rolls();
  /** A match being played, seat 0 on turn, its pieces as given. */
  const table = (pieces, g = {}) => {
    const n = pieces.length;
    const seats = ['a', 'b', 'c', 'd'].slice(0, n);
    const t = start({ ...openTable('ludo', { seats: n, pieces: pieces[0].length }, 'a'), seats }, dice);
    return { ...t, turn: 0, g: { ...t.g, pieces, ...g } };
  };
  const throwOf = (t, ...xs) => play(t, t.seats[t.turn], { roll: 1 }, rolls(...xs));
  const pick = (t, piece, ...xs) => play(t, t.seats[t.turn], { piece }, rolls(...xs));
  const base = [BASE, BASE];
  /** The step at which a piece of `color` stands on loop square `square`. */
  const stepOn = (color, square) => (square - color * 13 + LOOP) % LOOP;

  test('dağıtım: herkes yuvada, iki kişi karşılıklı oturur, başlayan rastgeledir', () => {
    const first = new Set();
    for (let i = 0; i < 80; i++) first.add(start(openTable('ludo', tableOptions('ludo', {}), 'a'), dice).turn);
    assert.deepEqual([...first].sort(), [0, 1, 2, 3]);
    assert.deepEqual([start(openTable('ludo', { seats: 2, pieces: 4 }, 'a'), dice).g.colors, ludo.seatColors(4)], [[0, 2], [0, 1, 2, 3]]);
    assert.deepEqual(start(openTable('ludo', { seats: 2, pieces: 4 }, 'a'), dice).g.pieces, [Array(4).fill(BASE), Array(4).fill(BASE)]);
  });
  test('tahta: roket kareleri her renge eşit uzaklıkta; çıkışta, yıldızda ve birbirinin üstünde değil', () => {
    assert.deepEqual([rocketsOf({ rockets: 4 }).length, rocketsOf({}).length], [4, 8], 'seçilmemişse (1.2.9) o uygulamanın çizdiği sekiz kare');
    for (const all of [rocketsOf({ rockets: 4 }), rocketsOf({})]) assert.ok(all.every((x) => !SAFE.includes(x) && all.includes((x + 13) % LOOP)));
    assert.ok(rocketsOf({ rockets: 4 }).every((x) => rocketsOf({}).includes(x)));
    assert.deepEqual([squareOf(0, LAST), squareOf(1, LAST), squareOf(2, BASE), squareOf(2, LAST + 1), squareOf(2, HOME)], [50, 11, null, null, null]);
  });
  test('yalnız 6 yuvadan çıkarır ve tekrar attırır; seçim varsa sorulur; üçüncü 6 oynanmaz', () => {
    let t = throwOf(table([base, base]), 3);
    assert.deepEqual([t.turn, t.g.pieces, t.g.last.note, t.pause], [1, [base, base], 'none', SHOW.roll]);
    t = throwOf(t, 6);
    assert.deepEqual([t.turn, t.g.phase, t.g.pieces[1], t.g.sixes, t.g.last.to], [1, 'roll', [0, BASE], 1, 0]);
    t = throwOf(t, 6);
    assert.deepEqual([t.turn, t.g.phase, t.g.movable, t.g.pieces[1]], [1, 'move', [0, 1], [0, BASE]]);
    assert.equal(play(t, 'b', { roll: 1 }, none), 'Oynayacağın pulu seç');
    assert.equal(play(t, 'b', { piece: 2 }, none), 'Oynayacağın pulu seç');
    assert.equal(play(t, 'b', { piece: '1' }, none), 'Oynayacağın pulu seç');
    assert.equal(play(t, 'a', { piece: 0 }, none), 'Sıra sende değil');
    t = pick(t, 1);
    assert.deepEqual([t.turn, t.g.phase, t.g.pieces[1], t.g.last.rolled], [1, 'roll', [0, 0], false]);
    assert.equal(play(t, 'b', { piece: 0 }, none), 'Önce zar at');
    assert.equal(play(t, 'b', {}, none), 'Önce zar at');
    t = throwOf(t, 6);
    assert.deepEqual([t.turn, t.g.sixes, t.g.pieces[1], t.g.last.note], [0, 0, [0, 0], 'sixes']);
  });
  test('tek seçenek kendiliğinden oynanır; evde tam sayı gerekir; eve giren tekrar atar; hepsi evde olan kazanır', () => {
    let t = throwOf(table([[5, BASE], base]), 4);
    assert.deepEqual([t.g.pieces[0], t.turn, t.pause], [[9, BASE], 1, SHOW.roll + 4 * SHOW.hop]);
    t = throwOf(table([[54, 30], base]), 3);
    assert.deepEqual([t.g.pieces[0], t.turn], [[54, 33], 1]);
    t = throwOf(table([[54, HOME], base]), 6);
    assert.deepEqual([t.turn, t.g.last.note, t.g.sixes], [0, 'none', 1], '6 oynanmasa da tekrar attırır');
    t = pick(throwOf(table([[54, 30], base]), 2), 0);
    assert.deepEqual([t.g.pieces[0], t.turn, t.scores, t.status], [[HOME, 30], 0, [1, 0], 'playing']);
    t = throwOf(table([[54, HOME], [20, BASE]]), 2);
    assert.deepEqual([t.status, t.done, t.winners, t.scores], ['over', true, [0], [2, 0]]);
    assert.equal(play(t, 'a', { roll: 1 }, none), 'El başlamadı');
  });
  test('tek duran rakip pul kırılır ve tekrar atılır; yıldızda, çıkışta ve çift duranda kırılmaz', () => {
    let t = throwOf(table([[11, BASE], [stepOn(2, 15), BASE]]), 4);
    assert.deepEqual([t.g.pieces, t.turn, t.g.last.captured], [[[15, BASE], base], 0, [{ seat: 1, piece: 0, from: stepOn(2, 15) }]]);
    for (const [from, square, there] of [[17, 21, [stepOn(2, 21), BASE]], [22, 26, [0, BASE]], [11, 15, [stepOn(2, 15), stepOn(2, 15)]]]) {
      t = throwOf(table([[from, BASE], there]), 4);
      assert.deepEqual([t.g.pieces, t.turn, t.g.last.captured], [[[square, BASE], there], 1, []]);
    }
  });
  test('roket karesi: ileri ya da geri uçurur, çıkışın gerisine düşürmez, ev yoluna girebilir', () => {
    let t = throwOf(table([[2, BASE], base]), 2, 'ileri', 5);
    assert.deepEqual([t.g.pieces[0], t.turn, t.g.last.from, t.g.last.via, t.g.last.to], [[9, BASE], 1, 2, 4, 9]);
    assert.equal(t.pause, SHOW.roll + 2 * SHOW.hop + SHOW.rocket);
    t = throwOf(table([[12, BASE], base]), 5, 'geri', 3);
    assert.deepEqual([t.g.pieces[0], t.g.last.via], [[14, BASE], 17]);
    t = throwOf(table([[2, BASE], base]), 2, 'geri', 3);
    assert.deepEqual(t.g.pieces[0], [1, BASE]);
    t = throwOf(table([[47, BASE], base]), 2, 'ileri', 6);
    assert.deepEqual([t.g.pieces[0], t.turn], [[55, BASE], 1]);
    // From one rocket square onto the other: it stays there.
    t = throwOf(table([[2, BASE], base]), 2, 'ileri', 6);
    assert.deepEqual([t.g.pieces[0], t.g.last.via], [[10, BASE], 4]);
    // A chosen piece flies too, and a 6 still throws again.
    t = pick(throwOf(table([[11, 30], base]), 6), 0, 'geri', 1);
    assert.deepEqual([t.g.pieces[0], t.g.last.via, t.turn], [[16, 30], 17, 0]);
  });
  test('dört roketli masa: kalkan dört kare artık uçurmaz, kalanlar uçurur', () => {
    const four = (pieces) => ({ ...table(pieces), opts: { ...table(pieces).opts, rockets: 4 } });
    let t = throwOf(four([[2, BASE], base]), 2);
    assert.deepEqual([t.g.pieces[0], t.g.last.via], [[4, BASE], null]);
    t = throwOf(four([[8, BASE], base]), 2, 'ileri', 4);
    assert.deepEqual([t.g.pieces[0], t.g.last.via], [[14, BASE], 10]);
  });
  test('roket: yalnız indiği karede kırar; roket karesinde duran rakibe dokunmaz', () => {
    let t = throwOf(table([[2, BASE], [stepOn(2, 7), BASE]]), 2, 'ileri', 3);
    assert.deepEqual([t.g.pieces, t.turn, t.g.last.captured.length], [[[7, BASE], base], 0, 1]);
    t = throwOf(table([[2, BASE], [stepOn(2, 4), BASE]]), 2, 'ileri', 3);
    assert.deepEqual([t.g.pieces, t.turn], [[[7, BASE], [stepOn(2, 4), BASE]], 1]);
    t = throwOf(table([[2, BASE], [stepOn(2, 8), BASE]]), 2, 'ileri', 4);
    assert.deepEqual([t.g.last.captured, t.turn], [[], 1], 'yıldıza inen kırmaz');
  });
  test('roket çoğunlukla ileri uçurur (1–6 kare), geri en çok 3 kare atar', () => {
    const got = new Map();
    for (let i = 0; i < 12_000; i++) {
      // A die that always shows 1: from 16 onto the rocket on 17.
      let k = 0;
      const t = play(table([[16, BASE], base]), 'a', { roll: 1 }, (n) => (k++ ? dice(n) : 0));
      got.set(t.g.last.to, (got.get(t.g.last.to) ?? 0) + 1);
    }
    assert.deepEqual([...got.keys()].sort((a, b) => a - b), [14, 15, 16, 18, 19, 20, 21, 22, 23]);
    // 12.000 flights: 70 in a hundred on, 1.400 for each distance; 30 back, 1.200 for each.
    for (const [to, n] of got) assert.ok(Math.abs(n - (to > 17 ? 1_400 : 1_200)) < 200, `${to}: ${n}`);
  });
  test('üst üste iki kez oynayamayanın üçüncü zarı hep oynanır: çıkışta 6, evin önünde tam sayı', () => {
    assert.equal(DRY, 2);
    let t = table([base, [5, BASE]]);
    for (let i = 0; i < DRY; i++) t = { ...throwOf({ ...t, turn: 0 }, 3), turn: 0 };
    assert.deepEqual([t.g.last.note, t.g.pieces[0]], ['none', base]);
    // The third: a 2 comes up, only a 6 can be played.
    let k = 0;
    const third = play(t, 'a', { roll: 1 }, (n) => (k++ ? (assert.equal(n, 1), 0) : 1));
    assert.deepEqual([third.g.last.die, third.g.pieces[0], third.turn], [6, [0, BASE], 0]);
    // One that can be played is left as it came; the other seat's own count is untouched.
    const home = { ...table([[50, HOME], base]) };
    const dry = { ...home, g: { ...home.g, dry: [DRY, 1] } };
    const own = play(dry, 'a', { roll: 1 }, rolls(4));
    assert.deepEqual([own.g.last.die, own.g.dry], [4, [0, 1]]);
    // A piece one square from home: a 1, whatever came up.
    const last = { ...table([[55, HOME], base]) };
    const won = play({ ...last, g: { ...last.g, dry: [DRY, 0] } }, 'a', { roll: 1 }, (n) => (n === 6 ? 5 : 0));
    assert.deepEqual([won.g.last.die, won.status, won.winners], [1, 'over', [0]]);
    // A match an older server left has no count: it goes on.
    const old = table([base, base]);
    delete old.g.dry;
    assert.equal(throwOf(old, 2).g.last.note, 'none');
  });
  test('bot: önce kırar, sonra yola çıkar, sonra eve girer; kovalanmıyorsa rokete basmaz', () => {
    const choose = (pieces, die) => ludo.bot({ ...table(pieces), g: { ...table(pieces).g, phase: 'move', die, movable: [0, 1] } }, 0).piece;
    assert.equal(choose([[9, BASE], [stepOn(2, 15), BASE]], 6), 0);
    assert.equal(choose([[50, BASE], base], 6), 1);
    assert.equal(choose([[53, 11], base], 3), 0);
    assert.equal(choose([[14, 28], base], 3), 1, 'roket yerine düz kare');
  });
  test('süresi biten sırada masa atar ve oynar, aynı sürede sonuna kadar gider; botu masanın ötekilerinden hızlıdır', () => {
    let t = table([[5, 20], base]);
    const thrown = autoPlay(t, rolls(6));
    assert.deepEqual([thrown.g.phase, thrown.turn, thrown.misses], ['move', 0, [0, 0]]);
    assert.ok(sameClock(t, thrown, true), 'gelmeyen kişiye yeni süre verilmez');
    assert.ok(!sameClock(t, thrown, false), 'kendi atan pulunu seçmek için yeni süre alır');
    t = autoPlay(autoPlay(thrown, none), rolls(1, 'ileri', 1));
    if (t.g.phase === 'move') t = autoPlay(t, rolls('ileri', 1));
    assert.deepEqual([t.turn, t.misses], [1, [1, 0]], 'bütün sıra bir kez sayılır');
    assert.deepEqual([botMs(t, 1_100), botMs(t, 25), botMs({ game: 'okey' }, 1_100)], [500, 25, 1_100]);
  });
  test('rastgele yüzlerce maç hep bir kazananla biter, tahta hiç bozulmaz', () => {
    const seen = { captures: 0, rockets: 0, back: 0, choices: 0 };
    for (let k = 0; k < 200; k++) {
      const o = { seats: k % 2 ? 2 : 4, pieces: k % 3 ? 2 : 4, ...(k % 5 > 1 && { rockets: 4 }) };
      const empty = Array(o.seats).fill(0);
      let t = start(leave(openTable('ludo', o, 'a'), 'a'), dice);
      for (let i = 0; t.status === 'playing'; i++) {
        assert.ok(i < 20_000, 'maç bitmiyor');
        const before = t;
        const seat = t.turn;
        // Half of them by a random choice instead of the bot's.
        const m = t.g.phase === 'roll' ? { roll: 1 } : k % 4 > 1 ? ludo.bot(t, seat) : { piece: t.g.movable[dice(t.g.movable.length)] };
        t = { ...t, ...ludo.move(t, seat, m, dice) };
        const e = t.g.last;
        assert.deepEqual([t.g.n, e.n, e.seat], [before.g.n + 1, t.g.n, seat]);
        assert.ok(t.g.pieces.flat().every((s) => Number.isInteger(s) && s >= BASE && s <= HOME));
        if (e.rolled && e.note !== 'sixes') empty[seat] = e.note === 'none' ? empty[seat] + 1 : 0;
        assert.ok(empty[seat] <= DRY, 'üst üste üçüncü boş zar');
        if (t.g.phase === 'move') seen.choices++;
        else assert.deepEqual(t.g.movable, []);
        if (e.piece === null) continue;
        const stop = e.from === BASE ? 0 : e.from + e.die;
        assert.equal(e.via ?? e.to, stop);
        assert.equal(e.via !== null, rocketsOf(o).includes(squareOf(t.g.colors[seat], stop)));
        assert.equal(t.g.pieces[seat][e.piece], e.to);
        if (e.via !== null) {
          seen.rockets++;
          if (e.to < e.via) seen.back++;
          assert.ok(e.to !== e.via && e.to - e.via <= 6 && e.via - e.to <= 3);
        }
        for (const c of e.captured) {
          seen.captures++;
          assert.equal(squareOf(t.g.colors[c.seat], c.from), squareOf(t.g.colors[seat], e.to));
          assert.ok(c.seat !== seat && !SAFE.includes(squareOf(t.g.colors[seat], e.to)) && t.g.pieces[c.seat][c.piece] === BASE);
        }
        assert.deepEqual(t.scores, t.g.pieces.map((xs) => xs.filter((s) => s === HOME).length));
      }
      assert.deepEqual([t.done, t.scores[t.winners[0]]], [true, o.pieces]);
    }
    assert.ok(seen.captures > 100 && seen.rockets > 500 && seen.back > 200 && seen.choices > 500, JSON.stringify(seen));
  });
});

describe('Fiske kuralları', () => {
  const { EACH, LINE, LINE_FROM, LINE_TO, RED, RED_BACK, SHOW } = fiske;
  const EMPTY = Array(RED + 1).fill(null);
  /** A table with only these pieces on the board ({ number: [x, y] }), seat 0's side the light one and on turn. */
  const table = (pieces, more = {}, seats = ['a', 'b']) => ({
    ...start({ ...openTable('fiske', { seats: seats.length }, 'a'), seats }, dice),
    turn: 0,
    g: { light: 0, at: EMPTY.map((_, i) => pieces[i] ?? null), red: { team: null, wait: false, back: 0 }, run: 0, n: 0, last: null, ...more },
  });
  const go = (t, m, seat = t.turn) => {
    const c = fiske.move(t, seat, m);
    assert.equal(typeof c, 'object', c);
    return { ...t, ...c };
  };
  // Straight up the left side of the line, into the top left pocket: a piece just in front of it.
  const near = (hole, by = 70) => {
    const [x, y] = HOLES[hole];
    const far = Math.hypot(500 - x, 500 - y);
    return [x + ((500 - x) / far) * by, y + ((500 - y) / far) * by];
  };
  /** The shot that sinks a piece lying at `near(hole)`, from the middle of the line. */
  const sink = (hole, p = 45) => {
    const [x, y] = near(hole, 70 + PIECE + STRIKER);
    return { x: 500, a: (Math.atan2(x - 500, LINE - y) * 180) / Math.PI, p };
  };
  const FAR = [500, 300];
  const miss = { x: 500, a: 60, p: 12 };

  test('dağıtım: 9 açık, 9 koyu, ortada kırmızı; değmezler, iki tarafa eşit uzaktır', () => {
    for (let k = 0; k < 30; k++) {
      const t = start(openTable('fiske', tableOptions('fiske', { seats: k % 2 ? 4 : 2 }), 'a'), dice);
      const { at, light } = t.g;
      assert.equal(light, t.turn % 2, 'başlayan açık pullarla oynar');
      assert.deepEqual(at[RED], [500, 500]);
      assert.equal(at.filter(Boolean).length, 2 * EACH + 1);
      for (let i = 0; i < at.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) >= 2 * PIECE, `${i} ${j}`);
    }
  });
  test('vuruş: aynı vuruş hep aynı sonucu verir, pullar tahtada kalır ve iç içe girmez', () => {
    for (let k = 0; k < 60; k++) {
      const t = start(openTable('fiske', { seats: 2 }, 'a'), dice);
      const m = { x: LINE_FROM + dice(LINE_TO - LINE_FROM), a: dice(361) - 180, p: 6 + dice(95) };
      const [one, two] = [go(t, m), go(t, m)];
      assert.deepEqual(one.g, two.g);
      const at = one.g.at.filter(Boolean);
      for (const [x, y] of at) assert.ok(x >= PIECE - 1 && x <= SIDE - PIECE + 1 && y >= PIECE - 1 && y <= SIDE - PIECE + 1, `${x} ${y}`);
      // Three discs meeting at once may end a little into each other (1 in 4,000 shots, by up to 3 units): a tenth of a piece is not seen.
      for (let i = 0; i < at.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) >= 2 * PIECE - 6, `${i} ${j}`);
      assert.ok(one.g.last.ms <= 10_000 && one.pause >= one.g.last.ms);
    }
  });
  test('her koltuk kendi kenarından vurur: aynı vuruş çevrilmiş tahtada aynı sonucu verir', () => {
    const at = EMPTY.map((_, i) => ({ 0: near(0), 1: [700, 300], [EACH]: [600, 420], [RED]: [500, 500] })[i] ?? null);
    for (const seats of [2, 4]) {
      const names = ['a', 'b', 'c', 'd'].slice(0, seats);
      for (let seat = 0; seat < seats; seat++) {
        const side = fiske.sideOf(seat, seats);
        const t = { ...table({}, { at: at.map((p) => p && fiske.turned(p, side)), light: seat % 2 }, names), turn: seat };
        const next = go(t, sink(0));
        assert.deepEqual([next.turn, next.g.last.note, next.g.last.sunk.map(([i]) => i), next.scores[seat]], [seat, null, [0], 8], `${seats} kişi, koltuk ${seat}`);
      }
    }
  });
  test('kendi pulunu sokan sürdürür, sokamayan sırayı verir; rakibin pulu rakibe yarar', () => {
    const base = { 0: near(0), 1: FAR, [EACH]: near(1), [EACH + 1]: [600, 300], [RED]: [500, 500] };
    let t = go(table(base), sink(0));
    assert.deepEqual([t.turn, t.g.at[0], t.g.run, t.scores], [0, null, 1, [8, 7]]);
    t = go(table(base), miss);
    assert.deepEqual([t.turn, t.g.run, t.g.last.note], [1, 0, null]);
    t = go(table(base), sink(1));
    assert.deepEqual([t.turn, t.g.at[EACH], t.scores], [1, null, [7, 8]]);
  });
  test('disk deliğe düşerse: bir pul geri döner, sıra geçer', () => {
    const straight = { x: 500, a: (Math.atan2(HOLES[0][0] - 500, LINE - HOLES[0][1]) * 180) / Math.PI, p: 60 };
    let t = go(table({ 0: FAR, [EACH]: [600, 300], [RED]: [500, 500] }), straight);
    assert.deepEqual([t.turn, t.g.last.note, t.g.last.sunk.map(([i]) => i), t.g.last.back.length, t.scores[0]], [1, 'foul', [DISK], 1, 7]);
    const [i, x, y] = t.g.last.back[0];
    assert.deepEqual(t.g.at[i], [x, y]);
    assert.ok(Math.hypot(x - 500, y - 500) >= 2 * PIECE, 'kırmızının üstüne konmaz');
    // Nothing of one's own in yet: only the turn goes.
    const all = Object.fromEntries(Array.from({ length: EACH }, (_, k) => [k, [330 + k * 70, 200]]));
    t = go(table({ ...all, [EACH]: [600, 420], [RED]: [500, 500] }), straight);
    assert.deepEqual([t.turn, t.g.last.note, t.g.last.back, t.scores[0]], [1, 'foul', [], 0]);
  });
  test('kırmızı: kapatan alır; kapatamazsa döner, iki kez döndükten sonra sokanda kalır', () => {
    const base = { 0: near(1), 1: FAR, [EACH]: [600, 300], [EACH + 1]: [500, 420], [RED]: near(0) };
    let t = go(table(base), sink(0));
    assert.deepEqual([t.turn, t.g.red, t.g.last.note], [0, { team: null, wait: true, back: 0 }, 'red']);
    const covered = go(t, sink(1));
    assert.deepEqual([covered.turn, covered.g.red, covered.g.last.note, covered.g.at[RED]], [0, { team: 0, wait: false, back: 0 }, 'cover', null]);
    t = go(t, miss);
    assert.deepEqual([t.turn, t.g.red, t.g.last.note, t.g.at[RED]], [1, { team: null, wait: false, back: 1 }, 'redBack', [500, 500]]);
    // Sunk together with one's own.
    t = go(table({ 0: near(0, 62), 1: FAR, [EACH]: [600, 300], [RED]: near(0, 62 + 2 * PIECE) }, { red: { team: null, wait: false, back: 0 } }), { ...sink(0), p: 70 });
    if (t.g.last.sunk.length === 2) assert.deepEqual([t.g.red.team, t.g.last.note], [0, 'cover']);
    t = go(table(base, { red: { team: null, wait: false, back: RED_BACK } }), sink(0));
    assert.deepEqual([t.turn, t.g.red.team, t.g.last.note], [0, 0, 'cover']);
  });
  test('son pul kırmızıdan önce giremez; kırmızı alınmışsa son pul maçı bitirir, eşi de kazanır', () => {
    let t = go(table({ 0: near(0), [EACH]: [600, 300], [RED]: [500, 500] }), sink(0));
    assert.deepEqual([t.status, t.turn, t.g.last.note, t.g.last.back.map(([i]) => i), !!t.g.at[0]], ['playing', 1, 'early', [0], true]);
    // The other side's last piece, sunk by mistake before the red one: it comes back too.
    t = go(table({ 0: FAR, 1: [600, 300], [EACH]: near(0), [RED]: [500, 500] }), sink(0));
    assert.deepEqual([t.status, t.turn, t.g.last.back.map(([i]) => i)], ['playing', 1, [EACH]]);
    const red = { team: 1, wait: false, back: 0 };
    t = go(table({ 0: near(0), [EACH]: [600, 300] }, { red }, ['a', 'b', 'c', 'd']), sink(0));
    assert.deepEqual([t.status, t.done, t.winners, t.scores], ['over', true, [0, 2], [9, 8, 9, 8]]);
    // The other side's last one, with the red one decided: they win.
    t = go(table({ 0: FAR, [EACH]: near(0) }, { red }), sink(0));
    assert.deepEqual([t.status, t.winners], ['over', [1]]);
  });
  test('uydurma vuruş geçmez; disk pulun üstüne konmaz', () => {
    const t = table({ 0: [500, LINE], 1: FAR, [EACH]: [600, 300], [RED]: [500, 500] });
    for (const m of [{}, { x: 300, a: 0 }, { x: 300, a: 0, p: 101 }, { x: 300, a: 0, p: 5 }, { x: 100, a: 0, p: 50 }, { x: 900, a: 0, p: 50 }, { x: 300, a: 400, p: 50 }, { x: '300', a: 0, p: 50 }, { x: NaN, a: 0, p: 50 }]) assert.equal(fiske.move(t, 0, m), 'Diski çek ve bırak');
    assert.match(fiske.move(t, 0, { x: 520, a: 0, p: 50 }), /pul var/);
    assert.deepEqual(fiske.freeOn(t.g.at, 0), [[LINE_FROM, 500 - PIECE - STRIKER], [500 + PIECE + STRIKER, LINE_TO]]);
    assert.equal(typeof fiske.move(t, 0, { x: 300, a: 0, p: 50 }), 'object');
  });
  test('botlar maçı bitirir; görünüm küçüktür; vuruş kimseyi bekletmez', () => {
    let slowest = 0;
    for (const seats of [2, 4]) {
      for (let k = 0; k < 10; k++) {
        let t = leave(start(openTable('fiske', { seats }, 'a'), dice), 'a');
        for (let i = 0; t.status === 'playing'; i++) {
          assert.ok(i < 400, 'maç bitmiyor');
          const t0 = performance.now();
          t = autoPlay(t, dice);
          slowest = Math.max(slowest, performance.now() - t0);
          assert.equal(t.g.last.auto, true);
          assert.ok(t.pause >= SHOW.aim + t.g.last.ms);
          assert.ok(JSON.stringify(viewOf(t, 0)).length < 6_000);
          assert.deepEqual(t.scores.length, seats);
        }
        assert.ok(t.done && t.scores[t.winners[0]] === EACH && t.g.red.team !== null);
      }
    }
    assert.ok(slowest < 250, `${slowest}`);
  });
  test('tek başına disk: kenardan döner, durur, deliğe düşebilir', () => {
    const still = shoot(EMPTY, [500, LINE], 0, 0);
    assert.deepEqual([still.sunk, still.at.every((p) => p === null)], [[], true]);
    const up = shoot(EMPTY, [500, LINE], 0, -1500);
    assert.ok(up.hits.some(([, kind]) => kind === 1) && up.ms > 500 && !up.sunk.length);
    const into = shoot(EMPTY, [500, 500], -1500, -1500);
    assert.deepEqual(into.sunk.map((s) => [s.i, s.hole]), [[DISK, 0]]);
  });
});

describe('Masanın ortak kuralları', () => {
  test('seçenekler: yalnız bilinenler; bozuk durum tanınmaz', () => {
    assert.deepEqual(Object.keys(TABLE_GAMES), ['okey', 'pisti', 'batak', 'ludo', 'fiske']);
    assert.deepEqual([tableOptions('okey', null), tableOptions('okey', { hands: 4 }), tableOptions('okey', { hands: 10 })], [{ seats: 4, hands: 5 }, null, { seats: 4, hands: 10 }]);
    assert.deepEqual([tableOptions('pisti', { seats: 3 }), tableOptions('pisti', { seats: 4, to: 101 }), tableOptions('pisti', { to: '51' })], [null, { seats: 4, to: 101 }, null]);
    assert.deepEqual([tableOptions('batak', { hands: 11 }), tableOptions('batak', { hands: -1 })], [{ seats: 4, hands: 11 }, null]);
    assert.deepEqual([tableOptions('ludo', {}), tableOptions('ludo', { seats: 2, pieces: 4 }), tableOptions('ludo', { seats: 3 }), tableOptions('ludo', { pieces: 3 }), tableOptions('ludo', { pieces: '2' }), tableOptions('ludo', { rockets: 4 }), tableOptions('ludo', { rockets: 5 })], [{ seats: 4, pieces: 4 }, { seats: 2, pieces: 4 }, null, null, null, { seats: 4, pieces: 4, rockets: 4 }, null]);
    assert.deepEqual([tableOptions('fiske', {}), tableOptions('fiske', { seats: 4 }), tableOptions('fiske', { seats: 3 }), tableOptions('fiske', { seats: '2' })], [{ seats: 2 }, { seats: 4 }, null, null]);
    assert.deepEqual([knownTable(null), knownTable({ game: 'toString', seats: [] }), knownTable({ game: 'okey', seats: [], status: 'playing', g: null })], [false, false, false]);
  });
  test('otur, kalk, geri dön: elini gören yalnız kendi koltuğuna döner', () => {
    let t = openTable('okey', tableOptions('okey', {}), 'a');
    t = sit(t, 'b', 2);
    assert.deepEqual(t.seats, ['a', null, 'b', null]);
    t = start(t, dice);
    assert.deepEqual(t.held, { a: 0, b: 2 });
    t = leave(t, 'b');
    assert.deepEqual(sit(t, 'b', 1).seats, ['a', null, 'b', null]);
    t = sit(t, 'c', 2);
    assert.equal(sit(t, 'b', 1), 'Koltuğuna başkası oturdu; el bitince katılabilirsin');
    assert.deepEqual(sit({ ...t, status: 'over' }, 'b', 1).seats, ['a', 'b', 'c', null]);
    assert.equal(sit(['d', 'e'].reduce((x, u) => sit(x, u), t), 'f'), 'Masa dolu');
    // Someone who wasn't in this hand may take any bot's seat.
    assert.deepEqual(sit(t, 'd', 3).seats, ['a', null, 'c', 'd']);
    assert.equal(play(t, 'z', {}, dice), 'Bu masada oturmuyorsun');
  });
  test('üst üste iki kez süresi biten kalkar, yerine bot oturur; kendi oynarsa sayaç sıfırlanır', () => {
    let t = start({ ...openTable('pisti', tableOptions('pisti', {}), 'a'), seats: ['a', 'b'] }, dice);
    t = autoPlay(t, dice);
    assert.deepEqual([t.misses, t.seats], [[1, 0], ['a', 'b']]);
    t = play(t, 'b', { card: t.g.hands[1][0] }, dice);
    t = play(t, 'a', { card: t.g.hands[0][0] }, dice);
    assert.deepEqual(t.misses, [0, 0]);
    for (let i = 0; i < MISSES; i++) {
      t = play(t, 'b', { card: t.g.hands[1][0] }, dice);
      t = autoPlay(t, dice);
      if (t.status !== 'playing') break;
    }
    assert.deepEqual(t.seats, [null, 'b']);
  });
  test('botlar her oyunda sonuna kadar geçerli oynar; el kimseye sızmaz', () => {
    for (const [game, o] of [['okey', {}], ['pisti', {}], ['pisti', { seats: 4 }], ['batak', {}], ['ludo', {}], ['ludo', { seats: 2 }], ['fiske', {}], ['fiske', { seats: 4 }]]) {
      for (let k = 0; k < 12; k++) {
        let t = leave(start(openTable(game, tableOptions(game, o), 'a'), dice), 'a');
        assert.equal(people(t).length, 0);
        for (let i = 0; t.status === 'playing'; i++) {
          assert.ok(i < 2000, 'el bitmiyor');
          t = autoPlay(t, dice);
          const shown = viewOf(t, -1);
          assert.equal(shown.mine, null);
          assert.ok(!('hands' in shown.pub) && !('deck' in shown.pub && Array.isArray(shown.pub.deck)) && !Array.isArray(shown.pub.pile?.[0]));
        }
        if (game === 'pisti') assert.deepEqual([t.g.result.cards[0] + t.g.result.cards[1], t.g.result.count[0] + t.g.result.count[1]], [13, 52]);
        if (game === 'batak') assert.equal(t.g.tricks.reduce((a, b) => a + b), 13);
      }
    }
  });
  test('en zor okey elinde bile bir hamle sunucuyu bekletmez', () => {
    // Two okeys, two false jokers and nothing that fits: the search that took a quarter of a second.
    const OKEY = okey.okeyOf(tile(0, 4));
    const hand = [tile(0, 5), tile(0, 5, 1), 104, 105, tile(1, 1), tile(2, 2), tile(3, 3), tile(0, 7), tile(1, 8), tile(2, 9), tile(3, 10), tile(0, 11), tile(1, 12), tile(2, 13), tile(3, 1)];
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) okey.winningDiscard(hand, OKEY);
    assert.ok((performance.now() - t0) / 5 < 60);
  });
});

// --- The server ----------------------------------------------------------------------------------------------------
const lkCalls = [];
/** LiveKit's list of a room; undefined: every account signed up here is in it. */
const voice = new Map();
const everyone = [];
const LK_PORT = 22900 + (process.pid % 900);
const lk = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    const b = JSON.parse(body || '{}');
    lkCalls.push({ method, body: b });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(method === 'ListParticipants' ? { participants: (voice.get(b.room) ?? everyone).map((identity) => ({ identity })) } : method === 'ListRooms' ? { rooms: [] } : {}));
  });
});
await new Promise((r) => lk.listen(LK_PORT, '127.0.0.1', r));
after(() => new Promise((r) => (lk.closeAllConnections?.(), lk.close(r))));

const h = startApi({ LIVEKIT_API_URL: `http://127.0.0.1:${LK_PORT}`, TABLE_BOT_MS: '25', TABLE_NEXT_MS: '400', TABLE_TURN_MS: '900', TABLES_MAX: '40' });
const { call } = h;
const person = async (name) => {
  const p = await h.signUp(name);
  everyone.push(p.user.id);
  return p;
};
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, JSON.stringify(j));
  assert.match(j.error, re);
};
const openRoom = async (owner) => (await ok(call('POST', '/api/rooms', { title: `Oda ${rnd(2)}` }, owner.session))).room.id;
const post = (who, room, action, extra = {}) => call('POST', '/api/tables', { room, action, ...extra }, who.session);
const act = async (...a) => (await ok(post(...a))).table;
const read = async (who, room) => (await ok(call('GET', `/api/tables?room=${room}&watch=1`, null, who.session))).table;
/** The whole state, as only the server has it. */
const peek = async (room) => (await h.sql.query('SELECT state FROM game_tables WHERE room_id = $1', [room])).rows[0]?.state;
const packets = (from, room) =>
  lkCalls
    .slice(from)
    .filter((c) => c.method === 'SendData' && c.body.room === `oda-${room}`)
    .map((c) => ({ to: c.body.destination_identities ?? null, ...JSON.parse(Buffer.from(c.body.data, 'base64').toString('utf8')) }))
    .filter((p) => p.type === 'gtable');
const until = async (fn, what, limit = 8000) => {
  const end = Date.now() + limit;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`olmadı: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe('Oyun masası', () => {
  test('masayı yetkili açar, odadakiler oturur; yasaklı, engelli ve odada olmayan oturamaz', async () => {
    const owner = await person('Sahip');
    const guest = await person('Misafir');
    const away = await h.signUp('Uzak');
    const room = await openRoom(owner);
    await refused(call('GET', `/api/tables?room=${room}`, null, null), 401, /./);
    assert.equal(await read(owner, room), null);
    await refused(post(guest, room, 'open', { game: 'okey' }), 403, /oda sahibi/);
    await refused(post(owner, room, 'open', { game: 'satranç' }), 400, /Geçersiz oyun/);
    await refused(post(owner, room, 'open', { game: 'okey', options: { hands: 7 } }), 400, /ayarı/);
    await refused(post(owner, room, 'zıpla'), 400, /Geçersiz işlem/);
    await refused(post(guest, room, 'join'), 404, /açık masa yok/);

    const from = lkCalls.length;
    const t = await act(owner, room, 'open', { game: 'okey', options: { hands: 3 } });
    assert.deepEqual([t.game, t.name, t.status, t.mySeat, t.opts, t.seats.map((s) => s?.name ?? null)], ['okey', 'Okey', 'waiting', 0, { seats: 4, hands: 3 }, ['Sahip', null, null, null]]);
    const brief = await until(() => packets(from, room).find((p) => p.to === null), 'duyuru');
    assert.deepEqual([brief.brief.game, brief.brief.people, brief.brief.status], ['okey', 1, 'waiting']);
    assert.ok(!('table' in brief), 'odanın geneline el gitmez');
    await refused(post(owner, room, 'open', { game: 'batak' }), 409, /açık bir Okey masası/);

    await refused(post(away, room, 'join'), 403, /önce odaya gir/);
    await refused(call('GET', `/api/tables?room=${room}&watch=1`, null, away.session), 403, /önce odaya gir/);
    const short = await ok(call('GET', `/api/tables?room=${room}`, null, guest.session));
    assert.deepEqual([short.table, short.brief.game, short.brief.people], [null, 'okey', 1], 'ekranı açmayan yalnız özeti alır');
    await ok(call('POST', '/api/block', { to: guest.user.id }, owner.session));
    await refused(post(guest, room, 'join'), 403, /oturamazsın/);
    await ok(call('POST', '/api/block', { to: guest.user.id, block: false }, owner.session));
    assert.equal((await act(guest, room, 'join', { seat: 2 })).mySeat, 2);
    assert.equal((await act(guest, room, 'join', { seat: 3 })).mySeat, 2, 'ikinci kez oturmak bir şeyi değiştirmez');
    await refused(post(guest, room, 'start'), 403, /masayı açan/);
    await refused(post(guest, room, 'close'), 403, /Masayı açan/);

    await h.sql.query('INSERT INTO room_bans (room_id, user_id, by_user) VALUES ($1, $2, $3)', [room, guest.user.id, owner.user.id]);
    await refused(post(guest, room, 'join'), 403, /giriş yasağın/);
    assert.equal((await act(guest, room, 'leave')).seats[2], null, 'yasaklı masadan kalkabilir');
    await act(owner, room, 'close');
    assert.equal(await read(owner, room), null);
  });

  test('eller yalnız sahibine gider; izleyen yalnız açık olanı görür; sırası gelmeyen oynayamaz', async () => {
    const a = await person('Ada');
    const b = await person('Bora');
    const w = await person('İzleyen');
    const room = await openRoom(a);
    await act(a, room, 'open', { game: 'pisti' });
    await act(b, room, 'join');
    assert.equal((await read(w, room)).mySeat, -1);
    const from = lkCalls.length;
    const t = await act(a, room, 'start');
    assert.deepEqual([t.status, t.hand, t.mine.hand.length, t.pub.counts], ['playing', 1, 4, [4, 4]]);
    const other = await read(b, room);
    const watched = await read(w, room);
    assert.equal(watched.mine, null);
    assert.ok(other.mine.hand.every((c) => !t.mine.hand.includes(c)));
    const sent = await until(() => {
      const p = packets(from, room).filter((x) => x.table);
      return p.length >= 3 && p;
    }, 'paketler');
    for (const p of sent) {
      const seat = p.table.mySeat;
      assert.deepEqual(p.to, seat === 0 ? [a.user.id] : seat === 1 ? [b.user.id] : [w.user.id]);
      assert.equal(p.table.mine === null, seat === -1);
      const raw = JSON.stringify(p.table.pub);
      assert.ok(!raw.includes('"hands"') && !raw.includes('"taken":[['));
    }
    await refused(post(b, room, 'move', { move: { card: other.mine.hand[0] } }), 409, /Sıra sende değil/);
    await refused(post(w, room, 'move', { move: { card: 0 } }), 409, /oturmuyorsun/);
    await refused(post(a, room, 'move', { move: { card: other.mine.hand[0] } }), 409, /elinde değil/);
    await refused(post(a, room, 'move'), 409, /elinde değil/);
    await refused(post(a, room, 'start'), 409, /zaten başladı/);
    // Two moves at once: one is played.
    const two = await Promise.all(t.mine.hand.slice(0, 2).map((c) => post(a, room, 'move', { move: { card: c } })));
    assert.deepEqual(two.map(([st]) => st).sort(), [200, 409]);
    assert.equal((await read(a, room)).mine.hand.length, 3);
    await act(a, room, 'close');
  });

  test('süresi biten yerine masa oynar, iki kezde yerine bot oturur; el biter, sıradaki el kendiliğinden başlar; kimse kalmayınca masa kalkar', async () => {
    const a = await person('Cem');
    const b = await person('Deniz');
    const room = await openRoom(a);
    await act(a, room, 'open', { game: 'pisti', options: { to: 101 } });
    await act(b, room, 'join');
    await act(a, room, 'start');
    // b plays when it is their turn, a never does.
    const step = async () => {
      const t = await peek(room);
      if (t?.status === 'playing' && t.turn === 1) await post(b, room, 'move', { move: { card: t.g.hands[1][0] } });
      return t;
    };
    await until(async () => (await step())?.seats[0] === null, 'bot oturdu', 12_000);
    assert.equal((await read(b, room)).seats[0].name, 'Bot 1');
    // Back to the own seat, the hand of it and all.
    const back = await act(a, room, 'join', { seat: 1 });
    assert.equal(back.mySeat, 0);
    await act(a, room, 'leave');
    await until(async () => (await step())?.hand === 2, 'ikinci el', 30_000);
    const from = lkCalls.length;
    await act(b, room, 'leave');
    assert.equal(await read(b, room), null);
    await until(() => packets(from, room).some((p) => p.brief === null), 'masa kalktı');
    assert.equal((await h.sql.query('SELECT 1 FROM game_tables WHERE room_id = $1', [room])).rowCount, 0);
  });

  test('tek kişi botlarla oynar: okeyde bir el ve sıradaki el, pişti tek elde biter ve yeniden başlar', async () => {
    const a = await person('Ege');
    const room = await openRoom(a);
    await act(a, room, 'open', { game: 'okey', options: { hands: 3 } });
    let t = await act(a, room, 'start');
    assert.equal(t.mine.hand.length, 15);
    await until(async () => {
      const s = await peek(room);
      assert.ok(s, 'masa kalktı');
      if (s.status === 'playing' && s.turn === 0 && s.hand === 1) await post(a, room, 'move', { move: s.g.phase === 'draw' ? { draw: 'pile' } : { discard: s.g.hands[0].at(-1) } });
      return s.hand === 2;
    }, 'ikinci el', 60_000);
    await act(a, room, 'close');
    await act(a, room, 'open', { game: 'pisti', options: { to: 0 } });
    await act(a, room, 'start');
    await until(async () => {
      const s = await peek(room);
      if (s.status === 'playing' && s.turn === 0) await post(a, room, 'move', { move: { card: s.g.hands[0][0] } });
      return s.status === 'over';
    }, 'pişti bitti', 60_000);
    t = await read(a, room);
    assert.deepEqual([t.done, t.leftMs, t.pub.result.count[0] + t.pub.result.count[1]], [true, null, 52]);
    await new Promise((r) => setTimeout(r, 700));
    assert.equal((await peek(room)).status, 'over', 'biten maç kendiliğinden başlamaz');
    const again = await act(a, room, 'again');
    assert.deepEqual([again.hand, again.scores, again.status], [1, [0, 0], 'playing']);
    await act(a, room, 'close');
  });

  test('ludo: zarı sunucu atar, uydurma zar geçmez; herkes aynı tahtayı görür; maç biter, yeniden başlar', async () => {
    const a = await person('Kaan');
    const w = await person('Lale');
    const room = await openRoom(a);
    await refused(post(a, room, 'open', { game: 'ludo', options: { seats: 3 } }), 400, /ayarı/);
    await act(a, room, 'open', { game: 'ludo', options: { seats: 2, pieces: 2 } });
    await refused(post(a, room, 'open', { game: 'okey' }), 409, /açık bir Ludo masası/);
    let t = await act(a, room, 'start');
    assert.deepEqual([t.name, t.opts, t.pub.colors, t.mine, t.done], ['Ludo', { seats: 2, pieces: 2 }, [0, 2], null, false]);
    await until(async () => (await peek(room)).turn === 0, 'sıra bende');
    await refused(post(a, room, 'move', { move: { piece: 0 } }), 409, /Önce zar at/);
    await refused(post(a, room, 'move', { move: { die: 6 } }), 409, /Önce zar at/);
    // Two taps at once throw once.
    const n = (await peek(room)).g.n;
    const two = await Promise.all([post(a, room, 'move', { move: { roll: 1, die: 6 } }), post(w, room, 'move', { move: { roll: 1 } })]);
    assert.deepEqual(two.map(([st]) => st), [200, 409]);
    assert.equal(two[0][1].table.pub.n, n + 1);
    const shown = await read(w, room);
    assert.deepEqual([shown.mySeat, shown.mine], [-1, null]);
    // Nearly there, so the match ends without waiting for a whole one.
    await h.sql.query("UPDATE game_tables SET state = jsonb_set(jsonb_set(jsonb_set(state, '{g,pieces}', '[[56, 55], [-1, -1]]'), '{g,phase}', '\"roll\"'), '{turn}', '0'), acted_at = now(), turn_at = now() WHERE room_id = $1", [room]);
    await until(async () => {
      const s = await peek(room);
      if (s.status === 'playing' && s.turn === 0 && s.g.phase === 'roll') await post(a, room, 'move', { move: { roll: 1 } });
      return s.status === 'over';
    }, 'maç bitti', 60_000);
    t = await read(a, room);
    assert.deepEqual([t.done, t.winners, t.scores[0], t.leftMs], [true, [0], 2, null]);
    const again = await act(a, room, 'again');
    assert.deepEqual([again.status, again.scores, again.pub.n], ['playing', [0, 0], 0]);
    await act(a, room, 'close');
  });

  test('fiske: vuruşu sunucu hesaplar, sonucu herkes aynı görür; sırası olmayan vuramaz; maç biter, yeniden başlar', async () => {
    const a = await person('Mert');
    const w = await person('Nil');
    const room = await openRoom(a);
    await refused(post(a, room, 'open', { game: 'fiske', options: { seats: 3 } }), 400, /ayarı/);
    await act(a, room, 'open', { game: 'fiske', options: { seats: 2 } });
    await refused(post(a, room, 'open', { game: 'ludo' }), 409, /açık bir Fiske masası/);
    let t = await act(a, room, 'start');
    assert.deepEqual([t.name, t.opts, t.pub.at.length, t.mine, t.done], ['Fiske', { seats: 2 }, 19, null, false]);
    const put = (at, red) => h.sql.query("UPDATE game_tables SET state = state || $2::jsonb, acted_at = now(), turn_at = now() WHERE room_id = $1", [room, JSON.stringify({ turn: 0, status: 'playing', pause: 0, g: { light: 0, at, red, run: 0, n: 40, last: null } })]);
    const at = Array(19).fill(null);
    Object.assign(at, { 0: [101, 104], 9: [600, 300], 10: [500, 300] });
    await put(at, { team: 0, wait: false, back: 0 });
    await refused(post(a, room, 'move', { move: { x: 500, a: 0, p: 900 } }), 409, /çek ve bırak/);
    await refused(post(w, room, 'move', { move: { x: 500, a: 0, p: 50 } }), 409, /oturmuyorsun/);
    // Two hands at once shoot once: a sinking shot ends the match.
    const shot = { x: 500, a: (Math.atan2(149 - 500, 838 - 153) * 180) / Math.PI, p: 45, sunk: [[1, 2, 3]] };
    const two = await Promise.all([post(a, room, 'move', { move: shot }), post(a, room, 'move', { move: shot })]);
    assert.deepEqual(two.map(([st]) => st).sort(), [200, 409]);
    t = await read(a, room);
    assert.deepEqual([t.done, t.winners, t.scores, t.pub.last.sunk.map(([i]) => i), t.leftMs], [true, [0], [9, 7], [0], null]);
    const seen = await read(w, room);
    assert.deepEqual([seen.mySeat, seen.mine, seen.pub], [-1, null, t.pub]);
    const again = await act(a, room, 'again');
    assert.deepEqual([again.status, again.scores, again.pub.n], ['playing', [0, 0], 0]);
    await act(a, room, 'close');
  });

  test('oda kapanınca masa oynanmaz ve kalkar', async () => {
    const a = await person('Firuze');
    const room = await openRoom(a);
    await act(a, room, 'open', { game: 'batak' });
    await act(a, room, 'start');
    await ok(call('POST', '/api/rooms/close', { id: room }, a.session));
    await refused(call('GET', `/api/tables?room=${room}`, null, a.session), 404, /kapalı/);
    await until(async () => !(await h.sql.query('SELECT 1 FROM game_tables WHERE room_id = $1', [room])).rowCount, 'masa kalktı');
  });

  test('anahtar kapalıyken yeni masa açılmaz, oturulmaz, el dağıtılmaz; süren el oynanır', async () => {
    const a = await person('Gül');
    const b = await person('Hakan');
    const room = await openRoom(a);
    const other = await openRoom(b);
    await act(a, room, 'open', { game: 'pisti' });
    const t = await act(a, room, 'start');
    await h.setLive({ features_off: ['tables'] });
    await until(async () => (await call('POST', '/api/tables', { room: other, action: 'open', game: 'okey' }, b.session))[0] === 503, 'kapandı', 20_000);
    await refused(post(b, room, 'join'), 503, /geçici olarak kapalı/);
    const now = await read(a, room);
    if (now.status === 'playing' && now.turn === 0) await act(a, room, 'move', { move: { card: now.mine.hand[0] } });
    assert.ok(t.mine.hand.length === 4);
    await act(a, room, 'close');
    await h.setLive({ features_off: null });
  });

  test('silinen hesabın masası gider', async () => {
    const a = await person('Işıl');
    const b = await person('Jale');
    const room = await openRoom(a);
    await act(a, room, 'open', { game: 'okey' });
    await act(b, room, 'join');
    const out = await call('DELETE', '/api/me', { confirm: true }, b.session);
    assert.equal(out[0], 200, JSON.stringify(out[1]));
    assert.equal((await h.sql.query('SELECT 1 FROM game_tables WHERE room_id = $1', [room])).rowCount, 0);
  });
});
