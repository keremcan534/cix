# Web mağazası: güvenlik test raporu (8 Aralık 2026)

Web mağazasının ([`WEB_MAGAZA.md`](WEB_MAGAZA.md)) neye karşı korunduğu, bunun hangi testle denendiği ve sonucu. Testler
gerçek bir Postgres'e karşı, API ayrı bir süreç olarak çalışırken yapıldı (`server/api/test/harness.mjs`); her test
dosyasının sonunda para denetimi (bakiye = kayıt defteri = jeton partileri) çalışır.

**Sonuç: web mağazasının 61 testi geçti** (aşağıdaki dosyalar), uçtan uca tarayıcı testi dahil. Bütün sunucu, uygulama
ve panel testlerinin sonucu en altta.

## Para

| Tehdit | Koruma | Test | Sonuç |
| --- | --- | --- | --- |
| Tarayıcıdan düşük fiyat, fazla jeton, başka para birimi, ek jeton gönderilmesi | Fiyat ve jeton sunucunun paket tablosundan; farklıysa 409 `price_changed`, sipariş açılmaz | `web-store.test.mjs` › fiyatı sunucu belirler | ✅ |
| "Başarılı" sayfasına elle gitmek | Yükleme yalnız kuruluşun imzalı bildirimi + kuruluşa sorulan cevapla | › tarayıcının dönüşü tek başına yüklemez | ✅ |
| Aynı bildirimin 100 kez, aynı anda gelmesi; 5 farklı kimlikle aynı ödeme | Sipariş satırı kilidi, bildirim kimliği tekliği, `purchases` ve defter referansı tekliği | › aynı ödeme bildirimi 100 kez | ✅ bir kez yüklendi |
| Sahte, imzasız, yanlış imzalı bildirim | HMAC imzası, sabit zamanlı karşılaştırma; kayda geçer, alarm | › imzasız, yanlış imzalı ve eski bildirim | ✅ reddedildi |
| Eski bildirimin tekrar oynatılması (replay) | Zaman damgası 5 dakikadan eskiyse reddedilir | aynı test | ✅ |
| Farklı tutar ya da para birimiyle ödeme | Jeton yüklenmez, ödeme bekletilir, inceleme açılır | › farklı tutar ödenirse | ✅ |
| Çift dokunma, aynı anda 20 sipariş | İstek kimliği (idempotency) ve hesap başına sipariş kilidi | › aynı istek kimliğiyle 20 eşzamanlı sipariş | ✅ tek sipariş |
| Aynı anda çok sipariş açarak limiti aşmak | Limitler kilit altında sayılır | aynı test (açık sipariş sınırı) | ✅ |
| Yükleme yarıda hata verirse yarım kayıt | Tek veritabanı işlemi; hata olursa hiçbir satır yazılmaz | `web-store-rollback.test.mjs` | ✅ hiçbir şey kalmadı; tekrar deneme bir kez yükledi |
| Kayıtların sonradan bozulması | Saatlik para denetimi `webstore` kuralı | `web-store-rollback.test.mjs` › para denetimi | ✅ üç bozulma türünü de yakaladı |
| İade ve ters ibrazda harcanmış jeton | Harcanmamış jeton ve kilitli elmas geri alınır; kalan incelemeye düşer | › iade iki kişiyle; › harcanmış jetonla iade; › acil durdurma (ters ibraz) | ✅ |
| Rastgele eşzamanlı para işlemleri (hediye, iade, ters ibraz, sipariş, bildirim kopyaları) | Kilit sırası, tek yükleme | `money-fuzz.test.mjs` (700 işlem, 8'er 8'er) | ✅ para yerinde, kilitlenme yok |
| Test parasının gerçek paraya karışması | Test sağlayıcısı yalnız test sunucusunda; jetonu `test` kanalında | `web-store-prod.test.mjs` | ✅ gerçek para sunucusunda test sağlayıcısı yok, mağaza açılamıyor |
| Veritabanında ayar satırı elle açılırsa | Sağlayıcı yoksa yine sipariş yok (503) | `web-store-prod.test.mjs` › ayar satırı elle açılsa bile | ✅ |
| Gerçek sağlayıcının onaysız açılması | Yalnız `.env`'deki `STORE_PROVIDERS_APPROVED`; panel açamaz | `web-store-prod.test.mjs`, `web-store-rules.test.mjs` | ✅ |
| Test sunucusunda gerçek kartla ödeme alınması (jeton orada bedava) | Gerçek para alan sağlayıcı test sunucusunda hiç seçilemez; gelirse yüklenmez, bekletilir | `web-store-rules.test.mjs` › sağlayıcı yalnız doğru sunucuda açılır | ✅ |

## Hesap ve oturum

| Tehdit | Koruma | Test | Sonuç |
| --- | --- | --- | --- |
| Başkasının ID'siyle giriş | Kod yalnız hesabın kendi uygulamasına gelir; 10 dk, 5 deneme, saatte 5 kod | › uygulamaya gelen kodla giriş; › beş yanlış kod | ✅ |
| Kodun tekrar kullanılması | Kod bir kez geçer | aynı test | ✅ |
| Başka bir siteden sipariş ya da giriş isteği (CSRF) | `X-Store-Request` başlığı, `Origin`/`Sec-Fetch-Site` kontrolü, `SameSite` çerez | › başka sitenin isteği | ✅ reddedildi |
| Mağaza oturumuyla uygulamanın uçlarına girmek | Mağaza oturumu yalnız mağaza uçlarını açar | › mağaza oturumu uygulamanın hiçbir ucunda geçmez | ✅ |
| Başkasının siparişini ya da makbuzunu görmek | Sipariş yalnız sahibine | `web-store-pages.test.mjs` › sipariş sayfası yalnız sahibine | ✅ |
| 18 yaş altı, doğum tarihi olmayan | Profildeki doğum tarihi | › yaş ve doğum tarihi | ✅ |
| Büyük tutarlar kimliksiz | 30 günde 10.000 TL üstü onaylı kimlik ister | › kimlik doğrulaması (KYC) | ✅ |
| Yeni hesaplarla aynı yerden toplu alım | Risk puanı: ödeme bekletilir | › risk | ✅ |

## Sayfalar

| Tehdit | Koruma | Test | Sonuç |
| --- | --- | --- | --- |
| Betik enjeksiyonu (XSS): şirket adı, hesap adı, paket başlığı | Her değer kaçışlanır; sıkı CSP: yalnız kendi betik ve stil dosyamız, satır içi betik/stil yok | `web-store-pages.test.mjs` › kaçışlanır; › güvenlik başlıkları | ✅ |
| Sayfanın başka sitede çerçeveye alınması (clickjacking) | `frame-ancestors 'none'`, `X-Frame-Options: DENY` | › güvenlik başlıkları | ✅ |
| Girişten sonra başka siteye yönlendirme (open redirect) | Dönüş adresi yalnız `/store` içi | › giriş gerektiren sayfalar | ✅ |
| Dosya yolundan dışarı çıkma | Yalnız önceden okunan dosya listesi | › dosyalar | ✅ |
| Kart bilgisinin bize gelmesi | Ödeme kuruluşun sayfasında; test ödeme sayfasında da kart alanı yok | › ödeme sayfasında kart alanı yok | ✅ |
| Kişisel sayfaların önbelleğe alınması | `Cache-Control: no-store` | › güvenlik başlıkları | ✅ |

## Yönetim

| Tehdit | Koruma | Test | Sonuç |
| --- | --- | --- | --- |
| Yetkisiz kişinin bakiye değiştirmesi | Bakiye yalnız sipariş üzerinden, `app.store_money` ile; sıradan hesap ve alıcı yönetim uçlarına giremez | › yetkisiz bakiye değişikliği; `web-store-prod.test.mjs` | ✅ |
| Tek kişinin iade/yükleme yapması | İki kişi kuralı; kendi isteğini, kendi hesabının siparişini onaylayamaz | › iade iki kişiyle | ✅ |
| Açık kalmış panel oturumuyla değişiklik | Son 10 dakikada parola + kodla doğrulama; ileri tarihli zaman kabul edilmez | `web-store-prod.test.mjs` › yeniden doğrulama; panel `tests/coins-bank.test.ts` | ✅ |
| Limitleri gevşetmek, mağazayı açmak | Yalnız Süper yönetici ve ikinci onay | › güvenlik sınırını gevşeten değişiklik | ✅ |
| Aynı anda iki kişinin ayarı değiştirmesi | Sürüm kontrolü (409 `stale`) | `web-store-prod.test.mjs` | ✅ |
| Uygulamadan web ödemesine bağlantı açılması | Ayar hiçbir yoldan açılamaz; APK'da bağlantı yok | `web-store-rules.test.mjs`; `app/tests/web-store-link.test.ts` | ✅ |
| İşlemin izinin kalmaması | Her değişiklik gerekçesiyle denetim kaydında (önce/sonra, panel kullanıcısı) | `web-store-prod.test.mjs` | ✅ |

## Telefon ve WhatsApp tarayıcısı

`web-store-e2e.test.mjs`: gerçek Chromium, 375×740 ekran, WhatsApp'ın Android tarayıcısının kimliği, dokunmatik.
Ana sayfa → paket bağlantısı → giriş (uygulamaya gelen kod) → hesap doğrulama → onaylar → test ödemesi → makbuz → geçmiş
→ İngilizce. 375 ve 320 piksel genişlikte yatay kayma yok; konsol hatası ve başarısız istek yok. ✅

## Geri alma

`web-store-rollback.test.mjs`: göç 235'in geri dönüşü gerçek bir web satışı varken reddedilir ve hiçbir şey değişmez;
yalnız test satışları varken tabloları kaldırır ve göç yeniden uygulanabilir. ✅

## Bilinen sınırlar (test edilmeyen ya da edilemeyen)

- **Gerçek ödeme kuruluşu yok:** bütün ödeme testleri test sağlayıcısıyla. Gerçek kuruluşun imza biçimi, 3D Secure ve
  iade API'si bağlanınca kendi testleriyle denenmeli ([`ODEME_SAGLAYICI_REHBERI.md`](ODEME_SAGLAYICI_REHBERI.md)).
- **Yük testi yapılmadı:** mağaza sıcak bir yol değil (satın alma dakikada birkaç tane). Kampanya öncesi
  `server/infra/loadtest/` ile giriş ve sipariş uçları denenmeli.
- **Bağımsız sızma testi (pentest) yapılmadı.** Gerçek para açılmadan önce önerilir.
- **Doğum tarihi beyana dayalı:** kimlik doğrulaması yalnız 10.000 TL üstünde zorunlu. e-Devlet yaş doğrulaması
  ([`DENETIM.md`](DENETIM.md) madde 9) gelince buraya da bağlanmalı.
- **Sunucunun tek makine olması:** sunucu çökerse ödeme kuruluşu bildirimi tekrar gönderir, mutabakat da sorar; para
  kaybolmaz ama yükleme gecikir.

## Bütün testler

| Takım | Sonuç |
| --- | --- |
| Sunucu (`node --test test/*.test.mjs`, gerçek Postgres, Playwright'lı uçtan uca dahil) | ✅ 1795 test geçti, atlanan yok |
| Uygulama (`npx tsc --noEmit`, `npx expo lint`, `npm test`) | ✅ 1898 test geçti, tip ve lint temiz |
| Finans paneli (`npm test`, `tsc --noEmit`, Node 24) | ✅ 259 test geçti (10 tanesi Coins Bank), tip temiz |

Üçü de ana dalların 8 Aralık 2026'daki hâliyle birleştirildikten sonra çalıştırıldı.
