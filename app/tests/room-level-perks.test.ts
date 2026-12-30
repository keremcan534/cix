// Oda seviyesi tablosu (lib/room-level-perks): built from the rules the server applies, so it says what a room really
// gets at each level, and follows Canlı ayarlar (people per level, Patron koltuğu and Mikrofon izni levels).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BOSS_SEAT_MIN_LEVEL, MIC_PERMISSION_MIN_LEVEL, ROOM_LIMITS, ROOM_XP_THRESHOLDS } from '@/data/catalog';
import { levelUpText, roomLevelGrows, roomLevelProgress, roomLevelRows, roomLevelStanding, roomPerksBefore, roomPerksUpTo } from '@/lib/room-level-perks';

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
  // Everyone who runs the room, the owner and one Süper Yönetici included (owners, 15 Dec 2026).
  assert.deepEqual(
    rows.map((r) => r.staff),
    [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20],
  );
  assert.equal(rows[14].djs, 18);
  assert.deepEqual(
    rows.map((r) => r.cams),
    [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  );
  assert.deepEqual(opensAt(rows, 'Kameralı düzenler'), [4]);
  // Nothing new at Lv.5: an empty list, not a made-up line (its second camera is in what grew).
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
  assert.equal(levelUpText(5, RULES), '🎉 Oda seviyesi Lv.5 oldu! Açılan: en fazla 2 kamera, 500 kişilik oda');
  assert.equal(levelUpText(5, { ...RULES, noCameras: true }), '🎉 Oda seviyesi Lv.5 oldu! Açılan: 500 kişilik oda');
  assert.equal(levelUpText(99, RULES), '🎉 Oda seviyesi Lv.99 oldu!');
});

test('Oda Seviyesi ekranı: ilerleme, birikmiş haklar', () => {
  assert.deepEqual(roomLevelProgress(3_000, 1), { next: 2, need: 2_000, pct: 0.6 });
  assert.deepEqual(roomLevelProgress(9_306_219_727, 15), { next: null, need: 0, pct: 1 });

  const rows = roomLevelRows(RULES);
  const lv4 = roomPerksUpTo(rows, 4).map((x) => [x.level, x.text]);
  assert.deepEqual(lv4.map(([lv]) => lv), [1, 1, 2, 3, 4, 4, 4, 4], 'seviye sırasıyla');
  assert.ok(lv4.some(([, t]) => t === 'Patron koltuğu'));
  assert.ok(!roomPerksUpTo(rows, 15).some((x) => /mikrofon$/.test(x.text)), 'mikrofon sayısı kartta yazar');
  // "Önceden açılanlar": only the levels before, so nothing shows twice beside "Lv.N ile açılanlar".
  assert.deepEqual(roomPerksBefore(rows, 1), []);
  assert.deepEqual(roomPerksBefore(rows, 4), roomPerksUpTo(rows, 3));
  for (let lv = 2; lv <= 15; lv++) {
    const now = new Set(rows[lv - 1].opens);
    assert.ok(!roomPerksBefore(rows, lv).some((x) => now.has(x.text) && x.level === lv), `Lv.${lv}`);
  }
});

test('Oda Seviyesi kartı: odanın o seviyeye göre yeri', () => {
  // A Lv.3 room with 19.600 XP (Lv.3 starts at 10.000, Lv.4 at 25.000).
  assert.deepEqual(roomLevelStanding(2, 3, 19_600), { kind: 'open', pct: 1, line: 'Bu seviye açık' });
  const here = roomLevelStanding(3, 3, 19_600);
  assert.equal(here.kind, 'here');
  assert.equal(Math.round(here.pct! * 100), 64);
  assert.equal(here.line, 'Sonraki seviye için: 5.400 XP');
  const far = roomLevelStanding(14, 3, 19_600);
  assert.equal(far.kind, 'locked');
  assert.equal(far.line, 'Bu seviye için 2.658.900.322 XP daha');
  assert.ok(far.pct! > 0 && far.pct! < 0.03);
  assert.equal(roomLevelStanding(15, 15, 9_306_219_727).line, 'Oda en yüksek seviyede');
});

test('a room that does not tell its XP shows no progress and no amount', () => {
  for (const lv of [4, 9]) {
    const st = roomLevelStanding(lv, 4, null);
    assert.equal(st.pct, null);
    assert.doesNotMatch(st.line, /\d/);
  }
  assert.equal(roomLevelStanding(2, 4, null).kind, 'open');
  assert.equal(roomLevelStanding(15, 15, null).pct, 1);
});

test('every level above 1 says what grew', () => {
  const rows = roomLevelRows(RULES);
  for (const r of rows.slice(1)) assert.ok(roomLevelGrows(rows, r.level).length || r.opens.length, String(r.level));
  assert.ok(roomLevelGrows(rows, 6).includes('8 yetkili (önce 7)'));
  assert.ok(roomLevelGrows(rows, 15).includes('20 yetkili (önce 16)'));
  assert.deepEqual(rows.slice(1).map((r) => roomLevelGrows(rows, r.level).find((x) => x.includes('kamera')) ?? null).slice(2, 5), [null, '2 kamera (önce 1)', '3 kamera (önce 2)']);
  assert.ok(roomLevelGrows(rows, 15).includes('12 kamera (önce 11)'));
  // Görüntülü mikrofonlar closed from the panel: no word of cameras anywhere.
  const closed = roomLevelRows({ ...RULES, noCameras: true });
  assert.ok(closed.every((r) => r.cams === 0 && ![...r.opens, ...roomLevelGrows(closed, r.level)].some((x) => /kamera/i.test(x))));
  // The server's numbers when the catalog sends them.
  assert.equal(roomLevelRows({ ...RULES, staff: RULES.caps.map((_, i) => (i === 0 ? 4 : 5 + i)) })[0].staff, 4);
});

// Seviye ayarları › Oda (server/api/levels.mjs, since 4 Dec 2026): staff move the thresholds, the server levels rooms by
// them and sends them in the catalog (levels.room.points). The screens count with the same table, or a room the server
// calls Lv.2 at 3.000 XP would read "7.000 XP daha" against the compiled Lv.3 (the owner sheet's stats: 3.000 / 4.000).
test('panelin eşikleriyle: ilerleme, kart ve tablo sunucunun saydığı gibi', () => {
  const table = [0, 2_000, 4_000, ...ROOM_XP_THRESHOLDS.slice(3)];
  assert.deepEqual(roomLevelProgress(3_000, 2, table), { next: 3, need: 1_000, pct: 0.5 });
  const here = roomLevelStanding(2, 2, 3_000, table);
  assert.equal(here.line, 'Sonraki seviye için: 1.000 XP');
  assert.equal(here.pct, 0.5);
  assert.equal(roomLevelStanding(3, 2, 3_000, table).line, 'Bu seviye için 1.000 XP daha');
  assert.deepEqual(
    roomLevelRows(RULES, table).map((r) => r.xp),
    table,
  );
  // Raised instead (Lv.2 at 8.000): a 6.000 XP room is Lv.1 with 2.000 to go, not a full bar.
  const raised = [0, 8_000, ...ROOM_XP_THRESHOLDS.slice(2)];
  assert.deepEqual(roomLevelProgress(6_000, 1, raised), { next: 2, need: 2_000, pct: 0.75 });
  assert.equal(roomLevelStanding(15, 15, null, raised).line, 'Oda en yüksek seviyede');
});
