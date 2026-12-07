/// <reference types="node" />
// The birth date picked from three lists (lib/birth-date; owners, 4 Dec 2026): the days follow the month and leap
// years, a day past a new month's end comes down to its last day, the years run from 18 back to 100, and the picked
// date is the "GG.AA.YYYY" the edit form checks. Also the city list (data/cities): the same cities the server reads
// distances by (server/api/city-coords.mjs), Türkiye's 81 provinces first.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { MONTHS, NO_BIRTH, birthDateError, birthParts, birthText, birthYears, daysIn, setPart } from '@/lib/birth-date';
import { CITIES_BY_COUNTRY, cityChoices } from '@/data/cities';
import { CITIES } from '../../server/api/city-coords.mjs';

/** 4 Aralık 2026 at noon in Türkiye, whose calendar the age is counted on (the same day wherever this runs). */
const TODAY = new Date('2026-12-04T12:00:00+03:00');

describe('Doğum tarihi listeleri', () => {
  test('ayın gün sayısı; şubat artık yılda 29, ay seçilmeden 31', () => {
    assert.equal(daysIn(null, null), 31);
    assert.equal(daysIn(4, 2000), 30);
    assert.equal(daysIn(2, 2000), 29);
    assert.equal(daysIn(2, 1900), 28);
    assert.equal(daysIn(2, 2001), 28);
    assert.equal(daysIn(2, null), 29);
    assert.equal(MONTHS.length, 12);
  });

  test('ay ya da yıl değişince ayın sonunu geçen gün son güne iner', () => {
    let p = setPart(NO_BIRTH, 'd', 31);
    p = setPart(p, 'm', 2);
    assert.equal(p.d, 29);
    p = setPart(p, 'y', 2001);
    assert.equal(p.d, 28);
    assert.equal(birthText(p), '28.02.2001');
  });

  test('üçü seçilmeden tarih yok; seçilen tarih geri okunur', () => {
    assert.equal(birthText({ d: 5, m: 7, y: null }), '');
    assert.equal(birthText({ d: 5, m: 7, y: 1999 }), '05.07.1999');
    assert.deepEqual(birthParts('05.07.1999'), { d: 5, m: 7, y: 1999 });
    assert.deepEqual(birthParts('bozuk'), NO_BIRTH);
  });

  test('yıllar 18 yaştan 100 yaşa, yeniden eskiye', () => {
    const ys = birthYears(TODAY);
    assert.equal(ys[0], 2008);
    assert.equal(ys.at(-1), 1926);
    assert.equal(birthDateError({ d: 5, m: 12, y: 2008 }, TODAY), 'Uygulamayı kullanmak için en az 18 yaşında olmalısın.');
    assert.equal(birthDateError({ d: 4, m: 12, y: 2008 }, TODAY), null);
  });

  test('18. doğum günü Türkiye’de gece 00:00’da başlar, sunucunun saydığı gibi; telefonun saat dilimi değiştirmez', () => {
    // 01:30 on 5 Dec 2026 in Türkiye is still 4 Dec in UTC (22:30) and in Berlin (23:30).
    const night = new Date('2026-12-04T22:30:00Z');
    assert.equal(birthDateError({ d: 5, m: 12, y: 2008 }, night), null, 'bugün 18 oldu');
    assert.equal(birthDateError({ d: 6, m: 12, y: 2008 }, night), 'Uygulamayı kullanmak için en az 18 yaşında olmalısın.');
    // 23:59 on 4 Dec in Türkiye: not yet, even where the phone's own day is already the 5th (Tokyo, 05:59).
    assert.equal(birthDateError({ d: 5, m: 12, y: 2008 }, new Date('2026-12-04T20:59:00Z')), 'Uygulamayı kullanmak için en az 18 yaşında olmalısın.');
    // The year list turns at 00:00 Türkiye too: 01:00 on 1 Jan 2027 there, 31 Dec 2026 in UTC.
    assert.equal(birthYears(new Date('2026-12-31T22:00:00Z'))[0], 2009);
  });
});

describe('Şehir listesi', () => {
  test('sunucunun mesafe okuduğu şehirlerin aynısı', () => {
    const app = Object.entries(CITIES_BY_COUNTRY).flatMap(([c, list]) => list.map((n) => `${c}:${n}`)).sort();
    const server = (CITIES as readonly { name: string | number; country: string }[]).map((c) => `${c.country}:${c.name}`).sort();
    assert.deepEqual(app, server);
  });

  test('Türkiye’nin 81 ili, alfabetik; seçilen ülkenin şehirleri önce, her şehir bir kez', () => {
    assert.equal(CITIES_BY_COUNTRY.TR.length, 81);
    assert.deepEqual([...CITIES_BY_COUNTRY.TR], [...CITIES_BY_COUNTRY.TR].sort((a, b) => a.localeCompare(b, 'tr')));
    assert.equal(cityChoices(null)[0], 'Adana');
    assert.equal(cityChoices('DE')[0], 'Aachen');
    const all = cityChoices('NL');
    assert.equal(new Set(all).size, all.length);
    assert.ok(all.includes('İstanbul'));
  });
});
