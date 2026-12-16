// Web mağazası's rules that need no database (web-store-rules.mjs) and the payment provider interface
// (payments/provider.mjs): the settings start closed and a stored row can never open them, every change is checked
// whole, the app's card option is the panel's risky switch, packages and money in kuruş, order numbers, the masked name and
// the risk score. Runs without a database or an API.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_SETTINGS, IDEM, OPEN, ORDER_NO, RuleError, STATUSES, applyChange, count, maskName, money, newOrderNo, packageOf, riskOf, riskyChange, settingsOf } from '../web-store-rules.mjs';
import { FUNCTIONS, STATUSES as PAY_STATUSES, WebhookError, assertProvider, blockedReason, normalizeEvent } from '../payments/provider.mjs';

const refused = (fn, re) => assert.throws(fn, (e) => e instanceof RuleError && (!re || re.test(e.message)), String(re ?? ''));

describe('Mağaza ayarları', () => {
  test('her şey kapalı başlar: mağaza, acil durdurma kapalı, WhatsApp, uygulama bağlantısı, avukat onayı', () => {
    const s = settingsOf({});
    assert.equal(s.enabled, false);
    assert.equal(s.emergencyStop, false);
    assert.deepEqual(s.whatsapp, { links: false, catalog: false, number: '' });
    assert.equal(s.appLinks, false);
    assert.equal(s.legal.approved, false);
    assert.equal(s.twoPerson, true);
    assert.equal(s.minAge, 18);
    assert.equal(s.requireBirthDate, true);
    assert.deepEqual(s.countries, ['TR']);
    // 2.000 TL a single order: the 25.000 jeton (5.000 TL) package and up stay out until staff raise it.
    assert.equal(s.limits.orderMaxKurus, 200_000);
    assert.ok(Object.isFrozen(DEFAULT_SETTINGS) && Object.isFrozen(DEFAULT_SETTINGS.limits));
  });

  test('bozuk ya da eski bir kayıt mağazayı açamaz: okunamayan her değer varsayılana döner', () => {
    for (const stored of [null, 'x', [], 42, { enabled: 'true' }, { enabled: 1 }, { appLinks: 'true' }, { appLinks: 1 }, { limits: 'çok' }, { limits: { dailyKurus: -5 } }, { minAge: 12 }, { countries: ['tr', 'XX1'] }, { whatsapp: { links: 'evet' } }]) {
      const s = settingsOf(stored);
      assert.equal(s.enabled, false, JSON.stringify(stored));
      assert.equal(s.appLinks, false, JSON.stringify(stored));
      assert.ok(s.limits.dailyKurus >= 100);
      assert.ok(s.minAge >= 18);
    }
    // Only a real true, saved through the panel, turns the app's card option on.
    assert.equal(settingsOf({ appLinks: true }).appLinks, true);
  });

  test('uygulamadaki kredi kartı seçeneği: panelden açılır, açmak riskli değişikliktir (gerekçe ve onay), kapatmak değil', () => {
    refused(() => applyChange({}, { appLinks: 'true' }), /Uygulamada kredi kartı seçeneği açık ya da kapalı/);
    const on = applyChange({}, { appLinks: true });
    assert.deepEqual(on.changed, ['appLinks']);
    assert.equal(on.stored.appLinks, true);
    assert.equal(on.next.appLinks, true);
    assert.equal(riskyChange(settingsOf({}), on.next), true);
    const off = applyChange(on.stored, { appLinks: false });
    assert.equal(off.next.appLinks, false);
    assert.equal(riskyChange(on.next, off.next), false);
  });

  test('değişiklik bütün olarak denetlenir: sınırlar, türler, bilinmeyen anahtar, kurallar arası tutarlılık', () => {
    refused(() => applyChange({}, {}), /Değişiklik yok/);
    refused(() => applyChange({}, { enabeld: true }), /Bilinmeyen ayar: enabeld/);
    refused(() => applyChange({}, { limits: { daily: 5 } }), /Bilinmeyen ayar: limits.daily/);
    refused(() => applyChange({}, { limits: 5 }), /nesne/);
    refused(() => applyChange({}, { enabled: 'yes' }), /açık ya da kapalı/);
    refused(() => applyChange({}, { minAge: 17 }), /18 ile 99/);
    refused(() => applyChange({}, { limits: { orderMaxKurus: 1.5 } }), /tam sayı/);
    refused(() => applyChange({}, { limits: { ordersPerHour: 0 } }), /1 ile 100/);
    refused(() => applyChange({}, { countries: [] }), /En az bir ülke/);
    refused(() => applyChange({}, { countries: ['tr'] }), /iki büyük harf/);
    refused(() => applyChange({}, { whatsapp: { number: '05xx' } }), /ülke koduyla/);
    refused(() => applyChange({}, { legal: { version: 'yeni' } }), /YYYY-AA-GG/);
    refused(() => applyChange({}, { company: { name: 'x'.repeat(121) } }), /en çok 120/);
    refused(() => applyChange({}, { risk: { holdScore: 90, blockScore: 80 } }), /büyük olamaz/);
    refused(() => applyChange({}, { limits: { orderMaxKurus: 600_000 } }), /Tek işlem limiti/);
    refused(() => applyChange({}, { limits: { dailyKurus: 3_000_000 } }), /aylık limitten/);
    refused(() => applyChange({}, { limits: { newAccountDailyKurus: 600_000 } }), /Yeni hesap/);
    // Control characters are taken out of text, and a phone number keeps only its digits.
    const { next } = applyChange({}, { company: { name: 'Similar\u0000 Club\n' }, whatsapp: { number: '+90 (532) 000-00-00' } });
    assert.equal(next.company.name, 'Similar  Club');
    assert.equal(next.whatsapp.number, '905320000000');
  });

  test('kaydedilen yalnız değişen anahtarlar; önceki kayıt korunur', () => {
    const first = applyChange({}, { limits: { dailyKurus: 400_000 } });
    assert.deepEqual(first.stored, { limits: { dailyKurus: 400_000 } });
    const second = applyChange(first.stored, { enabled: true, limits: { monthlyKurus: 3_000_000 } });
    assert.deepEqual(second.stored, { limits: { dailyKurus: 400_000, monthlyKurus: 3_000_000 }, enabled: true });
    assert.deepEqual(second.changed.sort(), ['enabled', 'limits.monthlyKurus']);
    // The first one's object wasn't changed in place.
    assert.deepEqual(first.stored, { limits: { dailyKurus: 400_000 } });
  });

  test('riskli değişiklik: para girişini artıran ya da bir korumayı kaldıran her şey', () => {
    const base = settingsOf({});
    const after = (changes) => applyChange({}, changes).next;
    for (const c of [
      { enabled: true },
      { twoPerson: false },
      { limits: { ordersPerHour: 6 } },
      { limits: { newAccountDays: 3 } },
      { risk: { holdScore: 60 } },
      { risk: { blockScore: 90 } },
      { countries: ['TR', 'DE'] },
      { minAge: 18, requireBirthDate: false },
    ])
      assert.equal(riskyChange(base, after(c)), true, JSON.stringify(c));
    // Lowering limits, tightening risk, closing: not risky.
    for (const c of [{ enabled: false }, { limits: { dailyKurus: 400_000 } }, { limits: { ordersPerHour: 2 } }, { risk: { holdScore: 30 } }, { minAge: 21 }, { limits: { newAccountDays: 30 } }, { company: { name: 'Şirket' } }])
      assert.equal(riskyChange(base, after(c)), false, JSON.stringify(c));
    // Lifting the emergency stop is risky; pulling it isn't.
    const stopped = after({ emergencyStop: true });
    assert.equal(riskyChange(base, stopped), false);
    assert.equal(riskyChange(stopped, base), true);
    // A global daily cap: removing it (0) or raising it is risky.
    const capped = after({ limits: { globalDailyKurus: 1_000_000 } });
    assert.equal(riskyChange(capped, base), true);
    assert.equal(riskyChange(capped, applyChange({}, { limits: { globalDailyKurus: 2_000_000 } }).next), true);
    assert.equal(riskyChange(capped, applyChange({}, { limits: { globalDailyKurus: 500_000 } }).next), false);
    // The ID check (KYC) threshold: on by default (10.000 TL in 30 days); off (0) or higher is risky, lower isn't.
    assert.equal(base.limits.kycMonthlyKurus, 1_000_000);
    assert.equal(riskyChange(base, after({ limits: { kycMonthlyKurus: 0 } })), true);
    assert.equal(riskyChange(base, after({ limits: { kycMonthlyKurus: 2_000_000 } })), true);
    assert.equal(riskyChange(base, after({ limits: { kycMonthlyKurus: 500_000 } })), false);
    assert.equal(riskyChange(after({ limits: { kycMonthlyKurus: 0 } }), base), false);
  });
});

describe('Paketler', () => {
  test('yeni paket: kod, jeton, fiyat gerekli; sınırlar ve türler', () => {
    assert.deepEqual(packageOf({ code: '750', coins: 750, priceKurus: 15_000 }), { code: '750', coins: 750, priceKurus: 15_000 });
    refused(() => packageOf({ coins: 750, priceKurus: 15_000 }), /Bağlantı kodu gerekli/);
    refused(() => packageOf({ code: '750', priceKurus: 15_000 }), /Jeton gerekli/);
    refused(() => packageOf({ code: '750', coins: 750 }), /Fiyat gerekli/);
    refused(() => packageOf({ code: '../x', coins: 750, priceKurus: 15_000 }), /küçük harf/);
    refused(() => packageOf({ code: 'ABC', coins: 750, priceKurus: 15_000 }), /küçük harf/);
    refused(() => packageOf({ code: '750', coins: 0, priceKurus: 15_000 }), /Jeton/);
    refused(() => packageOf({ code: '750', coins: 750, priceKurus: 99 }), /Fiyat/);
    refused(() => packageOf({ code: '750', coins: 750, priceKurus: '15000' }), /Fiyat/);
    refused(() => packageOf({ code: '750', coins: 750, priceKurus: 15_000, currency: 'USD' }), /TRY/);
    refused(() => packageOf({ code: '750', coins: 750, priceKurus: 15_000, badge: 'en-ucuz' }), /Rozet/);
    refused(() => packageOf({ code: '750', coins: 750, priceKurus: 15_000, active: 'evet' }), /Satış/);
    refused(() => packageOf([]), /Geçersiz paket/);
  });

  test('güncelleme: yalnız verilenler; boş güncelleme reddedilir', () => {
    assert.deepEqual(packageOf({ priceKurus: 12_000 }, { partial: true }), { priceKurus: 12_000 });
    assert.deepEqual(packageOf({ badge: null, active: false }, { partial: true }), { badge: null, active: false });
    refused(() => packageOf({}, { partial: true }), /Değişiklik yok/);
  });
});

describe('Para, sipariş numarası, ad maskesi', () => {
  test('kuruş insanların okuduğu gibi yazılır', () => {
    assert.equal(money(10_000), '100,00 TL');
    assert.equal(money(1_000_000_00), '1.000.000,00 TL');
    assert.equal(money(12_345, 'TRY', 'en'), '₺123.45');
    assert.equal(count(500_000), '500.000');
    assert.equal(count(500_000, 'en'), '500,000');
  });

  test('sipariş numarası tahmin edilemez ve okunaklı: SC- ve 10 karakter, I L O U yok', () => {
    const seen = new Set();
    for (let i = 0; i < 2000; i++) {
      const no = newOrderNo();
      assert.match(no, ORDER_NO);
      assert.doesNotMatch(no.slice(3), /[ILOU]/);
      seen.add(no);
    }
    assert.equal(seen.size, 2000);
    assert.doesNotMatch('SC-12345', ORDER_NO);
    assert.doesNotMatch("SC-12345678'0", ORDER_NO);
    assert.match('abcdEFGH_-12', IDEM);
    assert.doesNotMatch('kısa', IDEM);
    assert.doesNotMatch('x'.repeat(65), IDEM);
    assert.ok(STATUSES.every((s) => typeof s === 'string') && ['created', 'pending', 'held'].every((s) => OPEN.has(s)) && !OPEN.has('credited'));
  });

  test('ad maskesi: sahibi tanır, başkası okuyamaz', () => {
    assert.equal(maskName('Ada Yılmaz'), 'A** Y*****');
    assert.equal(maskName('Şükrü Öztürk Çelik Demir'), 'Ş**** Ö***** Ç****');
    assert.equal(maskName('X'), 'X*');
    assert.equal(maskName('  '), '');
    assert.equal(maskName(null), '');
    assert.equal(maskName('Bartholomew'), 'B*****');
  });
});

describe('Risk puanı', () => {
  test('her işaret kendi puanıyla; eksik girdi 0 sayılır', () => {
    assert.deepEqual(riskOf({}), { score: 0, flags: [] });
    assert.deepEqual(riskOf({ chargebacks: 1 }), { score: 100, flags: ['chargeback_history'] });
    assert.deepEqual(riskOf({ refunds: 5 }), { score: 60, flags: ['refund_history'] });
    assert.deepEqual(riskOf({ accountAgeDays: 0.5 }).flags, ['new_account_1d']);
    assert.deepEqual(riskOf({ accountAgeDays: 3 }), { score: 15, flags: ['new_account_7d'] });
    assert.deepEqual(riskOf({ accountAgeDays: 30 }), { score: 0, flags: [] });
    assert.equal(riskOf({ failed24h: 2 }).score, 15);
    assert.equal(riskOf({ failed24h: 9 }).score, 30);
    assert.equal(riskOf({ ipAccounts24h: 2 }).score, 10);
    assert.equal(riskOf({ ipAccounts24h: 3 }).score, 25);
    assert.equal(riskOf({ firstPurchase: true, priceKurus: 250_000, dailyLimitKurus: 500_000 }).score, 15);
    assert.equal(riskOf({ firstPurchase: true, priceKurus: 10_000, dailyLimitKurus: 500_000 }).score, 0);
    assert.equal(riskOf({ noContact: true, countryMismatch: true }).score, 50);
    // Garbage in counts as nothing, never as a negative score.
    assert.deepEqual(riskOf({ chargebacks: 'çok', refunds: NaN, failed24h: null }), { score: 0, flags: [] });
  });

  test('varsayılan eşiklerle: ters ibraz geçmişi engeller, yeni hesap + paylaşılan adres incelemeye alır', () => {
    const { holdScore, blockScore } = DEFAULT_SETTINGS.risk;
    assert.ok(riskOf({ chargebacks: 1 }).score >= blockScore);
    const shared = riskOf({ accountAgeDays: 0, ipAccounts24h: 3 }).score;
    assert.ok(shared >= holdScore && shared < blockScore);
  });
});

describe('Ödeme sağlayıcısı arayüzü', () => {
  const ok = () => ({
    name: 'ornek',
    label: 'Örnek',
    sandbox: true,
    configured: () => true,
    ...Object.fromEntries(FUNCTIONS.map((f) => [f, async () => null])),
  });

  test('altı işlev ve alanlar olmadan sağlayıcı kaydedilmez', () => {
    assert.deepEqual([...FUNCTIONS], ['createCheckout', 'verifyPayment', 'handleWebhook', 'getPaymentStatus', 'refundPayment', 'reconcilePayment']);
    assert.equal(assertProvider(ok()).name, 'ornek');
    for (const f of FUNCTIONS) {
      const p = ok();
      delete p[f];
      assert.throws(() => assertProvider(p), new RegExp(`no ${f}`));
    }
    assert.throws(() => assertProvider({ ...ok(), name: 'Büyük Harf' }), /bad name/);
    assert.throws(() => assertProvider({ ...ok(), sandbox: 'true' }), /sandbox/);
    assert.throws(() => assertProvider({ ...ok(), label: '' }), /label/);
    assert.throws(() => assertProvider({ ...ok(), configured: true }), /configured/);
    assert.throws(() => assertProvider(null), /not an object/);
  });

  test('sağlayıcının yanıtı süzülür: bilinmeyen durum hiçbir şey yapmaz, bozuk alan atılır', () => {
    assert.equal(normalizeEvent(null), null);
    assert.equal(normalizeEvent({ status: 'success' }), null);
    assert.equal(normalizeEvent({ status: 'PAID' }), null);
    assert.deepEqual(normalizeEvent({ status: 'paid', amountKurus: 10_000, currency: 'TRY', paymentId: 'p1', orderRef: 'SC-0123456789', sandbox: true, eventId: 'e1' }), {
      status: 'paid',
      paymentId: 'p1',
      orderRef: 'SC-0123456789',
      amountKurus: 10_000,
      currency: 'TRY',
      sandbox: true,
      eventId: 'e1',
    });
    // A float, a string or a negative amount is no amount: the order isn't matched, so nothing is credited.
    for (const amountKurus of [100.5, '10000', -1, Number.MAX_SAFE_INTEGER + 2]) assert.equal('amountKurus' in normalizeEvent({ status: 'paid', amountKurus }), false, String(amountKurus));
    assert.equal('currency' in normalizeEvent({ status: 'paid', currency: 'try' }), false);
    assert.equal('sandbox' in normalizeEvent({ status: 'paid', sandbox: 'false' }), false);
    assert.equal('paymentId' in normalizeEvent({ status: 'paid', paymentId: 'x'.repeat(201) }), false);
    assert.equal('cardCountry' in normalizeEvent({ status: 'paid', cardCountry: 'Türkiye' }), false);
    assert.equal(normalizeEvent({ status: 'paid', at: 'dün' }).at, undefined);
    assert.ok(PAY_STATUSES.includes('chargeback') && !PAY_STATUSES.includes('success'));
  });

  test('imza hatası kendi koduyla', () => {
    const e = new WebhookError('eski bildirim', 'replay');
    assert.equal(e.code, 'replay');
    assert.equal(new WebhookError('x').code, 'bad_signature');
  });

  test('sağlayıcı yalnız doğru sunucuda açılır', () => {
    const real = { name: 'iyzico', sandbox: false, configured: () => true };
    const mock = { name: 'mock', sandbox: true, configured: () => true };
    const none = new Set();
    const ok = new Set(['iyzico']);
    // A real-money provider never takes payments on a play-money (test) server, approved or not.
    assert.equal(blockedReason(real, {}, { playMoney: true, approved: ok }), 'real_on_test_server');
    assert.equal(blockedReason(real, {}, { playMoney: false, approved: none }), 'not_approved');
    assert.equal(blockedReason(real, {}, { playMoney: false, approved: ok }), null);
    assert.equal(blockedReason(real, { providersOff: ['iyzico'] }, { playMoney: false, approved: ok }), 'switched_off');
    // The test provider never runs where money is real.
    assert.equal(blockedReason(mock, {}, { playMoney: false, approved: new Set(['mock']) }), 'sandbox_on_real_server');
    assert.equal(blockedReason(mock, {}, { playMoney: true, approved: none }), null);
    assert.equal(blockedReason(mock, { providersOff: ['mock'] }, { playMoney: true, approved: none }), 'switched_off');
    assert.equal(blockedReason({ ...real, configured: () => false }, {}, { playMoney: false, approved: ok }), 'not_configured');
  });
});
