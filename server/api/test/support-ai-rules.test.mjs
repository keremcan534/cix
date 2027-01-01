// The pure half of Destek's AI (support-ai-rules.mjs, support-ai-knowledge.mjs): what is never sent, what is blanked out,
// what a call costs, which replies are thrown away, and that every answer it may give passes its own rules.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { EXCHANGE, WITHDRAW } from '../catalog.mjs';
import { LOCK_HOURS } from '../wallet.mjs';
import { CATEGORIES, MAX_OPEN, MAX_PER_DAY, MAX_PHOTOS } from '../support.mjs';
import { AI_CATEGORIES, HARD_TOTAL_USD, MAX_PROMPT_BYTES, MAX_REPLY_CHARS, MAX_THREAD_CHARS, NANO, SUPPORT_AI_AMOUNTS, costNano, redact, replyProblem, staffReason, worstNano } from '../support-ai-rules.mjs';
import { knowledge, qa } from '../support-ai-knowledge.mjs';

const reason = (text, t = {}) => staffReason({ category: 'Teknik', photos: [], feedback: false, ...t }, [text]);

describe('personele kalan talepler', () => {
  test('para sorunu, ceza, şikâyet, güvenlik, yaş, hukuk ve yetkili isteği hiç gönderilmez', () => {
    for (const s of [
      'Ödemem bakiyeme yansımadı', 'ÖDEMEM BAKİYEME YANSIMADI', 'Jetonum gelmedi', 'param hâlâ gelmedi', 'Jetonlarım gelmiyor', 'Elmasım kayboldu', 'Para iadesi istiyorum', 'iki kez çekildi',
      'Neden banlandım', 'BANIM ne zaman kalkar', 'Hesabım kapatıldı', 'ceza aldım', 'itiraz ediyorum', 'ŞİKAYET EDECEĞİM', 'şikâyetçiyim',
      'Hesabım çalındı', 'hacklendim', 'şifremi unuttum', 'beni tehdit ediyor', 'taciz ediliyorum', '16 yaşındayım', 'çocuğum jeton yüklemiş',
      'avukatıma gideceğim', 'savcılık', 'KVKK başvurusu', 'Bana bir yetkili baksın', 'gerçek insanla görüşmek istiyorum', 'canlı destek var mı',
    ])
      assert.equal(reason(s), 'words', s);
  });
  test('genel sorular geçer', () => {
    for (const s of ['Jeton nasıl yüklenir?', 'Hesabımı nasıl silerim', 'Sesim çıkmıyor odada', 'Odamı nasıl kapatırım', 'Para çekme kaç gün sürer', 'IBAN nereye yazılır', 'Birini nasıl engellerim', 'Bana bakar mısınız', 'Bankamatik'])
      assert.equal(reason(s), null, s);
  });
  test('kategori, fotoğraf, öneri ve uzun yazışma', () => {
    assert.ok(AI_CATEGORIES.every((c) => CATEGORIES.includes(c)));
    for (const c of CATEGORIES) assert.equal(reason('Jeton nasıl yüklenir?', { category: c }), AI_CATEGORIES.includes(c) ? null : 'category', c);
    for (const c of ['Güvenlik', 'Şikâyet', 'İtiraz', 'Moderasyon kararı', 'Hesap kısıtlaması', 'Oyun sonucu', 'Ajans transferi']) assert.ok(!AI_CATEGORIES.includes(c), c);
    assert.equal(reason('Jeton nasıl yüklenir?', { photos: ['https://x/y.jpg'] }), 'photos');
    assert.equal(reason('Jeton nasıl yüklenir?', { feedback: true }), 'feedback');
    assert.equal(reason('a '.repeat(MAX_THREAD_CHARS / 2 + 1)), 'long');
  });
});

describe('gönderilmeden silinenler', () => {
  test('telefon, e-posta, IBAN, kullanıcı adı, bağlantı ve uzun numara', () => {
    const s = redact('bana 0532 123 45 67 den ulaş, ali@x.com TR33 0006 1005 1978 6457 8413 26 @ali_05 https://a.b/c www.x.com ID 1234567, 10.000 elmas');
    for (const left of ['0532', 'ali@', 'TR33', '@ali', 'https', 'www.', '1234567']) assert.ok(!s.includes(left), `${left}: ${s}`);
    assert.ok(s.includes('10.000 elmas'));
    assert.equal(redact('+90 (532) 123-45-67'), '[numara]');
    assert.equal(redact(null), '');
  });
});

describe('harcama', () => {
  test('bir çağrının gerçek ve en kötü fiyatı', () => {
    assert.equal(costNano({ input_tokens: 1_000_000, output_tokens: 0 }), 0.1 * NANO);
    assert.equal(costNano({ input_tokens: 0, output_tokens: 1_000_000 }), 0.5 * NANO);
    assert.equal(costNano({ input_tokens: 10, output_tokens: 10, cache_creation_input_tokens: 10, cache_read_input_tokens: 10 }), 1_000 + 2_000 + 100 + 5_000);
    for (const bad of [null, undefined, {}, { input_tokens: -1, output_tokens: 1 }, { input_tokens: 1.5, output_tokens: 1 }, { input_tokens: '1', output_tokens: 1 }]) assert.equal(costNano(bad), null);
    // Never more than 0.01 dollars, whatever is asked.
    assert.ok(worstNano(MAX_PROMPT_BYTES) < NANO / 100);
    assert.ok(worstNano(20_000) >= costNano({ input_tokens: 20_000, output_tokens: 2_000 }));
  });
  test('ayarlar kapalı gelir ve toplam 190 doları aşamaz', () => {
    assert.equal(HARD_TOTAL_USD, 190);
    assert.equal(SUPPORT_AI_AMOUNTS.support_ai_on.default, 0);
    assert.equal(SUPPORT_AI_AMOUNTS.support_ai_total_usd.bounds.max, 190);
    assert.ok(SUPPORT_AI_AMOUNTS.support_ai_total_usd.default <= 190);
  });
});

describe('gösterilmeyen yanıtlar', () => {
  const bad = (s, asked) => replyProblem(s, knowledge(), asked);
  test('söz veren, hesaba baktığını söyleyen, iletişim bilgisi ya da uydurma sayı yazan yanıt', () => {
    for (const s of ['İaden yapıldı', 'Jetonunu yükledik', 'Banın kaldırılacak.', 'Hesabını kontrol ettik', 'Hesabını inceledik', 'İşlemin onaylandı', 'Garanti veriyoruz', 'Hediye edilecek']) assert.equal(bad(s), 'promise', s);
    for (const s of ['Instagram: ali', 'www.ornek.com', 'https://ornek.com', '0532 123 45 67 numarasını ara']) assert.equal(bad(s), 'contact', s);
    assert.equal(bad('En az 50.000 elmas gerekir.'), 'number');
    assert.equal(bad('En az 50.000 elmas gerekir.', 'Benim 50.000 elmasım var'), null);
    // "gönderdikçe" (the more you send) is no promise; "gönderdik" (we sent) is.
    for (const s of ['Seviyen hediye gönderdikçe yükselir.', 'Jeton yükledikçe VIP puanın artar.']) assert.equal(bad(s), null, s);
    assert.equal(bad('Jetonunu gönderdik'), 'promise');
    assert.equal(bad(''), 'empty');
    assert.equal(bad(undefined), 'empty');
    assert.equal(bad('a'.repeat(MAX_REPLY_CHARS + 1)), 'long');
  });
  test('bilgi metnindeki her yanıt bu kurallardan geçer, soruları da', () => {
    for (const [q, a] of qa()) {
      assert.equal(bad(a), null, a);
      assert.equal(staffReason({ category: 'Teknik', photos: [] }, [q]), q === 'Biri nasıl şikâyet edilir?' ? 'words' : null, q);
    }
    assert.ok(Buffer.byteLength(knowledge()) < 30_000);
  });
  // 1 Oca 2027, sahipler: a streamer asked how to change her automatic messages and the AI didn't know the screen.
  test('1 Ocak 2027 konuları bilgi metninde', () => {
    const k = knowledge();
    for (const s of [
      'Yayıncı Merkezi', 'Otomatik mesajlarım gönderilsin', 'Otomatik mesaj al', 'Performans', 'Oyun masası', 'Hemen Tanış',
      'Sesli arama kabul et', 'Sahne Düzeni', 'Güzellik ve filtre', 'Telefondan ekle', 'Yakındakileri göster', 'Kazanç Detayları', 'Ayarlar > Dil', 'Aile ve Dost',
    ])
      assert.ok(k.includes(s), s);
    // Read as text: one-on-one.mjs itself starts only with the live server's keys.
    const heart = /PHOTO_HEART_LEVEL = (\d+)/.exec(readFileSync(new URL('../one-on-one.mjs', import.meta.url), 'utf8'))?.[1];
    assert.ok(heart && k.includes(`sıcaklık Lv.${heart}`));
  });
  // A woman who streams for an agency can't open the agency screens (app lib/me-view agencyScreensHidden), so the way
  // this text gave for leaving one led nowhere: the question is staff's until she has a button.
  test('ajanstan ayrılmanın yolu anlatılmaz', () => {
    assert.doesNotMatch(knowledge(), /Ajanstan ayrıl|Üyeliğim/);
  });
  // Owners, 1 Jan 2027: "sadece masa oyunları, diğerleri hakkında bilgi yok".
  test('oyunlardan yalnız masa oyunları anlatılır', () => {
    assert.doesNotMatch(knowledge(), /Oyun merkezi|Menü > Oyunlar|Rüzgâr|Yörünge|Jumanji/i);
  });
  test('sayılar sunucunun kurallarıyla aynı', () => {
    const k = knowledge();
    assert.ok(k.includes(`En az ${WITHDRAW.minDiamonds.toLocaleString('tr-TR')} elmas`));
    assert.ok(k.includes(`en az ${EXCHANGE.minDiamonds.toLocaleString('tr-TR')} elmas`));
    assert.ok(k.includes(`${LOCK_HOURS.store / 24} gün`) && k.includes(`${LOCK_HOURS.jeton / 24} gün`));
    assert.ok(k.includes(`en çok ${MAX_OPEN} açık talebin`) && k.includes(`24 saatte en çok ${MAX_PER_DAY} talep`) && k.includes(`en çok ${MAX_PHOTOS} fotoğraf`));
  });
});
