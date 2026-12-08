/// <reference types="node" />
// Bond prices from the panel (Yönetim › Hediyeler, server/api/bonds.mjs bondGift): in a live build the Bağlar screen
// shows the bond gift's name and price as the server's catalog says (bag-<kind>), and sends that price with the
// request (lib/live/bonds bondKindNow); without the catalog, or with a malformed price, it keeps the app's own
// (data/bonds).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { BOND_KINDS } from '@/data/bonds';
import { GIFTS } from '@/data/mock';
import { bondKindOf, parseLiveCatalog } from '@/lib/live/catalog-live';

const base = (id: string) => {
  const g = GIFTS.find((x) => x.id === id)!;
  return { id, name: g.name, emoji: g.emoji, price: g.price, cat: g.cat ?? 'hot', minSvip: 0 };
};
const catalog = (gifts: unknown[]) => parseLiveCatalog({ gifts, giftsFormat: 2, packs: [], fx: [], v: 3 });

describe('Bağ fiyatı panelden', () => {
  test('katalogdaki bağ hediyesinin adı ve fiyatı; sınır ve etiket uygulamanın', () => {
    const c = catalog([{ ...base('bag-kanka'), name: 'Kanka Madalyası', price: 750 }, base('bag-kardes')]);
    assert.deepEqual(bondKindOf('kanka', c), { ...BOND_KINDS.kanka, gift: 'Kanka Madalyası', price: 750 });
    assert.equal(bondKindOf('kardes', c).price, 1000);
  });

  test('katalog yoksa ya da fiyat bozuksa uygulamanın fiyatı', () => {
    assert.deepEqual(bondKindOf('kanka', null), BOND_KINDS.kanka);
    const bad = catalog([{ ...base('bag-kanka'), price: -5 }]);
    assert.equal(bondKindOf('kanka', bad).price, 500);
  });
});

describe('Bağlar ve Koruma sayıları panelden (Canlı ayarlar)', () => {
  test('bağ sınırı, cevap süresi ve kurallar yazısı katalogdan; bozuk değer uygulamanın', async () => {
    const { bondRulesText } = await import('@/data/bonds');
    const c = parseLiveCatalog({ gifts: [], bonds: { answerDays: 5, cooldownDays: 0, talkDaily: 0, max: { kanka: 2, kardes: 'çok', xyz: 4 } } });
    assert.deepEqual(c.bonds, { answerDays: 5, cooldownDays: 0, talkDaily: 0, max: { kanka: 2 } });
    assert.equal(bondKindOf('kanka', c).max, 2);
    assert.equal(bondKindOf('kardes', c).max, 1000, 'uygulamanın kendi sınırı: pratikte sınırsız');
    const text = bondRulesText(c.bonds!).join(' ');
    assert.match(text, /5 gün içinde/);
    assert.match(text, /hemen yeniden/);
    assert.doesNotMatch(text, /mesajlaşma/);
    assert.equal(parseLiveCatalog({ gifts: [], bonds: { answerDays: 0, cooldownDays: 1, talkDaily: 1 } }).bonds, null);
  });

  test('Koruma kuralları sayfası sunucunun sayılarını söyler', async () => {
    const { guardRulesText } = await import('@/lib/guard-core');
    const c = parseLiveCatalog({ gifts: [], guard: { coinsPerPoint: 100, dayMinPoints: 3, dropPoints: 5, listMax: 50, thresholdMax: 1000, thresholdEveryDays: 2 } });
    const text = guardRulesText(c.guard!).flatMap((s) => s.lines).join(' ');
    assert.match(text, /her 100 jeton 1 koruma puanı \(yuvarlanır; ör\. 2\.999 jeton 30 puan\)/);
    assert.match(text, /en az 3 puanlık \(300 jeton\) hediye göndermediysen 5 puan düşer/);
    assert.match(text, /Eşik 2 günde bir değişir/);
    // An older server's numbers (the drop of before): the app's own rules.
    assert.equal(parseLiveCatalog({ gifts: [], guard: { dropFrom: 1, dropShare: 0.1, dropFlat: 1, thresholdEveryDays: 7 } }).guard, null);
  });
});

describe('Aile temaları panelden', () => {
  test('tema seviyeleri katalogdan; bozuk olan atlanır', async () => {
    const { parseFamilyThemes } = await import('@/lib/live/catalog-live');
    assert.deepEqual(parseLiveCatalog({ gifts: [], family: { themes: { gece: 5, ates: 0, 'x y': 3 } } }).familyThemes, { gece: 5 });
    assert.equal(parseLiveCatalog({ gifts: [] }).familyThemes, null);
    assert.equal(parseFamilyThemes(null), null);
  });
});

describe('Oda seviyeleri panelden', () => {
  test('mikrofon ve patron seviyesi, kişi sınırı katalogdan; yoksa uygulamanın', async () => {
    const { liveBossMinLevel, liveMemberLimit, liveMicMinLevel } = await import('@/lib/live/catalog-live');
    const { memberLimit, MIC_PERMISSION_MIN_LEVEL } = await import('@/data/catalog');
    const caps = Array.from({ length: 15 }, (_, i) => (i + 1) * 100);
    const c = parseLiveCatalog({ gifts: [], rooms: { micMinLevel: 2, bossMinLevel: 5, caps } });
    assert.deepEqual([liveMicMinLevel(c), liveBossMinLevel(c), liveMemberLimit(2, c), liveMemberLimit(99, c)], [2, 5, 200, 1500]);
    assert.equal(parseLiveCatalog({ gifts: [], rooms: { micMinLevel: 2, bossMinLevel: 5, caps: caps.slice(1) } }).rooms, null);
    assert.deepEqual([liveMicMinLevel(null), liveMemberLimit(3, null)], [MIC_PERMISSION_MIN_LEVEL, memberLimit(3)]);
  });
});

describe('Ajans statüsü', () => {
  test('sunucunun cevabı okunur; bozuk olan gösterilmez; yazı kurala göre', async () => {
    const { activityText, parseAgencyActivity } = await import('@/lib/agency-activity');
    const need = { hosts: 20, earners: 10, earnUsd: 10, demoteBelow: 20, monthlyNew: 5, penaltyPct: 5 };
    const a = parseAgencyActivity({ status: 'candidate', off: false, hosts: 12, earners: 3, newThisMonth: 2, penalty: 0, need });
    assert.deepEqual(a, { status: 'candidate', off: false, hosts: 12, earners: 3, newThisMonth: 2, penalty: 0, need });
    assert.match(activityText(a!), /Aday ajanssın\. Aktif olmak için 20 yayıncı ve bunlardan 10 tanesinin bu ajansta en az 10 USD kazanması gerekir/);
    const b = parseAgencyActivity({ status: 'active', hosts: 25, earners: 12, newThisMonth: 1, penalty: 0.05, need });
    assert.match(activityText(b!), /20'nin altına inerse yeniden aday.*5 yeni yayıncı.*5 puan/);
    assert.equal(b!.penalty, 0.05);
    for (const bad of [null, 'x', {}, { status: 'aday', hosts: 1, earners: 1, newThisMonth: 1, need }, { status: 'active', hosts: -1, earners: 1, newThisMonth: 1, need }, { status: 'active', hosts: 1, earners: 1, newThisMonth: 1 }]) assert.equal(parseAgencyActivity(bad), null, JSON.stringify(bad));
  });
});
