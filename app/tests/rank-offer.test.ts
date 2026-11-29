// What a Rütbe purchase will do, before it (lib/rank-offer; the owners' Rütbe şartnamesi §30): the current Rütbe, the
// target, the cost, the new term and the rights it opens, by the server's policy (same tier extends, higher runs
// alongside, lower isn't sold).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rankOffer, rightsOpened } from '@/lib/rank-offer';

const RIGHTS = [
  { name: 'Rütbe nişanı', level: 1 },
  { name: 'Rütbeliler listesi', level: 1 },
  { name: 'Sohbet balonu', level: 2 },
  { name: 'Odada rütbe koltuğu', level: 2, soon: true },
  { name: 'Oda kilitleme', level: 3 },
  { name: 'Sessiz ziyaret', level: 3 },
  { name: 'Çevrimiçi gizlilik', level: 3 },
  { name: 'Bulunduğum odayı gizle', level: 3 },
  { name: 'Profilimi gizle', level: 3 },
];

describe('Rütbe alım önizlemesi', () => {
  test('ilk rütbe: ücret, süre, açılan haklar', () => {
    const o = rankOffer({ current: { tier: 0, name: null, daysLeft: 0 }, target: { tier: 2, name: 'Vikont' }, plan: { days: 30, price: 60_000 }, opens: rightsOpened(RIGHTS, 0, 2) });
    assert.equal(o.kind, 'buy');
    assert.deepEqual(o.lines, ['Şu an rütben yok', 'Alınacak: Vikont · 30 gün', 'Ücret: 🪙 60.000', 'Bitiş: 30 gün sonra; haklar hemen açılır', 'Açılacak: Rütbe nişanı, Rütbeliler listesi, Sohbet balonu']);
  });

  test('yenileme: süre eklenir, yeni hak yok', () => {
    const o = rankOffer({ current: { tier: 2, name: 'Vikont', daysLeft: 12 }, target: { tier: 2, name: 'Vikont' }, plan: { days: 7, price: 15_200 }, opens: [] });
    assert.equal(o.kind, 'renew');
    assert.deepEqual(o.lines.slice(-1), ['Yeni süre: 19 gün (12 + 7)']);
  });

  test('yükseltme: hemen başlar, alttakinin süresi aynı anda işler, mahsup yok; uzun liste kısalır', () => {
    const o = rankOffer({ current: { tier: 2, name: 'Vikont', daysLeft: 12 }, target: { tier: 3, name: 'Kont' }, plan: { days: 30, price: 150_000 }, opens: rightsOpened(RIGHTS, 2, 3) });
    assert.equal(o.kind, 'upgrade');
    assert.ok(o.lines.includes('Vikont rütbenin kalan 12 günü Kont ile aynı anda işler; kalan süre mahsup edilmez.'));
    assert.equal(o.lines.at(-1), 'Açılacak: Oda kilitleme, Sessiz ziyaret, Çevrimiçi gizlilik, Bulunduğum odayı gizle ve 1 hak daha');
    assert.deepEqual(rightsOpened(RIGHTS, 1, 2), ['Sohbet balonu'], 'yakında olan sayılmaz');
  });

  test('alt kademe satılmaz', () => {
    const o = rankOffer({ current: { tier: 3, name: 'Kont', daysLeft: 5 }, target: { tier: 1, name: 'Şövalye' }, plan: { days: 30, price: 15_000 }, opens: [] });
    assert.deepEqual(o, { kind: 'lower', lines: ['Şu an: Kont · 5 gün kaldı', 'Şövalye, Kont rütben bitince alınabilir.'] });
  });
});
