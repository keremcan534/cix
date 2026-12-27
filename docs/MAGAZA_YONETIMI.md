# Mağaza yönetimi (çerçeveler, giriş efektleri, sohbet balonları, ses dalgaları, koltuk renkleri)

Müşterinin isteği (17 Kasım): giriş efekti, çerçeve, sohbet balonu, ses dalgası ve çıkartma paketleri için mağaza içeriğini düzenleyecek bir ekran. Giriş efektinde odaya girenin adı animasyonun üstünde yazmalı.

Sahibin kararı: önce giriş efekti ve çerçeve (yayında), sonra sohbet balonu ve ses dalgası (bu bölüm).

Sahibin isteği (17 Kasım, koltuk rengi): koltuk rengi kendi kendine değişmesin; cırtlak renk olmasın (pembe açık pembe, yeşil haki olsun; kırmızı ve turuncu kalsın); standart Gümüş, diğerleri ücretli; renklerin paleti, adı, fiyatı ve süresi panelden ayarlansın.

Çıkartma paketleri zaten panelde: **Uygulama › Emojiler** ([`EMOJI_YONETIMI.md`](EMOJI_YONETIMI.md)).


## Süre paketleri (Güncelleme 8, 21 Kasım 2026)

- Panelde **Mağaza**'da bir ürünü düzenlerken ana sürenin (ör. 30 gün) yanına **en fazla 3 süre paketi** eklenir (ör. 7 ve 15 gün), her biri kendi fiyatıyla. Süresiz üründe ve koltuk renklerinde paket olmaz.
- Yeni uygulama Çarşı'da ürün kartında süreleri gösterir (7g · 15g · 30g); seçilen sürenin fiyatıyla satın alır. Sunucu gösterilen süreyi ve fiyatı denetler; değiştiyse jeton düşmez.
- **Eski APK'lar** paketleri görmez, ana süreyi ana fiyatla satmaya devam eder.
- Uygulamanın kendi ürünlerinde de olur; **Orijinale dön** paketleri de kaldırır.
- Teknik: `shop-items.mjs` (`plansOf`), `110_shop_plans.sql`, katalog `shop.items[].plans`, alım `POST /api/shop/buy {days}`; test `test/shop-plans.test.mjs`.
- **Otomatik 7 ve 15 gün (30 Kasım 2026):**
  - 30 günlük olup panelde kendi paketi olmayan her ürün 7 ve 15 gün seçenekleriyle de satılır.
  - Fiyatları 30 günlük fiyattan çıkar: varsayılan 7 gün %35, 15 gün %60. Ör. 10.000 jetonluk ürün 3.500 / 6.000 / 10.000 olur.
  - Yüzdeler ve aç/kapat Canlı ayarlar › Mağaza ve paketler › **Çarşı süre paketleri**'nde; 7 günün yüzdesi 15 günden küçük olmalı.
  - Fiyatlar 10 jetona yuvarlanır (100 jetonun altında 1 jetona).
  - Panelde elle paket verilen ürün kendi paketleriyle satılır.
  - Süresiz ürünlerde, koltuk renklerinde ve 30 gün dışındaki sürelerde otomatik paket olmaz.
  - Teknik: `shop-plan-rules.mjs`.
## Panelde: Hediye ve mağaza › Mağaza

**Satış raporu:** Mağaza sayfasında son 7 / 30 / 90 günün satışları eşya başına **Kendine** ve **Hediye** ayrı (adet, jeton, geri alınan). Ayrıntı: [`CANTA.md`](CANTA.md) › Mağaza hediyesi.

Sekmeler: **Giriş efektleri**, **Çerçeveler**, **Sohbet balonları**, **Ses dalgaları**, **Koltuk renkleri**, **Özel ID**, **Oda arka planı**, **Çıkartma paketleri** (Emojiler sayfasını açar) ve **Satış raporu**.

- **Uygulamanın kendi eşyaları (25 Aralık 2026):** **Düzenle** penceresi, aynı bölümün "Yeni … ekle" penceresiyle aynıdır; tek alan eksik olmaz (panelin `tests/magaza-duzenle.test.ts` testi her bölümde ikisini alan alan karşılaştırır). Kartta uygulamadaki resmi, videosu ya da rengi görünür, form ondan başlar. Yalnız değiştirilen gider; "Orijinaline dön" hepsini, penceredeki "Uygulamadaki görünüşe dön" yalnız görünüşü geri alır:
  - ad
  - fiyat
  - süre (0 = süresiz)
  - VIP seviyesi
  - satışta mı
  - hediye edilebilir mi (Mağaza hediyesi; varsayılan açık, kapatılınca kimse onu başkasına alamaz)
  - sıra

  - çerçevede resim, hareketli hali ve fotoğrafın yeri; giriş efektinde video, isim plakası ve ikon; balonda renkler, yazı rengi ve resim; ses dalgasında biçim, renkler ve resim; koltukta renk; Özel ID ve Takma isimde kart resmi

  Yeni görünüşü bu özelliği taşıyan uygulama çizer (`shoplooks=1`). Eski sürüm kendi içindeki resmi çizeceği için görünüşü değişen eşya eski sürümde güncelleyene kadar satılmaz (Ejderha'nın yeni videosu her sürümde oynar). Eşya birinde varsa pencere kaydederken kaç kişide olduğunu söyler: onlarda da yeni hali görünür. Köşesi süslü balonun rengi ya da resmi değişince süsü çizilmez; süs kalsın istenirse balon resminin içine konur. Kodla çizilen giriş efektlerinde isim plakası, videosu yüklenince geçerli olur.
  Uygulamanın eşyası silinmez, satıştan kaldırılır.
- **Yeni çerçeve:**
  - **Çerçeve resmi:** durağan, saydam, kare PNG ya da WebP (128–1024 px, en çok 4 MB). Hareketli bir WebP buraya kabul edilmez.
  - Fotoğraf çerçevenin halkasına oturur. Resim seçilince halkanın iç kenarı bulunur ve ona bir daire oturtulur: fotoğrafın büyüklüğü ve yeri. Halkanın içine uzanan bir süs (taş, kanat ucu, ay) daireyi küçültmez ya da itmez; tasarımcının çizdiği gibi fotoğrafın kenarının üstünde kalır. Halka resmin ortasında değilse (üstte taç, altta isim levhası) fotoğraf halkaya kayar.
  - Oturmadıysa elle: önizlemede fotoğraf fareyle sürüklenir (ya da istenen yere tıklanır), kenarındaki noktayla ya da fare tekerleğiyle büyütülüp küçültülür, ok tuşlarıyla (Shift ile daha büyük adım) kaydırılır, + ve − ile boyu değişir. Üç kaydırıcı (büyüklük, yatay, dikey) da durur; "Resimden yeniden ölç" ölçümü tekrarlar.
  - Eski APK'lar fotoğrafı her zaman resmin ortasına koyar; halkası ortada olmayan çerçeve onlarda biraz kayık görünür.
  - **SVGA:** "Hareketli hali" alanına SVGA (1.x ya da 2.x) seçilebilir. Uygulamada SVGA oynatıcı olmadığı için sunucu onu kare, saydam, en çok 3 MB'lık hareketli WebP'ye ve durağan PNG'ye çevirir; ikisi de çerçeveye konur. Çevirme bir dakika kadar sürebilir. Çizilemeyen parça kalırsa panel çevirme bitince söyler.
  - **Hareketli hali (isteğe bağlı):** aynı çerçevenin hareketli WebP'si (saydam, kare, 128–512 px, en çok 3 MB). Durağan resim seçilmezse hareketlinin ilk karesi durağan resim olur. Yeni APK onu oynatır. Durağan resim kalır: eski APK'lar, Düşük veri modu, "hareketi azalt" ve listelerdeki küçük fotoğraflar (48 noktadan küçük) onu gösterir. Kaldırılınca durağan resim kalır.
  - **Görünen alan:** çerçeve kaydedilince ya da resmi veya hareketli hali değişince sunucu resmin gerçekten çizili (saydam olmayan) kısmını ölçer; hareketli halin her karesi de bu ölçüye girer. Böylece telefon çerçevenin kare resmin tamamı değil, süsün ne kadar uzandığını bilir. Bir sonraki APK'dan itibaren telefonlar bunu kullanır: çerçeve koltukta daha büyük ve kesilmeden çizilir. Eski APK'lar çerçeveyi eskisi gibi çizer. Hafif parıltı ve gölge de çizili sayılır, telefon onlara da yer açar. Ölçüm kaydı hiç engellemez: sunucuda Python ve Pillow yoksa ya da resim okunamazsa çerçeve yine kaydedilir ve eskisi gibi çizilir. Önceden eklenmiş çerçeveler sunucu açılınca bir kez arka planda ölçülür; telefonlar listeyi kendiliğinden yeniden okur.
- **Toplu çerçeve ekle** (Çerçeveler sekmesi): tasarımcının klasörü seçilir.
  - Her çerçevenin durağan PNG'si (önizleme) ve hareketli WebP'si dosya adından eşleştirilir (`02_imparator.webp` ve `02_imparator_onizleme.png`). PNG'si olmayanın durağan resmi hareketli WebP'nin ilk karesinden yapılır: yalnız WebP'lerden oluşan bir set de eklenir. Toplu eklemede GIF ve SVGA kullanılmaz; SVGA tek tek çerçeve formundan yüklenir.
  - Adlar dosya adından yapılır (`altin_tac` ya da `Altin_Tac` → "Altın Taç", `Cyber_VIP` → "Cyber VIP"); fotoğrafın yeri ve büyüklüğü her resmin halkasından ölçülür. Ad kartında; fotoğraf kartın önizlemesinde fareyle sürüklenerek, noktasından ya da tekerlekle büyütülerek düzeltilir. Uygulamada ya da listede olan bir ad kartında uyarılır.
  - Fiyat, süre, VIP seviyesi ve satışta olup olmadığı hepsine birden verilir. Eklenen çerçeveler mağazanın başına, dosya numarasının sırasıyla dizilir.
  - Eklenemeyenin sebebi kartında yazar; tekrar basınca yalnız eklenmemiş olanlar gönderilir. Yükleme sınırına takılırsa yarım dakika bekleyip devam eder.
- **Yeni giriş efekti:**
  - **Video:** hazır yığılmış MP4, ya da saydam WebM, ProRes 4444 .mov veya SVGA. Bunları uygulamanın sunucusu hediyelerdeki gibi telefon videosuna çevirir. Çevrilene kadar eski video oynar.
  - **İsim plakası:** odaya girenin adının yazılacağı yer. Ayarlar: yatay ve dikey yer, genişlik, yazı boyu, renk, kalın.
    - **Ad yazılsın:** kapatılırsa telefon videonun üstüne ad yazmaz, yalnız video oynar. Plakanın ayarları saklanır; yeniden açılınca aynı yerde çıkar.
    - **Yer değiştirme:** ad önizlemede sürüklenerek taşınır; sağ alt köşedeki tutamaçla plaka genişler ve yazı büyür. Ok tuşları ince ayar yapar (Shift ile daha büyük adım). Kaydırıcılar da durur.
    - **Yazının görünüşü:** büyük harf (Türkçe kurala göre: i → İ), harf aralığı, gölge ya da parlama (renk ve yayılma), kontur (renk ve kalınlık), adın arkasında yuvarlak bir bant (renk ve saydamlık).
    - **Zamanı:** ad videonun kaçıncı saniyesinde görünür ve kaçıncı saniyesinde kaybolur (0: video bitene kadar). Görünme şekli: hemen, solarak, büyüyerek ya da yükselerek. "Hareketi azalt" açık telefonda büyüme ve yükselme yerine solarak gelir.
  - **İkon (isteğe bağlı):** mağazada efektin bandının üstünde görünen resim. PNG ya da WebP, her yönde 64–4096 px, en çok 10 MB. Telefonlar için 512 px ve 512 KB'tan büyüğünü sunucu kaydederken kendisi küçültür (saydamlık korunur). Kare ve 192 px önerilir. Yoksa yalnız bant görünür.
  - **Önizleme:** videonun üstünde örnek bir adla gösterilir. Oynat / durdur, baştan oynat, döngü, ses ve zaman çubuğu vardır. Video istenen anda durdurulup ad yerleştirilebilir; "Şu andan görünsün" ve "Şu anda kaybolsun" düğmeleri zamanı o ana koyar.
  - **Uzun ad:** plakaya sığacak kadar küçülür, tek satır kalır.
- **Yeni sohbet balonu:**
  - **Renkler:** iki renk (soldan sağa geçiş; tek renk için ikisi aynı) ve yazı rengi.
  - **Resim (isteğe bağlı):** PNG ya da WebP, her yönde 64–1024 px, en çok 1 MB.
    - Telefon resmi üçte bir boyunda çizer. Resmi 3 kat büyük hazırlayın: 300 × 150 px'lik resim telefonda en az 100 × 50 noktadır.
    - **Köşeler:** dört kaydırıcıyla, resmin her kenarından ne kadarının köşe olduğu seçilir. Köşeler olduğu gibi kalır; aradaki kısım mesaja göre uzar ve mesaj ortaya yazılır.
    - Resim yüklenemezse renkler görünür.
  - **Önizleme:** kısa ve uzun bir mesaj, odadaki koyu zeminde.
- **Yeni ses dalgası:**
  - **Stil:** Halka (tek renk), Çift halka (iki renk; dıştaki sesle daha çok açılır), Dönen renkler (2–4 renk), Yayılan halka (tek renk), Parıltı (halka rengi ve dönen dört şekil).
  - **Yeni APK'nın stilleri** (28 Kasım 2026, "aşırı havalı"): Ekolayzır (yüzün çevresinde çubuklar sesle ayrı ayrı yükselir; 1–4 renk akar), Yıldız tozu (parlayan tanecikler ve küçük yıldızlar döner, sesle açılır; 1–2 renk), Kuyruklu yıldız (iki kuyruklu yıldız döner; halka ve kuyruk 1. renk, baş 2. renk), Kalp atışı (halka iki kez atar, her atışta iki renkte şok dalgası yayılır), Çift yörünge (içte ve dışta ikişer yay ters yönlere döner), Ses dalgası (yüzün çevresinde sesle kıvrılan, renkleri akan dalga çizgisi; 1–4 renk), Alev çemberi (halkadan dışa yalayan alevler; ateşin içi ve uçları), Kuzey ışıkları (dalgalanan ışık perdeleri; 2–4 renk), Elektrik (çatırdayan şimşek çizgileri; şimşek ve ışıltı). Panel bunları "(yeni APK)" diye gösterir: **eski APK'lar bu stildeki dalgayı mağazada göstermez**, takan kişiyi düz halkayla çizer.
  - **Yeni APK'da bütün dalgalar Skia ile çizilir** (uygulamanın oyunlarda kullandığı grafik motoru): neon, parlama, akan renkler, alev; eski beş stil de neon görünür. Ayarlar'da "Efektleri kapat" açıksa telefon sade halkaları çizer.
  - **Parıltı resmi (isteğe bağlı):** saydam PNG ya da WebP, 64–4096 px, en çok 10 MB; 512 px ve 512 KB'tan büyüğünü sunucu kendisi küçültür. Kalp ya da yıldız gibi bir şekil; noktaların yerine döner.
  - **Önizleme:** konuşan bir yüzün çevresinde.
- **18 yeni ses dalgası** (sahiplerin isteği, 28 Kasım 2026; `shop-items.mjs` `OWNER_WAVES`): sunucu güncellenip açılınca bir kez eklenir, Ses dalgaları sekmesinde, sizin eklediğiniz dalgalar gibi ("Eklenen") durur. Hepsi süresiz, VIP şartı yok, rafın başında ucuzdan pahalıya. Adı, fiyatı, rengi, stili, sırası panelden değişir; kimsede yoksa silinir. Fiyatlar başlangıç önerisidir.

  | Dalga | Stil | Fiyat (jeton) | Eski APK'da |
  | --- | --- | --- | --- |
  | Kar Tanesi | Parıltı | 2.000 | sade halde görünür |
  | Buz Kristali | Çift halka | 2.500 | sade halde görünür |
  | Yakut Halka | Yayılan halka | 2.500 | sade halde görünür |
  | Gün Batımı | Dönen renkler | 3.000 | sade halde görünür |
  | Ateş Böceği | Yıldız tozu | 3.500 | yalnız yeni APK |
  | Ses Dalgası | Ses dalgası | 4.000 | yalnız yeni APK |
  | Yıldız Tozu | Yıldız tozu | 4.000 | yalnız yeni APK |
  | Ekolayzır | Ekolayzır | 4.500 | yalnız yeni APK |
  | Kalp Atışı | Kalp atışı | 4.500 | yalnız yeni APK |
  | Renk Dalgası | Ses dalgası | 5.000 | yalnız yeni APK |
  | Kuyruklu Yıldız | Kuyruklu yıldız | 5.500 | yalnız yeni APK |
  | Disko | Ekolayzır | 6.000 | yalnız yeni APK |
  | Elektrik | Elektrik | 6.500 | yalnız yeni APK |
  | Çift Yörünge | Çift yörünge | 7.000 | yalnız yeni APK |
  | Kuzey Işıkları | Kuzey ışıkları | 7.500 | yalnız yeni APK |
  | Alev Çemberi | Alev çemberi | 8.000 | yalnız yeni APK |
  | Mavi Alev | Alev çemberi | 8.500 | yalnız yeni APK |
  | Altın Frekans | Ekolayzır | 9.000 | yalnız yeni APK |

  "Sade halde görünür": panelin dalgalarını gösteren her APK'da sunucu güncellenir güncellenmez satılır (yeni APK'da neon). Adı alınmış bir dalga (sizin ya da uygulamanın adı değiştirilmiş olanı) eklenmez, iki kez olmaz.
- **Koltuk renkleri:** odadaki boş ve kilitli mikrofonların rengi. Oda sahibi rengi odası için alır, odadaki herkes görür.
  - Her rengin adı, rengi, fiyatı ve süresi (gün; 0 = süresiz) değişir; uygulamanın altı renginin rengi de. **Yeni koltuk rengi** ile renk eklenir.
  - **Renk:** renk seçici ve hazır yumuşak tonlar. Önizleme telefondaki gibidir: boş ve kilitli koltuk, minder seçilen renge boyanır, altın kenarı, ayakları ve kilidi aynı kalır.
  - **Lila** her odanın ücretsiz, varsayılan rengidir (29 Kasım 2026, sahiplerin isteği; önce Gümüş'tü): adı ve rengi değişir; fiyatı ve süresi olmaz, satıştan kalkmaz. Gümüş dahil diğer bütün renkler ücretlidir (Gümüş 2.000 jeton, panelden değişir). Hiç renk almamış odalar kendiliğinden lila görünür; renk almış odalar kendi rengini korur. Eski APK lilayı tanımaz, o odayı kendi varsayılanıyla çizer.
  - Süreli bir rengin süresi bitince oda bir dakika içinde Lila'ya döner. Süre içinde oda o renge ücretsiz geri döner.
  - Fiyatı ya da süreyi değiştirmek önceden alanları etkilemez. Süre gelmeden önce alınmış renkler süresizdir.
  - Kartta rengin kaç odada olduğu yazar. Odada olan renk de silinebilir (4 Aralık 2026): alan odaya kullanılmayan günlerin jetonu iade edilir, oda varsayılan renge döner.
  - Renkte VIP seviyesi yoktur.
- **Satıştan kaldırma ve silme:**
  - Satıştan kaldırılan eşya mağazada görünmez ve satılmaz. Sahibi kullanmaya devam eder; odada başkaları da görür.
  - Panelde eklenen eşya satıştan kalkınca telefonlara yalnız elinde süresi dolmamış biri varken gider (8 Aralık 2026, sahiplerin isteği). Kimsede yoksa katalogda hiç yoktur; zamanla binlerce eşya kapansa da telefonların indirdiği liste büyümez. Biri sonradan alırsa (personel verir, ödül) ya da elindekinin süresi biterse liste en geç yarım dakikada değişir, telefonlar yeniden okur. "Yakında" olan ve uygulamanın kendi eşyaları her zaman gider.
  - Panelin ekleyebileceği eşya sınırı 10.000'dir (uygulamanın kendi eşyaları sayılmaz; 8 Aralık 2026'ya kadar 200'dü). Artık yalnız yanlışlığa karşı bir koruma.
  - Kendi eşyanız silinebilir; resmi ve videosu da silinir. Sahibi olan eşya da silinir (4 Aralık 2026): her sahibe kullanmadığı kısmın jetonu iade edilir (süreli eşyada kalan günler kadar, süresizde ödediğinin tamamı; ödül olarak verilen eşyada iade yok) ve SimilarClub Sistem'den haber gelir.
  - Silme sürerken o eşya (koltuk rengi, emoji paketi de) alınamaz: alan kişi "Bu ürün şu an güncelleniyor; birkaç saniye sonra yeniden dene. Jetonun yerinde." görür, jeton düşmez. Panelde eşya kaydedilirken ya da sıfırlanırken, bir de giriş efektinin yeni videosu hazır olduğu anda aynı cevap kısa bir süre gelebilir; jeton yine düşmez. Silme başladığında ödemesi süren alım beklenir ve o da diğer sahiplerle birlikte iade edilir; silindikten sonraki alım reddedilir ("Bu ürün artık satışta değil"). Böylece silinen eşyaya iadesiz para ödeyen kalmaz (5 Aralık 2026 düzeltmesi; önceden silme sürerken ya da hemen sonra alan kişinin jetonu iadesiz gidiyordu, alınan koltuk rengi de hemen sönüyordu). Silme sürerken yönetimin elle geri aldığı eşya silmeyi bozmaz, ona ayrıca iade yapılmaz.
  - Fiyat 0 olabilir (ücretsiz); süre paketinin fiyatı da 0 olabilir. Yeni APK (5 Aralık 2026'dan sonraki) ücretsiz eşyayı ve koltuk rengini "Ücretsiz" diye gösterir, "Ücretsiz al" ile jeton düşmeden verir. Eski APK'lar fiyatı 0 olan eşyayı bozuk sanıp atıyordu: mağazada görünmüyor, sahibinin üstünde de çizilmiyordu. Artık eski APK'ya ücretsiz eşya satış dışı gider: mağazasında satılmaz, ama sahibinin üstünde görünür. Ücretsiz süre paketi eski APK'ya hiç gitmez (eşyanın diğer süreleri satılır).
  - Çerçeve Ses halkasına birden çok kez taşınabilir.
- **Yetki:** `app.shop`. Süper yönetici, finans yöneticisi ve operasyon yöneticisinde var.
- **Denetim kaydı:** her değişiklik kaydedilir (`audit_events` `shop.*`, önce/sonra).

## Tasarımcı için

- **Hareketli çerçeve:** hareketli WebP (saydam, döngülü, kare, 256 px önerilir, en çok 512 px ve 3 MB) ve aynı çerçevenin durağan PNG'si. Ortadaki fotoğraf alanı ikisinde de aynı ve saydam olmalı.
- **Halka:** kapalı, yuvarlak ve mümkünse resmin ortasında olsun. Ortada değilse panel yerini ölçer ve fotoğrafı oraya koyar; ama oval ya da açık bir halkaya yuvarlak fotoğraf oturmaz, halkanın içine giren süs (kurt başı, kanat) fotoğrafın üstünü kapatır. Halkanın altına yazı koymayın; ters ya da bozuk yazı tasarımda düzeltilmeli. GIF'in saydam kenarları tırtıklı çıkar. SVGA yüklenirse sunucu hareketli WebP'ye çevirir. Bir odada çok koltuk aynı anda oynar: dosyaları küçük tutun.

- Giriş animasyonunda **isim alanını boş bırakın**; isim plakası ve çerçeve animasyonda olabilir, yazıyı uygulama yazar.
- Animasyon 540 × 960 kareye göre hazırlanır (dikey). Plakanın yeri bu kareye göre verilir. Telefon videoyu ekrana sığdırır, ad videodaki yere oturur.
- Saydam olmayan (arka planlı) video ancak "Arka planlı tam ekran" seçilirse kabul edilir; yoksa odada kutu gibi görünür.
- **Sohbet balonu resmi:**
  - Süsleri (taç, kanat, yıldız) köşelere koyun. Ortaya ve kenarların ortasına süs koymayın: uzar.
  - Mesaj, köşe çizgilerinin arasındaki alana yazılır. Bu alan, yazı rengiyle okunacak kadar sade olsun.
  - Kenarları yuvarlak bir balon için çevresi saydam olmalı.
- **Ses dalgası resmi:** tek bir küçük şekil (kalp, yıldız). Telefon dört tanesini halkanın üstünde döndürür.
- **Koltuk:** koltuk resmi tek bir puftur; uygulama onu üç katmanla çizer (minderin şekli, ışığı ve gölgesi, altını) ve minderi panelden seçilen renge boyar. Yeni bir koltuk resmi gelirse `app/scripts/seat-layers.py` onu üç katmana ayırır (`app/assets/room/koltuk-{bos,kilitli}-{renk,isik,altin}.png`, panelde `web/img`). Minder tek renk ve açık tonlu olsun; altın süsler sarı-turuncu altın tonunda kalsın (betik altını renginden ayırır).

## Telefonlar

- **Yeni APK:**
  - Mağazayı sunucudan gösterir: sıra, ad, fiyat, süre ve sizin eklediğiniz eşyalar.
  - Gösterdiği fiyat ve günle satın alır. Fiyat ya da gün arada değiştiyse alım reddedilir, jeton düşmez.
  - Sizin çerçevenizi fotoğrafın çevresine çizer; hareketli hali varsa onu oynatır (48 noktadan büyük fotoğraflarda; Düşük veri modunda ve "hareketi azalt" açıkken durağan).
  - Sizin giriş efektinizin videosunu indirir ve odaya girenin adını plakaya yazar. Video henüz telefonda değilse ya da "hareketi azalt" açıksa alışılmış giriş bandı çıkar.
  - Yazının görünüşünü (büyük harf, harf aralığı, gölge, kontur, bant) ve zamanını panelden okur. "Ad yazılsın" kapalıysa yalnız video oynar. Mağazada efektin ikonunu gösterir.
  - Sizin sohbet balonunuzu odadaki sohbette çizer: renkleriyle ya da resmiyle, köşeler bozulmadan.
  - Sizin ses dalganızı konuşanın koltuğunda çizer; dalga sese göre büyür.
  - **Resimli çerçeve takan konuşunca** (sahiplerin isteği, 28 Kasım 2026: "çerçeveler ses dalgalarını kapamasın"): çerçeve resmi yüzün çevresini örttüğü için dalga çerçevenin iç boşluğunda, fotoğrafın kenarında çizilir. Çerçeve dalgayı kapatmaz, dalga çerçeveyi kesmez (güncelleme 5'teki sorun geri gelmez), koltuğun dışına taşmaz. Sesle biraz içeri açılır; en çok fotoğrafın yarıçapının dörtte birini kaplar. Renkli ve hareketli (kod) çerçevelerde dalga eskisi gibi çerçevenin çevresindedir.
  - Koltuk renklerini panelden okur: adı, rengi, fiyatı ve süresi; sizin eklediğiniz renkler de. Kalan günü gösterir. Bağlantı bir an kopup dönerken koltuklar son rengi korur (önceden bir an varsayılan renge dönüp geri geliyordu).
- **Eski APK'lar:**
  - Hareketli çerçeveden önceki APK'lar çerçevenin durağan resmini gösterir.
  - Kendi içindeki mağazayı gösterir.
  - Panelde fiyatı ya da süresi değişmiş bir eşyayı alamaz, "uygulamayı güncelle" görür. Satıştan kaldırılmış eşya için "artık satışta değil" görür.
  - Sizin eklediğiniz eşyaları göremez. Onları takan birini görünce çerçeve, giriş efekti, balon ya da dalga çizmez; düz halini gösterir.
  - Panelin dalgalarını gösteren APK'lar yeni dokuz stili (Ekolayzır, Yıldız tozu, Kuyruklu yıldız, Kalp atışı, Çift yörünge, Ses dalgası, Alev çemberi, Kuzey ışıkları, Elektrik) bilmez: o stildeki dalgayı mağazasında göstermez, takan kişiyi düz halkayla çizer. Eski beş stili sade (Skia'sız) çizer.
  - Çerçeve ve giriş efektiyle çıkan APK (preview-172) balon ve dalga satırlarını atlar; kendi balonlarını ve dalgalarını gösterir.
  - Ücretsiz (fiyatı 0) eşyayı ve koltuk rengini satmaz, sahibinde çizer (yukarıda, Satıştan kaldırma ve silme).
  - Koltuk renklerini kendi altı rengiyle ve eski resimleriyle gösterir; sizin eklediğiniz rengi bilmez, kendi varsayılanını (turkuaz) çizer. Gümüş'ü artık ücretsiz alır; panelde fiyatı ya da süresi değişen rengi ve artık ücretli olan Turkuaz'ı alamaz ("uygulamayı güncelle", jeton düşmez).
  - Yazı ayarlarından önceki APK'lar adı plakanın yerine, boyunda, renginde ve kalınlığında yazar. "Ad yazılsın" kapalı olsa da adı yazar. Büyük harf, harf aralığı, gölge, kontur, bant ve zamanı bilmez. İkonu göstermez.

## Teknik

- **Tablo:** `076_shop_items`, `077_shop_bubbles_waves` (balon ve dalga; görünüş `look` sütununda), `078_shop_entry_icons` (giriş efektinin ikonu, `icon_url`), `079_shop_frame_motion` (çerçevenin hareketli hali, `motion_url`, katalogda `art.motion`; deliğin yeri, `hole_x` / `hole_y`, katalogda `art.at`, ortadaysa yok), `083_seat_colors` (koltuk rengi türü `seat`, rengi `look`; `room_seat_colors.ends_at`: süreli rengin bitişi), `098_shop_frame_reach` (çerçevenin çizili kısmı, `art_box_l` / `_t` / `_r` / `_b`: resmin kenarlarına oranla sol, üst, sağ, alt; `art_box_of`: hangi resimlerden ölçüldüğü).
- **İsim plakası (`plate`):** `x`, `y`, `w`, `size`, `color`, `bold`; yeni alanlar `show`, `upper`, `spacing`, `shadow` (`{ color, size }` ya da `null`), `outline` (`{ color, size }` ya da `null`), `back` (`{ color, alpha }` ya da `null`), `from`, `to` (saniye), `anim` (`none` / `fade` / `zoom` / `rise`). Gönderilmeyen alan varsayılanını alır (`PLATE_DEFAULT`); eski kayıtlarda olmayan alanları telefon ve panel varsayılanla okur.
- **Sunucu:**
  - `shop-items.mjs`: panel uçları ve telefonlara giden liste (`GET /api/catalog?shop=1` `shop`).
  - Giriş efekti videoları `/api/fx/s/<id>.mp4` adresinden ve katalogun `fx` listesinden gelir.
  - Video çevirme hediyelerle aynı iş: `custom-gifts.mjs` iki tabloyu sırayla çevirir.
  - Balon ve dalga resimleri de `shopframe` yüklemesiyle gelir; boyutu ve saydamlığı kullanımına göre `shop-items.mjs`'de denetlenir.
  - Çerçevenin çizili kısmını `tools/frame-reach.py` ölçer (Pillow; alfa değeri 12'nin üstünde, yaklaşık %5: hafif parıltı ve gölge de sayılır; hareketlinin her karesi, sınırsız; yalnız PNG ve WebP açılır). Resmin kendisi bozuksa ya da hiçbir şey çizili değilse "ölçüldü, kutusu yok" olarak kalır; sunucunun sorununda (Pillow yok ya da WebP okumuyor, bellek, zaman aşımı) ölçülmemiş kalır, sonra yine denenir. Aynı anda iki kayıt (biri resim, biri hareketli hali) çerçeveyi ölçüsüz bırakmaz: sonra kaydedilen fark eder, arka planda yeniden ölçülür. Katalog onu `art.reach` olarak verir: deliğin merkezinden yatayda (uzak tarafa), yukarı ve aşağı ne kadar uzandığı, resmin kenarına oranla (`{ x, top, bottom }`; en az fotoğrafın yarıçapı, en çok resmin o taraftaki kenarı; binde bire dışa yuvarlanır, ölçülenden hiç küçük olmaz). Ölçülmemiş çerçevede yok. Eski APK'ların okuyucusu çerçevenin bildiği alanlarını tek tek alır, `reach`'i görmez. Panel listesinde `art.box` ve `art.reach` (yoksa `null`).
  - Koltuk rengi kişinin aldığı bir eşya değildir: kişinin mağazası (`economy.mjs`) onu satmaz; oda için `room-seat-color.mjs` satar ([`SUNUCU.md`](SUNUCU.md) Koltuk rengi).
- **Satış:** `economy.mjs` eşyayı panelin değerleriyle satar.
- **Hareketli WebP telefonda:** Expo şablonu React Native'in `<Image>`'ında hareketli WebP'yi kapalı getirir (`expo.webp.animated=false`). `plugins/with-animated-webp` onu açar (Fresco animated-webp); yeni APK gerekir.
- **Yükleme sınırı:** yönetici hesabı dakikada 120 dosya yükleyebilir (diğerleri 20); 24 çerçevelik bir set 48 dosyadır.
- **Uygulama:**
  - `lib/shop-live-core.ts`: listeyi okur, uygulamanın eşyalarıyla birleştirir, plakanın ekrandaki yerini ve balon resminin dokuz parçasını hesaplar. Telefon okuduğu listeyi saklar ve yeniden açılınca aynı kodla okur; bu yüzden liste sunucunun biçiminde saklanır.
  - `data/catalog` `cosmeticById` panelin değerlerini verir.
  - Plakayı `components/fx/video-fx` `PlateName` çizer.
  - Balonu `components/fx/shop-bubble` çizer; dalgayı `components/room/voice-wave` çizer (uygulamanın dört dalgası da aynı stillerden).
  - Koltuk renklerini `data/seat-colors` tutar (liste gelmeden uygulamanın altı rengi); koltuğu `components/room/seat-pouf` çizer (minder katmanı `tintColor` ile boyanır).
- **Testler:**
  - Sunucu: `test/shop-items.test.mjs`, `test/room-seat-color.test.mjs`.
  - Uygulama: `tests/shop-live.test.ts`, `tests/seat-colors.test.ts`.
  - Panel: `tests/app-admin.test.ts`.

## Sırada

- ~~**Seviyeye bağlı ödül**~~ yapıldı: VIP, Cömertlik ve Yankı seviyelerine çerçeve, giriş efekti, balon ve dalga (Seviye ve VIP › Seviye ve görev ödülleri, [`CANTA.md`](CANTA.md)). Rütbe satın alınan bir kademe olduğu için ödülü yok.
- **Özel numara:** istenirse aynı sayfaya.

## Bölüm değiştirme (24 Kasım 2026)

Panelde bir çerçeveyi **Düzenle › Bölüm › Ses halkası** ile Ses halkası bölümüne taşıyabilirsin. Çerçeve bir resim, ses halkası ise uygulamanın konuşunca çizdiği halka olduğu için taşıma şöyle olur:

- Çerçevenin adı, fiyatı, süresi, VIP seviyesi ve süre paketleriyle Ses halkası bölümünde **yeni bir ses halkası** açılır, en başta durur. Stilini ve rengini Düzenle penceresinde seçersin.
- Çerçeve **satıştan kalkar**; satın almış olanlar süresi bitene kadar takmaya devam eder.
- Bir eşya bir kez taşınır, geri alınmaz. Denetim kaydına yazılır.
- Sahiplerin isteğiyle **Çerçeveler › Ses Halkası** bu şekilde Ses halkası bölümüne taşındı (turkuaz, yayılan halka, 150 jeton, 7 gün).

## Binekler kalktı (23 Aralık 2026)

Sahipler: "binek ve giriş efekti aynı şey, iki farklı isme gerek yok." Panelde **Mağaza › Binekler** sekmesi, uygulamada profildeki Binekler kartı yok; Rütbe'deki Binekler hakkının yerinde **Giriş efekti** var (rütbenin odaya girişte oynayan kendi efekti; önceki adı Giriş ekranı). Tek ad **Giriş efekti**. Üç binek (Scooter, Spor Araba, Özel Jet) 25 Kasım'dan beri satış dışıydı ve kimsede yoktu.

- Sunucu üçünü katalogda "satışta değil" diye tutmaya devam eder: eski uygulama listede bulamadığı ürünü satışta gösterir.
- Ödül, takvim, oda roketi ve "eşya ver" listelerinde binek seçilemez.

## Özel ID, Takma isim ve "Yakında" (25 Kasım 2026)

- **Mağaza › Özel ID** sekmesi: ID 777, ID 2026, ID 1001 ve **Takma isim oluştur** (5.000 jeton, ücretli). Uygulamanın kendisinin; adı, kart resmi, fiyatı, süresi, VIP seviyesi, satışta ve Yakında olup olmadığı değişir, yenisi eklenmez.
- **Yakında**: her eşyanın Düzenle penceresinde bir kutu. İşaretli eşya Çarşı'da "Yakında" etiketiyle durur, satın alınamaz ("… yakında satışa çıkacak"). Özel ID'lerin ve Takma isim'in hepsi Yakında başlar.
- Eski APK: Özel ID'ler eskisi gibi görünür ama satın alınamaz; Takma isim görünmez.
- Takma isim henüz bir özellik değil: Yakında kalkmadan önce ne yapacağı (adın yanında mı, yerine mi görünecek, kaç harf, filtre) yazılmalı.

