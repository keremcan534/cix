# Yük testi: sunucu ne kadar kaldırıyor

Tarih: 15 Kasım 2026. Canlı sunucunun bir kopyası ayrı bir makinede kuruldu ve canlıdaki gibi **tek bir işlemci
çekirdeğine** sıkıştırıldı. Kopyada aynı ses sunucusu (LiveKit 1.9.1), aynı API ve Postgres veritabanı vardı. Sanal
konuşmacılar, dinleyiciler ve kullanıcılar başka çekirdeklerden yük verdi.

Bu makinenin çekirdeği (Intel Xeon 2,1 GHz) canlıdaki Ampere çekirdeğine yakın, ama gerçek sonuç biraz farklı
olabilir. Testte HTTPS (Caddy) ve finans paneli yoktu. Canlıda bu ikisi de biraz yük ekler.

## Kısaca

- **Bugünkü makine reklam trafiğini taşımaz.** Ses odaları, uygulama ve veritabanı tek bir çekirdeği paylaşıyor.
  - **Ses:** 200 kişilik bir oda, 3 kişi konuşurken çekirdeğin üçte birini kullanıyor. 10 kişi aynı anda konuşursa
    çekirdeğin neredeyse tamamı gidiyor. İki dolu oda sesi bozmaya yetiyor.
  - **Uygulama:** Uygulama 500 çok aktif kullanıcıda rahat, 750'de yavaşlıyor, 1000'de tıkanıyor. Tıkanınca her
    istek 1–2 saniye bekliyor.
  - **İkisi birlikte:** 200 kişilik bir oda ve 250 aktif kullanıcı birlikte rahat çalışıyor. 500 kullanıcıda çekirdek
    doluyor: ses yine kayıpsız, ama uygulama yavaşlıyor.
  - **Çekirdek dolunca:** Bütün odalarda ses bozulur ve uygulama herkes için yavaşlar.
- **Makineyi 4 çekirdeğe büyütmek** kapasiteyi kabaca 4 katına çıkarır ve hesap PAYG'deyse Oracle'ın ücretsiz sınırının içinde kalır (ücretsiz hesapta sınır artık 2 çekirdek / 12 GB).
  Ses ve veritabanı yükü çekirdeklere dağılıyor: 2 çekirdekte iki dolu oda kayıpsız çalıştı.
- **Bu turda koddaki iki darboğaz giderildi** (aşağıda). Yine de asıl kazanç makineyi büyütmekten gelir.

## Sizden

1. **Oracle'da makineyi 4 OCPU / 24 GB yapın.** En önemli adım bu.
   - Makine birkaç dakika kapanıp açılır. Bunu kullanıcı az olduğu bir saatte yapın.
   - Oracle 2026'da ücretsiz hesabın ARM sınırını **2 çekirdek / 12 GB**'a indirdi. **Kullandıkça öde (PAYG)** hesapta ise ayda 3.000 çekirdek-saat ve 18.000 GB-saat ücretsiz, yani 4 çekirdek / 24 GB bedava kalır. Bu yüzden önce hesap PAYG'ye geçirilir (kart ister, ücretsiz kısım ücretsiz kalır), bir bütçe uyarısı kurulur, sonra makine büyütülür.
   - PAYG hesapta ücretsiz Ampere sınırı toplam tam bu kadar. Hepsini canlıya verirseniz, test sunucusu
     ([`DENETIM.md`](DENETIM.md) Kritik 6) için ücretsiz yer kalmaz; o zaman test sunucusu küçük ve ücretli bir makine
     olur. Önerim: 4 çekirdeğin hepsini canlıya verin.
   - Frankfurt'ta Ampere kapasitesi bazen doluyor. Oracle "out of capacity" derse birkaç saat sonra tekrar deneyin.
2. **Oda kişi sınırı için karar verin.** Odanın seviyesine göre kişi sınırı 50'den 5000'e kadar çıkıyor
   (`server/api/room-rules.mjs`), ama tek makine bunu taşıyamaz.
   - 5000 kişilik bir oda tek başına, 3 kişi konuşurken yaklaşık 9 çekirdek ister, 10 kişi konuşurken yaklaşık 21.
   - **Öneri:** Ses sunucusu ayrı makineye geçene kadar bütün odalara geçici bir üst sınır koyalım: 4 çekirdekte 500
     kişi, panelin Canlı ayarlar sayfasından değiştirilebilir. Bu, yüksek seviyeli odaların ödülünü geçici olarak
     kısar. Karar sizin, işi Claude yapar.

## Ses (LiveKit), tek çekirdek

| Oda | İşlemci (1 çekirdek = %100) | Sonuç |
| --- | --- | --- |
| 10 konuşan + 50 dinleyen | %28 | Kayıpsız |
| 3 konuşan + 200 dinleyen (tipik dolu oda) | ortalama %35, tepe %57 | Kayıpsız, 1,1 GB bellek |
| 10 konuşan + 200 dinleyen | ortalama %84, tepe %99 | Kayıpsız (2000 ses akışı), 856 MB bellek |
| 15 konuşan + 200 dinleyen | %97–100 | %0,06 kayıp, sınırda |
| 2 oda × (10 konuşan + 200 dinleyen) | Doldu | Dinleyicilere sesin yarısı ulaştı, %1,5–2,5 kayıp: **ses bozuk** |
| Aynısı, 2 çekirdekte | %177 | Kayıpsız: çekirdek eklenince kapasite aynı oranda artıyor |

- **Konuşmacılar:** Testteki konuşmacılar hiç susmadan konuşuyor, yani bu en kötü durum. Gerçek bir odada aynı anda
  bir iki kişi konuşur. Sessiz bir mikrofon neredeyse yük getirmez, çünkü uygulama sessizlikte ses göndermiyor.
- **İnternet trafiği:**
  - Dolu bir oda (10 konuşan + 200 dinleyen) saniyede yaklaşık 50 megabit veri gönderiyor. Tipik bir oda yaklaşık
    17 megabit.
  - Oracle'da ayda 10 TB dışarı trafik ücretsiz. Bu kota, gece gündüz dolu bir odayla yaklaşık 18 günde, tipik bir
    odayla yaklaşık 54 günde biter. Aşan kısım ücretlidir.

## Uygulama (API ve veritabanı), tek çekirdek

Her sanal kullanıcı, uygulamanın açık tuttuğu canlı bağlantıyı tutuyor ve ortalama 2,5 saniyede bir istek yapıyor.
İstekler şunlar:
- Oda listesi
- Profil
- Hediye gönderme (gerçek jeton hareketi)
- Sıralama
- Mesaj kutusu
- Ses token'ı

Bu çok hareketli bir kullanıcı. Odada oturan biri dakikada 2–3 istek yapar. Yani tablodaki 500 kullanıcı, odalarda
oturan birkaç bin kişinin uygulama yüküne yakın.

| Kullanıcı | Saniyede istek | Önce: yanıt süresi (yarısı / 100'de 95'i) | Şimdi | İşlemci (şimdi) |
| --- | --- | --- | --- | --- |
| 500 | 200 | 9 ms / 53 ms | 7 ms / 34 ms | %66 |
| 750 | 290 | 74 ms / 339 ms | 15 ms / 135 ms | %89 |
| 1000 | 270 (şimdi 310) | 1,1 sn / 2,2 sn | 0,6 sn / 1,5 sn | %99, tıkalı |

- **Hata ve sınırlar:** Hiç hata olmadı. Test, hız sınırları kapalıyken yapıldı.
- **Tıkalı sunucu:** 1000 kullanıcıda çekirdek dolu. O noktada kodu iyileştirmek yetmez, makine büyümeli.
- **Kayıt hızı:** Sunucu boşken saniyede yaklaşık 100 yeni hesap açılıyor, yük altında 20–50. Reklamla gelen bir kayıt
  dalgasına yeter.
- **Oda değişince gelen ani yük:** Bir oda seviye atladığında, ya da düzeni, etkinliği veya müziği değiştiğinde, içindeki
  bütün telefonlar odayı aynı anda yeniden okuyor. 500 kullanıcının yükü üstüne 200 telefon 1,2 saniyede okudu
  (önce 1,4 saniye). Bu sorun değil. 4 çekirdekte çok daha kısa sürer.
  - **Patron koltuğu (5 Aralık 2026):** koltuktakinin her hediyesi de (süreyi uzatır) bu okumayı başlatıyordu, hızlı bir
    komboda saniyede 10'a kadar: 200 kişilik odada 20 hediyelik kombo 12.000 istek. Artık bir oda en çok 3 saniyede bir
    yeniden okunur (`ROOM_PACKET_MS`): ilk değişiklik hemen, arada gelenler pencerenin sonunda tek seferde. Testte 12
    hediyelik kombo 12 yerine 2 paket. Süren bir kombo yine 3 saniyede bir okuma demek (200 kişilik odada saniyede
    yaklaşık 200 istek); yük testi bu sürümle tekrarlanmadı (bir okumanın maliyeti değişmedi, sayısı azaldı).

### İkisi birlikte (bugünkü canlı sunucu gibi)

Aynı çekirdekte 200 kişilik bir oda (3 konuşan) açıkken uygulama yükü:

| Kullanıcı | Yanıt süresi (yarısı / 100'de 95'i) | Ses | İşlemci (ses + API + veritabanı) |
| --- | --- | --- | --- |
| 250 | 10 ms / 41 ms | Kayıpsız | Yaklaşık %70 |
| 500 | 30 ms / 178 ms (oda yokken 7 ms / 34 ms) | Kayıpsız | Yaklaşık %100, dolu |

Yani bugünkü canlı sunucu, bir dolu oda ve birkaç yüz aktif kullanıcıyla sınırda. Reklamla gelen kalabalıkta ikinci
bir dolu oda ya da daha fazla kullanıcı, uygulamayla birlikte sesi de bozar (yukarıdaki iki odalı satır).

## Bu turda düzeltilenler

1. **Sıralama önbelleği** (`server/api/gifts.mjs`):
   - Sıralama ekranı, dönemdeki bütün hediyeleri baştan topluyordu. Yük altında veritabanının zamanının üçte birinden
     fazlası buna gidiyordu.
   - Bu iş, gönderilen hediye sayısıyla birlikte büyüyor. Dönemde 10 bin hediye varken sorgu 8 ms, 100 bin hediyede
     84 ms, 1 milyon hediyede 0,8 saniye sürüyor. Önbellek olmasaydı, 500 kullanıcı ve dönemde 100 bin hediye olunca
     yalnız bu sorgu çekirdeği doldururdu.
   - Artık her pano 30 saniyede bir okunuyor ve o arada açan herkes aynı sonucu görüyor (`RANKINGS_CACHE_MS`,
     varsayılan 30000). Gönderilen bir hediye sıralamaya en geç 30 saniyede yansır.
2. **Odadaki kişi sayısı** (`server/api/live.mjs`):
   - Oda listesi ve oda sayfası, kişi sayısını ses sunucusundan 10 saniyede bir okuyor.
   - Önceden bu süre dolduğu anda gelen yüzlerce isteğin her biri ses sunucusuna ayrı ayrı soruyordu. Artık hepsi aynı
     okumayı paylaşıyor.

## Oda katkı panosu (5 Aralık 2026)

Odadaki herkesin telefonu odanın Cömertlik/Yankı panosunu okuyor (üst şerit ve açık pano, hediyelerden sonra).
Pano 10 saniye tutuluyordu ama odadaki her hediye onu atıyordu; kalabalık bir odada bu, her hediyede günün (ya da
haftanın) bütün hediyelerinin iki kez (iki taraf) yeniden toplanması demekti. Bir günde 19 bin hediyesi olan bir
odada bir toplama 21–34 ms, haftalık panoda (163 bin hediye) 130–165 ms sürüyor (4,7 milyon hediyelik deneme
veritabanı). Artık ödenen hediye tutulan panoya hemen ekleniyor (`room-contrib.mjs` `noteRoomGift`); pano yalnız süresi
dolunca, dönem bitince ya da adı bilinmeyen biri ilk 50'ye girecekse yeniden okunuyor.

Ölçüm (bugün 20 bin hediyesi olan bir oda, 20 saniye: yarım saniyede bir hediye, 50 ms'de bir üst şerit okuması,
her hediyeden sonra 5 açık pano; makine başka işlerle yüklüyken, ikisi aynı koşulda):

| Sürüm | Hediye | Pano toplaması | Okunan hediye satırı | Okuma süresi (yarısı / 100'de 95'i / en kötü) |
| --- | --- | --- | --- | --- |
| Önce | 40 | 82 | 1,64 milyon | 44,7 ms / 495 ms / 849 ms |
| Sonra | 40 | 7 | 140 bin | 6,6 ms / 31 ms / 107 ms |

## Bir odanın hediyeleri (20 Kasım 2026, Güncelleme 7 incelemesi)

Güncelleme 7'nin ilk halinde odadaki her ücretli hediye, oda sahibinin hesap satırını en başta kilitliyordu (oda XP'si
için). Bu, aynı odadaki hediyelerin baştan sona birbirini beklemesi demekti; sahibin kendi oda işleri (anket, mikrofon
daveti, müzik, yasak, PK) de hediyeleri bekliyor, bazen "Sunucu hatası" (kilitlenme) veriyordu. Düzeltmede oda XP'si
hediye bittikten hemen sonra ayrı bir küçük adımla sahibe ekleniyor (`room-xp-add.mjs`); hediye sahibin satırına hiç
dokunmuyor.

Ölçüm (`room-gifts.mjs`): bir odada 30 kişi, her biri başka birine 15'er hediye, hepsi aynı anda (450 hediye), API tek
çekirdekte, 4 tur:

| Sürüm | Saniyede hediye | Gecikme (yarısı / 100'de 95'i) |
| --- | --- | --- |
| Güncelleme 7'den önce (c15bf45) | 215–259 | 106–129 ms / 164–200 ms |
| Güncelleme 7'nin ilk hali (sahip kilidi) | 103–122 | 228–278 ms / 335–378 ms |
| Düzeltilmiş | 185–288 | 100–130 ms / 124–196 ms (bir turda tek seferlik 732 ms) |

Yani dolu bir odanın hediye kapasitesi yeniden eskisi kadar. Odadaki hediyelerin hâlâ sırayla geçtiği kısım (Patron
koltuğu ve oda roketi satırları) Güncelleme 7'den önceki gibi.

## Muzip hediyeler (20 Kasım 2026)

İz bırakan hediye artık gönderimin içinde iki şeye daha bakıyor:

- alıcının "Kimler profilime iz bırakabilir" seçimi ve göndereni takip edip etmediği (bir indeksli okuma);
- aynı anda tek iz kuralı (kişinin görünen izleri, kişinin satırı zaten kilitliyken; aynı türde yeni iz görünenin
  bitişinden önce bitmez).

Ölçüm için `room-gifts.mjs`'e `--gift k1` eklendi. Bununla Kaka Şakası gönderilir; alıcılar göndereni önce takip eder,
böylece varsayılan "Yalnız takip ettiklerim" kuralı denetlenip geçilir.

Bu makinede ölçüldü: API tek çekirdekte, 30 gönderen × 15 hediye, 4 tur, değişiklikten önce ve sonra arka arkaya.

| Sürüm | Hediye | Saniyede hediye | Gecikme (yarısı / 100'de 95'i) |
| --- | --- | --- | --- |
| Önce (2e70611) | Roket (düz) | 237–288 | 102–115 ms / 124–195 ms |
| Önce (2e70611) | Kaka (iz) | 207–263 | 111–129 ms / 137–329 ms |
| Sonra | Roket (düz) | 235–302 | 95–121 ms / 126–179 ms |
| Sonra | Kaka Şakası (iz) | 238–272 | 110–118 ms / 127–188 ms |

Fark ölçüm gürültüsünün içinde: hediye yolu yavaşlamadı. Hiç hata olmadı.

**İnceleme düzeltmelerinden sonra (aynı gün):** gönderimde engel artık iki kişinin kilidi altında okunuyor (önceden
kilitten önce, işlemin dışında), aynı tür iz kısalmasın diye yeni izin bitişi görünen izden okunuyor. Aynı ölçüm, aynı
makinede arka arkaya (makine bu sefer biraz daha yavaştı; karşılaştırma iki satır arasında):

| Sürüm | Hediye | Saniyede hediye | Gecikme (yarısı / 100'de 95'i) |
| --- | --- | --- | --- |
| Önce (1df0bde) | Roket (düz) | 213–246 | 120–130 ms / 145–215 ms |
| Önce (1df0bde) | Kaka Şakası (iz) | 207–225 | 130–138 ms / 157–207 ms |
| Sonra | Roket (düz) | 210–254 | 114–134 ms / 146–220 ms |
| Sonra | Kaka Şakası (iz) | 207–223 | 129–142 ms / 169–180 ms |

Fark yine gürültünün içinde, hata yok. Kaka ölçümünde her alıcı aynı göndericiden 15 Kaka alıyor, yani ilkinden sonra
hepsi "aynı tür yeniden" yolundan geçiyor.

## Aileler: 10.000 aile (30 Kasım 2026, Aile Faz 6)

Dakikalık aile sayımı (özet, puanlar, haftalık prestij, Birlik Anıtı, hile taraması) 10.000 aile ve 100.000 kişiyle
7–9 saniyeden ~0,7 saniyeye indi; listeler önbellekten 2–3 ms. Ayrıntı ve ne düzeltildiği: [`AILE_FAZ6.md`](AILE_FAZ6.md).
Kendi betiği: `server/infra/loadtest/family-load.mjs` (ayrı bir `similar_…_load` veritabanı, yalnız bu makinede).

## İlişki Merkezi (30 Kasım 2026, İlişki Faz 6)

`rel-load.mjs` her aşamada gerçek hesaplarla çiftler kurar (ücretsiz teklif, kabul). Sonra her kişi ortalama 2 saniyede
bir, Merkez'in yaptığı işlerden birini yapar:
- ilişkimi okur (kalp, bugünkü deneyim, görevler, haftalık sıra, yıldönümleri);
- haftalık sıralamayı açar;
- anıları açar;
- günlük ziyareti yapar;
- partnere mesaj yazar (sohbet İDP'si).

İDP işleyicisi ve sıralamanın dakikalık hesabı üretimdeki gibi çalışır.

Bu makinede ölçüldü (Windows, yerel Postgres, API tek süreç, hız sınırları yüksek), aşama başına 40 saniye:

| Aşama | İstek | Yarısı (p50) | 100'de 95'i (p95) | En yavaş | Hata |
| --- | --- | --- | --- | --- | --- |
| 50 çift, 100 kişi | 1.994 | 11–19 ms | 39–63 ms | 136 ms | 0 |
| 150 çift, 300 kişi | 5.946 | 7–14 ms | 21–30 ms | 77 ms | 1 mesaj |

- Sunucu kaydında hata yok.
- Testten sonra 200 çiftin hepsinin puanı işlenmişti: sohbet, geçerli gün, görev ve ziyaret. İşleyici yük altında geride
  kalmadı.
- İkinci aşama daha hızlı, çünkü ilk aşama önbellekleri ve bağlantıları ısıtmıştı.
- Tek hata 1.782 mesajdan biriydi. Betik hatanın nedenini yazmıyor.
- Betik ilk çalıştırmada iki şeyde düzeltildi: cihaz anahtarı 32 karakterden kısaydı; hız sınırının yükseltilmesi gerekiyordu
  (aşağıdaki komut).

## Hazır sorgular (5 Aralık 2026)

Bu makinede ölçüldü (`scenario-load.mjs`: 150, sonra 300 çok aktif kullanıcı, her biri ortalama 2,5 saniyede bir istek;
her aşama 60 saniye; Postgres'in kendi sayaçları ve işlemci süresi).

- **Bulunan:** Veritabanının işinin çoğu sorguları çalıştırmak değil, her seferinde yeniden planlamaktı. Aynı testte
  planlama 28 saniye, çalıştırma yaklaşık 10 saniye sürdü. Her istekte çalışan giriş ve ceza kontrolü bile planlamayla 3–6 kat pahalıydı.
- **Yapılan:** Sık çalışan sorgular her veritabanı bağlantısında bir kez hazırlanıyor, planları saklanıyor
  (`server/api/core.mjs`). Tek kişilik okumalar (profil, kart, gizlilik, Cömertlik puanı) planı saklanacak biçimde
  yazıldı.

| Aynı test | Önce | Sonra |
| --- | --- | --- |
| Veritabanının işlemci süresi | 60 sn | 22 sn (%64 az) |
| Planlama | 28 sn | 2 sn |
| 300 kullanıcıda yanıt süresi (yarısı / 100'de 95'i / 100'de 99'u) | 7 / 16 / 21 ms | 4 / 11 / 18 ms |
| API belleği | 186 MB | 159 MB |

- Yanıt süreleri makine boşken ölçüldü. Sonraki ölçümde makinede başka işler de vardı; işlemci süresi yine aynı
  çıktı, yanıt süreleri o yüzden karşılaştırılmadı.
- Her veritabanı bağlantısı birkaç MB fazla bellek tutuyor (10 bağlantıda toplam ~45 MB). 6 GB'lık makinede sorun değil.
- Beklenmedik bir sorunda `.env` dosyasına `PG_PREPARE=0` yazılıp API yeniden başlatılır; her şey eskisi gibi çalışır.
- Kalan en pahalı okumalar: oda listesi (30 odada ~1 ms) ve mesaj kutusu (~1 ms). Şimdilik sorun değil.

### Saklanan planlar: çok yoğun hesaplarda yavaşlama denetimi

Saklanan plan "ortalama" bir kişiye göre yapılır. Bir kişinin yüz binlerce satırı varsa (çok hediye alan yayıncı, çok
takipçili hesap, Jeton Noktası'nın defteri) aynı plan o kişi için çok yavaş kalabilir. Bu yüzden API'nin bütün
sorguları ayrıca ölçüldü:

- Sunucu testlerinin çalıştırdığı 2.381 farklı sorgu toplandı.
- Bir yıllık başarılı bir uygulama gibi, bazı hesapları aşırı yoğun bir test veritabanı kuruldu: 200 bin kullanıcı,
  3 milyon hediye, 7 milyon defter satırı, 165 bin takipçili hesap.
- Her sorgu yoğun ve sıradan hesaplarla, saklanan planla ve her seferinde yeniden yapılan planla ölçüldü.

| Sonuç | Sorgu |
| --- | --- |
| Saklanan planla sorunsuz | 2.320 |
| Yoğun hesapta saklanan planla 4 ile 4.000 kat yavaş | 61 |
| Bunlardan, sıradan kullanımda da yavaş plana düşen | 12 (biri saatlik para denetiminin sorgusu: dakikalarca sürebilirdi) |

- Bu 61 sorgu "her çağrıda planla" diye işaretlendi (`PLAN_PER_CALL`): onlar için her şey bu değişiklikten önceki
  gibi. 5'i bu turdaki başka düzeltmelerle zaten yeniden yazılmıştı. Bir test işaretlerin kalktığını yakalar.
- Turun bütün düzeltmelerinden sonra yeni ya da değişen 342 sorgu yeniden ölçüldü: biri daha işaretlendi (bir
  hayranın bir yayıncıya son hediyesi). Oda listesi yalnız 3.000 kişiyi engellemiş bir hesapta yavaşlıyor (26 yerine
  88 ms); gerçekte kullanıcıların %99'u en çok 4 kişiyi engelliyor. Her telefon listeyi 6 saniyede bir okuduğu için
  her çağrıda planlamak herkese pahalıya gelirdi; oda listesi saklanan planla bırakıldı.
- Ölçüm sırasında birkaç düzeltmede ayrı ayrı görülen bir şey de giderildi: Postgres pahalı görünen bir sorguyu her
  çalıştırmada derliyordu (JIT) ve bu, sorgu başına 1–3 saniyeye mal oluyordu. API bağlantılarında kapalı (`PG_JIT=1`
  açar).
- **Sonraki iş:** 161 sorgu bu büyük veride hangi planla olursa olsun yavaş (çoğu yönetim raporu, veri kopyası ve
  dakikalık işler). Kullanıcı büyüdükçe sırayla ele alınmalı. Liste ölçüm aracının çıktısında.
- Yeni ya da değişen sorgular için ölçüm tekrarlanabilir: araç ve veriyi kuran betikler
  `server/infra/loadtest/plan-audit/` klasöründe (canlı sunucuya karşı asla).

## Ban kontrolü (5 Aralık 2026)

- **Bulunan:** Her istekte çalışan ban kontrolü (hesap banı ve cihaz banı), verilmiş bütün cezaları baştan sona
  okuyordu. Cezalar hiç silinmiyor, süresi biten susturmalar da kayıtta kalıyor; telefonların hemen hepsi cihazını
  bildirdiği için bu okuma her istekte oluyordu. Aylarca oda yönetimi birikince her istek ağırlaşacaktı: 208 bin cezalık
  bir denemede kontrol başına yaklaşık 600 sayfa okunuyor, 4–8 ms sürüyordu. Girişsiz `POST /api/devices/check` de
  aynı okumayı yaptırıyordu.
- **Yapılan:** Kontrol ikiye bölündü: hesabın banı ve cihazın banı ayrı ayrı, doğrudan aranıyor (`server/api/core.mjs`
  `liveBan`). Aynı denemede 5–12 sayfa, 0,1–0,2 ms; ceza sayısı arttıkça da artmıyor. Cevap aynı, uygulamada değişen
  bir şey yok.

## Anlar › Önerilen (5 Aralık 2026)

- **Bulunan:** Uygulama Anlar'ı Önerilen sekmesinde açıyor. Bu sekme her açılışta, her okuyan için son 7 günün bütün
  anlarının beğeni ve yorumlarını baştan sayıyordu. Tablo her gün büyüdüğü için iş de büyüyordu.
- **Yapılan:** Sıra herkes için bir kez hesaplanıyor ve Sıralama panoları gibi 30 saniye saklanıyor
  (`RANKINGS_CACHE_MS`, `server/api/moments.mjs`). Her okuyan bu sıradan kendi sayfasını alıyor; engeli, silinen an ve
  banlanan yazar o anda düşüyor. Son 7 günün anları için bir dizin eklendi (göç 223).
- Bir beğeni, yorum ya da yeni an Önerilen'in sırasına en geç 30 saniyede yansır; kartlardaki sayılar her açılışta
  güncel.

Ölçüm: deneme verisi (300 bin an, son 7 günde 17,5 bin; 1,5 milyon beğeni, 150 bin yorum), bu makinede, makine başka
işlerle çok yüklüyken. Rakamlar o yüzden yüksek; önce ile sonra arasındaki fark doğru.

| Aynı veri | Önce | Sonra |
| --- | --- | --- |
| Önerilen açılışı, bütün istek (yarısı) | 2,8 sn | 0,08 sn |
| Önerilen, bir konu seçili (yarısı) | 2,6 sn | 0,03 sn |
| Veritabanında okuyan başına iş | 1,2–2,3 sn (Postgres'in derleyicisi açıkken 3–5 sn) | ~2 ms |
| Sıralamanın kendisi (30 saniyede bir, konu başına) | her açılışta | 0,2–0,9 sn |
| Karşılaştırma: Son sekmesi | 0,03 sn | 0,03 sn |

## Oda listesi ve susturmalar: büyüyen tablolar (5 Aralık 2026)

Yük testi 30 odayla ve boş tablolarla çalışıyordu; bu iki sorun ancak gerçek bir yılın verisiyle görünür. Bu makinede,
ayrı bir veritabanında ölçüldü: 30 bin kişi, 2.000 açık oda, 133 bin mağaza eşyası (100 bini süresiz), 154 bin yaptırım
(çoğu süresi bitmiş susturma).

- **Bulunan:**
  - **Oda listesi** (Odalar sekmesi açık her telefon 6 saniyede bir okur), her oda için "sahibi bu arka planı süresiz
    aldı mı" diye soruyordu. Oda çok olunca veritabanı bunu her okumada herkesin bütün süresiz eşyalarını (çerçeve,
    giriş, araç, ödüller) baştan okuyarak cevaplıyordu. Verilen her eşyayla büyüyen bir iş.
  - **Odanın susturma listesi** (oda sahibinin ve yöneticilerin telefonu dakikada bir okur) ve dakikada bir çalışan iki
    tarama (süresi biten susturmalar, yeni hesap banları), bütün yaptırım tablosunu baştan okuyordu. Süresi biten
    susturma tabloda kalıyor; tablo hep büyüyor.
  - Her istekte yapılan ban kontrolü de cihaz banlarını ararken aynı tablonun büyük bir dizinini baştan okuyordu.
- **Yapılan:** Oda listesindeki soru oda başına tek bir dizin okumasına çevrildi (`rooms.mjs`). Yaptırım tablosuna üç
  dizin eklendi (`225_sanction_reads`): oda ve bitiş, bitiş, tür ve başlangıç. Ban kontrolü de bunlardan birini kullanıyor.
- Görünen hiçbir şey değişmedi: telefonlar, panel ve eski APK'lar aynı cevapları alır.

| Veritabanında, bir okuma | Önce | Sonra |
| --- | --- | --- |
| Oda listesi (2.000 açık odada ilk 100) | 200–300 ms | 106–144 ms |
| Odanın susturma listesi (6.000 eski susturması olan oda) | 46–69 ms | 0,15 ms |
| Ban kontrolü (her istekte) | 7–38 ms | 0,06 ms |
| Süresi biten susturma taraması (dakikada bir) | 44–57 ms | 0,03 ms |
| Yeni ban taraması (dakikada bir) | 43 ms | 0,04 ms |

- Makinede aynı anda başka işler de çalışıyordu (4 çekirdekte yük 25); sayılar yalnız önce/sonra karşılaştırması
  içindir, boş makinede hepsi birkaç kat kısa sürer. API'nin içinden, istekler arka arkaya: oda listesi yarısı
  196–220 ms → 147–156 ms, susturma listesi 66 ms → 17 ms.
- **Kalan:** Oda listesinin geri kalanı (her açık odadaki kişileri saymak, sıralamak) açık oda sayısıyla büyür; 2.000
  odada hâlâ pahalı. Açık oda sayısı yüzleri geçince liste kısa bir önbelleğe ya da özet tabloya alınmalı (Claude).
- Yük testi (`scenario-load.mjs`) bu değişiklikle tekrarlanmadı: makine paylaşımlıydı. Boş bir makinede, çok odayla
  (`--rooms 500`) tekrarlanmalı.

## Otomatik mesaj eşleştirmesi (5 Aralık 2026)

Eşleştirme dakikada bir çalışır ([`OTOMATIK_MESAJ.md`](OTOMATIK_MESAJ.md)). Sırası gelen yayıncılara aday erkek
ararken son 24 saatte uygulamaya girmiş **her erkeği tek tek** denetliyordu (yayıncı mı, otomatik mesaj alıyor mu, az
önce mesaj almış mı, şu an sohbette mi), sonra en iyi 500'ü seçiyordu. Üstüne Postgres bu denetimleri her seferinde
önce derliyordu (JIT); derleme okumanın kendisinden uzun sürüyordu.

Bu makinede ölçüldü: ayrı bir deneme veritabanı; 200.000 hesap, günde 55.000 kişi (37.000 erkek), 5.000 çevrimiçi,
2 milyon mesaj, bir aylık otomatik mesaj. Makinede başka işler de vardı, bu yüzden süre değil veritabanının okuma
başına işlemci süresi karşılaştırıldı.

| Okuma (dakikada bir) | Önce | Sonra |
| --- | --- | --- |
| Aday erkekler | 2,9 sn (derlemesiz 1,4 sn) | 0,1–0,2 sn |
| Ücretsiz başlangıç için kadınlar | 2,1 sn | 0,5 sn |
| Sırası gelen yayıncılar | 0,2 sn | 0,05 sn |

- **Ne değişti:** Erkekler önce sıraya giriyor (çevrimiçi olanlar, sonra en yeni hesap), denetim bu sırayla yalnız 500
  kişi bulunana kadar sürüyor. Bu üç okuma derlemesiz çalışıyor. Seçilen kişiler aynı: deneme verisinde eski ve yeni
  okuma aynı 500 kişiyi aynı sırayla verdi.
- **Erken dönem:** Otomatik mesaj tablosu küçükken eski okuma, her erkek için son saatlerin bütün gönderimlerine tek
  tek bakıyordu (bir okumada 19 milyon karşılaştırma, derlemesiz 1,8 sn). Yeni okumada bu yok (0,2 sn).
- **Kalan:** Ücretsiz başlangıç için kadınlar okuması, rastgele seçim yaptığı için son 24 saatin bütün kadınlarına hâlâ
  bakıyor. Kullanıcı artınca aynı yolla küçültülebilir.
- Tekrar ölçmek için `auto-chat-load.mjs` (aşağıda).

## Cilveli Mod okumaları (5 Aralık 2026)

Cilveli Mod açık bir odada her telefon her hediyeyi duyar. Eski APK'lar her hediyeden 0,8 saniye sonra, hepsi aynı
anda (arka plandayken bile) değerleri sorar. Sunucu cevabı 2 saniye saklıyordu, ama ilk okuma bitene kadar gelen her
istek veritabanına ayrıca gidiyordu. Artık süren okumayı bekliyorlar (`server/api/cilve.mjs`); yeni APK ayrıca okumalarını
PK puanı gibi aralıyor ([`DURUM_LISTESI.md`](DURUM_LISTESI.md) › Cilveli Mod).

Ölçüm (`cilve-load.mjs`): bu makinede, API tek çekirdekte, 200 dinleyici. Her hediyeden 800 ms sonra 200'ü aynı anda
okur; 10 hediye (2 sn'de bir) ya da 20 hediye (yarım saniyede bir). Önce = `9bcaca8`, sonra = düzeltme; arka arkaya,
ikinci turda sıra ters.

| Senaryo | Sürüm | İstek | Veritabanı okuması | Gecikme (yarısı / 100'de 95'i / en çok) | Hata, eski cevap |
| --- | --- | --- | --- | --- | --- |
| 2 sn'de bir hediye, 1. tur | Önce | 2000 | 1878 | 350 / 856 / 1031 ms | 0, 0 |
| 2 sn'de bir hediye, 1. tur | Sonra | 2000 | 10 | 127 / 363 / 450 ms | 0, 0 |
| 2 sn'de bir hediye, 2. tur (sonra önce) | Sonra | 2000 | 10 | 126 / 233 / 258 ms | 0, 0 |
| 2 sn'de bir hediye, 2. tur | Önce | 2000 | 1964 | 171 / 338 / 362 ms | 0, 0 |
| Yarım saniyede bir hediye | Önce | 4000 | 2851 | 194 / 369 / 454 ms | 0, 0 |
| Yarım saniyede bir hediye | Sonra | 4000 | 19 | 77 / 142 / 273 ms | 0, 0 |

- Veritabanı her hediyede odanın değerlerini bir kez okuyor (önce: hemen her telefon için bir kez).
- Gecikme her turda düştü, ama makinede başka işler de vardı; asıl ölçü veritabanı okuması.
- Her istek hâlâ giriş kontrolünü (oturum) ödüyor; saklanan cevap için oda artık aranmıyor.
- "Eski cevap" bu ölçümde iki sürümde de çıkmadı: önceki sürümdeki hata (bir hediye ya da modun kapanması sırasında
  süren okumanın eski değeri saklaması) dar bir anda oluyor. Onu `server/api/test/cilve-cache.test.mjs` kilitle tutup
  gösteriyor.
## Sonra: büyürken

- **Ses sunucusuna koruma sınırı (Claude, makine büyüyünce):**
  - LiveKit dolmaya yaklaşınca yeni gelenleri geri çevirebiliyor (`livekit.yaml` → `limit.bytes_per_sec`). Böylece bir
    oda fazla kalabalıklaşınca herkesin sesi bozulmaz, yalnız yeni gelen "dolu" görür.
  - Bu değer makinenin çekirdek sayısına göre ayarlanır.
  - Canlıdaki `livekit.yaml` dağıtımla güncellenmiyor, makinede bir kez elle değiştirilir.
- **API'yi birden çok süreçle çalıştırmak (Claude):**
  - API tek bir Node süreci ve en çok bir çekirdek kullanabiliyor. 1000 kullanıcıda çekirdeğin dörtte birini kullandı.
  - Yani tek süreç yaklaşık 3000–4000 çok aktif kullanıcıya kadar yeter. Sonrası için birden çok süreç gerekir.
- **Ses sunucusunu ayırmak:** LiveKit ayrı bir makineye ya da LiveKit Cloud'a, sonra veritabanı da ayrı bir makineye
  taşınır ([`DENETIM.md`](DENETIM.md) Kritik 2).
- **Sıralamanın günlük toplamı (Claude):** Ayda milyonlarca hediye olunca, sıralama tek tek hediyelerden değil, günlük
  toplamlardan okunmalı.
- **Anlar'ın sayaçları (Claude):** Haftada on binlerce an olunca Önerilen'in 30 saniyelik sıralaması da pahalanır
  (17,5 bin anda 0,2–0,9 sn). O zaman her anın beğeni ve yorum sayısı kendi satırında tutulmalı.
- **Hız sınırları:**
  - IP başına dakikada 600 istek ve 20 giriş sınırı var.
  - Aynı internet bağlantısını paylaşan kişiler (yurt, kafe, bazı mobil operatörler) birlikte sayılır. Bu sınır
    yaklaşık 25 çok aktif kişiye kadar sorun çıkarmaz.
  - Reklamdan sonra API kaydındaki 429 hatalarına bakılır, gerekirse `RATE_IP` yükseltilir.
- **Gerçek makinede ölçüm:** Makine büyüyünce, yayından önce (sunucu hâlâ test modundayken) aynı test canlı makineye
  karşı bir kez çalıştırılmalı. En doğru sayıyı bu verir. Bunun için testin GitHub Actions'tan çalışacak şekilde
  hazırlanması gerekir, çünkü Claude'un çalıştığı ortamdan ses bağlantısı kurulamıyor.

## Testi tekrar çalıştırmak

Araçlar `server/infra/loadtest/` klasöründe. **Canlı sunucuya karşı çalıştırmayın.** Araçlar gerçek hesaplar açar
ve sunucuyu bilerek doldurur.

| Dosya | Ne yapar |
| --- | --- |
| `build-tools.sh` | Canlıdakiyle aynı sürüm LiveKit'i ve yükü veren `lk` aracını kurar. Go ve ffmpeg gerekir. `lk`'nin içindeki örnek ses dosyaları gerçek ses olmadığı için yerlerine konuşma gibi ses koyar. |
| `livekit-load.py` | Oda başına N konuşan ve M dinleyen oluşturur. Ses sunucusunun işlemci ve bellek kullanımını, her dinleyiciye ulaşan sesi ve kaybı yazar. |
| `api-load.mjs` | Sanal kullanıcılarla API'yi kademe kademe yükler. Her kademede gecikmeyi, hataları ve API ile veritabanının işlemci kullanımını yazar. `--burst` ile odanın aynı anda yeniden okunmasını da dener. |
| `room-gifts.mjs` | Tek bir odada çok kişinin aynı anda hediye göndermesi: `--senders` kişi, her biri başka birine `--gifts` hediye, `--rounds` tur. Her turun süresini, saniyede kaç hediye geçtiğini, gecikmeyi ve hataları yazar. Odadaki hediye yolunu değiştiren her işten sonra, önceki sürümle karşılaştırarak çalıştırılır. |
| `auto-chat-load.mjs` | Otomatik mesaj eşleştirmesi: kendi deneme veritabanını (`similar_…_load`) kalabalık bir günün kişileriyle doldurur (`--users`, günde `--day`, çevrimiçi `--online`), aday erkekler okumasının ve bütün eşleştirme turlarının süresini yazar. Kendi API'sini açar, başka veritabanına dokunmaz. Eşleştirmeyi değiştiren her işten sonra çalıştırılır. |

| `cilve-load.mjs` | Cilveli Mod açık bir oda: `--every` ms'de bir hediye, her hediyeden `--delay` ms (800) sonra `--readers` kişi değerleri aynı anda okur (eski APK'lar böyle okur). Her hediye için gecikmeyi, hataları ve ödenmiş bir hediyeyi göstermeyen ("eski") cevapları yazar; `--pgdb` ile veritabanının odanın değerlerini kaç kez okuduğunu da. `server/api/cilve.mjs`'i ya da odadaki hediye duyurusunu değiştiren her işten sonra önceki sürümle karşılaştırılır. |

Örnek (sunucu çekirdek 0'da, yükü veren araçlar 1–3'te):

```sh
server/infra/loadtest/build-tools.sh ./tools
taskset -c 0 ./tools/livekit-server --config livekit.yaml &        # keys: yuk: <secret>
LK=./tools/lk LIVEKIT_API_KEY=yuk LIVEKIT_API_SECRET=<secret> python3 server/infra/loadtest/livekit-load.py oda 3 200 1 60

# API: ALLOW_DEV_AUTH=1 ALLOW_TEST_TOPUP=1 ROOM_OPEN_GATE=0 (yeni hesaplar oda açabilsin), hız sınırları yüksek
# (RATE_IP, RATE_AUTH, RATE_ALL), çekirdek 0'da
taskset -c 1-3 node server/infra/loadtest/api-load.mjs --base http://127.0.0.1:7890 --stages 250,500,750,1000 \
  --seconds 45 --burst 200 --api-pid <API süreci>

# İlişki Merkezi (aynı API; Canlı ayarlar › İlişki › Hesabın en az yaşı 0, yeni hesaplar teklif edebilsin)
node server/infra/loadtest/rel-load.mjs --base http://127.0.0.1:7890 --stages 50,150 --seconds 40

# Bir odanın hediyeleri (aynı API, TEST_TOPUP_DAILY yüksek)
taskset -c 1-3 node server/infra/loadtest/room-gifts.mjs --base http://127.0.0.1:7890 --senders 30 --gifts 15 --rounds 4

# Otomatik mesaj eşleştirmesi (kendi veritabanı ve API'si; ilk doldurma birkaç dakika)
PGHOST=127.0.0.1 POSTGRES_USER=postgres POSTGRES_PASSWORD=<şifre> node server/infra/loadtest/auto-chat-load.mjs \
  --users 200000 --day 55000 --online 5000 --runs 3 --rounds 3


# Cilveli Mod okumaları (aynı API; --pgdb: API'nin bu makinedeki veritabanı, POSTGRES_USER / POSTGRES_PASSWORD ortamdan)
taskset -c 1-3 node server/infra/loadtest/cilve-load.mjs --base http://127.0.0.1:7890 --readers 200 --gifts 10 \
  --every 2000 --pgdb <veritabanı>
```
