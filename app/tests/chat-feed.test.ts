/// <reference types="node" />
// Chat filters: classification, no duplicates, history kept per kind, filters don't rebuild or delete
// (Canlı Oda şartnamesi §8, §9, §13 "Sohbet filtreleri").
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { FEED_CAPS, cameAtOnce, filterFeed, inTab, kindOf, mergeFeed, type FeedMsg } from '@/lib/chat-feed';

const chat = (id: string, at = 0): FeedMsg => ({ id, userId: 'u1', text: 'selam', at });
const giftMsg = (id: string, at = 0): FeedMsg => ({ id, system: true, text: '🎁', gift: { fromId: 'u1', toIds: ['u2'], emoji: '🌹', name: 'Gül', count: 1 }, at });
const sys = (id: string, at = 0): FeedMsg => ({ id, system: true, text: 'Elif odaya katıldı', at });
const bot = (id: string): FeedMsg => ({ id, bot: true, text: 'ipucu' });

describe('Sınıflandırma', () => {
  test('her olay tek bir türdedir', () => {
    assert.equal(kindOf(chat('a')), 'chat');
    assert.equal(kindOf(giftMsg('b')), 'gift');
    assert.equal(kindOf(sys('c')), 'system');
    assert.equal(kindOf(bot('d')), 'bot');
    assert.equal(kindOf({ id: 'e', text: 'yazarı yok' }), 'system', 'yazarı olmayan mesaj sohbet sayılmaz');
  });

  test('Tümü hepsini, Hediyeler yalnız hediyeleri, Sohbet yalnız sohbet mesajlarını gösterir', () => {
    const list = [chat('1'), giftMsg('2'), sys('3'), bot('4')];
    assert.deepEqual(filterFeed(list, 'all').map((m) => m.id), ['1', '2', '3', '4']);
    assert.deepEqual(filterFeed(list, 'gifts').map((m) => m.id), ['2']);
    assert.deepEqual(filterFeed(list, 'chat').map((m) => m.id), ['1']);
    assert.ok(!inTab(giftMsg('x'), 'chat'));
    assert.ok(!inTab(chat('x'), 'gifts'));
  });

  test('filtre değişimi kaynağı değiştirmez ve aynı nesneleri döndürür', () => {
    const list = [chat('1'), giftMsg('2'), sys('3')];
    const copy = [...list];
    const gifts = filterFeed(list, 'gifts');
    filterFeed(list, 'chat');
    assert.deepEqual(list, copy);
    assert.equal(gifts[0], list[1]);
    assert.equal(filterFeed(list, 'all'), list);
  });
});

describe('Geçmiş ve tekilleştirme', () => {
  test('aynı olay iki kez gelirse bir kez listelenir; yeni bir şey yoksa liste aynı kalır', () => {
    const a = mergeFeed([], [giftMsg('g1'), chat('c1')]);
    const b = mergeFeed(a, [giftMsg('g1')]);
    assert.equal(b, a);
    const c = mergeFeed(a, [chat('c1'), chat('c2'), chat('c2')]);
    assert.deepEqual(c.map((m) => m.id), ['g1', 'c1', 'c2']);
  });

  test('yoğun sohbet hediye geçmişini silmez', () => {
    let list = mergeFeed([], [giftMsg('g-old')]);
    for (let i = 0; i < FEED_CAPS.chat * 3; i++) list = mergeFeed(list, [chat(`c${i}`)]);
    assert.ok(list.some((m) => m.id === 'g-old'));
    assert.equal(filterFeed(list, 'chat').length, FEED_CAPS.chat);
  });

  test('bağlantı dönüşünde tamponlanan olaylar zaman sırasına girer, tekrarlar elenir', () => {
    const shown = mergeFeed([], [chat('c1', 100), chat('c4', 400)]);
    const merged = mergeFeed(shown, [giftMsg('g2', 200), sys('s3', 300), chat('c4', 400)]);
    assert.deepEqual(merged.map((m) => m.id), ['c1', 'g2', 's3', 'c4']);
  });
});

describe('Üst üste hediye (sahipler, 1 Ara 2026: tekrar çarkı)', () => {
  const g = (id: string, count = 1, over: Partial<NonNullable<FeedMsg['gift']>> = {}, at = 0): FeedMsg => ({
    id,
    system: true,
    text: `🎁 Ali, Ayşe kişisine 🌹 Gül x${count} gönderdi!`,
    gift: { fromId: 'u1', toIds: ['u2'], emoji: '🌹', name: 'Gül', count, giftId: 'gul', ...over },
    at,
  });

  test('aynı kişi aynı kişiye aynı hediyeyi art arda gönderince tek satır olur, adet toplanır', () => {
    let list = mergeFeed([], [g('g1')]);
    list = mergeFeed(list, [g('g2')]);
    list = mergeFeed(list, [g('g3', 5)]);
    assert.equal(list.length, 1);
    assert.equal(list[0].gift!.count, 7);
    assert.equal(list[0].text, '🎁 Ali, Ayşe kişisine 🌹 Gül x7 gönderdi!');
  });

  test('aynı olay yeniden gelirse adet artmaz', () => {
    let list = mergeFeed([], [g('g1'), g('g2')]);
    list = mergeFeed(list, [g('g2'), g('g1')]);
    assert.equal(list[0].gift!.count, 2);
  });

  test('araya başka satır, başka hediye, başka gönderen ya da alıcı girerse ayrı satır', () => {
    const list = mergeFeed([], [
      g('a'),
      chat('c'),
      g('b'),
      g('d', 1, { giftId: 'kalp', name: 'Kalp', emoji: '❤️' }),
      g('e', 1, { giftId: 'kalp', name: 'Kalp', emoji: '❤️', fromId: 'u9' }),
      g('f', 1, { giftId: 'kalp', name: 'Kalp', emoji: '❤️', fromId: 'u9', toIds: ['u3'] }),
    ]);
    assert.deepEqual(list.map((m) => m.id), ['a', 'c', 'b', 'd', 'e', 'f']);
  });

  test('aynı kişilere (sırası farklı da olsa) giden çoklu gönderim de toplanır', () => {
    const list = mergeFeed([], [g('a', 2, { toIds: ['u2', 'u3'] }), g('b', 3, { toIds: ['u3', 'u2'] })]);
    assert.equal(list.length, 1);
    assert.equal(list[0].gift!.count, 5);
  });

  test('bir dakikadan uzun ara verilince yeni satır başlar', () => {
    const list = mergeFeed([], [g('a', 1, {}, 1000), g('b', 1, {}, 1000 + 61_000)]);
    assert.equal(list.length, 2);
  });
});

test('çok satır birden gelince (arka plandan dönüş) en alttaki okuyan en yeniye gider; tek tek gelenler ve silinen satır listeyi yenilemez', () => {
  const lines = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => ({ id: `m${from - i}` }));
  const was = ['m10', 'm9'] as const;
  assert.equal(cameAtOnce(lines(11, 1), ...was), false, 'tek satır');
  assert.equal(cameAtOnce(lines(15, 1), ...was), false, 'beş satır');
  assert.equal(cameAtOnce(lines(16, 1), ...was), true);
  assert.equal(cameAtOnce(lines(400, 101), ...was), true, 'eski satır artık geçmişte yok');
  assert.equal(cameAtOnce(lines(9, 1), ...was), false, 'en yeni satır silindi');
  assert.equal(cameAtOnce(lines(20, 1), undefined, undefined), false, 'ilk açılış');
  assert.equal(cameAtOnce([], ...was), false, 'sohbet temizlendi');
});
