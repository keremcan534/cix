# Gerçek ödeme kuruluşunu bağlama rehberi (web mağazası)

Web mağazası ([`WEB_MAGAZA.md`](WEB_MAGAZA.md)) bugün yalnız test sağlayıcısıyla çalışır. Bu rehber gerçek bir ödeme
kuruluşunu (Türkiye için iyzico, PayTR, Param, Sipay, Papara gibi BDDK lisanslı bir ödeme ya da elektronik para
kuruluşu; yurt dışı için Stripe gibi) bağlamanın adımlarıdır. İki bölüm: **sizin yapacaklarınız** (sözleşme, onay) ve
**mühendislik** (bir dosya ve testleri).

## 1. Sizin yapacaklarınız (kod yazılmadan önce)

1. **Kuruluşu seçin ve başvurun** (şirket adına). Başvuruda açıkça yazın: "18+ sosyal sesli sohbet uygulamasında
   kullanılan dijital jeton (sanal ürün) satışı; jetonlar paraya çevrilmez." Bazı kuruluşlar dijital ürün, oyun içi para
   ya da "sosyal ödül" içeren işleri ek incelemeye alır ya da kabul etmez; bunu baştan sorun.
2. **Kuruluştan yazılı alın:**
   - Bu iş modelinin (jeton satışı, yayıncılara hediye, yayıncıların elmas kazancı ve ödemesi) sözleşmeye uygun olduğu.
   - İşlem başına ve günlük/aylık **limitler**: yüksek paketler (15.000 jeton ve üstü, 3.000 TL ve üstü) ancak bu
     limitler onaylanınca açılır.
   - **3D Secure** zorunlu mu (önerimiz: her işlemde 3D Secure).
   - Ters ibraz (chargeback) süreci, iade süresi, komisyon, ödeme (hesaba geçiş) günü.
   - Sayfada kuruluşun adını, logosunu, "3D Secure", "BDDK lisanslı" gibi sözleri kullanma izni ve tam metni.
3. **Ödeme sayfası:** kuruluşun **kendi barındırdığı ödeme sayfası** (yönlendirme) seçilmeli. Kart bilgisi bizim
   sunucumuza ya da sayfamıza hiç gelmemeli (PCI DSS yükü kuruluşta kalır). Sayfaya gömülen kart formu ya da iframe
   kullanılmaz.
4. **Test hesabı:** kuruluşun sandbox/test anahtarları; önce test sunucusunda denenir.
5. **Muhasebe:** e-Arşiv fatura (her satışa fatura; kuruluşun ya da bir e-fatura entegratörünün otomatik kesmesi),
   KDV oranı ve sayfada "KDV dahil" yazımı: mali müşavir.
6. **Yasal metinler:** mesafeli satış sözleşmesi, ön bilgilendirme formu, iade politikası, gizlilik: avukat onayı
   (panelde Ayarlar › "Avukat onayladı"), şirket bilgileri ve ETBİS kaydı panelde dolu.
7. **Onay:** hepsi tamamlanınca sunucunun `.env` dosyasına `STORE_PROVIDERS_APPROVED=<sağlayıcı adı>` eklenir.
   **Bu satır sahiplerin kararıdır**; panelden açılamaz. Satır yokken gerçek sağlayıcı hiçbir şekilde ödeme alamaz.

## 2. Mühendislik

### Arayüz

Her sağlayıcı `server/api/payments/<ad>.mjs` dosyasında tek bir nesnedir ve `server/api/payments/index.mjs`'teki
`PROVIDERS` listesine eklenir. Arayüz `server/api/payments/provider.mjs`'te; test sağlayıcısı
(`server/api/payments/mock.mjs`) örnek olarak okunabilir.

| Alan / işlev | Ne yapmalı |
| --- | --- |
| `name` | Küçük harf ad (`iyzico`). Bildirim adresi `https://<alan>/api/store/webhook/<name>` olur. |
| `label` | Panelde ve makbuzda görünen ad. |
| `sandbox` | Kuruluşun test modu için `true`. **Test modu yalnız test sunucusunda çalışır**; gerçek sunucuda tek test jetonu bile para çekmeyi kilitler. Gerçek ve test için iki ayrı kayıt önerilir: `iyzico` (`false`) ve `iyzico-test` (`true`). |
| `verifyOnWebhook` | `true` bırakın: "ödendi" bildirimi geldiğinde mağaza `verifyPayment` ile kuruluşa bir kez daha sorar. |
| `configured()` | Anahtarlar `.env`'de varsa `true`. |
| `hosts` | Kuruluşun ödeme sayfasının adresleri (bilgi için; yönlendirme için sayfanın güvenlik politikası değişmez). |
| `createCheckout(order, ctx)` | Kuruluşta ödeme oturumu açar. `ctx`: `{ base, returnUrl, webhookUrl, lang, customer }`. Tutar **`order.price_kurus`** ve `order.currency`'den alınır (sunucunun fiyatı), sipariş numarası `order.order_no` kuruluşa referans olarak verilir. Döner: `{ providerRef, redirectUrl, expiresAt? }`. Kart bilgisi istenmez. |
| `handleWebhook(rawBody, headers)` | **Önce imzayı doğrular** (kuruluşun HMAC'i ya da imza başlığı, sabit zamanlı karşılaştırma), **zaman damgası 5 dakikadan eskiyse reddeder** (`WebhookError`, kod `stale`). Sonra olay(lar)ı `PaymentEvent` listesi olarak döner; her biri kuruluşun olay kimliğiyle (`eventId`). |
| `verifyPayment(order)` | Kuruluşun API'sine ödemeyi sorar, `PaymentEvent` döner (`paid` ise tutar, para birimi, ödeme no ile). |
| `getPaymentStatus(order)` | Aynı soru; dönüş sayfası ve mutabakat kullanır. |
| `refundPayment(order, { amountKurus, reason, idempotencyKey })` | Kuruluşta iade başlatır; `idempotencyKey`'i kuruluşa iletir (aynı iade iki kez yapılmaz). Döner: `{ status: 'succeeded' \| 'pending' \| 'failed', refundId, amountKurus }`. |
| `reconcilePayment(order)` | Kuruluşun bu ödemeye dair bütün kaydı (`PaymentEvent`). |

`PaymentEvent`: `{ status, paymentId?, orderRef?, amountKurus?, currency?, cardCountry?, sandbox?, refundKurus?, eventId?, at? }`;
`status` şunlardan biri: `pending`, `paid`, `failed`, `expired`, `refunded`, `chargeback`. Tutarlar **kuruş** (100 = 1 TL).
Mağaza her olayı `normalizeEvent` ile okur: bilinmeyen durum ya da bozuk alan hiçbir şey yüklemez.

Sağlayıcı modülü yalnız kuruluşla konuşur; **jeton yüklemez, bakiyeye dokunmaz**. Yükleme, iade, ters ibraz, tutar
kontrolü, tekrar koruması, limitler ve risk `web-store.mjs`'tedir ve her sağlayıcı için aynıdır.

### Kuruluşa göre notlar

- **iyzico:** Checkout Form'un barındırılan ödeme sayfası (`paymentPageUrl`) kullanılır; sonuç `callbackUrl`'a token
  ile döner, ödeme durumu `retrieve` ile sorulur. Bildirim (webhook) için iyzico panelinde adres tanımlanır; imza
  başlığı `X-IYZ-SIGNATURE-V3` (HMAC-SHA256). Tutar ondalıklı TL ister: kuruştan çevirirken yuvarlama hatası olmamalı.
- **PayTR:** iFrame API ödeme formunu bir iframe içinde gösterir; mağaza sayfalarının güvenlik politikası çerçeveye izin
  vermez. Ya PayTR'nin ödeme bağlantısı (yönlendirme) yöntemi seçilir ya da yalnız ödeme için, çerçeveye izin veren ayrı
  bir sayfa yazılır (`web-store-pages.mjs`, güvenlik testleriyle). Bildirim (`merchant_oid`, `status`, `total_amount`,
  `hash`) HMAC-SHA256 ile doğrulanır ve cevabı düz `OK` olmalıdır: bildirim ucu bugün JSON döner, bu sağlayıcı için
  küçük bir uyarlama gerekir.
- **Stripe:** Checkout Session (barındırılan sayfa), bildirim `Stripe-Signature` (`t=…,v1=…`) ve 5 dakikalık tolerans;
  `payment_intent` ödeme no olarak.

Bunlar başlangıç notlarıdır; her kuruluşun güncel belgesine göre yazılır ve kuruluşun test ortamında denenir.

### Testler (her yeni sağlayıcı için zorunlu)

1. `server/api/test/` altında sağlayıcının kendi test dosyası: kuruluşun API'sini taklit eden küçük bir HTTP sunucusu
   (dosya kendi sunucusunu açıyorsa `after()`'da kapatmalı), imzalı ve imzasız bildirimler.
2. Denenmesi gerekenler: başarılı ödeme bir kez yüklenir; aynı bildirim 100 kez → bir kez; imzasız, yanlış imzalı, eski
   bildirim reddedilir ve kaydedilir; farklı tutar → bekletme; test modunun bildirimi gerçek siparişte (ya da tersi)
   → bekletme; iade, kısmi iade, ters ibraz; bildirim hiç gelmezse mutabakat bulur; kuruluş API'si hata verirse hiçbir
   şey yüklenmez.
3. `server/api/test/money-fuzz.test.mjs` ve bütün sunucu testleri yeşil.
4. Kuruluşun **test ortamında** (test sunucusu, `iyzico-test` gibi `sandbox: true` kaydıyla) baştan sona birkaç gerçek
   deneme: başarılı, başarısız, 3D Secure iptal, iade.

### Canlıya alma

[`WEB_MAGAZA_YAYIN.md`](WEB_MAGAZA_YAYIN.md) adımları: anahtarlar GitHub sırlarına, `STORE_PROVIDERS_APPROVED`,
panelde sağlayıcı seçimi, önce düşük limitlerle ve yalnız küçük paketlerle açılış, ilk günler alarmların izlenmesi.
