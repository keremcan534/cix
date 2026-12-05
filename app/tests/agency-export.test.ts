/// <reference types="node" />
// Agency streamer earnings as a table (lib/agency-export): opens in Excel in Turkish, a formula can't sneak in.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { RULES } from '@/data/rules';
import { csvCell, earningsCsv } from '@/lib/agency-export';

const ROWS = [
  { name: 'Ece', username: 'ece', agencyName: 'Mavi', joinedAt: '2026-10-02T10:00:00Z', week: 1000, month: 5000, diamonds30: 6000 },
  { name: 'Su', username: null, agencyName: 'Mavi', joinedAt: '2026-09-12T10:00:00Z', week: 2500, month: 12500, diamonds30: 13000 },
];

describe('Yayıncı kazancı dışa aktarma', () => {
  test('noktalı virgül, ondalık virgül; bu ayın en yükseği önce', () => {
    const lines = earningsCsv(ROWS).split('\r\n');
    assert.equal(lines[0], 'Yayıncı;Kullanıcı adı;Ajans;Katılım;Bu hafta (elmas);Bu hafta (USD);Bu ay (elmas);Bu ay (USD);Son 30 gün (elmas)');
    // 1.000 elmas = 1 USD (owners, 24 Nov 2026): the same figure the office screen and the server show.
    assert.equal(RULES.diamondsPerUsd, 1_000);
    assert.equal(lines[1], 'Su;;Mavi;2026-09-12;2500;2,50;12500;12,50;13000');
    assert.equal(lines[2], 'Ece;ece;Mavi;2026-10-02;1000;1,00;5000;5,00;6000');
  });

  test('USD, sunucunun elmas değeriyle (Canlı ayarlar › diamonds_per_usd); bozuk değer uygulamanınkine düşer', () => {
    const lines = earningsCsv(ROWS, 1_250).split('\r\n');
    assert.equal(lines[1], 'Su;;Mavi;2026-09-12;2500;2,00;12500;10,00;13000');
    assert.equal(lines[2], 'Ece;ece;Mavi;2026-10-02;1000;0,80;5000;4,00;6000');
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(earningsCsv(ROWS, bad), earningsCsv(ROWS), String(bad));
  });

  test('ayraç ve tırnak korunur; formül gibi başlayan ad metin olur', () => {
    assert.equal(csvCell('Ay; Yıldız'), '"Ay; Yıldız"');
    assert.equal(csvCell('Kız "Su"'), '"Kız ""Su"""');
    assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
    assert.equal(csvCell('@ece'), "'@ece");
    assert.equal(csvCell(null), '');
  });
});
