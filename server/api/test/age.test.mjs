// A person's age (core.mjs ageOf): counted on Türkiye's calendar, like every other day the app and the server keep.
// The API runs in UTC; counted on UTC's calendar, someone whose 18th birthday it was in Türkiye was still 17 from
// 00:00 to 03:00 there, so the new date picker (which counts it as the phone does in Türkiye) let them pick the date and
// PATCH /api/me refused it with the 18+ sentence. No database.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ageOf } from '../core.mjs';

describe('Yaş Türkiye takvimiyle', () => {
  test('18. doğum günü Türkiye’de 00:00’da başlar', () => {
    // 01:30 on 5 Dec 2026 in Türkiye: 22:30 on the 4th in UTC.
    const night = new Date('2026-12-04T22:30:00Z');
    assert.equal(ageOf('2008-12-05', night), 18);
    assert.equal(ageOf('2008-12-06', night), 17);
    assert.equal(ageOf('2008-12-05', new Date('2026-12-04T20:59:59Z')), 17, '23:59:59 Türkiye');
    assert.equal(ageOf('2008-12-05', new Date('2026-12-04T21:00:00Z')), 18, '00:00 Türkiye');
    // The evening in Türkiye is the same day in UTC: nothing moves there.
    assert.equal(ageOf('2008-12-05', new Date('2026-12-05T20:00:00Z')), 18);
    assert.equal(ageOf('2008-12-06', new Date('2026-12-05T20:00:00Z')), 17);
  });

  test('veritabanından okunan tarih de aynı sayılır; 29 Şubat 1 Mart’ta artar', () => {
    // pg reads a DATE as that day's local midnight, UTC midnight on the API's UTC clock.
    assert.equal(ageOf(new Date(Date.UTC(2008, 11, 5)), new Date('2026-12-04T22:30:00Z')), 18);
    assert.equal(ageOf('2008-02-29', new Date('2026-02-28T20:00:00Z')), 17);
    assert.equal(ageOf('2008-02-29', new Date('2026-02-28T21:00:00Z')), 18, '1 Mart 00:00 Türkiye');
  });
});
