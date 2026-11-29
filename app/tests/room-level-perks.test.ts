// Oda seviyesi tablosu (lib/room-level-perks): built from the rules the server applies, so it says what a room really
// gets at each level, and follows Canlı ayarlar (people per level, Patron koltuğu and Mikrofon izni levels).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BOSS_SEAT_MIN_LEVEL, MIC_PERMISSION_MIN_LEVEL, ROOM_LIMITS, ROOM_XP_THRESHOLDS } from '@/data/catalog';
import { ROOM_TIERS, levelUpText, roomLevelProgress, roomLevelRows, roomPerksUpTo, roomTierOf } from '@/lib/room-level-perks';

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

test('Oda Seviyesi ekranı: kademeler, ilerleme, birikmiş haklar', () => {
  // Every level has a group, the groups follow each other with no gap.
  for (let lv = 1; lv <= 15; lv++) assert.ok(roomTierOf(lv).from <= lv && roomTierOf(lv).to >= lv, `Lv.${lv}`);
  assert.equal(ROOM_TIERS[0].from, 1);
  assert.equal(ROOM_TIERS.at(-1)!.to, 15);
  assert.deepEqual([roomTierOf(1).name, roomTierOf(3).name, roomTierOf(15).name], ['Bronz', 'Gümüş', 'Efsane']);

  assert.deepEqual(roomLevelProgress(60, 1), { next: 2, need: 40, pct: 0.6 });
  assert.deepEqual(roomLevelProgress(23_000, 15), { next: null, need: 0, pct: 1 });

  const rows = roomLevelRows(RULES);
  const lv4 = roomPerksUpTo(rows, 4).map((x) => [x.level, x.text]);
  assert.deepEqual(lv4.map(([lv]) => lv), [1, 1, 2, 3, 4, 4, 4], 'seviye sırasıyla');
  assert.ok(lv4.some(([, t]) => t === 'Patron koltuğu'));
  assert.ok(!roomPerksUpTo(rows, 15).some((x) => /mikrofon$/.test(x.text)), 'mikrofon sayısı kartta yazar');
});
