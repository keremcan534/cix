// Jeton Ekonomisi ve Satış Tahmini: the sums, averages and spreads (coin-economy-rules.mjs), without a database.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { activeBalance, addDays, askedSpan, byPerson, changeOf, dayAt, dayList, figuresOf, firstWholeDay, gapsOf, histogram, quantile, repeatRates, seriesOf, topPayers } from '../coin-economy-rules.mjs';

const T = (s) => Date.parse(`${s}+03:00`);

describe('Jeton ekonomisi: tanımlar', () => {
  test('net tüketim = brüt − iade edilen harcama − geri kazanılan; bonus, çevrilen ve mağaza iadesi karışmaz', () => {
    const f = figuresOf({ bought: 1000, 'free:welcome': 50, 'free:purchase': 200, converted: 70, voided: 90, 'undo:bought': 100, 'undo:free': 5, test: 40, 'undo:test': 40, 'spend:gift': 300, 'spend:game': 500, 'back:game': 40, 'won:game': 380, 'spend:lucky': 100, 'won:lucky': 60, 'spend:talk': 30, 'back:talk': 10, 'spend:other': 5 });
    assert.deepEqual([f.gross, f.returned, f.won, f.net], [935, 50, 440, 445]);
    assert.deepEqual([f.uses.gift, f.uses.game, f.uses.lucky, f.uses.talk, f.uses.other], [300, 80, 40, 20, 5]);
    assert.equal(Object.values(f.uses).reduce((a, b) => a + b), f.net);
    assert.deepEqual([f.free, f.converted, f.undoBought], [250, 70, 100]);
    assert.equal(changeOf(f), 1000 + 90 + 250 + 70 - 100 - 5 - 445);
  });
  test('ilk tam gün: gece ilk saatte başlayan gün sayılır, sonrası sayılmaz', () => {
    assert.equal(firstWholeDay(T('2026-12-05T00:37:00')), '2026-12-05');
    assert.equal(firstWholeDay(T('2026-12-05T09:00:00')), '2026-12-06');
    assert.equal(dayAt(T('2026-12-05T00:00:00')), '2026-12-05');
    assert.equal(dayAt(T('2026-12-04T23:59:59')), '2026-12-04');
  });
  test('dönem: boşsa son 30 tam gün ve bugün; bozuk, ters, gelecekte ve 90 günden uzun olan reddedilir', () => {
    const ask = (s) => askedSpan(new URLSearchParams(s), '2026-12-28');
    assert.deepEqual(ask(''), { from: '2026-11-28', to: '2026-12-28' });
    assert.deepEqual(ask('from=2026-09-29'), { from: '2026-09-29', to: '2026-12-28' });
    assert.deepEqual(ask('from=2026-12-20&to=2027-01-05'), { from: '2026-12-20', to: '2026-12-28' });
    for (const s of ['from=2026-13-01', 'from=2026-02-30&to=2026-03-02', 'to=dün', 'from=2026-12-20&to=2026-12-10', 'from=2027-01-01&to=2027-01-02', 'from=2026-01-01&to=2026-12-01', 'from=2026-09-28']) assert.throws(() => ask(s), Error, s);
  });
});

describe('Jeton ekonomisi: ortalamalar', () => {
  const days = dayList('2026-12-05', '2026-12-20');
  const rows = days.map((day, i) => ({ day, bought: 100 + i, net: i === 3 ? -50 : 50, gross: 200, played: 100, gameWon: i === 0 ? 0 : 90, spenders: 5, balance: 1000 }));
  test('3, 7 ve 14 günlük: yeterli tam gün yoksa boş, oranlar toplamların oranı', () => {
    const s = seriesOf(rows, '2026-12-05');
    assert.equal(s.length, 16);
    assert.deepEqual([s[1].bought_3, s[2].bought_3, s[5].bought_7, s[6].bought_7, s[12].bought_14, s[13].bought_14], [null, 101, null, 103, null, 107]);
    // Days 1–3: 0 + 90 + 90 won of 300, not the mean of 0, 90 and 90 %.
    assert.equal(s[2].rtp_3, 60);
    // Days 2–4 with a day of −50: (101+102+103) ÷ (50+50−50).
    assert.equal(s[3].ratio_3, 6.12);
    assert.equal(s[6].runway_7, 28);
    assert.equal(s[0].perUser, 10);
  });
  test('net tüketim sıfır ya da eksiyse oran ve stok süresi boş, sonsuz ya da eksi değil', () => {
    const s = seriesOf(rows, '2026-12-08');
    assert.equal(s[0].day, '2026-12-08');
    assert.deepEqual([s[0].ratio, s[0].runway], [null, null]);
    assert.equal(s[0].net, -50);
  });
  test('seçilen dönemden önceki günler ortalamaya girer, listeye girmez', () => {
    const s = seriesOf(rows, '2026-12-18');
    // The 14 days up to 18 Dec are 5–18 Dec: the mean of 100 … 113.
    assert.deepEqual([s.length, s[0].day, s[0].bought_14, s[2].bought_3], [3, '2026-12-18', 107, 114]);
  });
});

describe('Jeton ekonomisi: bakiye ve kişiler', () => {
  test('aktif bakiye: son 14 günde hareketi olan, o günkü kapanışıyla; silinen hesap çıkar', () => {
    const days = dayList('2026-12-05', '2026-12-25');
    const moves = new Map([
      ['a', [['2026-12-05', 100], ['2026-12-07', 40]]],
      ['b', [['2026-11-20', 9999], ['2026-12-10', 500]]],
      ['c', [['2026-12-06', 1000]]],
      ['d', [['2026-12-01', 70]]],
    ]);
    const r = activeBalance(moves, days, new Map([['c', '2026-12-09']]));
    const of = (d) => { const x = r.find((y) => y.day === d); return [x.balance, x.active]; };
    assert.deepEqual(of('2026-12-05'), [170, 2]);
    assert.deepEqual(of('2026-12-06'), [1170, 3]);
    assert.deepEqual(of('2026-12-07'), [1110, 3]);
    assert.deepEqual(of('2026-12-09'), [110, 2]);
    assert.deepEqual(of('2026-12-14'), [610, 3]);
    assert.deepEqual(of('2026-12-15'), [540, 2]);
    assert.deepEqual(of('2026-12-20'), [540, 2]);
    assert.deepEqual(of('2026-12-21'), [500, 1]);
    assert.deepEqual(of('2026-12-24'), [0, 0]);
  });
  test('alım arası, yeniden alma ve dağılım: süresi dolmamış kişi orana girmez', () => {
    const buy = (user, at, tl = 10) => ({ user, at: T(at), tl, coins: 100 });
    const people = byPerson([buy('a', '2026-12-10T12:00:00'), buy('a', '2026-12-05T12:00:00'), buy('b', '2026-12-06T12:00:00'), buy('c', '2026-12-19T12:00:00'), buy('c', '2026-12-19T18:00:00')]);
    assert.deepEqual(gapsOf(people), [5, 0.25]);
    assert.deepEqual(gapsOf(people, T('2026-12-15T00:00:00')), [0.25]);
    const r = repeatRates(people, T('2026-12-20T12:00:00'));
    assert.deepEqual([r.buyers, r.again], [3, 2]);
    assert.deepEqual(r.within, [{ days: 1, of: 3, again: 1 }, { days: 3, of: 2, again: 0 }, { days: 7, of: 2, again: 1 }, { days: 14, of: 2, again: 1 }]);
    assert.deepEqual(histogram([0, 50, 51, 5000], [50, 100]), [{ to: 50, n: 2 }, { to: 100, n: 1 }, { to: null, n: 1 }]);
    assert.deepEqual([quantile([], 0.5), quantile([1, 3], 0.5), quantile([4, 1, 2, 3, 5], 0.25)], [null, 2, 2]);
  });
  test('en çok ödeyenler: pay toplam gelirin içinden; ödemesi olmayan sayılmaz', () => {
    const t = topPayers([{ user: 'a', tl: 60, coins: 1 }, { user: 'b', tl: 30, coins: 1 }, { user: 'a', tl: 10, coins: 1 }, { user: 'c', tl: 0, coins: 5 }], 1);
    assert.deepEqual([t.payers, t.total, t.top, t.share], [2, 100, 70, 70]);
    assert.deepEqual(t.rows, [{ user: 'a', tl: 70, coins: 2, count: 2, share: 70 }]);
    assert.equal(topPayers([]).share, null);
  });
  test('gün listesi', () => {
    assert.deepEqual(dayList('2026-12-30', '2027-01-01'), ['2026-12-30', '2026-12-31', '2027-01-01']);
    assert.deepEqual(dayList('2026-12-30', '2026-12-29'), []);
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  });
});
