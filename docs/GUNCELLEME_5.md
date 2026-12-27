# Güncelleme 5

Sahibin gönderdiği "güncelleme 5" belgesinin 19 maddesi, "hediyeler standart 1. parti" listesi ve durumları.

**Durum:** 19 maddenin hepsi yapıldı. Sunucu değişiklikleri ana dala birleşince kendiliğinden kurulur. Uygulama değişiklikleri yeni APK ile gelir; 15. madde ve ham mikrofon yerel kod değiştirdiği için yeni APK şart.

**Sahibin kararları (bu güncellemede):**
- Mikrofonu tamamen ham bırakan seçenek olsun: Efektler ve ses › "Ham mikrofon (şarkı modu)".
- Oda sahibi ve yöneticiler üye kontenjanından yer tutmasın.
- Abonelik sunucuya bağlansın; ziyaretçileri yalnız aboneler görsün. Yapıldı: satın alma, yenileme ve iade sunucuda (`server/api/vip.mjs`, `POST /api/vip/subscribe`, `GET /api/vip`); test APK'larında test aboneliği alınır. Ziyaretçiler ve ziyaret bildirimi yalnız aktif abonelikle açılır; "Seviyeleri gizle" abonelikle de açılır.
  - **Sahibin yapacağı:** Google Play Console › Gelir elde etme › Abonelikler'de `vip_7d` (haftalık, 145 TL), `vip_30d` (aylık, 285 TL), `vip_90d` (3 aylık, 599 TL) ürünleri; her birinde tek, kendiliğinden yenilenen temel plan. Ayrıntı: `docs/SUNUCU.md` › Abonelik.
  - **Henüz yalnız telefonda olan abonelik ayrıcalıkları:** arama indirimi, günlük ücretsiz eşleşme, altın renkli isim, VIP madalyası, ek giriş ödülü, Hoş Geldin Kutusu.

## Maddeler

| # | Madde | Ne yapıldı |
|---|---|---|
| 1 | PK için odada birden fazla kişi isteniyor; PK başladıktan sonra girenler dahil olmuyor | Kişi sayısı önemsiz, tek kişiyle de açılır. PK sürerken mikrofona çıkan herkes kendiliğinden katılır (Takım PK'de az kişili takıma). Patron koltuğundaki kişi de PK'ye girer. `POST /api/rooms/pk/join` |
| 2 | Oda sesini kapatıp çıkan, dönünce sesi hâlâ kapalı buluyor | Oda sesi açık/kapalı artık o ziyarete ait: odaya yeniden girince, oda değiştirince ya da uygulama yeniden açılınca açık gelir. Küçültülen oda aynı ziyarettir; mini kartta "Oda sesi kapalı" yazar |
| 3 | Oda sesini kapatırken ekranda bir satır kaybolup geliyor | Mikrofonları aşağı iten "Oda sesi senin için kapalı" satırı kaldırıldı; kapalı olduğu hoparlör düğmesinden ve menüden görülür. Ekranda hiçbir şey kaymaz |
| 4 | Profil fotoğrafı ve çerçeve değişince mikrofonda ve balkonda değişmiyor | Sunucu, kişinin bulunduğu odalara yeni görünümünü hemen duyurur (çerçeve, ürün, fotoğraf, ad, cinsiyet görünürlüğü); mikrofon ve balkon odadan çıkıp girmeden yenilenir |
| 5 | Ses dalgaları kişiden kişiye farklı, bazıları çerçeveyi kesiyor | Her dalga stili aynı ölçüyle çizilir: fotoğrafın dışında, çerçevenin arkasında, koltuğun alanını aşmadan. Konuşan herkeste ve her telefonda aynı |
| 6 | Bazı geniş çerçeveler ismi ve yanındakileri kapatıyor | Her çerçevenin taşma payı ölçüldü; koltukta çerçeve kendi hücresinde kalır, isim her zaman okunur. 13 mağaza çerçevesi denendi |
| 7 | Giriş efekti: yöneticinin efekti herkese yansıyor, girene içeridekiler tekrar gösteriliyor, çift bildirim | Yalnız sen odadayken girenler "giriş" sayılır (ses sunucusunun giriş saatleri); içeride olanlar tekrar gösterilmez. Efekt girenin kendi görünüşüdür, oda yetkisi değiştirmez. Çift bildirimi yalnız ikisi aynı anda (20 sn içinde) girince, kendi girişlerinden sonra bir kez çıkar |
| 8 | Katkı sıralamasında kürsü ekrana oturmuyor, kişiler yanlış yerde | Kürsü resmi ekrandan ~3 kat genişti. Artık telefona ve tablete sığar: 2. solda, 1. ortada ve yüksekte, 3. sağda, her kişi kendi basamağında |
| 9 | Şans hediyesi kazançları yalnız kazananda görünüyor | Yapılmıştı; şans hediyesi ve kazanç duyurusu 30 Kasım 2026'da kaldırıldı |
| 10 | Yeni hesaplarda katkı sıralaması görünmüyor, avatarları başkalarına görünmüyor | Kupanın yanındaki ilk üç sunucudan (bugünün Cömertlik listesi) gelir. Yeni hesabın adı ve fotoğrafı görünüm yanıtıyla gelir; mikrofonda, balkonda ve giriş efektinde görünür |
| 11 | Mikrofon sayısı artınca PK hediye toplamı görünmüyor | Puan rozeti koltuğun genişliğine göre boyutlanır; sığmazsa kısa yazılır (16,4B, 1,2Mn). 30 mikrofonda da okunur |
| 12 | PK bildirimi ana ekranda sabit, büyük duruyor | Büyük çubuk yerine üst bilgi satırında küçük "PK 47:16" rozeti; dokununca sıralama açılır. Koltuklar çubuğun yerini geri alır |
| 13 | Oda sesini kapatanlar müziği duymaya devam ediyor | Oda sesi kapalıyken müzik de durur; açılınca odanın o anki yerinden devam eder. Ortak YouTube ekranı da susar |
| 14 | Oda üyeleri "0 / 5.000" görünüyor | Sayı listedeki herkesi sayar (sahip ve yöneticiler dahil). Kontenjan yalnız üyeleri sayar; listede "Üye kontenjanı n / sınır" satırı. Takipçiler ayrı sayılır |
| 15 | Mikrofon denoise çalışmıyor | Sebep: eski bir ayar telefonun kendi gürültü engelleyicisini kapatıp yerine daha zayıfını koyuyordu; kaldırıldı. Temel gürültü engelleme, yankı giderme ve ses ayarı hep açık; "Mikrofon denoise" yapay zekâ temizliğini açar ve altında gerçekten çalışıp çalışmadığını yazar. **Yeni APK gerekir** |
| 16 | Animasyonlu hediyeler birbirini kesiyor | Büyük hediyeler sıraya girer, her biri sonuna kadar oynar. Aynı kişinin aynı hediyesi ×N olarak birleşir; birkaç kişiye atılan tek gösterim olur; sıra en çok 6 hediye / 24 sn |
| 17 | Her hediyede tekrar çarkı | Her hediyeden sonra çark çıkar; dokundukça aynı hediye aynı kişilere tekrar gider. Fiyatı her seferinde sunucu belirler; jeton bitince çark kapanır |
| 18 | Emoji paneli açılınca mikrofonlar küçülüp kayıyor | Panel sohbet alanının üstünde açılır; koltuklar ve oda düzeni hiç değişmez. Panel ile klavye aynı anda açık kalmaz |
| 19 | Ziyaretçiler herkese açılsın, abone olmayana bulanık, bildirim gitsin | Liste herkese açık. Abone olmayan bakanın yüzünü ve adını bulanık görür, sunucu kimliği hiç göndermez. Profile bakılınca sahibine bildirim gider (aynı ziyaretçi için günde en çok bir kez; abone olmayana kimlik vermeden) |

## Hediye videoları sunucudan iner

Sahibin sorusu: "Hediyeleri uygulamaya mı gömüyorsun, sunucudan mı çekiyorsun? Gömersen uygulama şişer."

Videolar artık uygulamaya gömülmez. `server/api/fx/` içinden verilir; telefon her videoyu bir kez indirir, saklar, sürümü değişince yenisini alır (`docs/SUNUCU.md` › `GET /api/fx/<ad>.mp4`). Düşük veri modunda yalnız ilk gerektiğinde iner; inmemiş videonun yerine çizimli efekt oynar. Yeni video eklemek için uygulama güncellemesi gerekmez: dosya klasöre konur, `server/api/fx.mjs` `FX_VIDEOS` satırı eklenir.

### "Hediyeler standart 1. parti" listesi

| No | Hediye | Belgedeki elmas | Süre | Durum |
|---|---|---|---|---|
| 1–4 | Gül, Kalp, Kahve, Pasta | Standart | Standart | Uygulamada var (10, 50, 99, 200 jeton) |
| 5 | Tatlı Ayıcık | 20–30 | 6 sn | Videolu, uygulamada (2.999 jeton) |
| 6 | Pırlanta Yüzük | 30–50 | 6 sn | Videolu, uygulamada (19.999 jeton) |
| 5 | Roket | 50–80 | 6 sn | Videolu, uygulamada (1.999 jeton) |
| 6 | Kraliyet Tacı | 50–80 | 6 sn | Videolu, uygulamada (9.999 jeton) |
| 7–14 | Sevimli Panda, Hazine Sandığı, Efsanevi Tek Boynuz, Anka Kuşu, Altın Gemi, Kristal Saray, Altın Süper Otomobil, Altın Aslan | 60–400 | 6–8 sn | Videolu, uygulamada (h15–h22): 5.999, 7.999, 9.999, 14.999, 19.999, 24.999, 29.999, 39.999 jeton |
| 15–20 | Altın Ejderha, Kraliyet Jeti, Altın İmparatorluk, Kozmik Ejderha, Ebedi Taht, Tanrıların Mirası | 500–5.000 | 8–10 sn | Henüz üretilmedi |

**Açık soru:** belgedeki "Elmas" sütunu bugünkü jeton fiyatlarıyla uyuşmuyor (Tatlı Ayıcık belgede 20–30, uygulamada 2.999 jeton). 7–14'ün fiyatları belgedeki sırayla, elmas başına ~100 jeton alınarak kondu; sahip değiştirmek isterse `app/src/data/mock.ts` GIFTS ve `server/api/catalog.mjs` GIFT_ROWS birlikte değişir.

**7–14 nasıl hazırlandı (14 Kasım):** teslim edilen MP4'lerden kesildi (SVGA'lar kullanılmadı). Nesne yapay zekâ maskesiyle (rembg isnet), parıltı ve ışık parlaklıkla korunur; karanlığa kararan kareler maskede de saydamlaşır. Sahneli olanlarda (Aslan, Gemi, Otomobil) yalnız çok parlak ışıklar kalır, gökyüzü ve şehir gider; Kristal Saray'ı model kesemedi, ışıklı bir sahne olarak parlaklığıyla (luma) saydamlaştırıldı. İlk karedeki tek karelik kapak görüntüsü ve sondaki boş siyah saniyeler kesildi, ses de aynı yerden kesilip sonda 0,3 sn kısılır. Biçim öncekilerle aynı: 540×960 görünür, 20 fps, AAC ses, `server/api/fx/`.

**Pırlanta Yüzük'ün yeni videosu (14 Kasım):** Gönderilen "kling_yuzuk_test.svga" Pırlanta Yüzük'ün videosu oldu (`server/api/fx/pirlanta-yuzuk.mp4`, `app/scripts/svga-to-fx.py` ile çevrildi; ayrıntı `docs/SEFFAF_VIDEO_POC.md` › SVGA'dan). Ses eski yüzük klibinden alındı. Video sunucudan indiği için yeni APK gerekmez; telefonlar yeni sürümü kendiliğinden indirir.

**Penguen çıkartma paketi (14 Kasım):** 24 hareketli penguen, mağazada 150 jeton (`pack-penguen`). Her çıkartma bir kare tablosu (WebP) ve durağan bir resim; telefon ve web aynı oynatır (`app/src/components/sprite-sticker.tsx`). Panelde durağan, sohbette bir kez, mikrofonda döngüde oynar.

## Oda iki parça (14 Kasım)

Müşterinin videosunda klavye açılınca sohbet koltukların üstüne çıkıyor, klavye kapanınca koltuklar bir süre küçük kalıyordu. İstek: oda Balkon çubuğunun alt kenarından ("Balkon çizgisi") iki parça.

- **Üst parça:** Başlık, panolar, mikrofonlar ve Balkon çubuğu kendiliğinden hiç kıpırdamaz. Mikrofon boyları odanın klavyesiz yüksekliğinden hesaplanır (`app/src/lib/room-split.ts`, `components/room/fit-stage.tsx`). Şunlar mikrofonları küçültmez, kesmez, kaydırmaz:
  - klavye (odanın ya da bir pencerenin),
  - emoji paneli,
  - sohbetin altındaki notlar (susturma, reddedilen satır, @ isimleri),
  - sohbetin kendisi.
- **Üst parçayı değiştirenler:** Yalnız kişinin kendi seçimi (sohbet tutamağı, Küçült/Büyüt), oda düzeni ve PK. Müzik çubuğu, anket ya da kuyruk gibi bir pano gelince mikrofonlar boylarını korur; yer sohbetten alınır. Sohbet en az boyuna inince yüzler küçülür.
- **Yazarken:**
  - Klavye yerini yalnız sohbetten alır; Balkon çubuğu yazarken de görünür.
  - Sohbet sekmeleri ve tutamak gizlenir.
  - Son mesajlar tek satır halinde ("İsim: mesaj") Balkon ile yazı alanı arasında görünür. 891 dp boyunda bir telefonda (Galaxy A sınıfı) bu iki satırdır.
- **Alttan açılan pencereler:** En fazla Balkon çizgisine kadar açılır (`app/src/lib/sheet-space.ts`). Oda bu çizgiyi ölçer, her alt pencere boyunu oradan alır ve içeriği kayar.
  - İki istisna var (19 Kasım 2026 arayüz çalışması, sahip onayı bekliyor): oda üstündeki hediye paneli en az 3 sıra hediye gösterecek kadar çizginin üstüne çıkar. Kısa telefonlarda ve kalabalık odalarda diğer pencereler de en az 400 dp açılır (`SHEET_LEAST`, `app/src/lib/room-split.ts`).
  - **Mesajlar penceresi çizgiye bağlı değil (sahip kararı, 26 Aralık 2026, yeni sürüm ister):** hem liste hem açılan sohbet her odada ekranın %59'u kadardır (`INBOX_SHARE`, `app/src/lib/room-split.ts`). Çok mikrofonlu odada alttaki mikrofonlar pencerenin arkasında kalır, pencere kapanınca aynen görünür. Klavye açılınca pencere yine yükselir. Başlık ve kişi satırları sıkıdır, açıklama yazısı yoktur; liste ekranın altına kadar iner.
  - Emoji paneli de çizginin altında açılır.
  - Hediye penceresi orada sıkışık düzendedir: tutamak ve seviye satırı yok, raf notu yok, toplam tutar düğmede, uyarı yalnız sorun varsa. Adet listesi iki sütundur.
  - Sınırlanan pencereler: hediye, kişi kartı, menü, Odadaki Kullanıcılar, üye listesi, katkı sıralaması, müzik, oda kartı, Patron koltuğu, düzen seçici, koltuk rengi, PK kurulumu, anket/hedef/etkinlik/soru, paylaş, efektler, moderasyon ve seçenek pencereleri.
  - Kısa pencerede başlık ve ana düğme sabit kalır, arası kayar.
  - Müzik penceresinde oynatıcı üç kısa satıra iner, böylece listeye yer kalır.
  - Mesajlar penceresinde emoji paneli açılınca panel küçülür, yazı alanı kesilmez.
  - Oda dışında pencereler eski boylarında kalır. Tam sayfa açılan Oda ayarları içindeki pencereler de eski boylarındadır, çünkü arkada oda görünmez.
- **Değişmeyenler:**
  - Uygulama genelindeki yaptırım bildirimi de eski boyundadır.

## Telefonda denenecekler

- **PK:** Tek kişiyle PK başlat, ikinci telefon mikrofona çıksın: birkaç saniyede her telefonda PK'ye girmeli (Takım PK'de az kişili takıma).
- **Giriş efekti:** Yönetici içerideyken odaya gir: içeridekilerin girişi tekrar oynamamalı. Bir çift aynı anda ve ayrı ayrı girsin.
- **Görünüm:** Biri odadayken çerçeve takıp çıkarsın ve fotoğraf değiştirsin: öbür telefonda hemen değişmeli.
- **Ses:**
  - Müzik çalarken oda sesini kapat: müzik de susmalı.
  - "Mikrofon denoise" altında konuşunca "Çalışıyor" yazmalı. "başlatılamadı" derse `SimilarDenoise` etiketli logcat satırları gerekir.
  - Gürültü engellemeyi ayrı odalarda ya da kulaklıkla deneyin; iki telefon aynı odada hoparlörle yankı yapar.
- **Hediyeler:** Videolu hediyeleri arka arkaya at: her biri sonuna kadar, sırayla oynamalı. Tekrar çarkı jeton bitince tek uyarıyla kapanmalı.
- **Düzen:**
  - Emoji panelini açınca koltuklar kıpırdamamalı; tablette katkı kürsüsü sığmalı.
  - **Oda iki parça:** Odada yazı alanına dokun, birkaç mesaj yaz ve gönder, klavyeyi geri tuşuyla kapat. Koltuklar ve Balkon çubuğu hiç küçülmemeli, kaymamalı, örtülmemeli. Yazarken son mesajlar Balkon'un altında görünmeli.
  - Kişi kartı, menü ve kişiler pencereleri Balkon çizgisine kadar açılmalı (kısa telefonda en az 400 dp); içleri kaymalı. Mesajlar penceresi 10, 20 ve 30 mikrofonlu odada aynı boyda açılmalı; klavye açılınca yazı alanı görünür kalmalı. Hediye paneli çizginin üstüne çıkar ve en az 3 sıra hediye gösterir.
