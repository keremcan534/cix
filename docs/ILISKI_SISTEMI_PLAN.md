# İlişki sistemi: bugün ne var, ne yapılacak (Faz 0)

Sahiplerin 29 Kasım 2026 şartnamesi: "SIMILARCLUB — MASTER RELATIONSHIP SYSTEM v1.0". Bütün sayılarıyla saklanmış hali repo dışında, `ILISKI_SISTEMI_SARTNAME.md` dosyasında.

Bu belge kod yazmadan önceki incelemedir. Bugünkü **Bağlar › Çift** sisteminde neyin çalıştığını, neyin eksik olduğunu ve şartnameyle neyin çeliştiğini anlatır. Sonda fazlar ve **sizin vermeniz gereken 11 karar** var.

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
| Teklif, karşılıklı onay | Profilde Bağ kur › Çift. Bağ Yüzüğü (5.000 jeton) zorunlu, jeton bekletilir. Kabul, ret, geri çekme var. 3 gün geçerli. | 🟡 Ücretsiz yüzük, yüzük seçimi, teklif mesajı yok; süre 24 saat değil |
| Durumlar (bekleyen, aktif, ret, iptal, süresi doldu, bitti) | Hepsi var: `pending / active / refused / withdrawn / expired / ended` | ✅ |
| Tek aktif romantik ilişki | Çift sınırı 1 (Canlı ayarlar), ama panelden 5'e kadar açılabiliyor. Kuralı yalnız sunucu kodu uyguluyor. | 🟡 Veritabanı kilidi eklenecek, sınır 1'e sabitlenecek |
| Başka bağ türleri | Kardeş, Bacı, Ağabey, Abla, Yenge, Enişte, Kanka (kişi başına 1000) | ✅ Aynen kalır |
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
| Yüzük koleksiyonu | Tek yüzük (Bağ Yüzüğü). Mağaza ve envanterde yüzük türü yok. | 🔴 |
| Çift mikrofon efekti | Bağ Lv1'den, yalnız aynı sırada yan yana iki koltukta | 🟡 Koltuklar nerede olursa olsun çizilecek; Lv4'ten |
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
| **1 · Profilde İlişki kartı.** İki fotoğraf, ortada seviyenin kalbi, gün sayısı, ilerleme, İlişki Merkezi. İki profil aynı kaydı gösterir. | **2 · Teklif.** Yüzük seçilir (ilki ücretsiz), mesaj yazılır, koşullar ve maliyet görünür. |
| ![Teklif geldi](iliski-tasarim/gelen.jpg) | ![İlişki Merkezi](iliski-tasarim/merkez.jpg) |
| **3 · Teklif geldi.** 24 saatlik süre; kabulde ilişki tek işlemde kurulur. | **4 · İlişki Merkezi.** Kalp, İDP, sonraki seviyenin hakları, hızlı erişim, iki partnerin katkısıyla görevler. |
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

## Önerdiğim varsayılanlar

İtiraz etmezseniz bunlarla başlarım; hepsi panelden değişir.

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

## Sizin kararınız gereken konular

1. **Teklif ücreti ve yüzük fiyatları.**
   - Bugün: Çift isteği 5.000 jetonluk Bağ Yüzüğü ile zorunlu. Şartname ücretsiz bir başlangıç yüzüğü istiyor.
   - **Öneri:** kurma ücreti 0, 7 yüzük. Hepsi panelden değişir.
     - İlk Bağ: ücretsiz
     - Gümüş Hatıra: 1.000
     - Yakut Kalp: 5.000. Bugünkü Bağ Yüzüğü bu olur; eski APK'lar onu yine "Bağ Yüzüğü" diye görür.
     - Altın Söz: 10.000
     - Kristal Birlik: 25.000
     - Elmas Sonsuzluk: 50.000
     - Efsanevi Bağ: 100.000
2. **Ücretli yüzüğün jetonu elmasa dönüşsün mü?**
   - Bugün: kabul edilen Bağ Yüzüğü alana hediye gibi elmas olur (ajans geliri dahil).
   - **Öneri:** aynen sürsün. Ücretli yüzük kabulde alana hediye kurallarıyla elmas olur ve ikisinin koleksiyonuna girer. Ücretsiz yüzük elmas getirmez. İDP ve seviye hiçbir zaman jetona ya da elmasa dönmez.
   - Alternatif: yüzük satın alma sayılır, kimseye elmas gitmez.
3. **Yaş ve uygunluk koşulu.**
   - **Öneri:** iki tarafın da doğum tarihi girili ve 18 yaşından büyük olmalı. Hesap en az 3 günlük olmalı (sahte partner hesabına karşı). Hesapta yasak (ban) olmamalı, aralarında engel olmamalı.
   - Yüz doğrulaması şart olmasın; o iş beklemede. e-Devlet yaş doğrulaması gelince buraya da bağlanır (DENETİM madde 9).
4. **Eksik görselleri ve animasyonları kim hazırlayacak?**
   - Gerekenler:
     - 10 kalp
     - 7 yüzük
     - 9 ilişki hediyesi (4'ünün benzeri uygulamada var)
     - 3 sıralama rozeti
     - 2 çift çerçevesi
     - 1 ödül kalbi katmanı
     - 5 Hikâye bölümü kartı
   - **Öneri:** durağan görselleri siz, önceki listeler gibi ChatGPT ile üretin; satır satır listeyi ben hazırlarım. Hareketi uygulama kodla çizer: kalp atışı, parlama, parçacık, seviye atlama dönüşümü, mikrofon bağlantısı.
   - Daha gösterişli bir seviye için tasarımcınız panelden SVGA ya da hareketli WebP yükler.
   - Görsel gelene kadar uygulama taslaktaki gibi çizilmiş kalbi gösterir. Panel bunu "kod" diye açıkça yazar; olmayan animasyon varmış gibi gösterilmez.
5. **Mevcut Çiftlerin taşınması.**
   - **Öneri:** yukarıdaki tablo. Aynı puan, gece düşüşünün aldığı geri verilir, bugünkü ödüller korunur.
   - Alternatif: seviyeden seviyeye (Lv20 → Lv10). Puanı şişirir; önermem.
   - Panelde Çift sınırı hiç 1'den büyük yapıldıysa söyleyin. O zaman iki Çift bağı olan kişiler için ayrıca karar gerekir.
6. **Kardeş, Kanka ve diğer bağlarda gece düşüşü kalsın mı?**
   - Şartname yalnız İlişki'yi kapsıyor.
   - **Öneri:** İlişki'de düşüş ve 30 günlük kendiliğinden bitiş tamamen kalkar. Diğer 7 türde 19 Kasım kararınız aynen sürer.
7. **Lv9'un rengi.**
   - Şartname "mor-pembe kristal kalp" diyor. Görsel kurallarınız "mor ve mor-pembe gradyan kullanmayın" diyor.
   - **Öneri:** yakut-pembe kristal ve altın sonsuzluk halkası (taslaktaki gibi).
   - Alternatif: yalnız Lv9 için mora izin.
8. **Aktif sesli sohbet puanı (10 dakikada 20 İDP).**
   - Sunucu sesi duymaz.
   - **Öneri:** ikisi aynı odada, mikrofonda ve mikrofonları açıkken (bunu sunucu doğrular), iki telefon da o 10 dakikada en az 60 saniye konuşma bildirirse puan gelsin. Oda sıralamasındaki gibi.
   - Alternatif: bu satır şimdilik kapalı (0) kalsın.
9. **Aralarında Kanka ya da Kardeş bağı olan iki kişi ilişki kurmak isterse.**
   - Bugün iki kişi arasında yalnız tek bağ olabiliyor.
   - **Öneri:** teklif gönderilebilsin. Kabul edilince aradaki bağ sessizce kapanır, puanı ilişkiye taşınmaz.
10. **Fotoğraflı anılar ve ortak kapak.**
    - Otomatik görsel denetimi henüz yok (DENETİM).
    - **Öneri:** Faz 4'te anılar metin ve sistem kartlarından oluşsun (başlangıç, seviye, yıldönümü). Kapak 6 hazır arka plandan seçilsin. Fotoğraf, moderasyon hizmeti seçilince açılsın.
11. **Sıralama ödülleri ve ek sıralamalar.**
    - Haftalık ödüller şartnamedeki gibi: rozet, 7 günlük kalp görünümü ya da çerçeve.
    - **Öneri (aylık):** ilk 3'e 30 günlük özel çift çerçevesi ve rozet.
    - **Öneri (ek sıralamalar):** "Ülke" ve "Aile içi" sıralamaları, Aile sistemi yenilendikten sonra gelsin. Aile işi ayrı bir oturumda yürüyor.

Cevabınız "önerilerle devam" ise Faz 1'e başlarım. Bir maddeyi değiştirmek isterseniz numarasıyla yazmanız yeter.

## Teknik taslak (uygulayan için)

- **Kayıt.** `bonds` tablosu (`kind = 'cift'`) ilişki kaydı olarak kalır; tablo tekrarı yok. Durumlar birebir eşleşir. Eski `/api/bonds/*` uçları ve eski APK akışı aynen çalışır.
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
