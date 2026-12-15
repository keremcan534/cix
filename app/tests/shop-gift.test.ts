/// <reference types="node" />
// Mağaza hediyesi (lib/shop-gift-core, components/shop-gift-sheet, server/api/economy.mjs POST /api/shop/gift): which
// items may be given, the sheet's recipient lists, the app ID typed in "ID ile", and the chat card read defensively.
// The server's own kinds and note limit must match the app's. Made-up people only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import * as core from '@/lib/shop-gift-core';
import { mergeThread, type ServerDm } from '@/lib/dm-thread';
import { parseBag, sourceText } from '@/lib/bag-core';

const item = { kind: 'frame' as const, price: 800, retired: undefined, soon: undefined, gift: undefined, noGift: undefined };

describe('Mağaza hediyesi: hangi eşya', () => {
  test('çerçeve, giriş efekti, araç, sohbet balonu ve ses dalgası hediye edilir; Rütbe, özel ID ve koltuk rengi edilmez', () => {
    for (const kind of ['frame', 'entry', 'ride', 'bubble', 'wave'] as const) assert.equal(core.canGift({ ...item, kind }), true, kind);
    for (const kind of ['noble', 'specialId', 'seat'] as const) assert.equal(core.canGift({ ...item, kind } as never), false, kind);
  });
  test('satıştan kalkan, yakında olan, yalnız verilen, ücretsiz ve panelde kapatılan hediye edilmez', () => {
    assert.equal(core.canGift({ ...item, retired: true } as never), false);
    assert.equal(core.canGift({ ...item, soon: true } as never), false);
    assert.equal(core.canGift({ ...item, gift: true } as never), false);
    assert.equal(core.canGift({ ...item, noGift: true } as never), false);
    assert.equal(core.canGift({ ...item, price: 0 }), false);
  });
  test('VIP mağaza kilidi gönderene bakar', () => {
    assert.equal(core.giftBlock({ minVip: 3 }, 2), 'Bu ürünü VIP 3 ve üzeri hediye edebilir');
    assert.equal(core.giftBlock({ minVip: 3 }, 3), null);
    assert.equal(core.giftBlock({ minVip: undefined }, 0), null);
  });
  test('sunucuyla aynı türler ve not sınırı', () => {
    const shop = readFileSync(resolve(import.meta.dirname, '../../server/api/shop-items.mjs'), 'utf8');
    const kinds = /GIFT_KINDS = Object\.freeze\(\[([^\]]+)\]\)/.exec(shop)?.[1].match(/'(\w+)'/g)?.map((k) => k.slice(1, -1));
    assert.deepEqual(kinds, [...core.GIFT_KINDS]);
    const eco = readFileSync(resolve(import.meta.dirname, '../../server/api/economy.mjs'), 'utf8');
    assert.equal(Number(/GIFT_NOTE_MAX = (\d+)/.exec(eco)?.[1]), core.GIFT_NOTE_MAX);
  });
});

describe('Mağaza hediyesi: kime', () => {
  const people: Record<string, string> = { a: 'Ayşe', b: 'Burak', c: 'Ceren', d: 'Deniz' };
  const person = (id: string) => (people[id] ? { id, name: people[id] } : null);
  test('son sohbetler: en yeni sohbet önce; ben, engellenen ve tanınmayan yok', () => {
    const convs = [
      { userId: 'a', messages: [{ at: '2026-12-10T10:00:00Z' }] },
      { userId: 'b', messages: [{ at: '2026-12-14T10:00:00Z' }] },
      { userId: 'c', messages: [] },
      { userId: 'd', messages: [{ at: '2026-12-12T10:00:00Z' }] },
      { userId: 'x', messages: [{ at: '2026-12-15T10:00:00Z' }] },
      { userId: 'me', messages: [{ at: '2026-12-15T11:00:00Z' }] },
    ];
    const r = core.recentPeople(convs, { me: 'me', blocked: new Set(['d']), person });
    assert.deepEqual(r.map((p) => p.id), ['b', 'a', 'c']);
    assert.equal(core.recentPeople(convs, { me: 'me', blocked: new Set(), person, max: 2 }).length, 2);
  });
  test('odadakiler: ben ve engellenen yok, her kişi bir kez', () => {
    assert.deepEqual(core.roomPeople(['me', 'a', 'b', 'a', 'x'], { me: 'me', blocked: new Set(['b']), person }).map((p) => p.id), ['a']);
  });
  test('ID ile: 8 ya da 12 hane, boşluk ve tire olabilir', () => {
    assert.equal(core.giftIdOf('1234 5678'), '12345678');
    assert.equal(core.giftIdOf('1234-5678-9012'), '123456789012');
    assert.equal(core.giftIdOf('1234567'), null);
    assert.equal(core.giftIdOf('1234567890'), null);
    assert.equal(core.giftIdOf('12345678a'), null);
  });
  test('not: tek satır, en çok 60 harf; boşsa yok', () => {
    assert.equal(core.noteOf('  iyi \n günlerde  '), 'iyi günlerde');
    assert.equal(core.noteOf('   '), undefined);
    assert.equal(core.noteOf('x'.repeat(80))?.length, 60);
  });
});

describe('Mağaza hediyesi: sohbet kartı ve Çantam', () => {
  const card = { kind: 'shopGift', sku: 'fr-silver', itemKind: 'frame', name: 'Gümüş Çerçeve', days: 30, note: 'Güle güle kullan' };
  test('kart okunur; bozuk kart metne düşer', () => {
    assert.deepEqual(core.parseShopGiftCard(card), { sku: 'fr-silver', kind: 'frame', name: 'Gümüş Çerçeve', days: 30, note: 'Güle güle kullan' });
    assert.equal(core.parseShopGiftCard({ ...card, days: null })?.days, null);
    assert.equal(core.parseShopGiftCard({ ...card, kind: 'iban' }), null);
    assert.equal(core.parseShopGiftCard({ ...card, days: -3 }), null);
    assert.equal(core.parseShopGiftCard({ ...card, name: '' }), null);
    assert.equal(core.parseShopGiftCard('x'), null);
    assert.equal(core.parseShopGiftCard(null), null);
  });
  test('kartın cümlesi', () => {
    const c = core.parseShopGiftCard(card)!;
    assert.equal(core.giftLine(c, 'Deniz', false), 'Deniz sana 30 günlük Gümüş Çerçeve hediye etti 🎁');
    assert.equal(core.giftLine({ ...c, days: null }, 'Deniz', false), 'Deniz sana kalıcı Gümüş Çerçeve hediye etti 🎁');
    assert.equal(core.giftLine(c, 'Deniz', true), '30 günlük Gümüş Çerçeve hediye ettin 🎁');
  });
  test('sohbette kart olarak gelir; geri alınınca kart kalkar', () => {
    const d: ServerDm = { id: 5, from: 'giver', to: 'me-srv', text: '🎁 Sana 30 günlük Gümüş Çerçeve hediye etti', createdAt: '2026-12-15T10:00:00Z', card };
    const r = mergeThread([], [d], { peer: 'giver', after: 0 });
    assert.equal(r.messages[0].shopGift?.name, 'Gümüş Çerçeve');
    assert.equal(r.messages[0].card, undefined);
    const gone = mergeThread(r.messages, [{ ...d, text: 'Bu mesaj geri alındı', card: undefined, retracted: 'unsent' }], { peer: 'giver', after: 5 });
    assert.equal(gone.messages[0].shopGift, undefined);
  });
  test('Çantam: hediye gelen eşyanın kaynağı "Hediye"', () => {
    const bag = parseBag({ items: [{ sku: 'fr-silver', kind: 'frame', source: 'gift', origin: 'Deniz', until: null }] });
    assert.equal(bag?.items[0].source, 'gift');
    assert.equal(sourceText(bag!.items[0]), 'Hediye · Deniz');
  });
});
