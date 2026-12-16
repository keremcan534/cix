# Web mağazası: canlıya alma rehberi ve onay bekleyenler

Web mağazası ([`WEB_MAGAZA.md`](WEB_MAGAZA.md)) kodda hazır ve test edildi, ama **gerçek para kapalı**. Bu belge iki
şeyi anlatır: (1) mağaza hangi sırayla açılır, (2) açılmadan önce kimden ne bekleniyor.

Kısa özet: **bugün yalnız test sunucusunda, test parasıyla denenebilir.** Gerçek satış için bir ödeme kuruluşunun
onayı, bir avukatın onayı ve test modundan çıkmış bir sunucu gerekir. Bunlar gelmeden gerçek para alan bir akış açılmaz;
kod da buna izin vermez (aşağıda "Neden kendiliğinden açılamaz").

---

## 1. Onay bekleyenler (sizden)

| # | Ne | Neden | Durum |
| --- | --- | --- | --- |
| 1 | **Ödeme kuruluşu** (iyzico, PayTR, Param, Stripe…): başvuru, şirket adına hesap, sözleşme | Kart bilgisi bizim sunucumuza hiç gelmez; ödeme kuruluşun kendi sayfasında alınır. Kuruluş "dijital ürün / oyun içi para" satışını ve ürün tanımını yazılı onaylamalı. | ⛔ |
| 2 | **Kuruluşun tutar limitleri** (tek işlem, günlük, aylık) | 3.000 TL ve üstü paketler bu onaydan sonra açılır; mağazanın limitleri kuruluşunkinden yüksek olamaz. | ⛔ |
| 3 | **`STORE_PROVIDERS_APPROVED`**: hangi kuruluş gerçek para alabilir | Sizin yazılı kararınız; sunucunun ayarına Claude yazar. Panel bunu açamaz. | ⛔ |
| 4 | **Avukat onayı:** koşullar, ön bilgilendirme, mesafeli satış sözleşmesi, iade/cayma, gizlilik/KVKK | Metinler yazıldı ve yayında (`server/api/web-store-legal.mjs`); sahiplerin kararıyla sayfalarda "taslak" uyarısı yok (9 Aralık 2026), avukat onayı hâlâ gerekli. Dijital içerikte cayma hakkının istisnası ve onay kutusunun metni avukatın işi. | ⛔ |
| 5 | **Şirket bilgileri:** unvan, adres, vergi dairesi ve no, MERSİS, KEP, e-posta, telefon | Mesafeli satışta zorunlu; panelden girilir (Ayarlar › Şirket). Boşken sayfada "—" görünür. | ⛔ |
| 6 | **ETBİS kaydı** (Ticaret Bakanlığı e-ticaret bilgi sistemi) | Web'den satış yapan işletme için zorunlu; kayıt no sayfaya yazılır. | ⛔ |
| 7 | **e-Arşiv fatura** (ya da kuruluşun fatura hizmeti) | Her satışa fatura. Mağaza bugün fatura kesmez; kuruluş ya da muhasebe yazılımıyla bağlanmalı. | ⛔ |
| 8 | **KDV:** fiyatlar KDV dahil mi, oran ne | Mali müşaviriniz söylemeli. Şu an sayfada KDV sözü yok; karar gelince sayfaya ve faturaya yazılır. | ⛔ |
| 9 | **Fiyat kararı:** web'de 1.000 jeton = 200 TL; Jeton Noktası toptanı 1.000 jeton = 220 TL | Web, bayilerden ucuz satarsa bayiler zarar eder. Panelden değişir; kararı siz verin. | ⛔ |
| 10 | **Alan adı ve mağaza adresi** (`STORE_PUBLIC_URL=https://similarclub.online/magaza`) | WhatsApp önizlemesi, paket bağlantıları ve ödemeden dönüş bu adresi kullanır; `sslip.io` adresi güven vermez. GoDaddy'de `public_html/magaza/` (PHP vekili) + Caddy + `.env`: [`WEB_MAGAZA.md`](WEB_MAGAZA.md) › Adres. | ⛔ |
| 11 | **Sunucunun test modundan çıkması** (`TEST_MODE = 0`) | Test sunucusunda jeton bedava olduğu için gerçek para alan sağlayıcı orada **hiç** çalışmaz. Gerçek satış, test modundan çıkmış sunucuda başlar. | ⛔ |
| 12 | **Kimlik doğrulaması (Didit)** | 30 günde 10.000 TL üstü alım kimlik ister; Didit bağlanmadan bu tutarın üstü alınamaz. [`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md) madde 18. | ⛔ |
| 13 | **Panelde ikinci yetkili** (`app.store_money`) | İade, elle yükleme, bekletilen ödemeyi serbest bırakma iki kişi ister. Tek kişiyle bu işler yapılamaz (Süper yönetici kapatabilir, önermiyoruz). | ⛔ |
| 14 | **WhatsApp kataloğu** | Meta'nın Ticaret Politikası dijital ürün satışına izin vermeyebilir. Paket bağlantıları WhatsApp'ta paylaşılabilir; katalog, Meta onayından sonra. | ⛔ |
| 15 | **Kayıtların saklama süresi** (sipariş, fatura, IP) | Vergi ve tüketici mevzuatı en az bir süre ister, KVKK fazlasını istemez; süreyi avukat söylemeli. Hesap silinince siparişler kalır. | ⛔ |
| 16 | **Bağımsız güvenlik testi (pentest)** | Gerçek para açılmadan önce önerilir ([`WEB_MAGAZA_GUVENLIK.md`](WEB_MAGAZA_GUVENLIK.md) › Bilinen sınırlar). | ⏳ |
| 17 | **Web elmas kilidi** (`LOCK_DAYS_WEB`) | Web jetonuyla gelen elmasın kaç gün çekilemeyeceği; kart ters ibrazı (chargeback) aylar sonra gelebilir. Önerimiz: kuruluşun ters ibraz süresi kadar. | ⛔ |
| 18 | **e-Devlet yaş doğrulaması** | Bugün doğum tarihi beyana dayalı; yasa kapsamı avukatla ([`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md) madde 17). | ⛔ |

**Google Play ve App Store:** uygulamadan web mağazasına bağlantı yoktur ve olmayacak (iki mağaza da yasaklıyor).
Web mağazası yalnız uygulamanın dışından (WhatsApp, site, sosyal medya) duyurulur. Bunun için onay gerekmez, ama
uygulama içinde "web'de daha ucuz" gibi bir söz de geçmemeli.

---

## 2. Neden kendiliğinden açılamaz

Kodda üç kilit var, üçü de sunucuda:

1. **Mağaza kapalı başlar.** Açmak ("Mağazayı aç") yalnız Süper yöneticinin, kimliğini yeniden doğruladıktan sonra
   yapabileceği bir iştir.
2. **Gerçek para alan sağlayıcı** yalnız `STORE_PROVIDERS_APPROVED`'da adı yazılıysa ve sunucu test modunda
   **değilse** ödeme alır. Test sağlayıcısı (mock) yalnız test sunucusunda vardır; gerçek sunucuda yüklenmez bile.
3. **Para birbirine karışmaz:** test sağlayıcısının jetonu `test` jetonudur, para çekmeye dönemez; gerçek sunucuda test
   ödemesi bekletilir, yüklenmez.

Panelde Ayarlar › Ödeme sağlayıcısı, her sağlayıcının neden kullanılamadığını yazar ("anahtarları girilmemiş", "sahiplerin
onayı yok", "gerçek ödeme sağlayıcısı, test sunucusunda çalışmaz"…).

---

## 3. Bugün: test sunucusunda deneme

Bu dal ana dala girince sunucu kendiliğinden kurulur (`server.yml`): göç 235 çalışır, test sağlayıcısının imza
anahtarı (`STORE_MOCK_SECRET`) bir kez üretilir, Caddy `/store` adresini API'ye yönlendirir.

1. Panel: **Para › Jeton satışı › Coins Bank (web mağaza) › Özet** › "Mağazayı aç" (Süper yönetici, kimliğini
   doğrular).
2. Telefondan `https://130-61-230-94.sslip.io/store` açılır; SimilarClub hesabının 8 haneli ID'si (ya da özel ID'si)
   girilir; kod uygulamaya **Mesajlar › Similar Ekibi**'nden gelir.
3. Paket seçilir, özet onaylanır, test ödeme sayfasında **Başarılı / Başarısız / Bekliyor** seçilir. Başarılıda jeton
   hesaba yüklenir (test jetonu), makbuz ve geçmiş görünür.
4. Panelde sipariş, bildirimler, iade ve ters ibraz (iki kişiyle) denenir. Test sağlayıcısı aynı bildirimi tekrar
   ve gecikmeli de gönderebilir.

---

## 4. Gerçek satışa geçiş (onaylar geldikten sonra)

Sıra önemli; her adım bir öncekine dayanır.

1. **Sağlayıcıyı bağlamak (Claude):** [`ODEME_SAGLAYICI_REHBERI.md`](ODEME_SAGLAYICI_REHBERI.md). Kuruluşun modülü,
   kendi testleri ve kuruluşun test ortamında (test sunucusunda, `sandbox: true` kaydıyla) baştan sona deneme.
2. **Anahtarlar:** kuruluşun gerçek anahtarları GitHub › Settings › Secrets'a (ör. `IYZICO_API_KEY`,
   `IYZICO_SECRET_KEY`); yayın betiği onları sunucunun `.env`'ine yazar (sağlayıcıyla aynı PR'da eklenir). Anahtar
   sohbete ya da koda yazılmaz.
3. **Sunucu:** test modundan çıkar (`TEST_MODE = 0`, [`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md) › Açılış).
   `.env`'e `STORE_PUBLIC_URL` (alan adı) ve `STORE_PROVIDERS_APPROVED=<kuruluş>` yazılır.
4. **Panel, açmadan önce (Ayarlar):** şirket bilgileri, "Avukat onayladı", sağlayıcı seçimi, limitler kuruluşun limitlerinin
   altında, ikinci yetkili hesabı.
5. **Düşük başlangıç:** ilk hafta tek sipariş üst sınırı 1.000 TL, günlük 2.000 TL, genel günlük sınır (ör. 20.000
   TL) açık; yalnız 500–5.000 jetonluk paketler satışta.
6. **İlk satış:** sahiplerden biri kendi kartıyla küçük bir paket alır; jeton, makbuz, panel kaydı ve kuruluşun
   panelindeki işlem eşleşmeli. Sonra aynı siparişin iadesi denenir.
7. **İzleme:** ilk günler `/api/health` alarmları (`store_mismatch`, `store_held`, `store_chargeback`,
   `store_webhook_failing`, `store_stuck`) ve paneldeki Özet. Bir şey ters giderse **Acil durdurma**: yeni sipariş
   açılmaz, gelen ödemeler yüklenmeden bekletilir.
8. **Büyütme:** ters ibraz ve iade oranı düşükse limitler ve büyük paketler kuruluşun onayladığı sınıra kadar açılır.

### Geri alma

- Mağazayı kapatmak: panelde "Mağazayı kapat" ya da Acil durdurma; sunucuda `STORE_DISABLED=1`.
- Kod geri alınabilir; **göçün geri dönüşü** (`migrations/down/235_web_store.down.sql`) gerçek bir satış olduktan
  sonra çalışmayı reddeder, çünkü kayıtları silmek demektir. Gerçek satıştan sonra mağaza kapatılır, silinmez.
