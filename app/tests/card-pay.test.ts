/// <reference types="node" />
// Jeton Yükle's "Kredi kartı" tab (lib/card-pay): what the server's shop is read as, the gift and the custom amount as
// the server counts them, which page of the payment window ends it, and what the person is told afterwards.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { cardShopOf, customPick, giftPctOfPacks, payNav, payOutcome, tl } from '@/lib/card-pay';
import { packLayout, shelved } from '@/lib/coin-shop-look';

const pack = (coins: number, bonusCoins: number, priceKurus: number) => ({ id: 1, code: String(coins), coins, bonusCoins, priceKurus, currency: 'TRY', badge: null, title: '', rev: 1 });
const custom = { per1000Kurus: 25_300, minCoins: 100_001, maxCoins: 400_000, bonusOverCoins: 100_000, bonusPercent: 7, currency: 'TRY' };
const legal = { version: '2026-12-08', termsUrl: 'https://x.example/legal/kosullar', saleUrl: 'https://x.example/legal/mesafeli-satis' };
const answer = { on: true, packages: [pack(1000, 50, 25_300), pack(2500, 125, 63_250)], custom, legal };

describe('Kredi kartı sekmesinin paketleri', () => {
  test('sunucunun cevabı okunur; kapalı, eksik ya da bozuk cevapta sekme yok', () => {
    const s = cardShopOf(answer)!;
    assert.deepEqual(s.packs.map((p) => [p.code, p.coins, p.bonusCoins, p.priceKurus]), [['1000', 1000, 50, 25_300], ['2500', 2500, 125, 63_250]]);
    assert.equal(s.custom?.minCoins, 100_001);
    for (const bad of [null, 'x', {}, { on: false }, { on: true }, { ...answer, on: false }, { ...answer, packages: [] }, { ...answer, legal: null }]) assert.equal(cardShopOf(bad), null, JSON.stringify(bad));
    // One malformed pack is left out, the rest stay; without the custom rule the row goes away.
    assert.equal(cardShopOf({ ...answer, packages: [...answer.packages, { code: 'x', coins: '5' }] })!.packs.length, 2);
    assert.equal(cardShopOf({ ...answer, custom: null })!.custom, null);
  });

  test('Popüler yalnız sunucu öyle derse', () => {
    const s = cardShopOf({ ...answer, packages: [{ ...pack(1000, 50, 25_300), popular: true }, { ...pack(2500, 125, 63_250), popular: 'evet' }] })!;
    assert.deepEqual(s.packs.map((p) => p.popular), [true, undefined]);
  });

  test('başlıktaki hediye yüzdesi yalnız bütün paketler aynıysa', () => {
    assert.equal(giftPctOfPacks([{ coins: 1000, bonusCoins: 50 }, { coins: 2500, bonusCoins: 125 }]), 5);
    assert.equal(giftPctOfPacks([{ coins: 1000, bonusCoins: 50 }, { coins: 2500, bonusCoins: 250 }]), null);
    assert.equal(giftPctOfPacks([{ coins: 1000, bonusCoins: 0 }]), null);
    assert.equal(giftPctOfPacks([]), null);
  });

  test('yazılan miktar sunucunun hesabıyla: fiyat yukarı, hediye aşağı yuvarlanır', () => {
    assert.deepEqual(customPick(custom, 150_000), { ok: true, pick: { code: 'custom', coins: 150_000, bonusCoins: 10_500, priceKurus: 3_795_000, currency: 'TRY' } });
    assert.deepEqual(customPick(custom, 100_001), { ok: true, pick: { code: 'custom', coins: 100_001, bonusCoins: 7_000, priceKurus: 2_530_026, currency: 'TRY' } });
    assert.equal(customPick(custom, 100_000).ok, false);
    assert.equal(customPick(custom, 400_001).ok, false);
    assert.equal(customPick(custom, 0).ok, false);
  });

  test('fiyat taslaktaki gibi: tam liralar kuruşsuz', () => {
    assert.equal(tl(25_300), '253 TL');
    assert.equal(tl(63_250), '632,50 TL');
    assert.equal(tl(189_750), '1.897,50 TL');
    assert.equal(tl(1_265_000), '12.650 TL');
  });
});

describe('Ödeme penceresi', () => {
  const back = '/order/SC-ABCDE12345';
  test('dönüş sayfasında pencere biter, yalnız https sayfalar açılır, uygulamadan çıkılmaz', () => {
    assert.equal(payNav('https://pay.example/c/123', back), 'load');
    assert.equal(payNav('https://bank.example/3ds', back), 'load');
    assert.equal(payNav('about:blank', back), 'load');
    assert.equal(payNav('https://shop.example/any/order/SC-ABCDE12345', back), 'done');
    assert.equal(payNav('https://shop.example/any/order/SC-ABCDE12345?x=1#y', back), 'done');
    assert.equal(payNav('https://evil.example/?u=/order/SC-ABCDE12345', back), 'load', 'adresin yolu değil');
    assert.equal(payNav('https://shop.example/order/SC-ZZZZZ99999', back), 'load', 'başka sipariş');
    for (const u of ['http://bank.example/', 'intent://pay#Intent;end', 'market://details?id=x', 'similarclub://cuzdan', 'javascript:alert(1)', 'file:///etc', '']) assert.equal(payNav(u, back), 'block', u);
    // A page with nothing to come back to (the terms).
    assert.equal(payNav('https://shop.example/legal/kosullar', null), 'load');
  });

  test('sonuç: yüklendi, işleniyor, incelemede, olmadı; kendi kapattıysa sessiz', () => {
    const o = (status: string) => ({ no: 'SC-ABCDE12345', status, coins: 2500, bonusCoins: 125 });
    assert.equal(payOutcome(o('credited'), true).kind, 'done');
    assert.match(payOutcome(o('credited'), true).body!, /2\.625 jeton/);
    assert.equal(payOutcome(o('credited'), false).kind, 'done', 'ödeyip kapattıysa da');
    assert.equal(payOutcome(o('held'), false).kind, 'held');
    assert.equal(payOutcome(o('failed'), true).kind, 'failed');
    assert.equal(payOutcome(o('pending'), true).kind, 'waiting');
    assert.equal(payOutcome(null, true).kind, 'waiting', 'cevap alınamadı: ödeme kaybolmuş gibi söylenmez');
    assert.equal(payOutcome(o('pending'), false).kind, 'closed');
    assert.equal(payOutcome(o('expired'), false).kind, 'closed');
    assert.equal(payOutcome(null, false).kind, 'closed');
  });
});

describe('Saklanan paketler', () => {
  const list = (n: number, popular: number[] = []) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), popular: popular.includes(i + 1) }));
  const ids = (l: { id: string }[]) => l.map((p) => Number(p.id));
  test('12 paketten son 3ü saklanır; popüler olan hiç saklanmaz; 9 ve altında saklanan yok', () => {
    assert.deepEqual(ids(shelved(list(12)).hidden), [10, 11, 12]);
    assert.deepEqual(ids(shelved(list(12)).shown), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(ids(shelved(list(12, [1, 11])).hidden), [9, 10, 12]);
    assert.deepEqual(shelved(list(9)).hidden, []);
    assert.deepEqual(ids(shelved(list(4)).shown), [1, 2, 3, 4]);
    assert.equal(shelved(list(12, Array.from({ length: 12 }, (_, i) => i + 1))).hidden.length, 0);
  });
});

describe('Paketlerin sığması', () => {
  test('bütün satırlar verilen yere sığar; yer dar olunca yatay kart', () => {
    for (const rows of [1, 2, 3, 4])
      for (let space = rows * 56; space < 900; space += 7) {
        const l = packLayout(space, rows);
        assert.ok(l.tile * rows + l.gap * (rows - 1) <= space, `${rows} satır, ${space}: ${JSON.stringify(l)}`);
        assert.ok(l.tile <= 128, 'boş büyük kart yok');
      }
    assert.equal(packLayout(240, 4).side, true);
    assert.equal(packLayout(420, 4).side, false);
    // Too little room even for the smallest card: the list scrolls, the cards stay readable.
    assert.equal(packLayout(100, 4).tile, 48);
  });
});
