/// <reference types="node" />
// The server sets gift prices and pack contents (server/api/catalog.mjs); the app shows them. If one side
// changes without the other, the app would show a price the server doesn't charge. This keeps them equal.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { ANIMATION_SEED } from '@/data/animations';
import { COSMETICS, ROOM_BACKGROUNDS, ROOM_LIMITS, ROOM_THEMES, STICKER_PACKS, SUPER_ADMIN_CAP, adminCapacity, roomCoverUrl, staffCapText } from '@/data/catalog';
import { GIFTS } from '@/data/mock';
import { RULES } from '@/data/rules';
import { SEAT_COLORS, SEAT_DEFAULT } from '@/data/seat-colors';
import { convertDiamonds, diamondValueTl, exchangeOwnDiamonds, selfExchangeRate, wholesaleQuote } from '@/lib/coins-bank';
import { NOBLE_DAYS, NOBLE_TIERS, RECHARGE_PACKS, SVIP_LEVELS, VIP_PLANS } from '@/data/status';
import { vipProductOf } from '@/lib/live/vip-core';
// Plain JavaScript module of the server; TypeScript reads it through allowJs.
import * as server from '../../server/api/catalog.mjs';
import * as family from '../../server/api/family-rules.mjs';
import * as stickers from '../../server/api/stickers.mjs';
import { CHEST_MIN_CONTRIBUTION, CP_GIFT_IDS, KABILE_CHESTS, KABILE_TASKS, KABILE_THEMES } from '@/data/kabile';

type ServerGift = { id: string; name: string; emoji: string; price: number; cat: string; minSvip: number };
type ServerPack = { id: string; productId: string; coins: number; firstBonus: number };
type ServerShopItem = { sku: string; kind: string; name: string; price: number; days: number | null; minVip: number };

describe('Sunucu kataloğu uygulamayla aynı', () => {
  test('satıştan kalkan giriş efektleri iki tarafta aynı: çizimliler ve hediye klipleri; satışta yalnız Ejderha', () => {
    const retired = COSMETICS.filter((c) => c.retired).map((c) => c.id).sort();
    // The server also pauses the three rides (owners, 25 Nov 2026): a newer app reads that from the shop's list
    // (Mağaza › Binekler), so they stay unretired here and whoever has one still rides in.
    assert.deepEqual([...retired, 'rd-jet', 'rd-scooter', 'rd-sport'].sort(), [...(server.SHOP_PAUSED_DEFAULT as string[])].sort());
    assert.equal(retired.length, 13);
    assert.deepEqual(COSMETICS.filter((c) => c.kind === 'entry' && !c.retired).map((c) => c.id), ['en-dragon']);
  });

  test('şimdilik raftan kalkan hediyeler iki tarafta aynı: animasyonu olmayanların hepsi', async () => {
    const { GIFTS_PAUSED } = await import('@/data/gifts-paused');
    const { giftShowOf } = await import('@/data/gift-shows');
    const { FX_VIDEOS } = await import('../../server/api/fx.mjs');
    assert.deepEqual([...GIFTS_PAUSED].sort(), [...(server.GIFTS_PAUSED as Set<string>)].sort());
    const animated = (id: string) => id in FX_VIDEOS.gift || !!giftShowOf(id);
    // The bond gifts stay on their shelf without an animation: the team uploads theirs in the panel. Kaka and Su play
    // on the receiver's photo instead (Profil izleri: the mark landing, the water's splash; components/profile-mark).
    const { APP_MARKS } = await import('@/lib/profile-marks');
    assert.deepEqual([...GIFTS_PAUSED].sort(), GIFTS.filter((g) => !animated(g.id) && !g.id.startsWith('bag-') && !(g.id in APP_MARKS)).map((g) => g.id).sort());
  });

  test('Profil izleri: uygulamanın kendi iz hediyeleri iki tarafta aynı; eski uygulama onları görmez', async () => {
    const { APP_MARKS, MARK_HOURS } = await import('@/lib/profile-marks');
    const rules = await import('../../server/api/profile-mark-rules.mjs');
    const serverMarks = Object.fromEntries(Object.entries(rules.APP_MARKS as Record<string, { role: string; kind: string; hours: number | null }>).map(([id, m]) => [id, { role: m.role, kind: m.kind, ...(m.role === 'leave' ? { hours: m.hours ?? rules.MARK_HOURS } : {}) }]));
    assert.deepEqual(APP_MARKS, serverMarks);
    assert.equal(MARK_HOURS, rules.MARK_HOURS);
    assert.deepEqual([...(rules.MARK_GIFTS as Set<string>)].sort(), Object.keys(APP_MARKS).sort());
    // Su costs more than Kaka (the owners: "su boktan daha pahalı olmalı").
    const price = (id: string) => GIFTS.find((g) => g.id === id)!.price;
    assert.ok(price('k2') > price('k1'));
  });

  test('Popüler rafı videolu hediyelerle açılır: Roket, sonra yeni sekizi (panel Balkon çizgisinin altında iki satır gösterir)', async () => {
    const { GIFTS_PAUSED } = await import('@/data/gifts-paused');
    const hot = GIFTS.filter((g) => (g.cat ?? 'hot') === 'hot' && !GIFTS_PAUSED.has(g.id)).map((g) => g.id);
    assert.deepEqual(hot.slice(0, 9), ['g6', 'h15', 'h16', 'h17', 'h18', 'h19', 'h20', 'h21', 'h22']);
    // Bots and calls read the first gifts by place: they stay the cheap ones.
    assert.deepEqual(GIFTS.slice(0, 6).map((g) => g.id), ['g1', 'g2', 'g3', 'g4', 'g5', 'g6']);
  });

  test('her hediyenin adı, emojisi, fiyatı, kategorisi ve SVIP sınırı', () => {
    const app = GIFTS.map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, price: g.price, cat: g.cat, minSvip: g.minSvip ?? 0 }));
    assert.deepEqual([...(server.GIFTS as Map<string, ServerGift>).values()], app);
  });

  test('emoji paketleri (Yönetim › Emojiler): her paketin adı, fiyatı, VIP sınırı, bayrakları ve çıkartmaları', () => {
    type ServerSticker = { id: string; name: string; emoji: string };
    type ServerStickerPack = { id: string; name: string; price: number; minVip: number; animated: boolean; roomOnly: boolean; stage: boolean; retired: boolean; stickers: ServerSticker[] };
    const app = STICKER_PACKS.map((p) => ({
      id: p.id,
      name: p.name,
      price: p.price,
      minVip: p.minVip ?? 0,
      animated: !!p.animated,
      roomOnly: !!p.roomOnly,
      stage: !!p.stage,
      retired: !!p.retired,
      stickers: p.stickers.map(({ id, name, emoji }) => ({ id, name, emoji })),
    }));
    const onServer = (stickers.STICKER_PACKS as readonly ServerStickerPack[]).map((p) => ({ ...p, stickers: p.stickers.map((x) => ({ ...x })) }));
    assert.deepEqual(onServer, app);
  });

  test('oda kapakları (seviyeleriyle) ve temalar sunucudakiyle aynı', () => {
    assert.deepEqual(server.ROOM_COVERS, ROOM_BACKGROUNDS.map((b) => ({ id: b.id, name: b.name, minLevel: b.minLevel })));
    assert.deepEqual(server.ROOM_THEMES, ROOM_THEMES.map((t) => t.id));
    assert.equal(roomCoverUrl('bg3'), 'https://picsum.photos/seed/sea/600/400');
    assert.equal(roomCoverUrl(null), '');
    assert.equal(roomCoverUrl('yok'), '');
  });

  test('odada ücretli Hareketli: her animasyonun adı, fiyatı ve kampanya günleri', () => {
    type ServerAnim = { id: string; name: string; price: number; from: string | null; until: string | null };
    const app = ANIMATION_SEED.filter((a) => !a.is_free && (a.display_type === 'reaction' || a.display_type === 'gift' || a.display_type === 'fullscreen')).map((a) => ({
      id: a.animation_id,
      name: a.name,
      price: a.coin_price,
      from: a.starts_at ?? null,
      until: a.ends_at ?? null,
    }));
    assert.deepEqual([...(server.ROOM_ANIMS as Map<string, ServerAnim>).values()], app);
  });

  test('mağaza: her ürünün adı, fiyatı, süresi ve VIP sınırı', () => {
    const app = [
      ...COSMETICS.map((c) => [c.id, c.kind, c.name, c.price, c.days, c.minVip ?? 0]),
      ...STICKER_PACKS.filter((p) => p.price > 0).map((p) => [`pack-${p.id}`, 'sticker', p.name, p.price, null, p.minVip ?? 0]),
      ...ANIMATION_SEED.filter((a) => a.display_type === 'mic_effect' && !a.is_free).map((a) => [a.animation_id, 'micfx', a.name, a.coin_price, null, 0]),
      ...NOBLE_TIERS.map((t) => [`noble-${t.tier}`, 'noble', t.name, t.price, NOBLE_DAYS, 0]),
    ];
    const shop = [...(server.SHOP as Map<string, ServerShopItem>).values()].map((x) => [x.sku, x.kind, x.name, x.price, x.days, x.minVip]);
    assert.deepEqual(shop, app);
    const free = ANIMATION_SEED.filter((a) => a.display_type === 'mic_effect' && a.is_free).map((a) => a.animation_id);
    assert.deepEqual(server.FREE_MICFX, free);
  });

  test('koltuk renkleri: kimlik, ad, fiyat ve renk', () => {
    assert.deepEqual([...(server.SEAT_COLORS as Map<string, { id: string; name: string; price: number; color: string }>).values()], SEAT_COLORS.map((c) => ({ ...c })));
    assert.equal(server.SEAT_DEFAULT, SEAT_DEFAULT);
  });

  test('hediye adetleri (hediye paneli)', () => {
    const sheet = fs.readFileSync(path.join(import.meta.dirname, '..', 'src/components/room/gift-sheet.tsx'), 'utf8');
    const counts = /const COUNTS = \[([\d,\s]+)\]/.exec(sheet)?.[1].split(',').map(Number);
    assert.deepEqual(server.GIFT_COUNTS, counts);
    // A plain gift offers the plain counts only; ×777 is the Şanslı shelf's (server/api/lucky.mjs LUCKY_COUNTS, back on
    // 11 Dec 2026 behind its switch).
    assert.match(sheet, /export const LUCKY_COUNTS = \[\.\.\.COUNTS, 777\];/);
    assert.match(sheet, /\(isLucky \? LUCKY_COUNTS : COUNTS\)\.map/);
    assert.match(sheet, /const count = isLucky \|\| COUNTS\.includes\(chosenCount\) \? chosenCount : 1;/);
  });

  test('Abonelik planları: gün, fiyat ve mağaza ürün kimlikleri', () => {
    type ServerSub = { days: number; tl: number; productId: string };
    assert.deepEqual(
      (server.VIP_SUBS as ServerSub[]).map((p) => [p.days, p.tl, p.productId]),
      VIP_PLANS.map((p) => [p.days, p.tl, vipProductOf(p.days)]),
    );
  });

  test('jeton paketleri, ilk alım hediyesi ve mağaza ürün kimlikleri', () => {
    const packs = server.PACKS as ServerPack[];
    assert.deepEqual(
      packs.map((p) => [p.id, p.coins, p.firstBonus, p.productId]),
      RECHARGE_PACKS.map((p) => [p.id, p.coins, p.firstBonus ?? 0, `coins_${p.coins}`]),
    );
  });

  test('elmas → jeton çevirisi: aynı kur, aynı alt sınır, aynı yuvarlama', () => {
    const ex = server.EXCHANGE as { diamondsPerUsd: number; usdTry: number; minDiamonds: number };
    assert.deepEqual([ex.diamondsPerUsd, ex.usdTry, ex.minDiamonds], [RULES.diamondsPerUsd, RULES.usdTry, RULES.exchangeMinDiamonds]);
    assert.equal(server.COIN_VALUE_TL, RULES.coinValueTl, '1.000 jetonun TL değeri');
    assert.equal(1000 / (server.COIN_VALUE_TL as number), RULES.coinsBankRetailCoinsPerTl, 'TL başına jeton');
    for (const p of server.PACKS as (ServerPack & { tl: number })[])
      assert.equal(p.tl, RECHARGE_PACKS.find((q) => q.id === p.id)?.tl, `${p.id} fiyatı`);
    for (const d of [100, 101, 999, 5_000, 88_959, 1_000_000, 123_456_789]) {
      const q = exchangeOwnDiamonds(d, d);
      assert.ok(q.ok);
      if (q.ok) assert.equal((server.exchangeCoins as (n: number) => number)(d), q.coins, `${d} elmas`);
    }
  });

  test('Çevir canlı kur ve jeton değeriyle: uygulamanın gösterdiği jeton sunucunun verdiğiyle aynı (yanlış "kur değişti" olmaz)', () => {
    const coinsAt = server.exchangeCoins as (n: number, usdTry?: number, coinValueTl?: number) => number;
    for (const usdTry of [40, 49.8, 50.62, 55.55, 75])
      for (const value of [1, 23.6, 199.99, 220, 250.5, 5000]) {
        const rules = { ...RULES, usdTry, coinValueTl: value, coinsBankRetailCoinsPerTl: 1000 / value };
        for (const d of [100, 101, 999, 5_000, 88_959, 1_000_000, 123_456_789]) {
          const shown = Math.floor(d * selfExchangeRate(rules));
          assert.equal(coinsAt(d, usdTry, value), shown, `${d} elmas, kur ${usdTry}, jeton değeri ${value}`);
          const q = exchangeOwnDiamonds(d, d, rules);
          assert.ok(q.ok);
          if (q.ok) assert.equal(q.coins, shown, `${d} elmas, kur ${usdTry}, jeton değeri ${value} (Çevir ekranı)`);
        }
      }
    // Without a rate the server uses the compiled one, as before.
    assert.equal(coinsAt(10_000), coinsAt(10_000, RULES.usdTry));
  });

  test('Coins Bank: elmas bozdurma ve toptan fiyat sunucuyla aynı', () => {
    const ex = server.EXCHANGE as unknown as { bankFee: number };
    assert.equal(ex.bankFee, RULES.coinsBankExchangeFee);
    assert.equal(server.WHOLESALE_TL, RULES.coinsBankWholesaleTlPer1000, 'toptan fiyat');
    const num = (f: unknown) => f as (n: number) => number;
    for (const d of [100, 101, 999, 5_000, 88_959, 1_000_000, 123_456_789]) {
      const q = convertDiamonds('coins_bank_main', d);
      assert.ok(q.ok);
      if (q.ok) assert.equal(num(server.bankExchangeCoins)(d), q.coins, `${d} elmas → banka jetonu`);
      assert.equal(num(server.diamondValueTl)(d), Math.round(diamondValueTl(d) * 100) / 100, `${d} elmasın TL değeri`);
    }
    for (const c of [1, 999, 50_000, 1_000_000, 123_456_789]) {
      const q = wholesaleQuote('coins_bank_main', c);
      assert.ok(q.ok);
      if (q.ok) assert.equal(num(server.wholesaleTl)(c), Math.round(q.priceTl * 100) / 100, `${c} jeton toptan`);
    }
  });

  test('SVIP eşikleri', () => {
    assert.deepEqual(server.SVIP_XP, SVIP_LEVELS.map((l) => l.xp));
    assert.deepEqual(server.VIP_KEEP, SVIP_LEVELS.map((l) => l.keep));
  });

  test('Aile görevleri, sandıkları, temaları ve bonus oranları sunucudakiyle aynı', () => {
    const pick = ({ id, source, kind, goal, per, power, treasure }: (typeof KABILE_TASKS)[number]) => ({ id, source, kind, goal, per, power, treasure });
    assert.deepEqual(family.FAMILY_TASKS, KABILE_TASKS.map(pick));
    assert.deepEqual(
      family.FAMILY_CHESTS,
      KABILE_CHESTS.map((c) => ({ id: c.id, name: c.name, need: c.need, coins: c.reward.coins })),
    );
    assert.equal(family.CHEST_MIN_CONTRIBUTION, CHEST_MIN_CONTRIBUTION);
    assert.deepEqual(family.FAMILY_THEMES, KABILE_THEMES.map((t) => ({ id: t.id, minLevel: t.minLevel })));
    assert.deepEqual(family.CP_GIFT_IDS, CP_GIFT_IDS);
    assert.deepEqual(family.FAMILY_RATES, RULES.familyRates);
  });

  test('balonların ve ses halkalarının görünüşü: panelin Düzenle formu uygulamanın çizdiğinden başlar', async () => {
    const { APP_LOOKS } = await import('../../server/api/app-looks.mjs');
    const { SHOP_BUBBLES } = await import('@/data/bubbles');
    const own = (kind: string) => COSMETICS.filter((c) => c.kind === kind).map((c) => c.id);
    assert.deepEqual(Object.keys(APP_LOOKS).sort(), [...own('bubble'), ...own('wave')].sort());
    for (const id of own('bubble')) {
      const body = SHOP_BUBBLES[id]?.body ?? COSMETICS.find((c) => c.id === id)!.color;
      assert.deepEqual([...APP_LOOKS[id as 'bb-candy'].colors], [...body], id);
    }
    // The waves' styles are in the component that draws them, read as text (it needs React Native).
    const drawn = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'components', 'room', 'voice-wave.tsx'), 'utf8');
    for (const id of own('wave')) assert.ok(new RegExp(`'${id}': \\([a-z]*\\) => \\(\\{ style: '${APP_LOOKS[id as 'wv-gold'].style}'`).test(drawn), id);
  });

  test('odanın yetkili kontenjanı (sahip dahil) ve tek Süper Yönetici sunucudakiyle aynı', () => {
    // room-rules.mjs reaches the database through core.mjs, so it is read as text (as live-music.test.ts reads DJ_LIMITS).
    const rules = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'server', 'api', 'room-rules.mjs'), 'utf8');
    const caps = /export const ROOM_STAFF_CAPS = \[([^\]]+)\]/.exec(rules)?.[1].split(',').map(Number);
    assert.deepEqual(caps, ROOM_LIMITS.map((r) => r.staff));
    const levels = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'server', 'api', 'room-level-rules.mjs'), 'utf8');
    assert.equal(Number(/const SUPERS = Array\(ROOM_LEVELS\)\.fill\((\d+)\);/.exec(levels)?.[1]), SUPER_ADMIN_CAP);
    assert.equal(staffCapText(1), 'Lv.1 odada en fazla 3 yetkili olabilir: sen, 1 Süper Yönetici ve 1 Yönetici');
    assert.deepEqual([adminCapacity(1), adminCapacity(15)], [2, 19]);
  });
});
