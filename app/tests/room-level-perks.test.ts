// Oda seviyesi tablosu (lib/room-level-perks): built from the rules the server applies, so it says what a room really
// gets at each level, and follows Canlı ayarlar (people per level, Patron koltuğu and Mikrofon izni levels).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BOSS_SEAT_MIN_LEVEL, MIC_PERMISSION_MIN_LEVEL, ROOM_LIMITS, ROOM_XP_THRESHOLDS } from '@/data/catalog';
import { levelUpText, roomLevelRows } from '@/lib/room-level-perks';

const RULES = { caps: ROOM_LIMITS.map((x) => x.members), micMinLevel: MIC_PERMISSION_MIN_LEVEL, bossMinLevel: BOSS_SEAT_MIN_LEVEL, titleLevel: 10 };
const opensAt = (rows: ReturnType<typeof roomLevelRows>, what: string) => rows.filter((r) => r.opens.some((o) => o.includes(what))).map((r) => r.level);

test('her seviye gerçek kurallardan: eşik, kişi, mikrofon, açılanlar', () => {
  const rows = roomLevelRows(RULES);
  assert.equal(rows.length, 15);
  assert.deepEqual(
    rows.map((r) => r.xp),
    ROOM_XP_THRESHOLDS,
  );
  assert.deepEqual(opensAt(rows, 'Patron koltuğu'), [3]);
  assert.deepEqual(opensAt(rows, 'Oda şifresi'), [4]);
  assert.deepEqual(opensAt(rows, 'yalnız üyeler'), [4]);
  assert.deepEqual(opensAt(rows, 'Oda Efsanesi'), [10]);
  assert.deepEqual(opensAt(rows, 'mikrofon'), [8, 15]);
  assert.deepEqual(
    rows.map((r) => r.mics),
    [10, 10, 10, 10, 10, 10, 10, 12, 12, 12, 12, 12, 12, 12, 15],
  );
  assert.deepEqual(opensAt(rows, 'arka planı'), [1, 2, 4, 7]);
  assert.equal(rows[14].people, 5_000);
  assert.equal(rows[14].admins, 30);
  assert.equal(rows[14].djs, 18);
  // Nothing new at Lv.5: an empty list, not a made-up line.
  assert.deepEqual(rows[4].opens, []);
});

test('Canlı ayarlar: panelin değerleri tabloya geçer', () => {
  const rows = roomLevelRows({ ...RULES, bossMinLevel: 6, micMinLevel: 2, caps: RULES.caps.map((n, i) => (i === 2 ? 250 : n)) });
  assert.deepEqual(opensAt(rows, 'Patron koltuğu'), [6]);
  assert.deepEqual(opensAt(rows, 'yalnız üyeler'), [2]);
  assert.equal(rows[2].people, 250);
});

test('seviye atlama satırı', () => {
  assert.equal(levelUpText(3, RULES), '🎉 Oda seviyesi Lv.3 oldu! Açılan: Patron koltuğu, 200 kişilik oda');
  assert.equal(levelUpText(5, RULES), '🎉 Oda seviyesi Lv.5 oldu! Açılan: 500 kişilik oda');
  assert.equal(levelUpText(99, RULES), '🎉 Oda seviyesi Lv.99 oldu!');
});
