/// <reference types="node" />
// Mağaza › Oda arka planı on the phone (data/room-bgs, lib/room-decor parseRoomDecor): the catalog's backgrounds are
// read defensively (a bad entry is left out, never a crash), their names and pictures win over the app's own, and a
// server's decoration answer is made safe for the screens.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ROOM_BACKGROUNDS, ROOM_BG_PAID } from '@/data/catalog';
import { liveRoomBg, parseRoomBgs, roomBgName, roomBgTerm, roomBgUrl, setLiveRoomBgs } from '@/data/room-bgs';
import { backgroundName, parseRoomDecor } from '@/lib/room-decor';

const ART = 'https://cdn.example.com/roombgart/x/a.jpg';

describe('Oda arka planı kataloğu', () => {
  test('bozuk girdiler atlanır, iyileri kalır; liste yoksa null', () => {
    assert.equal(parseRoomBgs(undefined), null);
    assert.equal(parseRoomBgs({ items: 'yok' }), null);
    const list = parseRoomBgs({
      items: [
        { id: 'bg1', section: 'free', name: 'Gün Batımı', minLevel: 1, onSale: true, builtin: true },
        { id: 'rbg1', section: 'paid', name: ' Mor   Sahne ', price: 500, days: null, onSale: true, url: ART },
        { id: 'rbg2', section: 'paid', name: 'Hediye', price: 0, days: 30, onSale: true, url: 'javascript:alert(1)' },
        { id: 'rbg3', section: 'paid', name: 'Eksik', price: -1, days: 30 },
        { id: 'rbg4', section: 'paid', name: 'Uzun', price: 1, days: 9999 },
        { id: 'RBG5', section: 'free', name: 'Büyük', minLevel: 1 },
        { id: 'rbg6', section: 'vip', name: 'Bölümsüz' },
        { id: 'rbg1', section: 'paid', name: 'Tekrar', price: 1, days: 1 },
        null,
        'rbg7',
      ],
    });
    assert.deepEqual(list, [
      { id: 'bg1', section: 'free', name: 'Gün Batımı', price: 0, days: null, minLevel: 1, onSale: true, builtin: true },
      { id: 'rbg1', section: 'paid', name: 'Mor Sahne', price: 500, days: null, minLevel: 1, onSale: true, url: ART },
      { id: 'rbg2', section: 'paid', name: 'Hediye', price: 0, days: 30, minLevel: 1, onSale: true },
    ]);
    // Kept on the phone as the list itself: read back the same.
    assert.deepEqual(parseRoomBgs(JSON.parse(JSON.stringify(list))), list);
  });

  test('adlar ve görseller katalogdan, yoksa uygulamanın kendisi', () => {
    setLiveRoomBgs(null);
    assert.equal(roomBgName('bg2'), ROOM_BACKGROUNDS[1].name);
    assert.equal(roomBgName('rb-neon'), ROOM_BG_PAID[1].name);
    assert.equal(roomBgName('rbg1'), undefined);
    assert.equal(roomBgUrl('rbg1'), null);
    setLiveRoomBgs(parseRoomBgs({ items: [{ id: 'rb-neon', section: 'paid', name: 'Neon Gece', price: 900, days: 30, onSale: true }, { id: 'rbg1', section: 'paid', name: 'Mor Sahne', price: 500, days: null, onSale: true, url: ART }] }));
    assert.equal(roomBgName('rb-neon'), 'Neon Gece');
    assert.equal(roomBgName('bg2'), ROOM_BACKGROUNDS[1].name, 'listede olmayan uygulamanınki');
    assert.deepEqual([roomBgName('rbg1'), roomBgUrl('rbg1'), liveRoomBg('rbg1')?.days], ['Mor Sahne', ART, null]);
    assert.equal(backgroundName({ kind: 'paid', id: 'rbg1', url: ART }), 'Mor Sahne');
    assert.equal(backgroundName({ kind: 'free', id: null, url: null }), 'Tema görünümü');
    assert.deepEqual([roomBgTerm(30), roomBgTerm(null)], ['30 gün', 'Süresiz']);
    setLiveRoomBgs(null);
  });
});

describe('Süsleme cevabı', () => {
  test('sunucunun cevabı ekran için güvenli hale gelir', () => {
    const d = parseRoomDecor({
      level: 3,
      canEdit: true,
      owner: true,
      bgId: 'bg1',
      pick: 'rbg1',
      showing: { kind: 'paid', id: 'rbg1', url: ART, until: null },
      free: [{ id: 'bg1', minLevel: 1, open: true, name: 'Gün Batımı', url: null }, { id: 'bg2' }, 5],
      paid: {
        on: true,
        items: [
          { sku: 'rbg1', name: 'Mor Sahne', price: 500, days: null, onSale: true, until: null, owned: true, url: ART },
          { sku: 'rb-yildiz', name: 'Yıldızlı Gece', price: 600, days: 30, onSale: false, until: null },
          { sku: 'rb-bozuk', name: 'Bozuk', price: '600', days: 30 },
          { sku: 'rb-gun', name: 'Günsüz', price: 1, days: 0 },
        ],
      },
      custom: { on: true, price: 5000, days: 30, until: null, url: null, changesLeft: 10, removed: false },
      cover: { url: null },
    });
    assert.deepEqual(d.free, [{ id: 'bg1', minLevel: 1, open: true, name: 'Gün Batımı' }]);
    assert.deepEqual(
      d.paid.items.map((x) => [x.sku, x.days, x.owned, x.url]),
      [
        ['rbg1', null, true, ART],
        ['rb-yildiz', 30, undefined, undefined],
      ],
    );
    assert.deepEqual(d.showing, { kind: 'paid', id: 'rbg1', url: ART, until: null });
    // Missing sections are empty or off; a non-object is refused.
    const bare = parseRoomDecor({});
    assert.deepEqual([bare.free, bare.paid, bare.custom.on, bare.showing.kind, bare.cover.url], [[], { on: false, items: [] }, false, 'free', null]);
    assert.throws(() => parseRoomDecor(null));
    assert.throws(() => parseRoomDecor([1]));
  });
});
