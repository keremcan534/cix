/// <reference types="node" />
// A server room's Moderasyon geçmişi (lib/room-modlog, GET /api/room/modlog): the page is read without trusting it (a
// malformed row is dropped, a malformed answer is an empty last page), pages join without doubles, and each row
// reads as one line: when (Türkiye's time), who with their ID, what, whom. Also the Sıralama › Odalar line
// (lib/leaderboard-caption): a live build counts the people in the room now, with no period to pick.
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { boardCaption, showsPeriods } from '@/lib/leaderboard-caption';
import { addModlogPage, modlogLine, modlogTime, parseModlogPage } from '@/lib/room-modlog';

const NOW = Date.parse('2026-12-04T12:00:00.000Z'); // 15:00 in Türkiye
const ROW = {
  id: '42',
  at: '2026-12-04T11:05:00.000Z',
  action: 'room_kick',
  text: 'Odadan 30 dakika çıkardı',
  by: { id: 'u-1', name: 'Ayşe', publicNo: '1234567' },
  target: { id: 'u-2', name: 'Mehmet', publicNo: '7654321' },
};

describe('Oda moderasyon geçmişi', () => {
  test('bozuk cevap boş son sayfadır, çökmez', () => {
    for (const raw of [undefined, null, 5, 'x', [], {}, { rows: 'x' }, { rows: null, next: '5' }]) assert.deepEqual(parseModlogPage(raw), { rows: [], next: null }, JSON.stringify(raw));
  });

  test('satır okunur; bozuk satır atlanır, bozuk imleç sondur', () => {
    const page = parseModlogPage({
      rows: [
        ROW,
        null,
        7,
        { ...ROW, id: 'x' },
        { ...ROW, id: '43', at: 'dün' },
        { ...ROW, id: '44', text: '' },
        { ...ROW, id: '45', by: { name: '' }, target: null },
        {
          ...ROW,
          id: '46',
          by: { id: null, name: 'Similar Club ekibi', publicNo: null },
        },
      ],
      next: '45',
    });
    assert.deepEqual(
      page.rows.map((r) => r.id),
      ['42', '45', '46'],
    );
    assert.equal(page.next, '45');
    assert.deepEqual(page.rows[0].by, {
      id: 'u-1',
      name: 'Ayşe',
      publicNo: '1234567',
    });
    assert.equal(page.rows[1].by, null);
    assert.equal(page.rows[1].target, null);
    assert.deepEqual(page.rows[2].by, {
      id: null,
      name: 'Similar Club ekibi',
      publicNo: null,
    });
    assert.equal(parseModlogPage({ rows: [], next: 'abc' }).next, null);
    assert.equal(parseModlogPage({ rows: [], next: 12 }).next, null);
  });

  test('sayfalar birleşir, aynı satır iki kez görünmez', () => {
    const a = parseModlogPage({ rows: [ROW, { ...ROW, id: '41' }] }).rows;
    const b = parseModlogPage({
      rows: [
        { ...ROW, id: '41' },
        { ...ROW, id: '40' },
      ],
    }).rows;
    assert.deepEqual(
      addModlogPage(a, b).map((r) => r.id),
      ['42', '41', '40'],
    );
  });

  test('satır tek cümle: saat (Türkiye), kim, ne, kime', () => {
    const [r] = parseModlogPage({ rows: [ROW] }).rows;
    assert.equal(modlogLine(r, NOW), '14:05 · Ayşe (ID 1234567) → Odadan 30 dakika çıkardı · Mehmet (ID 7654321)');
    assert.equal(modlogTime(Date.parse('2026-12-02T21:30:00.000Z'), NOW), '3 Ara 00:30', 'başka gün tarihiyle');
    const [sys] = parseModlogPage({
      rows: [
        {
          ...ROW,
          by: { id: null, name: 'Otomatik sistem', publicNo: null },
          target: null,
          text: 'Odayı kapattı',
        },
      ],
    }).rows;
    assert.equal(modlogLine(sys, NOW), '14:05 · Otomatik sistem → Odayı kapattı');
  });
});

describe('Sıralama › Odalar', () => {
  test('canlıda dönem yok, ölçüt "Şu an odada"', () => {
    assert.equal(showsPeriods(true, 'oda'), false);
    assert.match(boardCaption(true, 'oda', 'Tekil katılımcı', 'weekly', NOW), /^Ölçüt: Şu an odada/);
    assert.doesNotMatch(boardCaption(true, 'oda', 'Tekil katılımcı', 'monthly', NOW), /Tekil katılımcı/);
  });

  test('dönem yokken boş dönem şeridi de çizilmez', () => {
    const src = readFileSync(new URL('../src/app/siralama.tsx', import.meta.url), 'utf8');
    assert.match(src, /\{showsPeriods\(live, board\)(?: && !\(board === 'aile' && \(unit === 'coin' \|\| unit === 'points'\)\))? && \(\s*<View style=\{styles\.periods\}>/);
  });

  test('diğer panolar ve demo dönemli kalır', () => {
    assert.equal(showsPeriods(true, 'zengin'), true);
    assert.equal(showsPeriods(false, 'oda'), true);
    assert.equal(boardCaption(true, 'zengin', 'Geçerli hediye harcaması', 'daily', NOW), '4 Aralık 2026 · Ölçüt: Geçerli hediye harcaması · İade edilen hediyeler ve sahte etkileşimler hariç');
    assert.match(boardCaption(false, 'oda', 'Tekil katılımcı', 'daily', NOW), /Tekil katılımcı/);
  });
});
