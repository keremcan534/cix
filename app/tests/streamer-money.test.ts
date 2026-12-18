/// <reference types="node" />
// Yayıncı ekranlarındaki para rakamları sunucudan gelir: ajans komisyonu (GET /api/agency/me membership.commission,
// ajansın haftalık seviyesi), elmasın USD karşılığı (GET /api/catalog exchange.diamondsPerUsd), çekim formunun dolu
// gelen tutarı (GET /api/withdrawals rules: tek talep sınırı ve haftadan kalan) ve çekim satırlarının kendi USD'si.
// Eski bir sunucu alanı göndermezse yanlış bir sabit (%40) gösterilmez; bozuk cevap çökertmez.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DEFAULT_RULES, RULES, usd, usdText } from '@/data/rules';
import { agencyCommissionOf, commissionLine } from '@/lib/host-center';
import { liveRules, liveSellMin, liveUsd, parseLiveCatalog, parseSavedLiveCatalog } from '@/lib/live/catalog-live';
import { diamondSaleError, saleMinShort, saleMinText } from '@/lib/coins-bank';
import { rowsUsd, suggestedSell, suggestedWithdraw, withdrawLimits } from '@/lib/withdraw-form';

describe('Ajans komisyonu: sunucunun oranı', () => {
  test('sunucunun oranı ve gösterilen seviye adı okunur', () => {
    assert.deepEqual(agencyCommissionOf({ commission: { rate: 0.6, name: 'Bronz' } }), { rate: 0.6, name: 'Bronz' });
    assert.deepEqual(agencyCommissionOf({ commission: { rate: 0.35, name: null } }), { rate: 0.35, name: null }, 'gizli seviyenin adı yok');
    assert.deepEqual(agencyCommissionOf({ commission: { rate: 1 } }), { rate: 1, name: null });
  });

  test('eski sunucu, üyelik yok ya da bozuk cevap: oran yok', () => {
    for (const m of [null, undefined, 'x', {}, { commission: null }, { commission: { rate: '0.4' } }, { commission: { rate: 1.5 } }, { commission: { rate: -0.1 } }, { commission: { rate: Number.NaN } }])
      assert.equal(agencyCommissionOf(m), null, JSON.stringify(m));
  });

  test('canlıda sunucunun oranı; yoksa satır hiç yok (yanlış %40 gösterilmez); demoda uygulamanınki', () => {
    assert.deepEqual(commissionLine(true, { rate: 0.7, name: 'Gümüş' }, 0.4, 10_000), { rate: 0.7, name: 'Gümüş', amount: 7_000 });
    assert.equal(commissionLine(true, null, 0.4, 10_000), null);
    assert.equal(commissionLine(true, undefined, 0.4, 10_000), null);
    assert.deepEqual(commissionLine(false, null, RULES.agencyCommission, 1_000), { rate: RULES.agencyCommission, name: null, amount: Math.round(1_000 * RULES.agencyCommission) });
    assert.equal(commissionLine(true, { rate: 0.5, name: null }, 0.4, -5)?.amount, 0);
  });
});

describe('Elmasın USD karşılığı: sunucunun değeri', () => {
  test('usd() verilen değerle hesaplar; geçersiz değer uygulamanınkine düşer', () => {
    assert.equal(usd(1_000), '$1.00');
    assert.equal(usd(1_000, 2_000), '$0.50');
    assert.equal(usd(1_000, 0), usd(1_000));
    assert.equal(usdText(10.005), '$10.01');
  });

  test('canlı katalog 1 USD = 2.000 elmas derse ekranlar onu kullanır; demo ve eski sunucu 1.000', () => {
    const c = parseLiveCatalog({ gifts: [], exchange: { diamondsPerUsd: 2_000 } });
    assert.equal(liveRules(c).diamondsPerUsd, 2_000);
    assert.equal(liveUsd(5_000, c), '$2.50');
    assert.equal(liveUsd(5_000, null), '$5.00', 'demo');
    assert.equal(liveUsd(5_000, parseLiveCatalog({ gifts: [] })), '$5.00', 'eski sunucu');
    assert.equal(liveUsd(5_000, parseLiveCatalog({ gifts: [], exchange: { diamondsPerUsd: 'x' } })), '$5.00', 'bozuk değer');
  });

  test('çekim satırları kendi USD tutarıyla toplanır; tutarı olmayan satır varsa null (elmasın değerine düşülür)', () => {
    assert.equal(rowsUsd([{ usd: 10.01 }, { usd: 0.02 }]), 10.03);
    assert.equal(rowsUsd([]), 0);
    assert.equal(rowsUsd([{ usd: 5 }, {}]), null);
    assert.equal(rowsUsd([{ usd: Number.NaN }]), null);
  });
});

describe('Para çek: dolu gelen tutar sunucunun sınırlarını aşmaz', () => {
  const r = DEFAULT_RULES;
  test('sunucunun sınırları okunur; eksik ya da bozuksa uygulamanınki', () => {
    assert.deepEqual(withdrawLimits({ minDiamonds: 50_000, maxDiamonds: 200_000, weeklyDiamonds: 500_000, weekUsed: 420_000 }, r), {
      minDiamonds: 50_000,
      maxDiamonds: 200_000,
      weeklyDiamonds: 500_000,
      weekLeft: 80_000,
    });
    assert.deepEqual(withdrawLimits(null, r), { minDiamonds: r.minWithdrawDiamonds, maxDiamonds: r.maxWithdrawDiamonds, weeklyDiamonds: r.weeklyWithdrawLimitDiamonds, weekLeft: Infinity });
    assert.equal(withdrawLimits({ maxDiamonds: 'çok' }, r).maxDiamonds, r.maxWithdrawDiamonds);
    assert.equal(withdrawLimits({ weeklyDiamonds: 100, weekUsed: 500 }, r).weekLeft, 0, 'aşılmış hafta: kalan 0');
  });

  test('tek talep sınırı ve haftadan kalan, bakiyeden önce gelir', () => {
    const rules = { ...r, minWithdrawDiamonds: 50_000, maxWithdrawDiamonds: 200_000 };
    assert.equal(suggestedWithdraw(900_000, rules), 200_000, 'sunucunun tek talep sınırı');
    assert.equal(suggestedWithdraw(900_000, rules, 80_500), 80_000, 'haftadan kalan');
    assert.equal(suggestedWithdraw(900_000, rules, 30_000), 0, 'haftadan kalan en azın altında: boş');
    assert.equal(suggestedWithdraw(73_456, rules, Infinity), 73_000);
  });

  test('Coins Bank yolu: haftalık ödeme sınırı yok, bakiye ve aktarma en azı', () => {
    assert.equal(suggestedSell(900_000, 100), 900_000, 'ödeme sınırları uygulanmaz');
    assert.equal(suggestedSell(12_345, 100), 12_000);
    assert.equal(suggestedSell(750, 100), 750, 'binin altında: hepsi');
    assert.equal(suggestedSell(99, 100), 0, 'en azın altında: boş');
    assert.equal(suggestedSell(Number.NaN, 100), 0);
    const cek = readFileSync(resolve(import.meta.dirname, '../src/app/yayinci/cek.tsx'), 'utf8');
    assert.match(cek, /jeton \? suggestedSell\(diamonds, jetonMin\) : suggestedWithdraw\(diamonds, formRules, weekLeft\)/, 'haftadan kalan yalnız ödeme yollarında');
  });
});

describe('Kaynak: komisyon yalnız Yayıncı Merkezi ister, en az sunucunun', () => {
  const src = (f: string) => readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8');
  test('Ben sekmesinin okuması oranı istemez; Yayıncı Merkezi her açılışta ister', () => {
    const me = src('lib/live/me-stats.ts');
    assert.match(me, /api\.userProfile\(id\), agencyNet\.me\(\)\]/, 'Ben sekmesi bayraksız okur');
    assert.match(me, /agencyNet\.me\(\{ commission: true \}\)/);
    assert.match(src('lib/agency-net.ts'), /'\/api\/agency\/me\?commission=1'/);
    assert.match(src('app/yayinci/index.tsx'), /useMyAgencyCommission\(live\)/);
  });

  test('Gelir bilgi kutusu sunucunun en az çekim tutarını yazar', () => {
    const gelir = src('app/gelir/index.tsx');
    assert.doesNotMatch(gelir, /en az \$\{fmt\(RULES\.minWithdrawDiamonds\)\}/);
    assert.match(gelir, /withdrawLimits\(withdrawState\.rules\)\.minDiamonds/);
  });
});

describe('elmas bozdurma alt sınırı (Canlı ayarlar › sell_min_usd; sahipler, 18 Ara 2026: 10 USD)', () => {
  test('sunucunun en azı okunur; vermeyen eski sunucuda eski 100 elmas', () => {
    const c = parseLiveCatalog({ gifts: [], exchange: { diamondsPerUsd: 1_000, minDiamonds: 100, sellMinDiamonds: 10_000, sellMinUsd: 10 } });
    assert.deepEqual(liveSellMin(c), { diamonds: 10_000, usd: 10 });
    assert.deepEqual(liveSellMin(parseLiveCatalog({ gifts: [], exchange: { minDiamonds: 100 } })), { diamonds: RULES.exchangeMinDiamonds, usd: 0 }, 'eski sunucu');
    assert.deepEqual(liveSellMin(parseLiveCatalog({ gifts: [], exchange: { sellMinDiamonds: -5, sellMinUsd: 10 } })), { diamonds: RULES.exchangeMinDiamonds, usd: 0 }, 'bozuk değer');
    assert.deepEqual(liveSellMin(null), { diamonds: RULES.exchangeMinDiamonds, usd: 0 }, 'demo');
    // Kept on the phone and read back the same.
    const saved = parseSavedLiveCatalog(JSON.stringify({ ...c, fetchedAt: 1 }));
    assert.deepEqual(liveSellMin(saved?.catalog), { diamonds: 10_000, usd: 10 });
  });

  test('altında: hata ve düğme yazısı "En az 10 USD"; tam sınırda geçer', () => {
    const min = { diamonds: 10_000, usd: 10 };
    assert.equal(diamondSaleError(9_999, 50_000, DEFAULT_RULES, min), 'En az 10 USD (10.000 elmas) bozdurabilirsin.');
    assert.equal(diamondSaleError(10_000, 50_000, DEFAULT_RULES, min), null);
    assert.equal(saleMinShort(min), 'En az 10 USD');
    assert.equal(saleMinText({ diamonds: 100, usd: 0 }), 'En az 100 elmas');
    assert.equal(suggestedSell(9_000, min.diamonds), 0, 'en azın altında: boş');
  });
});
