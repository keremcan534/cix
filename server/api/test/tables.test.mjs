// Oyun masası (tables.mjs, tables/) against a real Postgres and a fake LiveKit: the three games' rules, bots that always
// play a legal move, only staff open a table, only people in the room sit, hands only to their owner, bans and blocks,
// turns and times, a bot taking a seat and giving it back, two moves at once, the switch, account deletion.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';
import * as batak from '../tables/batak.mjs';
import * as okey from '../tables/okey.mjs';
import * as pisti from '../tables/pisti.mjs';
import { MISSES, TABLE_GAMES, autoPlay, knownTable, leave, openTable, people, play, sit, start, tableOptions, viewOf } from '../tables/rules.mjs';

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

describe('Masanın ortak kuralları', () => {
  test('seçenekler: yalnız bilinenler; bozuk durum tanınmaz', () => {
    assert.deepEqual(Object.keys(TABLE_GAMES), ['okey', 'pisti', 'batak']);
    assert.deepEqual([tableOptions('okey', null), tableOptions('okey', { hands: 4 }), tableOptions('okey', { hands: 10 })], [{ seats: 4, hands: 5 }, null, { seats: 4, hands: 10 }]);
    assert.deepEqual([tableOptions('pisti', { seats: 3 }), tableOptions('pisti', { seats: 4, to: 101 }), tableOptions('pisti', { to: '51' })], [null, { seats: 4, to: 101 }, null]);
    assert.deepEqual([tableOptions('batak', { hands: 11 }), tableOptions('batak', { hands: -1 })], [{ seats: 4, hands: 11 }, null]);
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
    for (const [game, o] of [['okey', {}], ['pisti', {}], ['pisti', { seats: 4 }], ['batak', {}]]) {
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
    await refused(post(owner, room, 'open', { game: 'ludo' }), 400, /Geçersiz oyun/);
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
