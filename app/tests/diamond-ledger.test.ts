/// <reference types="node" />
// Kazanç Detayları's own rules (lib/diamond-ledger): the periods in Türkiye's time, how they are named and stepped through, the
// list with its days, the totals and filters over the server's kinds, a page added or read again, and the demo's answers.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  appendRows, breakdownOf, canStep, clockOf, dayFor, dayOf, demoGifts, demoPage, demoRows, filtersOf, isDayText, listItems, periodChoices, periodDates, periodEnd, periodName,
  periodStart, periodTitle, placeName, refreshRows, rowStamp, rowTitle, stepPeriod, toRow, totalsOf, type KindSum, type RawRow, type Row,
} from '@/lib/diamond-ledger';

const at = (iso: string) => Date.parse(iso);
const raw = (id: number, p: Partial<RawRow> = {}): RawRow => ({ id, kind: 'gift', title: 'Gül', amount: 10, balance: 100, at: '2026-12-23T09:00:00.000Z', from: 'u1', code: `r${id}`, ...p });
const kind = (key: string, group: KindSum['group'], i: number, o: number, n: number): KindSum => ({ key, group, label: key, in: i, out: o, n });

describe('Dönemler (Türkiye saati)', () => {
  test("the day turns at Türkiye's midnight, wherever the phone is", () => {
    assert.equal(dayOf(at('2026-12-22T20:59:59.999Z')), '2026-12-22');
    assert.equal(dayOf(at('2026-12-22T21:00:00.000Z')), '2026-12-23');
    assert.equal(clockOf(at('2026-12-22T21:05:00.000Z')), '00:05');
  });

  test('a week is Monday to Sunday, a month the calendar one', () => {
    assert.equal(periodStart('week', '2026-12-21'), '2026-12-21'); // Monday
    assert.equal(periodStart('week', '2026-12-27'), '2026-12-21'); // Sunday
    assert.equal(periodStart('week', '2027-01-03'), '2026-12-28'); // over the year
    assert.equal(periodStart('month', '2026-12-23'), '2026-12-01');
    assert.deepEqual([periodEnd('day', '2026-12-23'), periodEnd('week', '2026-12-21'), periodEnd('month', '2027-02-01'), periodEnd('month', '2028-02-01')], ['2026-12-23', '2026-12-27', '2027-02-28', '2028-02-29']);
  });

  test('stepping back and forth', () => {
    assert.equal(stepPeriod('day', '2026-12-01', -1), '2026-11-30');
    assert.equal(stepPeriod('week', '2026-12-28', 1), '2027-01-04');
    assert.equal(stepPeriod('month', '2026-01-01', -1), '2025-12-01');
    const today = '2026-12-23';
    assert.deepEqual(canStep('week', '2026-12-21', today, '2026-12-10'), { next: false, back: true });
    assert.deepEqual(canStep('week', '2026-12-07', today, '2026-12-10'), { next: true, back: false });
    assert.deepEqual(canStep('day', today, today, null), { next: false, back: false }, 'nothing before the first diamond');
    assert.deepEqual(canStep('day', today, today, undefined), { next: false, back: true }, 'the first diamond is not known yet');
    assert.deepEqual(canStep('all', today, today, '2026-01-01'), { next: false, back: false });
  });

  test('going from one length to another stays where the person was', () => {
    const today = '2026-12-23';
    assert.equal(dayFor('week', '2026-12-21', today), today);
    assert.equal(dayFor('month', '2026-11-01', today), '2026-11-30');
    assert.equal(periodStart('week', dayFor('day', '2026-12-08', today)), '2026-12-07');
    assert.equal(dayFor('all', '2026-01-01', today), today);
  });

  test('names and dates; the year only when it is another one', () => {
    const today = '2026-12-23';
    assert.equal(periodTitle('day', today, today), 'Bugün · 23 Aralık Çarşamba');
    assert.equal(periodTitle('day', '2026-12-22', today), 'Dün · 22 Aralık Salı');
    assert.equal(periodTitle('day', '2025-12-31', today), '31 Aralık 2025 Çarşamba');
    assert.equal(periodTitle('week', '2026-12-21', today), 'Bu hafta · 21–27 Aralık');
    assert.equal(periodTitle('week', '2026-11-30', today), '30 Kasım – 6 Aralık');
    assert.equal(periodDates('week', '2025-12-29', today), '29 Aralık 2025 – 4 Ocak 2026');
    assert.equal(periodName('month', '2026-11-01', today), 'Geçen ay');
    assert.equal(periodDates('month', '2026-11-01', today), 'Kasım 2026');
    assert.equal(periodTitle('all', today, today), 'Tüm zamanlar');
    assert.deepEqual(['2026-12-23', '2026-13-45', '23', undefined].map(isDayText), [true, false, false, false]);
  });

  test('the list of periods ends with the first diamond’s and always has the one on screen', () => {
    const c = periodChoices('week', '2026-12-21', '2026-12-23', '2026-12-08');
    assert.deepEqual(c.map((x) => x.key), ['2026-12-21', '2026-12-14', '2026-12-07']);
    assert.equal(c[0].label, 'Bu hafta · 21–27 Aralık');
    const far = periodChoices('day', '2026-01-05', '2026-12-23', '2026-01-01');
    assert.equal(far.length, 61);
    assert.equal(far.at(-1)!.key, '2026-01-05');
    assert.equal(periodChoices('month', '2026-12-01', '2026-12-23', undefined).length, 24, 'before the first diamond is known');
    assert.deepEqual(periodChoices('month', '2026-12-01', '2026-12-23', null).map((x) => x.key), ['2026-12-01']);
  });
});

describe('Satırlar', () => {
  test('a server row gets its day and clock in Türkiye', () => {
    const r = toRow(raw(1, { at: '2026-12-22T21:05:00.000Z' }));
    assert.deepEqual([r.day, r.clock, r.gift, r.place, r.minute], ['2026-12-23', '00:05', null, null, null]);
    assert.equal(rowStamp(r, '2026-12-23'), '00:05');
    assert.equal(rowStamp(r, '2026-12-24'), '23 Ara 00:05');
    assert.deepEqual([toRow(raw(2, { at: 'bozuk' })).day, rowStamp(toRow(raw(2, { at: 'bozuk' })), '2026-12-23')], ['', '']);
  });

  test('a call says its minute; an unknown place says nothing', () => {
    assert.equal(rowTitle({ title: 'Sesli arama', minute: 3 }), 'Sesli arama · 3. dakika');
    assert.equal(rowTitle({ title: 'Gül', minute: null }), 'Gül');
    assert.deepEqual([placeName('room'), placeName('other'), placeName('constructor'), placeName(null)], ['Odada', null, null, null]);
  });

  test('the next page is added once; the first page read again keeps what was scrolled to', () => {
    const rows = (...ids: number[]) => ids.map((id) => toRow(raw(id)));
    const ids = (r: Row[] | null) => r && r.map((x) => x.id);
    assert.deepEqual(ids(appendRows(rows(9, 8, 7), rows(7, 6, 5))), [9, 8, 7, 6, 5]);
    assert.deepEqual(ids(refreshRows(rows(9, 8, 7, 6, 5), rows(11, 10, 9, 8))), [11, 10, 9, 8, 7, 6, 5]);
    assert.deepEqual(ids(refreshRows(rows(2, 1), rows(3, 2, 1))), [3, 2, 1]);
    assert.equal(refreshRows(rows(3, 2, 1), rows(90, 89, 88)), null, 'too much is new: the list starts over');
    assert.equal(refreshRows([], rows(3)), null);
  });

  test('a day has a flat list; a week heads each day with its totals', () => {
    const rows = [raw(3), raw(2), raw(1, { at: '2026-12-22T20:59:00.000Z' })].map(toRow);
    const days = [{ day: '2026-12-23', in: 20, out: 0, n: 2 }, { day: '2026-12-22', in: 10, out: 5, n: 2 }];
    assert.deepEqual(listItems(rows, days, 'day').map((x) => x.key), ['3', '2', '1']);
    const week = listItems(rows, days, 'week');
    assert.deepEqual(week.map((x) => x.key), ['g2026-12-23', '3', '2', 'g2026-12-22', '1']);
    assert.deepEqual(week.map((x) => (x.type === 'row' ? x.line : x.sum?.out)), [0, false, true, 5, false]);
    assert.equal(new Set(week.map((x) => x.key)).size, week.length);
  });
});

describe('Toplamlar ve süzgeçler', () => {
  const kinds = [kind('gift', 'in', 900, 0, 9), kind('message', 'in', 40, 0, 20), kind('photo', 'in', 0, 0, 0), kind('other', 'other', 5, 0, 1), kind('withdraw', 'out', 300, 700, 2), kind('taken', 'out', 0, 50, 1), kind('fee', 'out', 0, 0, 0)];

  test('what came back from a withdrawal is not earned', () => {
    assert.deepEqual(totalsOf(kinds), { in: 945, out: 750, back: 300, n: 33 });
    assert.deepEqual(totalsOf(kinds, 'in'), { in: 945, out: 0, back: 0, n: 30 });
    assert.deepEqual(totalsOf(kinds, 'out'), { in: 0, out: 750, back: 300, n: 3 });
    assert.deepEqual(totalsOf(kinds, 'message'), { in: 40, out: 0, back: 0, n: 20 });
    assert.deepEqual(totalsOf([]), { in: 0, out: 0, back: 0, n: 0 });
  });

  test('the filters: every way to earn, then the expenses there are; the chosen one stays', () => {
    assert.deepEqual(filtersOf(kinds).map((f) => f.key), ['all', 'gift', 'message', 'photo', 'other', 'out', 'withdraw', 'taken']);
    assert.deepEqual(filtersOf(kinds).map((f) => f.n), [33, 9, 20, 0, 1, 3, 2, 1]);
    assert.equal(filtersOf(kinds, { key: 'fee', label: 'Ajans ücretleri' }).at(-1)!.label, 'Ajans ücretleri');
    assert.equal(filtersOf(kinds, { key: 'gift', label: 'x' }).length, 8);
  });

  test('the breakdown: earnings first, the largest on top, nothing empty', () => {
    assert.deepEqual(breakdownOf(kinds).map((k) => [k.key, k.in, k.out]), [['gift', 900, 0], ['message', 40, 0], ['other', 5, 0], ['withdraw', 300, 700], ['taken', 0, 50]]);
  });
});

describe('Demo kayıtları (sunucusuz)', () => {
  const today = '2026-12-23';
  const rows = demoRows(
    [
      { amount: 50, source: 'Hediye', fromId: 'u1', time: '00:10', gift: { id: 'gul', name: 'Gül', emoji: '🌹', count: 5 } },
      { amount: 30, source: 'Hediye', fromId: 'u2', time: '09:00', day: '2026-12-22', gift: { id: 'gul', name: 'Gül', emoji: '🌹', count: 3 } },
      { amount: 200, source: 'Hediye', fromId: 'u1', time: '10:00', day: '2026-12-22', gift: { id: 'tac', name: 'Taç', emoji: '👑', count: 1 } },
      { amount: 20, source: 'Görev', time: '12:00', day: '2026-12-1' },
    ],
    [
      { ref: 'c1', currency: 'diamond', amount: -100, reason: 'Jetona çevrildi', time: '13:00', day: '2026-12-22' },
      { ref: 'c2', currency: 'coin', amount: -5, reason: 'Jeton', time: '13:00' },
      { ref: 'c3', currency: 'diamond', amount: 50, reason: 'Hediye alındı', time: '13:00' },
    ],
    today,
    (s) => `${s} geliri`,
  );

  test("the phone's records become rows with Türkiye's days; coins and doubled income stay out", () => {
    assert.equal(rows.length, 5);
    assert.equal(new Set(rows.map((r) => r.id)).size, 5);
    assert.deepEqual([rows[0].day, rows[0].clock, rows[0].title], [today, '00:10', 'Gül']);
    assert.equal(rows[3].title, 'Görev geliri');
  });

  test('a period of them answers as the server does', () => {
    const day = demoPage(rows, { period: 'day', day: today, kind: 'all' }, today);
    assert.deepEqual([day.rows.length, totalsOf(day.kinds).in, day.first], [1, 50, '2026-12-01']);
    const week = demoPage(rows, { period: 'week', day: today, kind: 'all' }, today);
    assert.deepEqual(week.days, [{ day: today, in: 50, out: 0, n: 1 }, { day: '2026-12-22', in: 230, out: 100, n: 3 }]);
    assert.deepEqual(demoPage(rows, { period: 'week', day: today, kind: 'out' }, today).rows.map((r) => r.amount), [-100]);
    assert.equal(demoPage(rows, { period: 'month', day: today, kind: 'bonus' }, today).rows.length, 1);
  });

  test('its gifts, and one gift with who sent it', () => {
    const g = demoGifts(rows, { period: 'week', day: today }, today).gifts;
    assert.deepEqual(g.map((x) => [x.title, x.gift.count, x.total, x.n, x.senderCount]), [['Taç', 1, 200, 1, 1], ['Gül', 8, 80, 2, 2]]);
    const one = demoPage(rows, { period: 'week', day: today, kind: 'gift', gift: 'Gül' }, today);
    assert.deepEqual(one.senders, [{ id: 'u1', count: 5, total: 50, n: 1 }, { id: 'u2', count: 3, total: 30, n: 1 }]);
    assert.equal(one.rows.length, 2);
  });
});
