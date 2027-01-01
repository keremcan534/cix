# Destek'te yapay zekâ (2 Aralık 2026)

Sahiplerin isteği: destek taleplerini Claude Haiku yanıtlasın, harcama 190 doları geçmesin. **Kapalı gelir.**

## Ne yapar

- Genel soruları yanıtlar ("jeton nasıl yüklenir", "odaya şifre nasıl konur").
- Para, iade, ceza, şikâyet, güvenlik, yaş ve hesap sorunlarını yanıtlamaz; bunlar personelde kalır. Çoğu Claude'a hiç
  gönderilmez.
- Yanıtı bilmiyorsa ya da söz veriyor, uydurma sayı ya da bağlantı yazıyorsa yanıt gösterilmez, talep personelde kalır.
  Genel bir soruda kişi sessiz kalmaz (16 Aralık 2026, TK-10003 ve TK-10004 hiç yanıt almamıştı): sabit bir bekleme
  yanıtı yazılır ("Talebini aldık; ekibimiz en kısa sürede sana dönecek…" ve Yönetim odası yönlendirmesi), talep açık
  kalır ve yetkili kuyruğunda bekler. Para, ceza, güvenlik ve hesaba özel sorunlarda bu yanıt da yazılmaz.
- Kişinin kendi 8 haneli kullanıcı ID'si Claude'a "[ID]" olarak gider; ID'li genel bir soru yine yanıtlanır.
- Hesaba bakamaz, jeton veremez, hiçbir işlem yapamaz. Yalnız yazı yazar; yanıtın altına en çok bir uygulama içi düğme
  ekleyebilir (aşağıda).
- Kişi önceden uyarılır, yanıt "Yapay zekâ" etiketiyle görünür, "Yetkiliye aktar" düğmesi vardır.
- Bir talepte en çok 3, bir kişiye günde en çok 10 kez çalışır.
- Eski uygulamalardan açılan talepler gönderilmez.

## Para

| Sınır | Nerede | Ne olur |
| --- | --- | --- |
| Toplam 190 dolar | Sunucu kodu (Canlı ayarlar'dan yalnız düşürülür) | Dolunca durur. **Kendiliğinden sıfırlanmaz.** |
| Günde 5 dolar | Canlı ayarlar › Destek (1–20) | Dolunca ertesi güne kadar durur. |
| Kart | Anthropic hesabı (aşağıda) | Sunucu karta ulaşamaz; kartı bu iki ayar korur. |

Her çağrıdan önce en pahalı hali bütçeden düşülür, sonra gerçek fiyatla düzeltilir. Yanıtı gelmeyen çağrı en pahalı
haliyle harcanmış sayılır. Başarısız çağrı tekrar denenmez. Tahmin (ölçülmedi): 1.000 yanıt yaklaşık 1,5 dolar.

Para bir aylık kredi olarak veriliyorsa ve her ay yenileniyorsa sınır yine toplamda 190 dolardır.

## Açmak için (yalnız sahipler yapabilir)

1. **Anthropic hesabında** (Console › Billing): otomatik yüklemeyi (auto-reload) **kapat**.
2. Aynı yerde bu iş için ayrı bir çalışma alanı (workspace) aç, harcama sınırını 190 dolar yap, anahtarı orada üret.
   Anahtarı başka yerde kullanma: sunucu yalnız kendi harcamasını sayar.
3. GitHub › Settings › Secrets › Actions: `ANTHROPIC_API_KEY` adıyla anahtarı ekle. **Anahtarı sohbete yazma.**
4. Avukata sor: talep metni yurt dışına (Anthropic, ABD) gider; KVKK m.9 ve gizlilik metni.
5. Sunucu yeniden yayınlanınca panel › Canlı ayarlar › Destek › "Destek: yapay zekâ yanıtı" = 1.

Kapatmak: aynı ayarı 0 yap. Hemen durur, talepler personelde kalır.

## Ne gönderilir

Talebin kategorisi ve yazışması. E-posta, telefon, IBAN, kullanıcı adı, bağlantı ve uzun numaralar önce silinir. Ad, ID
ve fotoğraf gitmez; fotoğraflı talep hiç gönderilmez. Anthropic'e göre giriş ve çıkışlar 30 gün içinde silinir
(istisnaları vardır).

## İzlemek

Panel › Destek: çalışıp çalışmadığı, bugünkü ve toplam harcama, son 7 günün sayıları; "Yapay zekâ yanıtladı" sekmesi.
Alarmlar: `support_ai_limit` (sınır doldu), `support_ai_failing` (anahtar, kredi ya da sağlayıcı sorunu).

## Bilgi metnini güncellemek

Claude yalnız `server/api/support-ai-knowledge.mjs` içindeki sorulardan yanıt verir. Bir ekranın adı ya da kural değişince
orası da değişmeli. `support-ai-rules.test.mjs` sayıları sunucunun kurallarıyla karşılaştırır.

1 Ocak 2027'de sonradan gelen bölümler eklendi: otomatik mesajlar, mesaj kazancı, Kazanç Detayları, ajanstan ayrılma,
masa oyunları, Hemen Tanış, arama ayarları, Yakındakiler, Anlar, sohbette fotoğraf, sahne düzeni, kamera, oda
seviyesi, müzik, bağlar, dil ve abonelik iptali. Panelden değişebilen sayı (hak, süre, ücret, seviye) yazılmaz; yanıt
hangi ekranda göründüğünü söyler. Oyunlardan yalnız ücretsiz masa oyunları anlatılır
(sahipler); öbür oyunları soran yetkiliye kalır.

## Yanıttaki düğme (16 Aralık 2026)

Bir yanıtın altında uygulamanın bir ekranını açan tek bir düğme olabilir: "Ajans başvurusu yap" ajans başvuru ekranını
açar. Dış bağlantı değildir; sunucudaki sabit listeden (`server/api/support-actions.mjs`) bir anahtardır, uygulama o
anahtarı kendi ekranına çevirir. Yapay zekâ yalnız bu listeden seçebilir; listede olmayan bir şey gelirse düğme atılır,
yanıt düğmesiz gider. Yetkili de panelde yanıt yazarken aynı listeden düğme ekleyebilir; panel, bir yanıtın hangi düğmeyi
taşıdığını "Bağlantı: …" diye gösterir.

Liste: Ajans başvurusu yap, Yayıncı ol, Ailem, Oda oluştur, Jeton yükle, Gelir, VIP, Kimlik Doğrulamam, Çarşı, Çantam,
Jeton Kazan, Arkadaşını Getir, Ayarlar. Yeni bir düğme için anahtar hem `support-actions.mjs`'ye hem uygulamanın
`app/src/lib/support-actions.ts`'sine eklenir (test ikisini karşılaştırır); eski uygulamalar bilmedikleri düğmeyi
göstermez. Eski uygulamalar hiç düğme görmez, metin yolu yine tarif eder.

Açmak ile katılmak ayrı sorulardır: ajans açmak (ajans başvurusu) ile ajansa katılmak (Ben > Yayıncı ol), aile kurmak
ile aileye katılmak, oda açmak ile bir odaya girmek. Yapay zekâya hangisi sorulduysa onu anlatması söylenir.
