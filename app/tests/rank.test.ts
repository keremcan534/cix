// Rütbe ayrıcalıkları on the phone (lib/rank-core, data/rank): the compiled copy equals the server's catalog
// (server/api/rank-catalog.mjs), the server's answers are read defensively, the demo's view follows the local tier,
// and the room's Rütbeliler list keeps the şartname's order (§11).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { CUSTOM_ENTRY_COLORS, CUSTOM_ENTRY_MAX, CUSTOM_ENTRY_TEMPLATES, ENTRY_MUSICS, NAME_STYLES, RANK_CATEGORIES, RANK_PRIVILEGES } from '@/data/rank';
import { NOBLE_RIGHTS, NOBLE_SHOWN } from '@/data/status';
import { STATUS_TEXT, daysLeftOf, demoNameStyles, demoRank, parseMyRank, parseRankMatrix, parseRankPrefs, rankLookOf, rankedPeople, withEngine } from '@/lib/rank-core';

import * as server from '../../server/api/rank-catalog.mjs';

describe('Rütbe: uygulamanın kopyası sunucunun kataloğuyla aynı', () => {
  test('gruplar, 25 ayrıcalık, kademeleri, hazır olanlar ve kapatılabilenler', () => {
    assert.deepEqual(RANK_CATEGORIES, server.CATEGORIES.map((c: { key: string; name: string }) => ({ ...c })));
    const theirs = server.PRIVILEGE_LIST.map((p: { key: string; name: string; description: string; category: string; quotaType: string; defaults: (boolean | number | null)[]; status: string; toggle?: boolean; switchName?: string; switchDescription?: string }) => ({
      key: p.key,
      name: p.name,
      description: p.description,
      category: p.category,
      quotaType: p.quotaType,
      from: (() => {
        const i = p.defaults.findIndex((d) => d === true || d === null || (typeof d === 'number' && d > 0));
        return i < 0 ? null : i + 1;
      })(),
      built: p.status === 'ready' || p.status === 'partial',
      toggle: p.toggle === true,
      // Rütbe Ayrıcalıklarım's own words for a switch (Rütbemi göster).
      ...(p.switchName ? { switchName: p.switchName, switchDescription: p.switchDescription } : {}),
    }));
    assert.deepEqual(RANK_PRIVILEGES, theirs);
  });

  test('kullanıcı adı stilleri: anahtar, ad, tür, kademe, renkler', () => {
    assert.deepEqual(NAME_STYLES, server.NAME_STYLES.map((x: object) => ({ ...x })));
    assert.deepEqual(ENTRY_MUSICS, server.ENTRY_MUSICS.map((x: object) => ({ ...x })), 'giriş müzikleri aynı');
    assert.deepEqual([CUSTOM_ENTRY_TEMPLATES, CUSTOM_ENTRY_COLORS, CUSTOM_ENTRY_MAX], [server.CUSTOM_ENTRY_TEMPLATES, server.CUSTOM_ENTRY_COLORS, server.CUSTOM_ENTRY_MAX].map((x) => JSON.parse(JSON.stringify(x))), 'kişisel giriş şablonları ve renkleri aynı');
    for (const m of ENTRY_MUSICS) assert.ok(existsSync(new URL(`../assets/sounds/rutbe-giris-${m.key}.wav`, import.meta.url)), m.key);
    for (const s of NAME_STYLES) assert.ok(s.kind === 'emblem' || s.colors.every((c) => /^#[0-9a-fA-F]{6}$/.test(c)), s.key);
  });

  test('Rütbe sayfasında motora bağlı haklar artık "Yakında" değil; kapılar adlarıyla yerinde', () => {
    const engine = NOBLE_SHOWN.filter((r) => r.engine);
    assert.deepEqual(engine.map((r) => [r.engine, r.level, !!r.soon]), [
      ['RANK_MEMBER_LIST', 1, false],
      ['RANK_AVATAR_FRAME', 1, false],
      ['RANK_MIC_EFFECT', 1, false],
      ['RANK_EXCLUSIVE_GIFT', 1, true],
      ['RANK_CHAT_BUBBLE', 2, false],
      ['RANK_PROFILE_CARD', 1, false],
      ['RANK_PREMIUM_EMOJI', 1, false],
      ['RANK_USERNAME_STYLE', 1, false],
    ]);
    // Lit without a server only when built (Rütbe Hediyeleri: the server lights it once the shelf has a gift).
    for (const r of engine.filter((x) => !x.soon)) assert.ok(RANK_PRIVILEGES.find((p) => p.key === r.engine)?.built, r.engine ?? '');
    // GATES read these by name (data/status hasNobleRight).
    assert.ok(NOBLE_RIGHTS.some((r) => r.name === 'Gizli oda girişi') && NOBLE_RIGHTS.some((r) => r.name === 'Oda kilitleme'));
  });
});

describe('Rütbe: sunucunun yanıtları güvenle okunur', () => {
  test('görünümdeki rank: bozuk ya da eski yanıtta yok', () => {
    assert.deepEqual(rankLookOf({ tier: 3, badge: true, style: 'gold', listed: true, card: false, entry: false, entryWait: 90, bubble: true, profileAnim: 'yes' }), {
      tier: 3,
      badge: true,
      style: 'gold',
      listed: true,
      card: false,
      entry: false,
      entryWait: 90,
      bubble: true,
      chatTheme: false,
      profileBg: false,
      profileAnim: false,
      music: null,
      musicWait: 300,
      customEntry: null,
    });
    assert.deepEqual([rankLookOf({ tier: 4, music: 'kristal', musicWait: 120 })?.music, rankLookOf({ tier: 4, music: 'kristal', musicWait: 120 })?.musicWait], ['kristal', 120]);
    assert.deepEqual([rankLookOf({ tier: 4, music: 'rock', musicWait: 5 })?.music, rankLookOf({ tier: 4, music: 'rock', musicWait: 5 })?.musicWait], [null, 300], 'bilinmeyen müzik yok');
    assert.deepEqual([rankLookOf({ tier: 2 })?.entry, rankLookOf({ tier: 2 })?.entryWait], [true, 60], 'giriş kuralı göndermeyen sunucu: kademe girişte görünür, 60 sn');
    assert.equal(rankLookOf({ tier: 2, entryWait: 99999 })?.entryWait, 60);
    assert.equal(rankLookOf({ tier: 3, style: 'neon' })?.style, null, 'bilinmeyen stil düz ad');
    assert.equal(rankLookOf({ tier: 3 })?.badge, false);
    for (const bad of [null, undefined, 'x', [], {}, { tier: 0 }, { tier: 1.5 }, { tier: '3' }, { tier: 99 }]) assert.equal(rankLookOf(bad), null, JSON.stringify(bad));
  });

  test('aynı görünüş aynı nesneyi verir: odadaki sohbet satırları her çizimde yeniden çizilmez', () => {
    // A room's chat line gets its writer's Rütbe as a value: a new object each time would draw every line again.
    const raw = { tier: 5, badge: true, style: 'gold' };
    const first = rankLookOf(raw);
    assert.ok(first);
    assert.equal(rankLookOf(raw), first, 'aynı yanıt nesnesi');
    const changed = rankLookOf({ ...raw, badge: false });
    assert.notEqual(changed, first, 'yeni görünüş yeni değer');
    assert.equal(changed?.badge, false);
    assert.equal(first.badge, true);
  });

  test('ayrıcalıklarım: durumlar, kotalar, bilinmeyen alanlar', () => {
    const r = parseMyRank({
      currentRank: { level: 3, name: 'Kont' },
      membershipStatus: 'active',
      expiresAt: '2026-12-29T10:00:00.000Z',
      privileges: [
        { key: 'RANK_BADGE', displayName: 'Rütbe rozeti', category: 'identity', requiredRank: 1, status: 'available', available: true, active: true, quotaType: 'none', quota: null, remainingQuota: null, toggle: true },
        { key: 'RANK_ROOM_TRANSLATION', status: 'uçuyor', quotaType: 'daily', quota: 50, remainingQuota: 30 },
        { key: 'yanlış' },
        'x',
      ],
    });
    assert.ok(r);
    assert.deepEqual([r.tier, r.tierName, r.status, r.privileges.length], [3, 'Kont', 'active', 2]);
    assert.deepEqual([r.privileges[1].status, r.privileges[1].quota, r.privileges[1].remainingQuota, r.privileges[1].category], ['soon', 50, 30, 'identity']);
    assert.equal(parseMyRank({}), null);
    assert.equal(parseMyRank(null), null);
    assert.equal(parseMyRank({ privileges: [], membershipStatus: 'kral' })?.status, 'none');
  });

  test('tercihler ve stil listesi; PATCH yanıtında liste yoksa eskisi kalır', () => {
    const first = parseRankPrefs({ prefs: { RANK_BADGE: false, RANK_X: 'evet', kötü: true }, choices: { nameStyle: 'gold' }, nameStyles: [{ key: 'gold', unlocked: true }, { key: 'yok', unlocked: true }] });
    assert.deepEqual(first, { prefs: { RANK_BADGE: false }, nameStyle: 'gold', nameStyles: [{ key: 'gold', name: 'Altın', minTier: 2, unlocked: true }], entryMusic: null, musicOpen: false, musicFrom: null });
    const tunes = parseRankPrefs({ prefs: {}, choices: { entryMusic: 'davul' }, entryMusics: [{ key: 'davul', unlocked: true }], entryMusicFrom: 4 });
    assert.deepEqual([tunes?.entryMusic, tunes?.musicOpen, tunes?.musicFrom], ['davul', true, 4]);
    const kept = parseRankPrefs({ prefs: {}, choices: { entryMusic: 'zafer' } }, tunes);
    assert.deepEqual([kept?.entryMusic, kept?.musicOpen, kept?.musicFrom], ['zafer', true, 4], 'PATCH yanıtında liste yoksa eskisi');
    assert.equal(parseRankPrefs({ prefs: {}, choices: { entryMusic: 'rock' } })?.entryMusic, null);
    assert.deepEqual(parseRankPrefs({ prefs: {}, choices: { nameStyle: 'uydurma' } }, first)?.nameStyles, first?.nameStyles);
    assert.equal(parseRankPrefs({ prefs: {}, choices: { nameStyle: 'uydurma' } })?.nameStyle, null);
    assert.equal(parseRankPrefs('x'), null);
  });

  test('matris: motorun hakları Rütbe sayfasına; kapatılan hak gizlenir, eski sunucuda liste aynı', () => {
    const m = parseRankMatrix({ privileges: [{ key: 'RANK_MEMBER_LIST', soon: false, enabled: true, requiredRank: 2 }, { key: 'RANK_USERNAME_STYLE', soon: false, enabled: false, requiredRank: null }, { key: 'RANK_PROFILE_CARD', soon: true, enabled: true, requiredRank: 1 }] });
    const list = withEngine(NOBLE_SHOWN, m);
    assert.equal(list.find((r) => r.engine === 'RANK_MEMBER_LIST')?.level, 2);
    assert.equal(list.find((r) => r.engine === 'RANK_USERNAME_STYLE'), undefined, 'yönetimin kapattığı hak satılmaz');
    assert.equal(list.find((r) => r.engine === 'RANK_PROFILE_CARD')?.soon, true);
    assert.equal(list.length, NOBLE_SHOWN.length - 1);
    assert.equal(withEngine(NOBLE_SHOWN, null), NOBLE_SHOWN);
    assert.equal(parseRankMatrix({ privileges: 'x' }), null);
  });
});

describe('Rütbe: sunucusuz görünüm, durum yazıları, kalan gün', () => {
  test('demo: hazır ve kademesi yeten hak açık, kapattığım kapalı, üstü kilitli, yapılmamış yakında', () => {
    const r = demoRank(1, { RANK_BADGE: false });
    const st = (k: string) => r.privileges.find((p) => p.key === k)?.status;
    assert.deepEqual([st('RANK_BADGE'), st('RANK_USERNAME_STYLE'), st('RANK_ROOM_TRANSLATION'), st('RANK_AVATAR_FRAME')], ['off', 'available', 'soon', 'available']);
    assert.equal(demoRank(0, {}).privileges.find((p) => p.key === 'RANK_BADGE')?.status, 'rank_required');
    assert.equal(demoRank(0, {}).status, 'none');
    assert.deepEqual(demoNameStyles(2).filter((s) => s.unlocked).map((s) => s.key), ['rose', 'sky', 'emblem', 'gold']);
  });

  test('her durumun yazısı var; yalnız yapılacak bir şey varken düğme', () => {
    for (const k of ['available', 'off', 'rank_required', 'expired', 'quota_exhausted', 'suspended', 'disabled', 'soon'] as const) assert.ok(STATUS_TEXT[k].label, k);
    assert.deepEqual([STATUS_TEXT.rank_required.action, STATUS_TEXT.expired.action, STATUS_TEXT.off.action, STATUS_TEXT.soon.action], ['Rütbeni Yükselt', 'Rütbeni Yenile', 'Etkinleştir', null]);
  });

  test('kalan gün yukarı yuvarlanır; bitmiş ya da bilinmeyen 0', () => {
    const now = Date.parse('2026-11-29T12:00:00Z');
    assert.equal(daysLeftOf('2026-11-30T11:00:00Z', now), 1);
    assert.equal(daysLeftOf('2026-12-29T12:00:00Z', now), 30);
    assert.equal(daysLeftOf('2026-11-28T12:00:00Z', now), 0);
    assert.equal(daysLeftOf(null, now), 0);
    assert.equal(daysLeftOf('çöp', now), 0);
  });
});

describe('Rütbe: odadaki Rütbeliler listesi (§11)', () => {
  test('yalnız listelenmek isteyen rütbeliler; kademe, geliş, kimlik sırasıyla', () => {
    const look = (tier: number, listed = true) => ({ tier, badge: true, style: null, listed, card: true, entry: true, entryWait: 60, bubble: false, chatTheme: false, profileBg: false, profileAnim: false, music: null, musicWait: 300 });
    const people = [
      { id: 'b', rank: look(3), joinedAt: 200 },
      { id: 'a', rank: look(3), joinedAt: 200 },
      { id: 'c', rank: look(5), joinedAt: 900 },
      { id: 'd', rank: look(3), joinedAt: 100 },
      { id: 'e', rank: look(4, false), joinedAt: 50 },
      { id: 'f', rank: null, joinedAt: 10 },
      { id: 'g', rank: look(3), joinedAt: null },
    ];
    assert.deepEqual(rankedPeople(people).map((p) => p.id), ['c', 'd', 'a', 'b', 'g']);
  });
});

describe('Rütbe giriş animasyonu (§9)', () => {
  test('giriş planı: sunucu izin verirse kademe adı ve simgesi; kapattıysa yalnız VIP; gizliyse hiç', async () => {
    const { entryPlanOf, rankEntryOf } = await import('@/lib/room-entrance');
    const rank = (entry: boolean) => ({ tier: 3, badge: true, style: null, listed: true, card: true, entry, entryWait: 60 });
    const on = entryPlanOf({ noble: 3, vipLevel: 0, rank: rank(true) });
    assert.deepEqual([on?.rank, on?.badge], [3, '⚔️ Kont']);
    const off = entryPlanOf({ noble: 3, vipLevel: 2, rank: rank(false) });
    assert.deepEqual([off?.rank, off?.badge], [undefined, 'VIP 2'], 'kişi rütbe girişini kapattı: VIP bandı kalır');
    assert.equal(entryPlanOf({ noble: 3, vipLevel: 0, rank: rank(false) }), null);
    assert.equal(entryPlanOf({ noble: null, vipLevel: 0, rank: null }), null, 'rozetini gizleyen');
    assert.equal(entryPlanOf({ noble: 2, vipLevel: 0 })?.rank, 2, 'eski sunucu: noble ile bant');
    assert.equal(rankEntryOf({ noble: 2 }), 0, 'eski sunucuda karşılama satırı yok');
    assert.equal(rankEntryOf({ noble: 2 }, true), 2);
    assert.equal(rankEntryOf({ rank: rank(true) }), 3);
    assert.equal(rankEntryOf(undefined), 0);
  });

  test('kademenin kendi giriş bandı: bağlı ya da kendi efekti yoksa rutbeN, renkleri kademenin', async () => {
    const { entryPlanOf, rankEntryFx } = await import('@/lib/room-entrance');
    const rank = (tier: number) => ({ tier, badge: true, style: null, listed: true, card: true, entry: true, entryWait: 60 });
    for (const t of [1, 2, 3, 4, 5]) {
      const plan = entryPlanOf({ noble: t, vipLevel: 4, rank: rank(t) });
      assert.equal(plan?.fx, `rutbe${t}`);
      assert.equal(plan?.tint, undefined, 'VIP rengi kademe bandını boyamaz');
    }
    assert.equal(entryPlanOf({ vipLevel: 4 })?.fx, 'vip', 'rütbesiz: düz bant');
    assert.equal(entryPlanOf({ entry: 'en-dragon', vipLevel: 0, rank: rank(5) })?.fx, 'dragon', 'kendi efekti önce');
    assert.deepEqual([rankEntryFx(0), rankEntryFx(6), rankEntryFx(2)], [null, null, 'rutbe2']);
  });

  test('kişiselleştirilmiş giriş: onaylı şablon, renk ve yazı; bozuk ya da bilinmeyen olursa kademe bandı', async () => {
    const { entryPlanOf } = await import('@/lib/room-entrance');
    const { customEntryOf } = await import('@/lib/rank-core');
    const rank = (customEntry: unknown) => ({ tier: 5, badge: true, style: null, listed: true, card: true, entry: true, entryWait: 60, customEntry });
    const plan = entryPlanOf({ noble: 5, vipLevel: 2, rank: rank({ template: 'aslan', color: 'gul', colors: ['#BE123C', '#F472B6'], line: 'Hoş bulduk' }) });
    assert.deepEqual([plan?.fx, plan?.tint, plan?.line], ['aslan', ['#BE123C', '#F472B6'], 'Hoş bulduk']);
    assert.equal(entryPlanOf({ noble: 5, vipLevel: 0, rank: rank({ template: 'bilinmeyen', colors: ['#000000', '#FFFFFF'], line: 'x' }) })?.fx, 'rutbe5');
    assert.equal(entryPlanOf({ noble: 5, vipLevel: 0, rank: rank(null) })?.line, undefined);
    assert.equal(entryPlanOf({ entry: 'en-dragon', vipLevel: 0, rank: rank({ template: 'tac', color: 'altin', line: 'Selam' }) })?.fx, 'dragon', 'kendi efekti önce');
    assert.deepEqual(customEntryOf({ template: 'tac', color: 'altin', line: 'Selam' })?.colors, ['#B45309', '#FCD34D'], 'renk adından');
    assert.equal(customEntryOf({ template: 'tac', colors: ['red', 'blue'], line: 'Selam' }), null);
    assert.equal(customEntryOf({ template: 'tac', color: 'altin', line: '   ' }), null);
    assert.equal(customEntryOf({ template: 'tac', color: 'altin', line: 'x'.repeat(50) })?.line.length, 30);
  });

  test('kişiselleştirilmiş giriş ekranı: sunucunun yanıtı güvenle okunur', async () => {
    const { parseCustomEntryState } = await import('@/lib/rank-core');
    assert.equal(parseCustomEntryState(null), null);
    assert.equal(parseCustomEntryState({ entry: null }), null, 'eski sunucu');
    const st = parseCustomEntryState({
      right: { active: true, requiredRank: 5 },
      entry: { live: { template: 'tac', color: 'altin', line: 'Selam' }, draft: { template: 'aslan', color: 'gul', line: 'Yeni', status: 'rejected', reason: 'Uygun değil' } },
    });
    assert.deepEqual(st, { open: true, requiredRank: 5, live: { template: 'tac', color: 'altin', line: 'Selam' }, draft: { template: 'aslan', color: 'gul', line: 'Yeni', status: 'rejected', reason: 'Uygun değil' } });
    assert.equal(parseCustomEntryState({ right: { active: false }, entry: { live: { template: 'yok', color: 'altin', line: 'x' } } })?.live, null);
  });

  test('aynı kişinin girişi dakikada bir; oda ayarı; karşılama satırı', async () => {
    const { ENTRY_GAP_MS, entryEffectDue, rankArrivalLine, roomEntryFxOf } = await import('@/lib/room-entrance');
    assert.equal(ENTRY_GAP_MS, 60_000);
    assert.equal(entryEffectDue(undefined, 1_000), true);
    assert.equal(entryEffectDue(10_000, 69_999), false);
    assert.equal(entryEffectDue(10_000, 70_000), true);
    assert.deepEqual(['light', 'off', 'all', 'çok', undefined].map(roomEntryFxOf), ['light', 'off', 'all', 'all', 'all']);
    assert.equal(rankArrivalLine(3, 'Ada'), '⚔️ Kont Ada aramıza katıldı');
    assert.equal(rankArrivalLine(5, 'Ece', 'Paşa'), '🦁 Paşa Ece aramıza katıldı', 'panelin verdiği kademe adı');
  });
});

describe('Rütbe Hediyeleri (§15)', () => {
  test('katalog: Rütbe rafındaki hediye kademesiyle gelir; kademesi okunamayan atlanır', async () => {
    const { parseRemoteGifts } = await import('@/lib/live/catalog-live');
    const gift = (id: string, minRank: unknown) => ({ id, name: `Hediye ${id}`, emoji: '👑', price: 500, cat: 'rank', minRank, icon: 'https://pub-test.r2.dev/media/rank.png', custom: true });
    const list = parseRemoteGifts([gift('a901', 3), gift('a902', 0), gift('a903', 9), gift('a904', '3')]);
    assert.deepEqual(list.map((g) => [g.id, g.cat, g.minRank]), [['a901', 'rank', 3]]);
  });
});
