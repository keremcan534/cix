// Takvim kuralları (calendar-rules.mjs), no database: the burç seasons, every date model, Turkey's midnight, leap
// years, spans over the new year, the windows around the real day and unverified yearly days.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { DAY, ZODIAC, checkRule, isoDay, occurrenceOf, openOccurrence, parseDay, realOf, stateOf, trDay, zodiacAt } from '../calendar-rules.mjs';

const at = (s) => Date.parse(s);
const days = (o) => [isoDay(o.start), isoDay(o.end - DAY)];

describe('Takvim kuralları', () => {
  test('gün İstanbul saatiyle 00.00’da başlar', () => {
    assert.equal(new Date(trDay(2026, 10, 29)).toISOString(), '2026-10-28T21:00:00.000Z');
    assert.equal(parseDay('2027-02-29'), null, 'olmayan gün');
    assert.equal(isoDay(parseDay('2028-02-29')), '2028-02-29');
  });

  test('burçlar yılı boşluksuz ve çakışmasız kaplar; Oğlak yıl atlar, Balık artık yılda 29 Şubat’ı alır', () => {
    for (const year of [2026, 2027, 2028]) {
      let t = trDay(year, 1, 1);
      while (t < trDay(year + 1, 1, 1)) {
        const z = zodiacAt(t);
        assert.ok(z, isoDay(t));
        const count = ZODIAC.filter((x) => [year - 1, year].some((y) => { const r = realOf('range', x.rule, y); return r.start <= t && t < r.end; })).length;
        assert.equal(count, 1, `${isoDay(t)} tek burç`);
        t += DAY;
      }
    }
    assert.equal(zodiacAt(at('2026-12-21T20:59:59Z')).key, 'yay', '21 Aralık 23.59 hâlâ Yay');
    assert.equal(zodiacAt(at('2026-12-21T21:00:00Z')).key, 'oglak', '22 Aralık 00.00 Oğlak');
    const oglak = zodiacAt(at('2027-01-10T12:00:00Z'));
    assert.deepEqual([oglak.key, isoDay(oglak.start), isoDay(oglak.end)], ['oglak', '2026-12-22', '2027-01-20']);
    assert.equal(zodiacAt(at('2028-02-29T12:00:00Z')).key, 'balik');
    assert.equal(zodiacAt(at('2026-11-22T00:00:00Z')).key, 'yay', '22 Kasım 03.00 TR');
  });

  test('tarih türleri', () => {
    assert.deepEqual(days(realOf('fixed', { month: 10, day: 29 }, 2026)), ['2026-10-29', '2026-10-29']);
    // Anneler Günü: May's 2nd Sunday; Babalar Günü: June's 3rd.
    assert.equal(isoDay(realOf('nth', { month: 5, weekday: 0, nth: 2 }, 2026).start), '2026-05-10');
    assert.equal(isoDay(realOf('nth', { month: 5, weekday: 0, nth: 2 }, 2027).start), '2027-05-09');
    assert.equal(isoDay(realOf('nth', { month: 6, weekday: 0, nth: 3 }, 2026).start), '2026-06-21');
    assert.equal(isoDay(realOf('nth', { month: 12, weekday: 5, nth: -1 }, 2026).start), '2026-12-25', 'Aralık’ın son cuması');
    assert.equal(realOf('nth', { month: 2, weekday: 0, nth: 5 }, 2026), null, '5. pazarı olmayan Şubat');
    assert.equal(realOf('yearly', { days: 3 }, 2026), null, 'yıllık kayıt olmadan gün yok');
    assert.equal(realOf('once', { start: '2027-03-01', days: 2 }, 2026), null);
    assert.deepEqual(days(realOf('once', { start: '2027-03-01', days: 2 }, 2027)), ['2027-03-01', '2027-03-02']);
  });

  test('kuralların denetimi', () => {
    assert.match(checkRule('fixed', { month: 2, day: 29 }).error, /29 Şubat/);
    assert.match(checkRule('nth', { month: 5, weekday: 7, nth: 2 }).error, /haftanın günü/);
    assert.match(checkRule('once', { start: '2027-13-01' }).error, /gerçek bir gün/);
    assert.match(checkRule('x', {}).error, /Tarih türü/);
    assert.deepEqual(checkRule('fixed', { month: 2, day: 14 }).rule, { month: 2, day: 14, days: 1 });
    assert.match(checkRule('fixed', { month: 2, day: 14, days: 0 }).error, /Süre/);
  });

  test('etkinlik, satış ve duyuru gerçek günden ayrı; doğrulanmamış yıllık gün yayınlanmaz', () => {
    const sevgililer = { model: 'fixed', rule: { month: 2, day: 14, days: 1 }, before: 7, after: 2, saleBefore: null, saleAfter: 0, announceDays: 3 };
    const o = occurrenceOf(sevgililer, 2027);
    assert.deepEqual([isoDay(o.realStart), isoDay(o.start), isoDay(o.end - DAY), isoDay(o.saleStart), isoDay(o.saleEnd - DAY), isoDay(o.announceAt)], ['2027-02-14', '2027-02-07', '2027-02-16', '2027-02-07', '2027-02-14', '2027-02-04']);
    assert.ok(openOccurrence(sevgililer, at('2027-02-15T10:00:00Z'), 'event'));
    assert.equal(openOccurrence(sevgililer, at('2027-02-15T10:00:00Z'), 'sale'), null, 'satış 14’ünde biter');

    const bayram = { model: 'yearly', rule: { days: 3 }, before: 0, after: 0, dates: new Map([[2027, { startsOn: '2027-03-10', days: 3, verified: false }]]) };
    assert.equal(occurrenceOf(bayram, 2027), null, 'doğrulanmamış kayıt sayılmaz');
    bayram.dates.get(2027).verified = true;
    assert.deepEqual(days(occurrenceOf(bayram, 2027)), ['2027-03-10', '2027-03-12']);
    // A verified record moves a fixed day too (a manual exception), the real day of other years stays.
    const ekim = { model: 'fixed', rule: { month: 10, day: 29, days: 1 }, dates: new Map([[2027, { startsOn: '2027-10-28', days: 2, verified: true }]]) };
    assert.deepEqual(days(occurrenceOf(ekim, 2027)), ['2027-10-28', '2027-10-29']);
    assert.deepEqual(days(occurrenceOf(ekim, 2028)), ['2028-10-29', '2028-10-29']);
  });

  test('durumlar', () => {
    const ev = { status: 'ready', model: 'fixed', rule: { month: 10, day: 29, days: 1 }, before: 0, after: 0, announceDays: 5 };
    assert.equal(stateOf(ev, at('2026-10-01T00:00:00Z')), 'upcoming');
    assert.equal(stateOf(ev, at('2026-10-25T00:00:00Z')), 'announced');
    assert.equal(stateOf(ev, at('2026-10-29T10:00:00Z')), 'active');
    assert.equal(stateOf({ ...ev, status: 'paused' }, at('2026-10-29T10:00:00Z')), 'paused');
    assert.equal(stateOf({ status: 'ready', model: 'yearly', rule: { days: 3 } }, at('2026-10-29T10:00:00Z')), 'nodate');
    assert.equal(stateOf({ status: 'ready', model: 'once', rule: { start: '2026-01-05', days: 1 } }, at('2026-10-29T10:00:00Z')), 'ended');
  });
});
