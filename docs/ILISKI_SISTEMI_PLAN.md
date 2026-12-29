# İlişki sistemi: bugün ne var, ne yapılacak (Faz 0)

Sahiplerin 29 Kasım 2026 şartnamesi: "SIMILARCLUB — MASTER RELATIONSHIP SYSTEM v1.0". Bütün sayılarıyla saklanmış hali repo dışında, `ILISKI_SISTEMI_SARTNAME.md` dosyasında.

Bu belge kod yazmadan önceki incelemedir. Bugünkü **Bağlar › Çift** sisteminde neyin çalıştığını, neyin eksik olduğunu ve şartnameyle neyin çeliştiğini anlatır. Sonda fazlar ve **11 karar** var; sahipler 29 Kasım'da önerilerle onayladı (madde 1 ve 5 canlı verilere göre düzeltildi).

**Canlı sunucudan doğrulama (29 Kasım).** Koddaki değerlerin bir kısmı panelden değiştirilmiş. Canlı katalogdan okunan gerçek durum:

- Çift bağını başlatan hediye **Kalbim Seninle** (`bag-cift`): 4.999 jeton, kendi ikonu ve 8 saniyelik videosu var, Çift rafında. Uygulamanın içindeki eski adı "Bağ Yüzüğü" (5.000); panel adı ve fiyatı ezer.
- Canlıda **Çift sınırı 5**: bir kişinin aynı anda 5'e kadar Çift bağı olabiliyor.
- Diğer 7 bağ türü (Kanka Kilidi, Kardeşlik Bağı, Can Bacım, Can Ağabey, Ablamın Işığı, Yenge Bizden Biri, Enişte Makamı) 22 Kasım'dan beri **Yakında**: yeni istek gönderilemiyor, kurulmuş olanlar sürüyor.
- Çift rafında yüzük benzeri iki hediye daha var: **Nişan Yüzüğü** (2.999, panelde eklenmiş) ve **Evlilik Teklifi** (7.499).
- Gece düşüşü ve diğer bağ sayıları canlıda da kodun varsayılanları.

Ekran taslakları `docs/iliski-tasarim/` klasöründe. Uygulamanın kendi renkleri ve görselleriyle hazırlandı. Kaynağı `ekranlar.html`; örnek isimler ve sayılar uydurmadır.

## Kısaca

- **Temel hazır.** Çift bağı bugün zaten bir ilişki kaydı:
  - teklif, kabul, ret, geri çekme ve bitirme var;
  - jeton bekletilir ve iade edilir;
  - engel ve hesap silme ilişkiyi bitirir;
  - odada mikrofon çizgisi ve birlikte giriş var.
- Şartnamenin büyük kısmı bunun **üstüne** kurulur. Yeni bir ilişki tablosu açılmaz, mevcut kayıtlar ve satın alınmış yüzükler korunur.
- **Ana çelişki:** bugün Çift puanı hediyesiz her gece düşüyor ve 30 gün hediye gitmezse bağ kendiliğinden bitiyor. Şartname "seviye hareketsizlikten düşmez" diyor. İlişki'de ikisi de kalkacak.
- **Hiç olmayanlar:**
  - 10 Kalp Seviyesi ve kalp tasarımları;
  - İlişki Deneyimi Puanı (İDP) motoru;
  - gerçek zamanlı kalp değişimi ve seviye atlama kutlaması;
  - İlişki Merkezi;
  - çift sıralamaları;
  - görevler, anılar, yıldönümleri;
  - yüzük koleksiyonu;
  - ilişkiye özel gizlilik ayarları;
  - panelde istatistik ve kayıt inceleme.
- "Bitti" sayılması için gereken üç şey (İDP ile seviye yükselir, kalp iki profilde canlı değişir, sıralamalar gerçek veriden hesaplanır) **Faz 2 ve Faz 3** ile gelir.

## Bugün ne var: envanter

✅ çalışıyor, korunur · 🟡 var ama eksik · ⚠️ şartnameyle çelişiyor · 🔴 yok

| Şartnamede | Bugün | Durum |
|---|---|---|
| Teklif, karşılıklı onay | Profilde Bağ kur › Çift ya da odada Çift rafından. Kalbim Seninle (4.999 jeton) zorunlu, jeton bekletilir. Kabul, ret, geri çekme var. 3 gün geçerli. | 🟡 Ücretsiz teklif, hediye seçimi, teklif mesajı yok; süre 24 saat değil |
| Durumlar (bekleyen, aktif, ret, iptal, süresi doldu, bitti) | Hepsi var: `pending / active / refused / withdrawn / expired / ended` | ✅ |
| Tek aktif romantik ilişki | Canlıda Çift sınırı **5**. Kuralı yalnız sunucu kodu uyguluyor. | ⚠️ Veritabanı kilidi eklenecek, İlişki 1'e sabitlenecek (birden çok Çift'i olanlar için karar 5) |
| Başka bağ türleri | Kardeş, Bacı, Ağabey, Abla, Yenge, Enişte, Kanka (kişi başına 1000); 22 Kasım'dan beri Yakında | ✅ Aynen kalır |
| Engel, hesap silme | Engel bağı sessizce bitirir. Silinen hesabın bağı biter, bekleyen isteğin jetonu iade edilir. | ✅ |
| Jeton rezervasyonu ve iadesi | Var. Satın alma iadesinde bekleyen istek iptal olur. Kilit sırası testli. | ✅ |
| Bitirme | İki taraf da tek başına, ücretsiz bitirebilir. Sonra 7 gün bekleme var. | 🟡 "Ne olacak" önizlemesi yok |
| Puan | Bağ puanı = karşılıklı hediye jetonu / 100 + yanıt başına 1 puan (günde en çok 10) − gece düşüşü | 🔴 İDP'nin 10 kaynağından yalnız 2'si var |
| Seviye düşmez | Hediyesiz her gece %10 (en az 10 puan) düşüyor; 30 gün hediyesiz bağ bitiyor | ⚠️ İlişki'de kalkacak |
| 10 Kalp Seviyesi | Bağ seviyesi Lv1–20, başka basamaklarla (Lv20 = 45.000 puan) | 🔴 Yeni tablo |
| İki fotoğraf arasında kalp | Bağlar satırında iki fotoğraf arasında yüzük resmi ve halka var; panelden seviye seviye görsel yüklenebiliyor | 🟡 Kalp değil yüzük; 10 kalp tasarımı yok |
| Gerçek zamanlı güncelleme | Seviye değişince yalnız SimilarClub Sistem'e mesaj gidiyor; açık ekran kendini yenilemiyor | 🔴 |
| Seviye atlama kutlaması | Yok; yalnız "+N bağ puanı" yazısı | 🔴 |
| İlişki Merkezi | Yok. Canlıda "Kabile › İlişki" Aile çiftlerini, demoda örnek "Uyum Köşesi"ni gösteriyor. | 🔴 |
| Sıralamalar (haftalık, aylık, tüm zamanlar, yükselen) | Çiftler için yok | 🔴 |
| Görevler, anılar, yıldönümleri, Bizim Hikâyemiz | Yok | 🔴 |
| Yüzük koleksiyonu | Teklif hediyesi tek (Kalbim Seninle). Nişan Yüzüğü ve Evlilik Teklifi Çift rafında sıradan hediye. Mağaza ve envanterde yüzük türü yok. | 🔴 |
| Çift mikrofon efekti | Bağ Lv1'den, yalnız aynı sırada yan yana iki koltukta | ✅ Yine yalnız yan yana (sahipler, 30 Kasım); Lv4'ten seviyenin görünüşüyle |
| Çift giriş animasyonu | Bağ Lv8'den, 20 saniye içinde birlikte girişte | 🟡 Lv5, 30 saniye, 5 dakika bekleme |
| Partner mesaj balonu | Bağ Lv10'da | 🟡 Lv2'ye iner |
| İlişki Hediyeleri kategorisi | Bağ hediyesi tekrar gönderilebiliyor; ayrı kategori yok | 🔴 |
| Gizlilik | Tek anahtar: "bağlarımı gizle" | ⚠️ Bir partner gizleyince ilişki diğerinin profilinde görünmeye devam ediyor; 8 ayar yok |
| Hediye iptal edilince puan düzeltme | Hediye iptal yolu yok. Satın alma iadesi bağ puanını düşürmüyor. | 🔴 |
| Admin paneli | Yalnız Bağ işaretleri (görsel yükleme) ve Canlı ayarlar › Bağlar | 🔴 İstatistik, kayıt inceleme, puan yönetimi yok |

**İnceleme sırasında çıkan diğer noktalar:**

- **Sohbet Kalbi ayrı bir şey.** Birebir sohbetteki "Sohbet Kalbi Lv0–10" herhangi iki kişi arasındadır ve arama açar. Adı ve turkuaz rengi zaten ayrı (18 Kasım kararınız). Kalp Seviyesi yalnız İlişki'nin olacak; ikisi karışmaz.
- **Profildeki "İlişki Duvarı" yanlış bağı gösterebiliyor.** En yüksek seviyeli bağı gösteriyor, bu bir Kanka bağı da olabiliyor. Faz 1'de yalnız İlişki'yi gösterecek.
- **Profildeki "İlişki Durumu" serbest metin.** Biri ilişkideyken "Bekar" yazabiliyor. Öneri: aktif ilişki varsa bu alan kendiliğinden "İlişkisi var" görünsün.
- **Sunucu kimin konuştuğunu duymuyor.** LiveKit yalnız mikrofonun açık mı kapalı mı olduğunu söyler. Konuşma süresini yalnız telefonlar bildiriyor (Oda sıralamasındaki gibi). Karar 8.
- **Ortak ücretsiz oyun için kaynak yok.** Yerleşik oyunlar 28 Kasım'dan beri kapalı. Bu satır bir oyun sağlayıcı bağlanınca açılır.
- **Ortak oda süresi güvenilir.** İki partnerin aynı odada olduğu, sunucunun her dakika LiveKit'ten okuduğu katılımcı listesinden doğrulanır; Oda sıralaması da aynı tiki kullanıyor.

## Mevcut Çiftler nasıl taşınır (kimse bir şey kaybetmez)

- Her aktif Çift bağı **aynı kayıtla** İlişki olur. Kimliği, başlangıç tarihi, yüzüğü ve hediye geçmişi kalır; gün sayacı kabul gününden sayar.
- **Önerilen taşıma (karar 5):** puanın birimi aynı (100 jeton = 1 puan).
  - İDP = birbirinize gönderdiğiniz jeton / 100 + sohbet puanınız.
  - Gece düşüşünün aldığı puan **geri verilir**.

| Bugün (bağ seviyesi) | Taşınınca (Kalp Seviyesi) |
|---|---|
| Çift Lv5 · 100 puan | Lv1 İlk Kıvılcım · 100 İDP |
| Çift Lv10 · 2.000 puan | Lv3 Gönül Bağı · 2.000 İDP |
| Çift Lv15 · 12.000 puan | Lv5 Derin Bağ · 12.000 İDP |
| Çift Lv20 · 45.000 puan | Lv6 Kristal Kalp · 45.000 İDP |

- Seviye numarası küçülür, çünkü 20'lik ölçek 10'luk olur. Puan aynı kalır.
- Bugün açılmış ödüller, yeni seviye o hakkı açana kadar **korunur**: Lv6 çerçevesi, Lv8 birlikte giriş, Lv10 balon.
- Her çifte bir kez SimilarClub Sistem'den açıklama gider.
- **Eski APK'lar:**
  - Bağlar sekmesindeki Çift satırını eskisi gibi görür; puan artık düşmez.
  - Teklif gönderme, kabul ve bitirme eskisi gibi çalışır.
  - Kalp, Merkez ve sıralama yalnız yeni APK'da görünür.

## Ekranlar

| | |
|---|---|
| ![Profilde İlişki kartı](iliski-tasarim/profil.jpg) | ![Teklif gönder](iliski-tasarim/teklif.jpg) |
| **1 · Profilde İlişki kartı.** İki fotoğraf, ortada seviyenin kalbi, gün sayısı, ilerleme, İlişki Merkezi. İki profil aynı kaydı gösterir. | **2 · Teklif.** Teklif hediyesi seçilir (ilki ücretsiz; diğerleri Çift rafındaki gerçek hediyeler), mesaj yazılır, koşullar ve maliyet görünür. |
| ![Teklif geldi](iliski-tasarim/gelen.jpg) | ![İlişki Merkezi](iliski-tasarim/merkez.jpg) |
| **3 · Teklif geldi.** Kalbim Seninle ile gelen teklif; 24 saatlik süre; kabulde ilişki tek işlemde kurulur. | **4 · İlişki Merkezi.** Kalp, İDP, sonraki seviyenin hakları, hızlı erişim, iki partnerin katkısıyla görevler. |
| ![Seviye atlama](iliski-tasarim/seviye.jpg) | ![Kalp seviyeleri](iliski-tasarim/kalpler.jpg) |
| **5 · Seviye atlama.** İki telefonda aynı anda, bir kez oynar; geçilebilir. | **6 · 10 Kalp Seviyesi.** Şartnamenin eşikleri ve hakları; kalpler taslak çizimdir. |
| ![Sıralama](iliski-tasarim/siralama.jpg) | ![Odada](iliski-tasarim/oda.jpg) |
| **7 · Sıralama.** Altın, gümüş, bronz podyum; puan 100 üzerinden; kendi sıranız altta sabit. | **8 · Odada.** Koltuklar arasında seviyenin mikrofon bağlantısı ve birlikte giriş. |
| ![Bitirme](iliski-tasarim/bitir.jpg) | ![Gizlilik](iliski-tasarim/gizlilik.jpg) |
| **9 · Bitirme.** Önce neyin kalkacağı ve neyin kalacağı gösterilir. | **10 · İlişki ayarları.** İkinizden kısıtlayıcı olan tercih uygulanır. |

![Panel › İlişki](iliski-tasarim/panel.jpg)

**11 · Panel › İlişki.**
- İstatistikler.
- Kalp seviyeleri: her seviyenin görsel yuvaları (yüklü, kodla çizilen ya da yok).
- Canlı ayarlardan bütün İDP sayıları.

## Fazlar

Her faz birlikte gelir: sunucu, veritabanı, uygulama ve panel. Her faz için bir panel PR'ı ve bir uygulama PR'ı açılır, ikisi de taslak olarak.

- Panel PR'ı önce birleşir.
- Hiçbiri sizin onayınız olmadan birleşmez.
- Bütün sayılar panelden, Canlı ayarlar › **İlişki** grubundan değişir.

| Faz | Kullanıcı ne görür | Panelde |
|---|---|---|
| **1 · İlişki temeli** | Yüzük seçerek teklif (ücretsiz yüzük dahil), 24 saat, tek aktif ilişki (veritabanı kilidi), mevcut Çiftlerin taşınması, puan düşüşünün İlişki'de kalkması, profilde İlişki kartı, bitirme önizlemesi, 8 gizlilik ayarı | Canlı ayarlar › İlişki (teklif, yaş, süreler), yüzük fiyatları, ilişki kayıt inceleme |
| **2 · Kalp Seviyesi** | İDP motoru, 10 seviye, kalp iki profilde ve Merkez'de **canlı değişir**, seviye atlama kutlaması, İlişki Merkezi (ilk hali), seviye ayrıcalıkları | Seviye, eşik ve unvan; İDP tablosu ve günlük sınırlar; kalp görselleri yükleme (PNG, WebP, SVGA) |
| **3 · Sıralamalar** | Haftalık, aylık, tüm zamanlar, yükselen, en uzun süreli; podyum; sıra değişimi; haftalık ve aylık ödüller (bir kez) | Kriterler, ağırlıklar, hedefler; sıralama izleme; ödül tanımları |
| **4 · Merkez içerikleri** | Günlük ve haftalık ortak görevler, Anılarımız, Yüzüklerimiz, koleksiyon, yıldönümleri (7 … 1.000 gün) | Görevler, yüzükler, yıldönümü ödülleri, anı kartları |
| **5 · Oda ve sohbet** | Mikrofon bağlantısı (Lv4+), çift giriş animasyonu (Lv5+), İlişki Hediyeleri rafı, partner mesaj balonu, sohbet temaları, Bizim Hikâyemiz | Efekt ve giriş süreleri, ilişki hediyeleri |
| **6 · Güvenlik ve yayın** | Manipülasyon filtreleri, yük testi, uçtan uca testler; panelden kademeli açılış | Şüpheli hareketler listesi, gerekçeli puan düzeltme |

Faz 1–3 şartnamenin "mutlaka tam çalışması gereken üç şeyi"ni getirir. Faz 4–6 sonra gelir.

## Varsayılanlar (onaylandı)

Hepsi panelden değişir.

- **Şartnamenin bütün sayıları aynen:**
  - İDP tablosu ve günlük 500 sınırı;
  - 10 seviyenin eşikleri;
  - sıralama formülü (hediye en çok 15 puan);
  - çift girişte 30 saniye ve 5 dakika bekleme;
  - yıldönümü günleri.
- **Teklif kuralları:**
  - Teklif 24 saat geçerli.
  - Aynı anda tek giden teklif olur.
  - Ret sonrası aynı kişiye 3 gün yeniden teklif gönderilemez.
  - Bitirdikten sonra aynı kişiyle 7 gün bekleme (bugünkü).
  - Biri ilişkiye girince ona bekleyen öteki teklifler iade edilerek kapanır.
- **İDP sayım kuralları:**
  - Sohbet: otomatik mesaj, hazır cevap, takip satırı ve geri alınan mesaj sayılmaz.
  - Hediye: yalnız iki partner arasında doğrudan gönderilenler sayılır. Satın alma iade edilirse o hediyenin İDP'si geri alınır.
- **Yeni ilişki sıfırdan başlar.** Ayrılıp yeniden kuran çift yeni bir dönem başlatır, eski İDP taşınmaz.

## Kararlar (29 Kasım 2026: sahipler önerilerle onayladı)

1. **Teklif hediyesi ve ücret.** Kurma ücreti yok.
   - Teklif ücretsiz gönderilebilir: **İlk Bağ**. Hediye değildir, jeton ve elmas oynamaz.
   - Ücretli teklif, Çift rafından seçilen bir **teklif hediyesiyle** gider. Bu hediyelere Hediyeler'de "İlişki teklifinde kullanılır" işareti konur.
   - Başlangıç listesi: **Kalbim Seninle** (4.999, bugünkü; adı, ikonu, videosu ve fiyatı panelde nasılsa öyle kalır), **Nişan Yüzüğü** (2.999), **Evlilik Teklifi** (7.499).
   - Şartnamedeki diğer yüzük adları (Gümüş Hatıra, Altın Söz, Kristal Birlik, Elmas Sonsuzluk, Efsanevi Bağ) panelde hediye olarak eklenip işaretlenince listeye girer; görselleri sizden gelir.
   - Eski APK'lar Kalbim Seninle ile teklif göndermeye devam eder.
   - İlk sürümdeki "7 yeni yüzük, Bağ Yüzüğü Yakut Kalp olur" önerisi yanlış bilgiye dayanıyordu: canlıdaki hediye Kalbim Seninle. Düzeltilmiş hali budur.
2. **Elmasa dönüşüm.** Bugünkü gibi: ücretli teklif hediyesi kabulde alana hediye kurallarıyla elmas olur ve çiftin koleksiyonuna girer. Ücretsiz teklif elmas getirmez. İDP ve seviye jetona ya da elmasa dönmez.
3. **Yaş ve uygunluk.**
   - İki tarafın da doğum tarihi girili ve 18 yaşından büyük olmalı.
   - Hesap en az 3 günlük olmalı; hesapta ban olmamalı; aralarında engel olmamalı.
   - Yüz doğrulaması şart değil.
4. **Görseller.**
   - Durağan görselleri sahipler ChatGPT ile üretir; listeyi Claude hazırlar.
   - Hareketi uygulama kodla çizer.
   - SVGA ve hareketli WebP isteğe bağlı olarak panelden yüklenir.
   - Görsel gelene kadar kodla çizilen kalp görünür; panel bunu "kod" diye yazar.
5. **Mevcut Çiftlerin taşınması.** Puan aynen taşınır, gece düşüşünün aldığı geri verilir, bugünkü ödüller korunur.
   - **Birden çok Çift bağı olanlar** (canlıda sınır 5): en yüksek puanlı (eşitse en eski) Çift İlişki olur. Diğerleri **silinmez**: Bağlar sekmesinde "Çift" olarak durur, puanı artık düşmez, ama kalp, Merkez ve sıralama almaz. Kişi istediğinde bitirir.
   - Taşınmadan sonra yeni Çift isteği, ancak aktif ilişkisi olmayan iki kişi arasında gider.
6. **Diğer bağlar.** İlişki'de gece düşüşü ve 30 günlük kendiliğinden bitiş kalkar. Diğer 7 türde 19 Kasım kuralı sürer; o türler zaten Yakında.
7. **Lv9 rengi.** Yakut-pembe kristal ve altın sonsuzluk halkası; mor yok.
8. **Sesli sohbet puanı.** İkisi aynı odada, mikrofonda ve mikrofonları açık (sunucu doğrular), iki telefon da o 10 dakikada en az 60 saniye konuşma bildirirse 20 İDP. Ortak oyun satırı kaynak gelene kadar kapalı.
9. **Aralarında başka bağ olan iki kişi.** Teklif gönderilebilir; kabulde aradaki bağ sessizce kapanır, puanı taşınmaz. Diğer türler Yakında olduğu için bu bugün yalnız önceden kurulmuş bağlarda olur.
10. **Anılar.** Faz 4'te metin ve sistem kartları; kapak hazır arka planlardan seçilir; fotoğraf, moderasyon hizmeti seçilince açılır.
11. **Sıralama ödülleri.** Haftalık ödüller şartnamedeki gibi. Aylık sıralamada ilk 3'e 30 günlük çift çerçevesi ve rozet. Ülke ve Aile içi sıralama, Aile yenilendikten sonra.

## Faz 1: yapılanlar (29 Kasım 2026)

**Kullanıcı ne görür (yeni APK):**
- Birinin profilinde Bağlar › Bağ kur › **Çift**, İlişki Teklifi penceresini açar. Pencerede:
  - teklif hediyesi seçilir: ücretsiz İlk Bağ ya da panelin işaretlediği Çift rafı hediyeleri;
  - isteğe bağlı mesaj yazılır;
  - koşullar ve maliyet görünür.
- Teklif 24 saat geçerli. Karşı taraf Bağlar sekmesinde ya da yeni **İlişkimiz** ekranında kabul eder veya reddeder.
- Kabulde ilişki tek işlemde kurulur; ikisinin profilinde **İlişki kartı** görünür (iki fotoğraf, ortada kalp, gün sayısı).
- **İlişkimiz** ekranı (`/iliski`): ikimiz, kaçıncı gün, teklifin hediyesi ve mesajı, gelen ve giden teklifler, İlişki ayarları ve bitirme.
- **İlişkiyi bitir:** önce neyin kalkacağı ve neyin kalacağı gösterilir; ücretsiz, karşı tarafın onayı gerekmez.
- **İlişki Ayarları:** 8 anahtar. Herkese görünen yerlerde ikinizden kısıtlayıcı olanı geçerli.
- İlişkide puan düşmez, ilişki kendiliğinden bitmez.

**Sunucu:**
- Herkesin tek ilişkisi veritabanında güvenceye alındı. Aynı anda iki kabulden yalnız biri geçer.
- Uygunluk kuralları: 18+ doğum tarihi, hesap en az 3 günlük, aralarında engel yok, karşı tarafta ban yok.
- Kabulden sonra ikisinin diğer teklifleri jeton iadesiyle kapanır.
- Aradaki Kanka/Kardeş bağı kabulde sessizce kapanır.
- Mevcut Çiftler taşınır: en yüksek puanlısı ilişki olur, gece düşüşünün aldığı geri verilir, ikisine bir kez SimilarClub Sistem'den anlatılır.

**Panel:**
- Uygulama › Kullanıcılar ve güvenlik › **İlişkiler**: sayılar ve 8 haneli ID ile kayıt inceleme.
- Canlı ayarlar › **İlişki**: süre, ret sonrası bekleme, yaş, hesap yaşı, mesaj uzunluğu, ücretsiz teklif.
- Hediyeler'de **İlişki teklifinde kullanılır** kutusu (yalnız Çift rafında).

**Eski APK'lar:**
- Çift satırını eskisi gibi görür.
- Kalbim Seninle ile teklif gönderebilir, kabul eder ve bitirir. Panelde fiyat uygulamanınkinden farklıysa bugünkü gibi "güncelle" der.
- Puan artık düşmez; bitiş uyarısı da gitmez.

**Uygulamadan gerçek görüntüler** (yerel sunucu, örnek kişiler; açık tema):

| | | |
|---|---|---|
| ![Profilde İlişki kartı](iliski-tasarim/faz1-profil.jpg) | ![Teklif](iliski-tasarim/faz1-teklif.jpg) | ![Gelen teklif](iliski-tasarim/faz1-gelen.jpg) |
| Profilde İlişki kartı | Teklif penceresi | Gelen teklif |
| ![İlişkimiz](iliski-tasarim/faz1-iliskimiz.jpg) | ![Bitirme](iliski-tasarim/faz1-bitir.jpg) | ![Ayarlar](iliski-tasarim/faz1-ayarlar.jpg) |
| İlişkimiz | Bitirme önizlemesi | İlişki Ayarları |

**Bilinen eksikler (sonraki fazlar):**
- Kalp Seviyesi, İDP, kutlama ve İlişki Merkezi: Faz 2.
- Sıralamalar: Faz 3.

Kalp görselleri gelene kadar kart, kodla çizilen tek bir pembe kalp gösterir.

## Faz 2: yapılanlar (29 Kasım 2026)

**Kullanıcı ne görür (yeni APK):**
- **Kalp Seviyesi:** ilişkinin 10 seviyesi var, İlk Kıvılcım'dan Efsanevi Aşk'a. Her seviyenin kendi kalbi var, profildeki İlişki kartında, İlişki Merkezi'nde ve Bağlar'da görünür.
- **İlişki Deneyimi (İDP)** kendiliğinden birikir:

  | Ne yapınca | İDP | Günde en çok |
  |---|---|---|
  | İkiniz de aynı gün İlişki Merkezi'ni açınca | 10 | 10 |
  | İkiniz de birbirinize en az 3 mesaj yazınca | 20 | 20 |
  | Aynı sesli odada her 10 dakika | 10 | 60 |
  | İkiniz mikrofonda konuşurken her 10 dakika | 20 | 40 |
  | Partnere hediye: her 100 jeton | 1 | 100 |
  | İkiniz de o gün bir şey yaptıysanız (geçerli gün) | 5 | 5 |
  | **Bir günde toplam** | | **500** |

  Hazır ve otomatik mesajlar sayılmaz. Hediyede kombo çarpanı yok. Puan hareketsizlikten düşmez. Para harcamadan da büyür.
- **Canlı değişim:** puan gelince kalp, çubuk ve seviye iki telefonda da hemen değişir (canlı hat).
- **Seviye atlama kutlaması:** her telefonda bir kez, hangi ekran açıksa orada çıkar.
  - Eski kalp yenisine dönüşür. "Tebrikler! … ile birlikte … seviyesine ulaştınız." yazar ve açılan ayrıcalıklar listelenir.
  - Aynı anda birkaç seviye atlanırsa tek kutlama olur.
  - Telefon kapalıyken atlanan seviye, uygulama açılınca kutlanır.
  - Arama sırasında beklenir. "Animasyonları azalt" açıkken kalpler durur.
  - İkisine SimilarClub Sistem bildirimi ve (açık olana) bildirim gider.
- **İlişki Merkezi** (`/iliski`, ilk hali):
  - ikiniz ve aranızda seviyenin kalbi, unvan, kaçıncı gün;
  - İDP çubuğu, sonraki seviye için kalan puan ve o seviyenin açacağı haklar;
  - **Bugünkü deneyim:** kaynak kaynak bugün kazanılan ve sınır, kim ne yaptı (ziyaret ✓, mesaj 2/3…);
  - son kazanılan puanlar;
  - ayrıcalıklarınız (hazır olanlar ✓, gelecekler "yakında").
- **Kalp Seviyeleri** ekranı: on seviye, her birinin kalbi, unvanı, puanı ve hakları. Siz neredeyseniz işaretli.
- **Lv3 ayrıcalıkları gerçekten açılır:** profildeki İlişki kartı daha koyu ve parlak kenarlı olur (Özel ilişki kartı), iki fotoğraf arasındaki bağda ışık akar (Animasyonlu profil bağlantısı). "Seviyeyi göster" kapalıysa kart düz kalır, seviyeyi ele vermez.
- Bağlar'da ilişki satırında "Kalp Lv.N · İlişki Merkezi" rozeti (yalnız ikinize). Faz 6'da bu satır ilişkinin kendi satırı oldu (aşağıda: yalnız Kalp seviyesi).

**Henüz gelmeyen ayrıcalıklar** (listede "yakında" yazar, hiçbir yerde açılmış gibi gösterilmez):
- Lv1: İlişki görevleri, Sıralamaya katılım
- Lv2: Partner mesaj balonu, İlk çift emojileri
- Lv3: Anı defteri
- Lv4: Mikrofon bağlantı efekti, Sohbet temaları
- Lv5: Çift giriş animasyonu, İlişki hediye kategorisi
- Lv6–10: Kristal çerçeve, gelişmiş emojiler, Altın koleksiyon, gelişmiş mikrofon bağlantısı, Elmas profil, Merkez teması, Sonsuzluk animasyonu, gelişmiş ortak profil, Efsanevi giriş, Efsanevi koleksiyon, üst seviye profil

Bunlar Faz 3–5'te gelir. Ortak görev, oyun, anı ve etkinlik puanları da kaynakları gelince açılır. Sayıları Canlı ayarlar'da duruyor.

**Panel:**
- Canlı ayarlar › **İlişki:** her kaynağın İDP'si ve günlük sınırı, günlük toplam, 10 seviyenin eşiği ve unvanı.
- Hediyeler › Bağ işaretleri › **Kalp Seviyesi:** her seviyeye kendi kalbiniz yüklenir (PNG, WebP, hareketli WebP, SVGA). Yüklenmeyen seviye bir alttakini, hiç yoksa uygulamanın kendi kalbini gösterir.
- Kullanıcılar ve güvenlik › **İlişkiler:**
  - özet: seviye dağılımı, bugün kazanılan İDP;
  - listede her çiftin kalbi ve puanı;
  - **İDP düzelt:** gerekçe zorunlu, denetim kaydına yazılır.

**Mevcut ilişkiler:**
- Eski Çift puanlarıyla başlar: jeton / 100 + sohbet puanı (karar 5).
- Ulaştıkları seviye kutlanmış sayılır: kimseye eski bir seviye için kutlama çıkmaz.

**Eski APK'lar:**
- Hiçbir şey bozulmaz. Bağ satırını eskisi gibi görür.
- Puan onlar için de birikir: hediye, mesaj ve oda sayılır.
- Kalbi, Merkez'i ve kutlamayı görmez. Ziyaret puanı için yeni APK gerekir.

**Kalp görselleri:**
- Uygulamanın kendi 10 kalbi, tasarım taslağındaki kalplerden çizildi (`app/assets/hearts/iliski`).
- Kendi tasarımlarınızı panelden seviye seviye yükleyebilirsiniz.
- Sizden istenen: her seviye için saydam kare kalp. Durağan PNG ya da WebP, ayrıca hareketli WebP ya da SVGA. Seviye numarası resmin içinde olmasın, uygulama yanına yazar.

**Uygulamadan gerçek görüntüler** (yerel sunucu, örnek çift Elif ve Can: 12.384 İDP, Lv5 Derin Bağ; açık tema, kutlamanın bir de koyusu):

| | | |
|---|---|---|
| ![Kutlama](iliski-tasarim/faz2-kutlama.jpg) | ![İlişki Merkezi](iliski-tasarim/faz2-merkez.jpg) | ![Bugünkü deneyim](iliski-tasarim/faz2-bugun.jpg) |
| Seviye atlama kutlaması | İlişki Merkezi | Bugünkü deneyim |
| ![Kalp Seviyeleri](iliski-tasarim/faz2-seviyeler.jpg) | ![Profil](iliski-tasarim/faz2-profil.jpg) | ![Bağlar](iliski-tasarim/faz2-baglar.jpg) |
| Kalp Seviyeleri | Profilde Lv3+ özel kart | Bağlar'da kalp rozeti |
| ![Kutlama koyu](iliski-tasarim/faz2-kutlama-koyu.jpg) | | |
| Kutlama, koyu tema | | |

**Bilinen eksikler:**
- Sıralamalar ve ödüller: Faz 3.
- Bir çiftin profilini açık tutan üçüncü kişi yeni seviyeyi sayfayı yeniden açınca görür. Canlı değişim yalnız çiftin iki telefonunda olur.

## Faz 3: yapılanlar (29 Kasım 2026)

**Kullanıcı ne görür (yeni APK):**
- **Çift Sıralaması** ekranı (`/iliski/siralama`). Girişler: İlişki Merkezi, Sıralama ekranındaki **💗 Çiftler** sekmesi.
  - Beş sekme: **Haftalık, Aylık, Tüm Zamanlar, Yükselen** (son 7 gün), **En Uzun**.
  - İlk üç podyumda: altın, gümüş, bronz. Her birinde iki fotoğraf, kalp ve seviye, puan.
  - Sonraki satırlarda: sıra, iki fotoğraf ve ad, küçük kalp ve seviye, puan, bugünkü sıra değişimi (▲ ▼ ya da "yeni").
  - Kendi sıranız altta hep görünür. Sıralamayı gizlediyseniz ayara götürür.
  - ⓘ **Puan nasıl hesaplanır:** altı kriter, en çok puanları ve sizin bu haftaki puanlarınız.
  - Kalp Seviyesi ile sıra ayrı gösterilir. Listede kalpler hareket etmez.
- **Haftalık puan** (100 üzerinden; şartnamedeki gibi):

  | Kriter | En çok | Hedef |
  |---|---:|---|
  | Karşılıklı aktif gün | 20 | 7 gün |
  | Birlikte sesli odada | 20 | 420 dakika |
  | Karşılıklı sohbet günü | 15 | 7 gün |
  | Ortak görev | 20 | 14 görev (Faz 4) |
  | İlişki etkinliği | 10 | 5 etkinlik |
  | Hediye | 15 | 30.000 jeton; fazlası puan getirmez |

  Aylık puan aynı hesap; hedefler ayın gün sayısına göre büyür. Eşit puanda hediye dışı puanı yüksek olan önde.
- **Ödüller:** pazartesi 00:00 hafta, ayın 1'i 00:00 ay kendiliğinden kapanır.
  - Haftalık 1.: **Haftanın Zirve Çifti** rozeti ve altın parlayan kalp.
  - 2. ve 3.: **Gümüş İlişki** ve **Bronz İlişki** rozeti ve gümüş ya da bronz çerçeve.
  - 4–10: **Haftanın Seçkin Çiftleri** etiketi.
  - Aylık ilk 3: **Ayın Zirve / Gümüş / Bronz Çifti**, 30 gün.
  - Ödül profildeki ilişki kartında ve Merkez'de görünür. İkisine bildirim gider.
  - Yalnız görünüştür: jeton, elmas ya da çekilebilir bir şey yok.
- İlişki Merkezi'nde **"Bu hafta N. sıradasınız"** kartı.
- Sıralamada yalnız iki partnerin de "Sıralamada görün" dediği ilişkiler var.
  - Biten ilişki ve banlı hesap çıkar.
  - Engellediğiniz kişinin çifti size görünmez.
  - Sıralamayı gizleyen çiftin ödülü de başkalarına görünmez.

**Panel:** İlişkiler › **Çift Sıralaması**.
- Her tablo uygulamadaki gibi. Her çiftin puan dökümü 8 haneli ID ile.
- Kapanan dönemler ve verilen ödüller.
- **Dönemi kapat:** kaçan bir kapanış için. Bir kez çalışır, denetim kaydına yazılır.
- Ağırlıklar, hedefler, ödül süreleri ve ödülleri kapatma: Canlı ayarlar › İlişki.

**Bilinmesi gerekenler:**
- Görev ve etkinlik puanı (30 puan) Faz 4'te görevler gelince dolmaya başlar. O zamana kadar en yüksek haftalık puan 70.
- Sıralama, kurulduğu andan önceki hafta ve ay için ödül vermez. İlk ödül, kurulduğu haftanın sonunda verilir.
  - O hafta yarım sayılır.
  - İsterseniz ilk hafta için ödülü Canlı ayarlar › İlişki › Sıralama ödülleri ile kapatın.
- Ülke ve Aile içi sıralama Aile yenilendikten sonra gelecek (karar 11).

**Uygulamadan gerçek görüntüler** (yerel sunucu, 6 örnek çift):

| | | |
|---|---|---|
| ![Haftalık](iliski-tasarim/faz3-haftalik.jpg) | ![Tüm zamanlar](iliski-tasarim/faz3-tum.jpg) | ![Puan nasıl hesaplanır](iliski-tasarim/faz3-nasil.jpg) |
| Haftalık sıralama | Tüm Zamanlar | Puan nasıl hesaplanır |
| ![Merkez](iliski-tasarim/faz3-merkez-2.jpg) | ![Profil](iliski-tasarim/faz3-profil.jpg) | ![Sıralama](iliski-tasarim/faz3-ana-siralama.jpg) |
| Merkez'de haftalık sıra ve ödül | Profilde Haftanın Zirve Çifti | Sıralama'da Çiftler sekmesi |

## Faz 4: yapılanlar (29 Kasım 2026)

**Kullanıcı ne görür (yeni APK):**
- **İlişki Merkezi** dolu: Görevler, Anılarımız, Koleksiyon, Kalp Seviyeleri, Sıralama, Ayarlar. Ayrıca bugünün görevleri, sonraki yıldönümü ve haftalık sıra.
- **Ortak görevler** (`/iliski/gorevler`). Her görev ikinizle tamamlanır, tek taraf yetmez.

  | Görev | Ne zaman biter |
  |---|---|
  | Birlikte Güne Başla | ikiniz de Merkez'i açınca |
  | Güzel Bir Sohbet | ikiniz de birbirinize en az 3 mesaj yazınca |
  | Birlikte Vakit Geçir | aynı sesli odada 20 dakika |
  | Ortak Bir Anı | biriniz yazıp öteki onaylayınca |
  | Yedi Gün Birlikte (hafta) | 7 gün ikiniz de aktif |
  | Sohbet Yolculuğu (hafta) | 120 dakika birlikte oda |
  | Bizim Hikâyemiz (hafta) | 3 ortak anı |
  | Kalbimizi Büyütelim (hafta) | 1.000 İDP |
  | Birlikte Eğlen (hafta) | yakında: ortak etkinlik kaynağı yok |

  - Her görev bir kez 30 İDP verir (günlük görev İDP sınırı 90) ve sıralamada sayılır.
  - Ekranda hedef, ilerleme, sizin ve partnerinizin payı görünür.
- **Anılarımız** (`/iliski/anilar`):
  - Biriniz kısa bir anı yazar ve kapak seçer; öteki onaylayınca ikinizin olur.
  - Sistem kendi kartlarını ekler: ilişkinin başlangıcı, her Kalp Seviyesi, her yıldönümü, her sıralama ödülü.
  - Yazmak Lv3'ün **Anı defteri** hakkıdır. Altındaki çiftler yalnız kartları görür.
  - Anılar yalnız ikinize görünür. İkiniz de "Ortak anıları paylaş" derseniz profilden onaylılar görünür. İkiniz de kaldırabilirsiniz.
  - Başkası anıları yalnız ilişki kartını görebildiği sürece görür: biriniz bağlarını gizlerse ya da hesabını silerse anılar da gizlenir (Aralık 2026; önceden kimliği bilen anıları yine açabiliyordu).
  - Fotoğraflı anı, moderasyon hizmeti seçilince gelecek (karar 10).
- **Yıldönümleri:** 7, 30, 100, 180, 365, 500 ve 1.000. gün. Her biri bir kez kutlanır: kart, ikinize bildirim, 3 gün Merkez'de kutlama. Merkez'de sonraki yıldönümü yazar.
- **Kapak ve ortak söz:** 6 kapak (Gül, Gece, Deniz, Gün Batımı, Altın, Kar) ve kısa bir söz.
  - Biriniz önerir, öteki onaylayınca Merkez'de ve profildeki ilişki kartında görünür.
- **Koleksiyonumuz** (`/iliski/koleksiyon`):
  - **Yüzüklerimiz:** teklif hediyesi ve birlikteyken birbirinize gönderdiğiniz yüzük hediyeleri.
  - Ulaşılan kalpler, sıralama ödülleri, yıldönümleri.
- Açılan haklar: İlişki görevleri ve Sıralamaya katılım (Lv1), Anı defteri (Lv3).

**Panel:**
- İlişkiler'de **Yazılı anılar**: kim yazdı (8 haneli ID), onay durumu. Kurallara aykırı anı gerekçeyle kaldırılır ve denetim kaydına yazılır.
- Özette bugünkü ve haftalık biten görev sayısı.
- Canlı ayarlar › İlişki: görev hedefleri, görevleri kapatma, anı uzunluğu ve günlük sayısı, ortak söz uzunluğu, yıldönümü günleri.

**Mevcut ilişkiler:**
- Başlangıç kartı eklenir.
- Geçtikleri yıldönümleri, geçtikleri günle işaretlenir: kimseye eski bir yıldönümü bildirilmez.

**Eski APK'lar:** değişen bir şey yok. Görev puanı onlar için de birikir (ziyaret görevi hariç; ziyaret yeni APK ister).

**Bilinen eksikler:**
- Fotoğraflı anı yok (karar 10).
- "Birlikte Eğlen" görevi ve ilişki etkinlikleri (sıralamada 10 puan) etkinlik kaynağı gelince açılır.
- Altın ve efsanevi koleksiyon gibi kozmetik setler (Lv7, Lv10) görsel gerektirir; listede "yakında".

**Uygulamadan gerçek görüntüler** (yerel sunucu; Elif ve Can, Lv5):

| | | |
|---|---|---|
| ![Merkez](iliski-tasarim/faz4-merkez.jpg) | ![Merkez alt](iliski-tasarim/faz4-merkez-2.jpg) | ![Görevler](iliski-tasarim/faz4-gorevler.jpg) |
| Kapak ve ortak sözle Merkez | Kısayollar, yıldönümü, bugünün görevleri | Ortak görevler |
| ![Anılar](iliski-tasarim/faz4-anilar.jpg) | ![Koleksiyon](iliski-tasarim/faz4-koleksiyon.jpg) | ![Kapak](iliski-tasarim/faz4-kapak.jpg) |
| Anılarımız (Can'ın anısı onay bekliyor) | Koleksiyonumuz | Kapak ve ortak söz |
| ![Profil](iliski-tasarim/faz4-profil.jpg) | | |
| Profilde kapak ve söz | | |

## Faz 5: yapılanlar (30 Kasım 2026)

**Kullanıcı ne görür (yeni APK):**
- **Partner mesaj balonu** (Lv2): partnerinizle sohbette sizin mesajlarınız ilişkinin pembe balonuyla görünür.
- **Sohbet teması** (Lv4): partnerinizle sohbetin arkasında çiftin seçtiği kapağın renkleri durur.
- **Çift mikrofon bağlantısı** (Lv4):
  - İki partner **aynı sırada yan yana** oturunca (ör. 3 ile 4 numara) koltukları arasında seviyelerine göre bir bağ çizilir. Ortada ilişkinin kalbi ve Kalp seviyesi durur.
  - Yan yana değillerse hiçbir şey çizilmez: aynı sırada uzak, alt alta, çapraz ya da bir sıranın sonu ile alttaki sıranın başı. Video yuvaları ve videonun yanındaki sütun da sayılmaz. 1. mikrofon (ev sahibi koltuğu) sırada başkalarıyla duruyorsa ve Çift Odası'nın iki ana yuvası sayılır; orada çiftin işareti odanın kendi kalbinin yerine geçer (sahip, 30 Aralık 2026). (Sahipler, 30 Kasım 2026: önce koltuk fark etmeden çiziliyordu; 6–7 çiftli odada sahne karmakarışık oluyordu.)
  - Yan yana olmak, koltukların ekranda gerçekten çizildiği sıradır: klasik ızgarada o anki sütun sayısı, oda düzenlerinde düzenin satırları.
  - Görüntü (demo oda, telefon boyutu, örnek çiftlerle): `docs/iliski-tasarim/yanyana-mikrofon.jpg`. Yan yana Mert–Selin arasında kalp var. Çapraz oturan Elif–Defne ile arada boş koltuk olan Selin–Ayşe arasında hiçbir şey çizilmez.
  - Görünüşler (çizginin rengi ve kalınlığı): Lv4 ince pembe, Lv5 kırmızı, Lv6 kristal, Lv7 altın, Lv8 elmas, Lv9 sonsuzluk, Lv10 efsanevi. Lv7'den sonra bağ nefes alır.
  - Bağ çizgisinin yerine çizilir; ikisi üst üste binmez. Lv1–3'te ilişkinin yan yana düz bağ çizgisi ve kalbi kalır.
  - Koltuk değişince yeniden çizilir, biri inince kalkar. İki çerçevenin arkasından geçer; yüzleri kapatmaz, dokunmayı engellemez.
  - "Efektleri kapat" seviye görünüşünü kaldırır, düz bağ çizgisi kalır. "Animasyonları azalt" durdurur. İkinizin de "Mikrofon bağlantı efektini göster" ayarı açık olmalı.
- **Çift giriş animasyonu** (Lv5):
  - İkinci partner 30 saniye içinde aynı odaya girerse odadaki herkese bir kez "Birlikte gelen iki kalp aramızda!" oynar.
  - Aynı oda için 5 dakika bekleme var. İkinizin de tercihi açık olmalı; giriş efekti kapalı telefonda oynamaz.
- **İlişki Hediyeleri** (Lv5):
  - Panelde bir hediyeye "İlişki hediyesi: Kalp LvN" denirse o hediye yalnız partnerinize ve o seviyeden gider.
  - Hediye listesinde 💗 LvN rozeti var; gönderilemezse nedeni yazar.
  - Alıcının elması her hediyedeki gibidir; ilişki ek kazanç getirmez.
- **Bizim Hikâyemiz:** ortak görevlerle açılan beş bölüm.

  | Bölüm | Gereken toplam görev |
  |---|---|
  | İlk Karşılaşma | 1 |
  | Birlikte İlk Adımlar | 7 |
  | Güzel Anılar | 20 |
  | Kalpten Kalbe | 50 |
  | Sonsuz Hikâye | 100 |

  Her bölüm Anılarımız'a bir kart ve koleksiyona bir rozet ekler. Ceza, kayıp ya da bitiş yok.
- **Profil kartı seviyeleri:** Lv6 kristal çerçeve, Lv8 elmas çerçeve, Lv9 sonsuz akan bağ ışığı, Lv10 efsanevi altın çerçeve. Bir sıralama ödülünün çerçevesi açıkken o önce gelir.

**Panel:**
- Hediyeler'de "İlişki hediyesi" seçimi (Kalp Lv1–10).
- Canlı ayarlar › İlişki: mikrofon bağlantısı ve çift girişi aç/kapat, birlikte sayılma süresi, bekleme, Bizim Hikâyemiz bölüm eşikleri.

**Eski APK'lar:**
- İlişki Hediyelerini görmezler.
- Çift giriş paketini tanımazlar ve yok sayarlar.
- Başka değişiklik yok.

**Hâlâ "yakında" olanlar** (görsel gerekiyor):
- Çift emojileri (Lv2, Lv6).
- Altın ve efsanevi koleksiyonlar (Lv7, Lv10).
- Özel İlişki Merkezi teması (Lv8).
- Gelişmiş ortak profil özelleştirme (Lv9).
- Efsanevi çift giriş animasyonu (Lv10). Bugün Lv5'in girişi her seviyede aynı.
- Bunlar için sizden çizim ya da animasyon gelince panelden bağlanacak.

**Bilinen eksik:** mikrofon bağlantısı ve çift girişi gerçek bir odada (LiveKit) iki telefonla henüz denenmedi. Sunucu tarafı otomatik testli; çizim yerel önizlemede odasız denenemedi.

## Faz 6: güvenlik, yük ve kademeli açılış (30 Kasım 2026)

**Kademeli açılış: panelden adım adım.**
- **Acil durum › İlişki** her şeyi birden durdurur:
  - Yeni ilişki teklifi ve Merkez işlemleri (ziyaret, anı, kapak) kapanır.
  - Mevcut ilişkiler, puanları, sıralama ve ayarlar görünmeye devam eder; bitirmek açıktır.
  - Uygulama İlişki ekranlarında "geçici olarak kapalı" yazar.
- Parça parça kapatma: Canlı ayarlar › İlişki'de görevler, sıralama ödülleri, mikrofon bağlantısı, çift girişi, anı yazma (uzunluk 0), ücretsiz teklif.
- Önerilen açılış sırası:
  1. Faz 1–2: teklif, kalp, Merkez.
  2. Bir hafta sonra Faz 3: sıralama. İlk hafta yarım olduğu için ilk haftanın ödülü kapalı başlasın.
  3. Faz 4: görevler ve anılar.
  4. Faz 5: oda efektleri. Önce gerçek bir odada iki telefonla denensin.

**Manipülasyon izleme:** İlişkiler › **Şüpheli hareketler** (panel). Sunucu şu çiftleri işaretler:
- iki partner aynı telefondan giriş yapmış (tek kişi iki hesap olabilir);
- biri 30 günde 3 ya da daha çok ilişki başlatmış (ilişki değiştirerek ödül toplama);
- son 7 günün İDP'sinin %80'i ya da fazlası hediyeden gelmiş;
- 7 günün 5'inde günlük İDP tavanına dayanmış.

Sunucu kendiliğinden puan silmez. Gerekirse "İDP düzelt" ile gerekçe yazarak düşürürsünüz. Özel mesaj ya da ses okunmaz, yalnız sayılara bakılır. Eşikler Canlı ayarlar › İlişki'de.

**Otomatik güvenlik ve ekonomi testleri** (`relationship-guard.test.mjs`):
- Hiçbir uç telefondan puan almaz. Kullanıcı panel ucunu çağıramaz.
- Aynı anı 10 kez aynı anda onaylansa bir kez puan ve bir kez görev verir. Aynı anda 10 ziyaret, bir ziyaret puanı ve bir görev verir.
- Yabancı, başka bir çiftin anısına, kapağına ve koleksiyonuna erişemez. Biten ilişkinin eski partnerleri Merkez içeriğine erişemez; biten ilişki puan almaz.
- Acil durum anahtarı ve şüpheli listesi denendi.

Önceki fazların testleri de yarışları ve tekrarları kapsar:
- sıralama dönemi bir kez kapanır;
- görev, anı ve yıldönümü bir kez işlenir;
- iade edilen hediyenin puanı geri alınır;
- reddedilen İlişki Hediyesinde jeton düşmez;
- her dosyanın sonunda para kontrolleri çalışır.

**Yük:** `server/infra/loadtest/rel-load.mjs` (YUK_TESTI.md › İlişki).

**İlişkide yalnız Kalp seviyesi görünür** (yeni APK):
- Eski bağın "Çift LvN" yazısı ilişkide hiçbir yerde gösterilmez: profil rozeti, Bağlar satırı, odada mikrofonlar arasındaki işaret, sohbet balonunun etiketi, birlikte giriş.
- Yerine "Kalp Lv.N" ve o seviyenin kalbi görünür. Bağlar'daki satırda unvan, İDP ve sonraki seviyeye kalan da var (ikinize).
- Başkaları da Kalp seviyesini görür; partnerlerden biri "Seviyeyi göster"i kapatırsa seviye yazılmaz.
- Puanın daha önce açtığı ödüller kalır (Lv6 çerçeve, Lv8 birlikte giriş, Lv10 balon). Kalp Lv5'ten sonra birlikte girişi sunucunun Çift girişi yapar; ikisi birden oynamaz.
- Eski APK'lar eskisi gibi "Çift LvN" görür; sunucu onlara aynı alanları gönderir.

**Hâlâ insan gözü isteyenler (yayın öncesi):**
- İki gerçek telefonla oda içi mikrofon bağlantısı ve çift girişi.
- Kalp kutlaması ve kalp görselleri telefonda.
- Bildirimlerin telefonda nasıl göründüğü.

## Teknik taslak (uygulayan için)

- **Kayıt.** `bonds` tablosu (`kind = 'cift'`) ilişki kaydı olarak kalır; tablo tekrarı yok. Durumlar birebir eşleşir. Eski `/api/bonds/*` uçları ve eski APK akışı aynen çalışır. Teklif hediyesi `bonds` üstünde ayrı bir sütunda tutulur (`proposal_gift`; boş: Kalbim Seninle, ücretsiz: `free`).
- **Migrasyonlar.** 151–155 (146–149 Aile'nin, 150 Rütbe'nin). Panelde `015_*` ve sonrası.
- **Tek aktif ilişki.** `relationship_members (user_id PRIMARY KEY, bond_id)`, kabulde iki satır yazılır, bitince silinir. Aynı anda gelen iki kabul veritabanında çakışır.
- **İDP.**
  - `relationship_xp_events` olay tabanlıdır. `(bond_id, source_key)` benzersizdir; düzeltme eksi satır olarak yazılır.
  - Günlük çift istatistiği `relationship_days` tablosunda tutulur: ziyaret A/B, mesaj A/B, ortak dakika, ses, görev, etkinlik, hediye jetonu, İDP.
  - `bonds` tablosuna `xp`, `heart_level`, `heart_level_said`, `heart_seq`, `ring_id` sütunları eklenir. Seviye ve kutlama bir kez söylenir; bağ seviyesinde kullanılan `level_said` deseni.
- **Kaynaklar.**
  - Ziyaret: Merkez açılınca sunucuya yazılır.
  - Mesaj: `messages.mjs`, `bondTalk` çağrısının yanına.
  - Ortak oda ve ses: `room-rank.mjs` dakikalık tiki.
  - Hediye: `addBondCoins` yanına.
  - İade: `refundPurchase` → `diamond_locks.gift_event`.
  - Görev, anı ve etkinlik: Faz 4–5.
- **Gerçek zamanlı.** Kullanıcının açık uygulamasına `line([a, b], 'relationship', …)` ile gider (SSE `/api/live`). Odada LiveKit paketiyle gider.
- **Sıralama.** Her 60 saniyede `relationship_days` tablosundan özet tabloya yazılır. Her istekte canlı toplam alınmaz (Kasım yük testi dersi). Hafta ve ay kapanışı `relationship_rank_snapshots` tablosunda olur, ödüller bir kez verilir.
- **Ayrıcalıklar.** `relationship-privileges.mjs`, `REL_*` anahtarları. Rütbe motoru (`rank-privileges.mjs`) birleşince ayrı bir kaynak olarak bağlanır; `RANK_*` haklarıyla ve VIP/SVIP ile çakışmaz. Satın alınmış ürünleri iptal etmez.
- **Görseller.** `relationship_level_looks`, `bond_looks` gibi (satır silinmez, `rev`). Yuvalar: durağan kalp, hareketli kalp, profil bağlantısı, seviye atlama, liste simgesi, mikrofon bağlantısı, statik alternatif.
- **Canlı ayarlar.** Yeni "İlişki" grubu, ayrı bir kural modülünde (`relationship-rules.mjs`, `room-rank-rules.mjs` gibi). `live-registry` ve `live-settings` testlerine eklenir.

**Mikrofondaki kalp (3 Aralık 2026):** seviyelerin ne eklediği `app/src/lib/bond-link.ts` `heartTier`, çizimi `components/room/mic-heart.tsx`. Hiçbir seviye altındakinden az değildir (test var).
