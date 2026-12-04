/// <reference types="node" />
// İlişki (lib/relationship-view): the server's answers (server/api/relationships.mjs) read defensively, and the
// settings and texts kept the same as the server's (relationship-rules.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import {
  END_TEXTS,
  HEART_STEPS,
  KEEP_TEXTS,
  PREF_DEFAULTS,
  PREF_ROWS,
  COVERS,
  RANK_PARTS,
  RANK_TABS,
  RULES_DEFAULT,
  heartOf,
  heartProgressText,
  lookAt,
  parseHeart,
  parseLooks,
  parseMine,
  parsePrefs,
  parsePreview,
  parseProposal,
  parseCollection,
  parseMemory,
  parseMemoryPage,
  parseRankPage,
  parseRules,
  parseSeen,
  parseSteps,
  parseStory,
  parseXpPage,
  appendXpPage,
  xpDayText,
  proposalConditions,
  taskProgressText,
  memoryTitle,
  rankChangeText,
  rankScoreText,
  timeLeft,
} from '@/lib/relationship-view';
// Plain JavaScript module of the server; TypeScript reads it through allowJs.
import * as server from '../../server/api/relationship-rules.mjs';
// The tasks and covers are the rules module's (pure: the app's CI has no server packages).

const person = (id: string) => ({ id, name: `Kişi ${id}`, avatarUrl: null });

describe('İlişki: sunucunun cevabı', () => {
  test('ayarlar sunucununkiyle aynı: sekiz anahtar, aynı varsayılanlar', () => {
    assert.deepEqual(Object.keys(PREF_DEFAULTS).sort(), Object.values(server.PREF_FIELDS).sort());
    assert.deepEqual(PREF_DEFAULTS, server.prefsOf(null));
    assert.deepEqual(PREF_ROWS.map(([k]) => k).sort(), Object.keys(PREF_DEFAULTS).sort(), 'her ayarın bir satırı var');
    assert.equal(RULES_DEFAULT.answerHours, server.REL_DEFAULTS.relAnswerHours);
    assert.equal(RULES_DEFAULT.noteMax, server.REL_DEFAULTS.relNoteMax);
    assert.equal(RULES_DEFAULT.minAge, server.REL_DEFAULTS.relMinAge);
  });

  test('bozuk ya da eksik cevap çökertmez, varsayılana düşer', () => {
    for (const bad of [null, undefined, 'x', 3, [], {}]) {
      assert.equal(parseMine(bad), null);
      assert.equal(parseSeen(bad), null);
      assert.equal(parseProposal(bad), null);
      assert.equal(parsePreview(bad), null);
      assert.deepEqual(parseRules(bad), RULES_DEFAULT);
      assert.deepEqual(parsePrefs(bad), PREF_DEFAULTS);
    }
    assert.deepEqual(parsePrefs({ showDays: false, notify: 'evet' }), { ...PREF_DEFAULTS, showDays: false });
    const rules = parseRules({ answerHours: 12, free: false, proposalGifts: [{ id: 'bag-cift', name: 'Kalbim Seninle', price: 4999 }, { id: 'x', name: 'Bedava', price: 0 }, 'bozuk'] });
    assert.equal(rules.answerHours, 12);
    assert.equal(rules.free, false);
    assert.deepEqual(rules.proposalGifts.map((g) => g.id), ['bag-cift'], 'fiyatsız ya da bozuk hediye listeye girmez');
  });

  test('ilişkim, profildeki ilişki, teklif ve bitirme önizlemesi', () => {
    const mine = parseMine({ id: 7, since: '2026-11-01T10:00:00Z', days: 29, partner: person('b'), proposedByMe: true, proposalGift: { id: 'free', name: 'İlk Bağ' }, note: 'selam', score: 50, shared: { showDays: false } });
    assert.equal(mine?.partner.id, 'b');
    assert.equal(mine?.shared.showDays, false);
    assert.equal(mine?.proposalGift.name, 'İlk Bağ');
    assert.equal(parseMine({ id: 7, partner: { name: 'kimliksiz' } }), null);
    const seen = parseSeen({ id: 7, a: person('a'), b: person('b'), since: null, days: null, shared: { showLevel: false } });
    assert.deepEqual([seen?.days, seen?.showLevel, seen?.mine], [null, false, false]);
    const p = parseProposal({ id: 3, from: person('a'), to: person('b'), gift: { id: 'c7', name: 'Evlilik Teklifi' }, price: 19999, note: null, expiresAt: '2026-11-30T10:00:00Z' });
    assert.equal(p?.price, 19999);
    const pv = parsePreview({ id: 7, partner: person('b'), days: 12, cooldownDays: 7, ends: ['level', 'card', 'bilinmeyen'], keeps: ['purchases'] });
    assert.deepEqual(pv?.ends.filter((k) => END_TEXTS[k]), ['level', 'card'], 'bilinmeyen madde gösterilmez');
    assert.ok(KEEP_TEXTS[pv!.keeps[0]]);
  });

  test('kalan süre ve koşullar', () => {
    const now = Date.parse('2026-11-29T10:00:00Z');
    assert.equal(timeLeft('2026-11-30T09:30:00Z', now), '23 sa 30 dk');
    assert.equal(timeLeft('2026-11-29T10:20:00Z', now), '20 dk');
    assert.equal(timeLeft('2026-11-29T09:00:00Z', now), 'süresi doldu');
    assert.equal(timeLeft(null, now), null);
    const c = proposalConditions(RULES_DEFAULT, 'Can', false);
    assert.match(c[1], /Can 24 saat içinde/);
    assert.match(c[2], /jeton harcanmaz/);
    assert.match(proposalConditions(RULES_DEFAULT, 'Can', true)[2], /bekletilir/);
  });
});

describe('Kalp Seviyesi (Faz 2)', () => {
  test('on seviye, puanlar ve unvanlar sunucununkiyle aynı', () => {
    assert.deepEqual(HEART_STEPS.map((x) => x.xp), server.REL_LEVELS);
    assert.deepEqual(HEART_STEPS.map((x) => x.title), server.REL_TITLES);
    assert.deepEqual(HEART_STEPS, server.relLevelTable(null));
    assert.deepEqual(RULES_DEFAULT.levels, HEART_STEPS);
  });

  test('uygulamanın kalbi sunucunun hesabıyla aynı (her seviye sınırında)', () => {
    const table = server.relLevelTable(null);
    for (const xp of [0, 1, 499, 500, 501, 1499, 1500, 3999, 4000, 9999, 10000, 24999, 25000, 59999, 60000, 149999, 150000, 349999, 350000, 749999, 750000, 9_000_000]) {
      const s = server.heartView(xp, table);
      assert.deepEqual(heartOf(xp), s, `${xp} İDP`);
      assert.deepEqual(parseHeart(s), s, `${xp} İDP cevabı aynen okunur`);
    }
    assert.equal(heartOf(-50).level, 1);
  });

  test('bozuk seviye listesi ve kalp çökertmez', () => {
    for (const bad of [null, 'x', [], [{ xp: 0 }], [{ xp: 5 }, { xp: 10 }], [{ xp: 0 }, { xp: 0 }], [{ xp: 0 }, { xp: -1 }], Array.from({ length: 30 }, (_, i) => ({ xp: i }))]) {
      assert.deepEqual(parseSteps(bad), HEART_STEPS);
    }
    const two = parseSteps([{ xp: 0, title: 'A' }, { xp: 100 }]);
    assert.deepEqual(two, [{ level: 1, title: 'A', xp: 0 }, { level: 2, title: 'Lv.2', xp: 100 }]);
    for (const bad of [null, {}, { level: 0 }, { level: 1.5 }, { level: '3' }]) assert.equal(parseHeart(bad), null);
    const h = parseHeart({ level: 4, xp: 'çok', progress: 400, next: { level: 5 } });
    assert.deepEqual([h?.title, h?.xp, h?.progress, h?.next], ['Uyum', 0, 100, null]);
  });

  test('panelin kalp görünüşleri: geçersiz adres atlanır, eksik seviye alttakini kullanır', () => {
    const looks = parseLooks({
      2: { art: { url: '/media/kalp2.png', v: 'abc' }, size: 1.4 },
      5: { motion: { url: 'https://cdn.example/k5.webp' }, size: 9 },
      7: { art: { url: 'javascript:alert(1)' } },
      x: { art: { url: '/a.png' } },
      40: { art: { url: '/a.png' } },
    });
    assert.deepEqual(Object.keys(looks), ['2', '5']);
    assert.equal(looks[2].art, '/media/kalp2.png?v=abc');
    assert.equal(looks[2].size, 1.4);
    assert.equal(looks[5].size, 1, 'boyut 1–3 dışında: 1');
    assert.equal(lookAt(looks, 1), null, 'altında tasarım yok: uygulamanın kalbi');
    assert.equal(lookAt(looks, 4), looks[2]);
    assert.equal(lookAt(looks, 7), looks[5]);
    assert.deepEqual(parseRules({ looks: 'bozuk' }).looks, {});
  });

  test('ilişkim: kalp, haklar, bugünkü deneyim, son puanlar ve kutlama', () => {
    const old = parseMine({ id: 7, partner: person('b') });
    assert.deepEqual([old?.heart.level, old?.heart.xp, old?.celebrate, old?.today, old?.recent], [1, 0, null, null, []], 'eski sunucu: Lv1');
    const mine = parseMine({
      id: 7,
      partner: person('b'),
      heart: server.heartView(1600, server.relLevelTable(null)),
      privileges: [{ key: 'REL_CENTER', label: 'İlişki Merkezi', level: 1, ready: true }, { key: 'X', level: 2 }],
      nextPrivileges: [{ key: 'REL_CARD', label: 'Kart', level: 4, ready: false }],
      celebrate: { from: 1, to: 3, title: 'Gönül Bağı', opened: [{ key: 'REL_DAYS', label: 'Gün sayacı', level: 2, ready: true }] },
      today: { xp: 40, cap: 300, sources: [{ key: 'visit', label: 'Ziyaret', xp: 10, cap: 10 }, { label: 'anahtarsız' }], visit: { me: true }, messages: { me: 2 } },
      recent: [{ id: 1, source: 'gift', label: 'Hediye', xp: 50, coins: 5000, day: '2026-11-29', at: null }, { id: 'x', xp: 3 }],
    });
    assert.deepEqual([mine?.heart.level, mine?.heart.title], [3, 'Gönül Bağı']);
    assert.equal(mine?.privileges.length, 1, 'etiketsiz hak atlanır');
    assert.equal(mine?.nextPrivileges[0].ready, false);
    assert.deepEqual([mine?.celebrate?.from, mine?.celebrate?.to, mine?.celebrate?.opened.length], [1, 3, 1]);
    assert.deepEqual(mine?.today?.sources.map((x) => x.key), ['visit']);
    assert.deepEqual([mine?.today?.visit, mine?.today?.messages], [{ me: true, partner: false }, { me: 2, partner: 0, need: 3 }]);
    assert.deepEqual(mine?.recent.map((e) => e.id), [1]);
    assert.equal(parseMine({ id: 7, partner: person('b'), celebrate: { from: 3, to: 3 } })?.celebrate, null, 'aynı seviye kutlanmaz');
    assert.equal(parseSeen({ id: 7, a: person('a'), b: person('b'), heart: { level: 2, xp: 600 } })?.heart?.level, 2);
    assert.deepEqual(parseSeen({ id: 7, a: person('a'), b: person('b'), perks: ['REL_CARD', 3, null] })?.perks, ['REL_CARD']);
    assert.deepEqual(parseSeen({ id: 7, a: person('a'), b: person('b') })?.perks, [], 'eski sunucu: düz kart');
    assert.deepEqual(parseXpPage({ events: 'x', next: 'y' }), { events: [], next: null });
  });

  test('ilerleme yazısı ve uygulamanın kalp resimleri', () => {
    assert.equal(heartProgressText(heartOf(12480)), '12.480 / 25.000 İDP');
    assert.equal(heartProgressText(heartOf(800000)), '800.000 İDP · en yüksek seviye');
    for (let lv = 1; lv <= 10; lv++) {
      for (const f of [`kalp-${lv}-hareket.webp`, `kalp-${lv}.webp`, `kalp-${lv}-s.webp`]) assert.ok(existsSync(join(import.meta.dirname, '..', 'assets', 'hearts', 'iliski', f)), f);
    }
  });
});

describe('Çift Sıralaması (Faz 3)', () => {
  test('beş sıralama ve haftalık puanın altı parçası; ağırlıklar sunucuyla aynı, toplam 100', () => {
    assert.deepEqual(RANK_TABS.map((t) => t.key), ['week', 'month', 'all', 'rising', 'long']);
    assert.deepEqual(RANK_PARTS.map((p) => p.key), ['days', 'room', 'chat', 'task', 'event', 'gift']);
    const d = server.REL_DEFAULTS;
    const w = [d.relRankWDays, d.relRankWRoom, d.relRankWChat, d.relRankWTask, d.relRankWEvent, d.relRankWGift];
    assert.deepEqual(w, [20, 20, 15, 20, 10, 15]);
    assert.equal(d.relRankGiftCoins, 30000, 'hediye tavanı haftada 30.000 jeton');
  });

  test('sayfa okunur; bozuk satır atlanır, bozuk cevap çökertmez', () => {
    const p = parseRankPage(
      {
        board: 'week',
        period: { start: '2026-11-23', end: '2026-11-30' },
        rows: [
          { rank: 1, id: 7, a: person('a'), b: person('b'), level: 5, score: 70, change: 2 },
          { rank: 2, id: 8, a: person('c'), b: { name: 'kimliksiz' }, score: 10 },
          { rank: 3, id: 9, a: person('d'), b: person('e'), level: null, score: 15, change: null },
        ],
        next: 50,
        mine: { id: 7, rank: 1, score: 70, change: 2, hidden: false, parts: { days: 20, gift: 15, bilinmeyen: 3 } },
        weights: { days: 20, room: 20, chat: 15, task: 20, event: 10, gift: 15 },
        last: { start: '2026-11-16', rows: [{ rank: 1, id: 4, a: person('x'), b: person('y'), score: 80, title: 'Haftanın Zirve Çifti' }] },
      },
      'week',
    );
    assert.deepEqual(p.rows.map((r) => [r.rank, r.id, r.level, r.change]), [[1, 7, 5, 2], [3, 9, null, null]]);
    assert.deepEqual(p.mine?.parts, { days: 20, gift: 15 });
    assert.equal(p.next, 50);
    assert.equal(p.last?.rows[0].title, 'Haftanın Zirve Çifti');
    for (const bad of [null, 'x', [], { rows: 'x', mine: 3, last: [] }]) {
      const e = parseRankPage(bad, 'month');
      assert.deepEqual([e.board, e.rows, e.mine, e.last, e.next], ['month', [], null, null, null]);
    }
  });

  test('ödül ve sıralama yazıları', () => {
    const mine = parseMine({ id: 7, partner: person('b'), award: { board: 'week', rank: 1, kind: 'gold', title: 'Haftanın Zirve Çifti' }, weekRank: { id: 7, rank: 3, score: 41.5, change: -1 } });
    assert.deepEqual([mine?.award?.kind, mine?.award?.title, mine?.weekRank?.rank], ['gold', 'Haftanın Zirve Çifti', 3]);
    assert.equal(parseMine({ id: 7, partner: person('b'), award: { kind: 'gold' } })?.award, null, 'adsız ödül gösterilmez');
    assert.equal(parseSeen({ id: 7, a: person('a'), b: person('b'), award: { title: 'X', kind: 'tuhaf' } })?.award?.kind, 'tag');
    assert.equal(rankScoreText('week', 64.5), '64,5 puan');
    assert.equal(rankScoreText('all', 12384), '12.384 İDP');
    assert.equal(rankScoreText('long', 128), '128 gün');
    assert.deepEqual([rankChangeText(3), rankChangeText(-2), rankChangeText(0), rankChangeText(null)], ['▲3', '▼2', '–', 'yeni']);
  });
});

describe('İlişki Merkezi içerikleri (Faz 4)', () => {
  test('kapaklar ve görevler sunucunun listesiyle aynı', () => {
    assert.deepEqual(COVERS.map((c) => c.key), server.REL_COVERS);
    const mine = parseMine({ id: 7, partner: person('b'), tasks: { today: '2026-11-29', week: '2026-11-23', reward: 30, on: true, tasks: server.REL_TASKS.map((t) => ({ ...t, text: 'x', target: 3, progress: 1, me: 1, partner: 0 })) } });
    assert.deepEqual(mine?.tasks?.tasks.map((t) => t.key), server.REL_TASKS.map((t) => t.key));
    assert.equal(mine?.tasks?.tasks.find((t) => t.key === 'week_fun')?.ready, false, 'kaynağı olmayan görev yakında');
    assert.equal(taskProgressText(mine!.tasks!.tasks[0]), '1/3');
    assert.equal(taskProgressText({ ...mine!.tasks!.tasks[0], done: true }), '✓');
  });

  test('ilişkim: görevler, yıldönümü ve ortak profil; eski sunucu ve bozuk alanlar çökertmez', () => {
    const old = parseMine({ id: 7, partner: person('b') });
    assert.deepEqual([old?.tasks, old?.anniversary, old?.profile], [null, null, null]);
    const m = parseMine({
      id: 7,
      partner: person('b'),
      tasks: { tasks: [{ key: 'visit', title: 'Birlikte Güne Başla', target: 0, progress: 'x', me: null }, { title: 'anahtarsız' }] },
      anniversary: { days: [7, 30, 'x', -1], reached: [7], next: { days: 100, left: 12 }, recent: 7 },
      profile: { cover: 'mor', motto: 'Hep birlikte', pending: { cover: 'deniz', motto: '', mine: true } },
    });
    assert.deepEqual(m?.tasks?.tasks.map((t) => [t.key, t.target, t.progress, t.me]), [['visit', 1, 0, null]]);
    assert.deepEqual(m?.anniversary, { days: [7, 30], reached: [7], next: { days: 100, left: 12 }, recent: 7 });
    assert.deepEqual(m?.profile, { cover: null, motto: 'Hep birlikte', pending: { cover: 'deniz', motto: '', mine: true } }, 'bilinmeyen kapak yok sayılır');
    const seen = parseSeen({ id: 7, a: person('a'), b: person('b'), cover: 'gece', motto: 'Söz', memories: true });
    assert.deepEqual([seen?.cover, seen?.motto, seen?.memories], ['gece', 'Söz', true]);
  });

  test('anılar ve koleksiyon okunur; sistem kartlarının başlığı', () => {
    const page = parseMemoryPage({
      memories: [
        { id: 1, kind: 'text', by: 'me', body: 'İlk akşam', cover: 'deniz', approved: false, at: '2026-11-29T10:00:00Z' },
        { id: 2, kind: 'level', data: { level: 5, title: 'Derin Bağ' }, approved: true },
        { id: 3, kind: 'tuhaf' },
        { id: 'x', kind: 'text' },
      ],
      next: 30,
    });
    assert.deepEqual(page.memories.map((x) => x.id), [1, 2]);
    assert.equal(page.next, 30);
    assert.equal(memoryTitle(page.memories[1]), 'Kalp Seviyesi 5: Derin Bağ');
    assert.equal(memoryTitle(parseMemory({ id: 4, kind: 'anniversary', data: { days: 100 } })!), '100. gününüz');
    assert.equal(memoryTitle(parseMemory({ id: 5, kind: 'start' })!), 'İlişkiniz başladı');
    assert.equal(parseMemory({ id: 6, kind: 'text', cover: 'bilinmeyen' })?.cover, 'gul');
    const c = parseCollection({ rings: [{ gift: 'bag-cift', count: 2, price: 4999, from: 'me' }, { count: 1 }], awards: [{ title: 'Gümüş İlişki', kind: 'silver' }], anniversaries: [{ days: 7 }, { days: 0 }] });
    assert.deepEqual([c.rings.length, c.rings[0].from, c.awards[0].kind, c.anniversaries.map((a) => a.days)], [1, 'me', 'silver', [7]]);
    assert.deepEqual(parseCollection(null), { rings: [], awards: [], anniversaries: [], story: [] });
  });
});

describe('Oda, sohbet ve Bizim Hikâyemiz (Faz 5)', () => {
  test('uygulamanın kullandığı haklar sunucuda var ve hazır', () => {
    const ready = new Map(server.REL_PRIVILEGES.map((p: { key: string; level: number; ready: boolean }) => [p.key, p]));
    for (const [key, level] of [['REL_BUBBLE', 2], ['REL_CHAT_THEME', 4], ['REL_MIC_LINK', 4], ['REL_ENTRY', 5], ['REL_GIFTS', 5], ['REL_CRYSTAL_FRAME', 6], ['REL_DIAMOND_PROFILE', 8], ['REL_INFINITY_LINK', 9], ['REL_LEGEND_PROFILE', 10]] as const) {
      assert.equal(ready.get(key)?.level, level, key);
      assert.equal(ready.get(key)?.ready, true, key);
    }
  });

  test('Bizim Hikâyemiz okunur; bölüm adları sunucununkiyle aynı', () => {
    const st = parseStory({ done: 8, chapters: server.REL_STORY.map((title: string, i: number) => ({ chapter: i + 1, title, need: server.REL_STORY_STEPS[i], open: i < 2 })) });
    assert.deepEqual([st?.done, st?.chapters.filter((c) => c.open).length, st?.chapters[4].title], [8, 2, 'Sonsuz Hikâye']);
    assert.equal(parseStory({ chapters: [{ chapter: 0, title: 'x' }, { title: 'y' }] })?.chapters.length, 0);
    assert.equal(parseStory(null), null);
    assert.equal(parseMine({ id: 7, partner: person('b') })?.story, null, 'eski sunucu');
    assert.equal(memoryTitle(parseMemory({ id: 9, kind: 'story', data: { chapter: 2, title: 'Birlikte İlk Adımlar' } })!), 'Bizim Hikâyemiz 2. bölüm: Birlikte İlk Adımlar');
  });

  test('Tüm geçmiş: sayfalar birleşir, kayan satır bir kez görünür; günü Türkçe', () => {
    const ev = (id: number) => ({ id, source: 'visit', label: 'Ziyaret', xp: 5, coins: null, day: '2026-12-04', at: null });
    const first = parseXpPage({ events: [ev(9), ev(8), ev(7)], next: 30 });
    assert.equal(first.next, 30);
    // Points earned meanwhile pushed row 7 onto the next page too.
    const second = parseXpPage({ events: [ev(7), ev(6), { id: 'x', xp: 1 }], next: null });
    const all = appendXpPage(first.events, second.events);
    assert.deepEqual(all.map((e) => e.id), [9, 8, 7, 6]);
    assert.equal(second.next, null);
    assert.deepEqual(appendXpPage([], [ev(1), ev(1)]).map((e) => e.id), [1]);
    assert.equal(xpDayText({ day: '2026-12-04', at: null }), '4 Aralık 2026');
    // No day: the time, in Türkiye (21:30 UTC is the next day there).
    assert.equal(xpDayText({ day: null, at: '2026-01-31T21:30:00.000Z' }), '1 Şubat 2026');
    assert.equal(xpDayText({ day: 'dün', at: null }), '');
    assert.equal(xpDayText({ day: null, at: 'x' }), '');
  });
});
