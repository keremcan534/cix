// Oda seviyeleri (the finance panel's screen, owners, 1 Jan 2027; server/api/room-level-rules.mjs): the app's layouts,
// levels and themes are the server's own list, so a deploy changes nothing; what the panel sets reaches every reader;
// a broken or older catalog leaves the compiled values; the frames and the celebration.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { djCapacity, micCapacity } from '@/data/catalog';
import { ROOM_LAYOUTS, cameraCount, layoutsAt } from '@/data/room-layouts';
import { COVER_FRAMES, ROW_FRAMES, coverFrameAt, freeSeatColorsAt, parseRoomLevelValues, rightLevel, rightOpen, rowFrameAt, setRoomLevelValues } from '@/data/room-level-values';
import { announceWin, clearWinNews, getWinNews } from '@/lib/broadcast';
import type { LineEvent } from '@/lib/live/line-events';
import { takeRoomLevelEvent } from '@/lib/live/room-level-news';
import { titleHowto } from '@/lib/profile-more';
import { roomLevelOfLine } from '@/lib/room-level-news-core';
import { roomLevelRows } from '@/lib/room-level-perks';
import { ribbonNameHolds, roomLevelTheme } from '@/lib/room-level-theme';
import { layoutsOf, resetStages } from '@/lib/room-modes';
import { layoutPlan } from '@/lib/seat-fit';
// Plain JavaScript module of the server; TypeScript reads it through allowJs.
import { FRAMES, LAYOUTS, RIGHTS } from '../../server/api/room-level-rules.mjs';

const ROOM = '33333333-3333-4333-8333-333333333333';
beforeEach(() => {
  setRoomLevelValues(null);
  resetStages();
  clearWinNews();
});
afterEach(() => setRoomLevelValues(null));

describe('uygulama ve sunucu aynı listeyi bilir', () => {
  test('her düzen iki tarafta da var, seviyesi aynı; yeniler kapalı başlar', () => {
    const mine = new Map(ROOM_LAYOUTS.map((l) => [l.id, l]));
    assert.deepEqual([...mine.keys()].sort(), (LAYOUTS as { id: string }[]).map((l) => l.id).sort());
    for (const l of LAYOUTS as { id: string; level: number | null; suggest?: number; isNew?: boolean }[]) {
      const a = mine.get(l.id)!;
      assert.equal(a.isEnabled, !l.isNew, l.id);
      assert.equal(a.minimumRoomLevel, l.isNew ? l.suggest : l.level, l.id);
    }
  });
  test('çerçeveler: sunucunun her çerçevesinin uygulamada resmi var', () => {
    assert.deepEqual([...FRAMES].sort(), [...COVER_FRAMES, ...ROW_FRAMES].sort());
    const dir = path.resolve(import.meta.dirname, '../assets/room');
    for (const f of COVER_FRAMES) assert.ok(fs.existsSync(path.join(dir, `kart-cerceve-${f}.webp`)), f);
    for (const f of ROW_FRAMES) for (const part of ['sol', 'orta', 'sag']) assert.ok(fs.existsSync(path.join(dir, `${f}-${part}.webp`)), `${f} ${part}`);
    assert.ok(RIGHTS.length > FRAMES.length);
  });
});

describe('panelin değerleri', () => {
  test('eski ya da bozuk katalog: her alan ayrı ayrı düşer, uygulamanın kendi değeri kalır', () => {
    assert.deepEqual(parseRoomLevelValues(undefined), {});
    assert.deepEqual(parseRoomLevelValues({ caps: [1], names: ['a'], djs: 'x', mics: Array(15).fill(16), rights: { lock: 99 }, layouts: { 'audio-15': 0 }, frames: [{ id: 'yok', level: 1 }] }), { frames: [] });
    const djs = Array.from({ length: 15 }, (_, i) => i + 1);
    assert.deepEqual(parseRoomLevelValues({ djs, mics: null, rights: { lock: null, boss: 3 } }), { djs, rights: { lock: null, boss: 3 } });
    const before = [djCapacity(5), micCapacity(false, 5)];
    setRoomLevelValues({ djs });
    assert.equal(djCapacity(5), 5);
    assert.equal(micCapacity(false, 5), before[1]);
    setRoomLevelValues(null);
    assert.equal(djCapacity(5), before[0]);
  });
  test('düzen: seviyesi değişir, açılır, kapanır; adı geçmeyen olduğu gibi kalır', () => {
    const at = (id: string) => layoutsOf('audio').find((l) => l.id === id);
    assert.equal(at('audio-32'), undefined);
    setRoomLevelValues({ layouts: { 'audio-32': 10, 'audio-15': 4, 'audio-20': null } });
    assert.equal(at('audio-32')?.minimumRoomLevel, 10);
    assert.equal(at('audio-15')?.minimumRoomLevel, 4);
    assert.equal(at('audio-20'), undefined);
    assert.equal(at('audio-24')?.minimumRoomLevel, 8);
    assert.equal(layoutsAt(undefined), ROOM_LAYOUTS);
  });
  test('haklar: kapalı, başka seviyede, söylenmemiş; ücretsiz renk', () => {
    assert.equal(rightOpen('lock', 4, 4), true);
    setRoomLevelValues({ rights: { lock: 7, cover: null }, seatColors: [0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8] });
    assert.deepEqual([rightOpen('lock', 4, 6), rightOpen('lock', 4, 7), rightLevel('cover', 1), rightOpen('cover', 1, 15)], [false, true, null, false]);
    assert.deepEqual([7, 8, 9, 15, 99].map(freeSeatColorsAt), [0, 1, 2, 8, 8]);
  });
  test('seviye adı: panelden değişince yazı değişir, eski adın resmi kullanılmaz', () => {
    assert.ok(ribbonNameHolds(10));
    const names = Array.from({ length: 15 }, (_, i) => roomLevelTheme(i + 1).name);
    setRoomLevelValues({ names: names.map((n, i) => (i === 9 ? 'Ateş' : n)) });
    assert.equal(roomLevelTheme(10).name, 'Ateş');
    assert.ok(!ribbonNameHolds(10));
    assert.ok(ribbonNameHolds(9));
  });
  test('unvanın nasıl kazanıldığı panelin seviyesini söyler; kapalıysa söylemez', () => {
    assert.match(titleHowto(), /^Oda Efsanesi: odan Lv\.10 olunca\. Yükselen Yıldız/);
    setRoomLevelValues({ rights: { title: 12 } });
    assert.match(titleHowto(), /Lv\.12/);
    setRoomLevelValues({ rights: { title: null } });
    assert.match(titleHowto(), /^Yükselen Yıldız/);
  });
  test('Oda Seviyesi tablosu: düzenler, temalar, çerçeveler ve renkler kendi seviyesinde yazar', () => {
    const rows = roomLevelRows({
      caps: Array(15).fill(100), micMinLevel: 4, bossMinLevel: 3, titleLevel: 10,
      layouts: layoutsAt({ 'audio-18': 5, 'audio-17-team': 5, 'couple-ball': 9 }),
      themes: [{ name: 'Gala', level: 9 }], coverLevel: 10, ownBgLevel: 8, celebrateLevel: 10,
      frames: [{ id: 'altin', level: 5 }, { id: 'satir-kristal', level: 8 }, { id: 'satir-anka', level: null }],
      seatColors: [0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8],
      supers: [1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 4, 5, 5, 5],
    });
    const has = (level: number, s: string) => assert.ok(rows[level - 1].opens.some((o) => o.includes(s)), `Lv.${level} ${s}: ${rows[level - 1].opens.join(' | ')}`);
    has(5, 'Ses düzeni: 15, 18');
    has(5, 'PK düzeni: 8-8');
    has(5, 'Oda resmine çerçeve');
    has(10, '2 Süper Yönetici');
    has(11, '3 Süper Yönetici');
    has(13, '5 Süper Yönetici');
    assert.ok(!rows[14].opens.some((o) => o.includes('Süper Yönetici')));
    has(8, 'Oda kartının tamamına çerçeve');
    has(8, 'Kendi resmin');
    has(8, '1 ücretsiz koltuk rengi');
    has(9, 'Balo');
    has(9, 'Etkinlik teması: Gala');
    has(10, 'Hareketli oda kapağı');
    assert.equal(rows.flatMap((r) => r.opens).filter((o) => o.includes('kartının tamamına')).length, 1, 'kapalı çerçeve yazmaz');
  });
});

describe('oda kartının çerçevesi', () => {
  const frames = [{ id: 'altin', level: 5 }, { id: 'yakut', level: 10 }, { id: 'satir-kristal', level: 8 }, { id: 'satir-zirve', level: 11 }, { id: 'satir-anka', level: null }] as const;
  test('açılanların en üsttekisi; resim ve kart ayrı; kapalı olan hiç; panel söylemeden hiçbiri', () => {
    assert.deepEqual([coverFrameAt(15), rowFrameAt(15)], [null, null]);
    setRoomLevelValues({ frames: [...frames] });
    assert.deepEqual([4, 5, 9, 10, 15].map(coverFrameAt), [null, 'altin', 'altin', 'yakut', 'yakut']);
    assert.deepEqual([7, 8, 10, 11, 15].map(rowFrameAt), [null, 'satir-kristal', 'satir-kristal', 'satir-zirve', 'satir-zirve']);
  });
});

describe('seviye kutlaması', () => {
  const e = (over = {}) => ({ type: 'room_level', level: 10, name: 'Kudret', room: { id: ROOM, title: ' Gece  Sohbeti ' }, ...over }) as unknown as LineEvent;
  test('olay okunur; bozuk olan ve başka olay atlanır', () => {
    assert.deepEqual(roomLevelOfLine(e()), { level: 10, name: 'Kudret', room: { id: ROOM, title: 'Gece Sohbeti' } });
    for (const bad of [null, e({ type: 'win' }), e({ level: 16 }), e({ level: '10' }), e({ room: null }), e({ room: { id: 'x', title: 'a' } }), e({ room: { id: ROOM, title: '' } })]) assert.equal(roomLevelOfLine(bad), null);
  });
  test('her oda ve seviye bir kez; sırası bekleyen kazançlardan sonra', () => {
    assert.equal(takeRoomLevelEvent(e({ type: 'win' })), false);
    assert.equal(takeRoomLevelEvent(e()), true);
    assert.equal(takeRoomLevelEvent(e()), true);
    assert.equal(takeRoomLevelEvent(e({ level: 11 })), true);
    assert.deepEqual(getWinNews().map((n) => n.roomLevel?.level), [10, 11]);
    assert.ok(announceWin);
  });
});

test('yeni düzenler her telefonda sığar: mikrofonlar üst üste binmez, genişliği aşmaz', () => {
  for (const l of ROOM_LAYOUTS.filter((x) => !x.isEnabled && !cameraCount(x)))
    for (const phone of [320, 360, 390, 430]) {
      const p = layoutPlan(l.layoutSchema, phone, false);
      assert.ok(p.micW >= 36, `${l.id} ${phone}: ${p.micW}`);
      const widest = Math.max(...l.layoutSchema.slots.map((s) => l.layoutSchema.slots.filter((o) => o.area === s.area && o.row === s.row).length));
      assert.ok(widest * p.micW <= phone, `${l.id} ${phone}: ${widest} × ${p.micW}`);
    }
});
