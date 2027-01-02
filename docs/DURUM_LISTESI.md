# Durum listesi: iki güncelleme belgesi, APK'daki gerçek hâli

Her madde, telefona kurulan APK'da (gerçek sunucuya bağlı sürüm) ne gördüğünü söyler. Her yeni APK'da güncellenir.

Durumlar:

- **Çalışıyor**: APK'da var ve sunucuya bağlı.
- **Yarım**: bir kısmı var, eksik olan yanında yazıyor.
- **Seviyeyle açılır**: var, ama yeni hesapta seviye yetmediği için görünmez.
- **Kurulum bekliyor**: kod hazır, bir hesap ya da anahtar girilince çalışır.
- **Yalnız telefonda**: sadece kullanan kişinin telefonunda çalışıyor, odadaki diğerleri görmüyor. Ya sunucuya taşınacak ya da gizlenecek.
- **Telefonda denenmeli**: kodda doğru, gerçek telefonda henüz denenmedi.

Son güncelleme: preview-96 sonrası (Küçült, çanta yağmuru, @bahset düzeltmesi).

---

## 30 Aralık 2026: sıfırlanan banlı telefon (panel, sunucu ve yeni derleme)

- **Kurulum bekliyor:** cihaz banı yiyen iPhone fabrika ayarlarına dönse de giremez (Apple anahtarı girilince).
- **Kurulum bekliyor:** Android'de aynısı (Google'ın onayından sonra panelden açılır).
- **Telefonda denenmeli:** Android'de sıfırlanan telefon Kaçak şüphesi'ne uyarı düşürür, girişi engellemez.
- Ayrıntı ve sahiplerin yapacakları: docs/BANLI_TELEFON.md.

## 28 Aralık 2026: rakip uygulama adı geçince panele bilgi (sunucu ve panel)

- Mesajda, oda sohbetinde, anda, yorumda, aile ya da ajans yazısında veya profilde rakip bir uygulamanın adı geçince
  Panel › Yaptırımlar › Reklam uyarıları'na bilgi düşer: hangi uygulama, kim, nerede, kime ve yazı gitti mi.
- Sektördeki uygulamaların adları hazır listededir; liste panelden düzenlenir. Ad yüzünden kimse kendiliğinden
  susturulmaz.
- **Yeni derleme ister:** listeye bu güncellemeyle giren adların oda sohbetinde yakalanması. Panelden sonradan eklenen
  adlar oda sohbetinde yakalanmaz.

## 27 Aralık 2026: emoji listesindeki boşluklar (yeni derlemeyle)

- **Telefonda denenmeli:** Sabit › Emoji'de Müzik'in üçüncü yeri (Eller havaya) boş, Muzip ise yüzsüz sarı bir top
  görünüyordu: liste animasyonun ilk karesini gösterir, onlarınki böyle. Artık ortadaki kareleri gösterilir; atılınca
  eskisi gibi oynarlar.
- Yüzlerin son satırında iki emoji kalıyordu (Gül ve Midem bulandı eklenince 52 oldu). Benzeri olan İğrenç ve Neşeli
  listeden kalktı, satırlar beşer dolu. Eskiden gönderilenler görünür, Favoriler'deki kalır.
- Penguen, Sahne ve VIP paketlerinde dolmayan son satır ortada durur.

## 27 Aralık 2026: isimdeki harf emojisi hep renkli (yalnız sunucu)

- Kullanıcı adındaki 🅰️ 🅱️ 🅾️ 🅿️ emojisi kiminde siyah, kiminde kırmızı görünüyordu: siyah olanlarda emojinin görünmeyen
  renk işareti eksikti. Artık ad kaydedilirken (kayıt, profil, panelden ad düzeltme) işaret eklenir, eski adları geçiş 335
  düzeltir. Normal harfler, mesajlar ve oda adları değişmez. İşaretle 40 karakteri aşan ad olduğu gibi kalır.

## 24 Aralık 2026: odadaki oyun simgesi, yeni derlemeyle

- **Telefonda denenmeli:** Odada roketin üstünde Rüzgâr simgesi. Yalnız Cömertlik ya da Yankı seviyesi 6 ve üstü olan görür;
  sahipler panelden açana kadar kimse görmez. Dokununca oyun odanın alt yarısında açılır, oda sürer. Resmi ve adı sunucudan
  gelir. iPhone'da şimdilik yok. Eski sürümler göstermez. [`RUZGAR.md`](RUZGAR.md)

## 20 Aralık 2026: İngilizce ve Azerbaycanca (yeni derlemeyle, 1.2.7'den sonraki sürüm)

- Ayarlar › Görünüm ve erişilebilirlik › **Dil**: Otomatik, Türkçe, English, Azərbaycanca. Seçince uygulama yeniden açılır.
- Otomatikte Türkiye'de hep Türkçe, Azerbaycan'da Azerbaycanca; başka ülkede telefonun dili, yoksa İngilizce.
- Sunucunun uyarıları ve bildirimler de telefonun dilinde gelir. Eski APK'lar Türkçe almaya devam eder.
- Panelden girilen hediye adları ve duyurular yazıldığı gibi görünür. [`DIL.md`](DIL.md)

## 15 Aralık 2026: oda balonu (Android) ve Canlı Etkinlik (iPhone), yeni derlemeyle

- **Telefonda denenmeli:** Odadayken (küçültülmüş ya da oda ekranında) uygulamadan çıkınca oda, ana ekranda, arama
  ekranında ve başka uygulamaların üstünde yuvarlak bir **balon** olarak kalır: oda kapağı (yoksa koyu zemin) üstünde ses
  çubukları; mikrofondaysan altında küçük bir mikrofon işareti (açıksa yeşil, kapalıysa gri) ve yeşil/pembe halka.
  Parmakla sürüklenir, bırakınca en yakın kenara yapışır ve yerini hatırlar; dokununca uygulama odayla açılır; köşedeki
  × odadan çıkarır. Uygulama öne gelince balon kaybolur, uygulama içindeki mini oda kartı kalır.
- **İzin:** telefonun "Diğer uygulamaların üzerinde göster" izni gerekir. Oda ilk küçültülünce kısa bir açıklama ve
  **İzin ver** / **Şimdi değil** çıkar; "Şimdi değil" denirse 7 gün sorulmaz, her şey eskisi gibi çalışır (yalnız balon
  çıkmaz). **Ayarlar › Görünüm ve erişilebilirlik › Odayı küçültünce ekranda balon göster** (varsayılan açık).
- **iPhone (Canlı Etkinlik), telefonda denenmeli:** iOS hiçbir uygulamaya bütün ekranların üstünde duran pencere izni
  vermiyor. Onun yerine oda, açık olduğu sürece **kilit ekranında ve Dynamic Island'da** görünür: oda adı, mikrofon
  durumu; dokununca uygulama odayla açılır; iOS 17 ve üstünde **Çık** düğmesi odadan çıkarır. İzin sorulmaz (iPhone
  Ayarlar › Similar Club › Canlı Etkinlikler ile kapatılabilir). Ayarlar'daki satır iPhone'da "Odayı kilit ekranında
  göster" adını taşır. **İmza:** iPhone derlemesinde artık ikinci bir parça (com.similarclub.app.roomactivity) var;
  kendi imzanızla imzalarken onun için de bir provisioning profili gerekir. Web'de yok.
- Mini oda kartı her ekranda ekranın kendi kartlarının üstünde çizilir (Android'de katmanı yükseltildi).

## 8 Aralık 2026: web mağazası (yalnız sunucu, APK'da değişen yok)

- **APK'da yok, olmayacak:** uygulamadan web mağazasına bağlantı yok (Google Play ve App Store yasaklıyor). Mağaza
  sunucuda `/store` adresinde; **kapalı başlar**, gerçek para kapalı ([`WEB_MAGAZA.md`](WEB_MAGAZA.md)).
- **Eski ve yeni APK'da görünenler (sunucudan):** web mağazasına girişin kodu **Mesajlar › Similar Ekibi**'ne ve
  bildirim olarak gelir; mağaza oturumu **Cihazlarım**'da "Web mağazası" adıyla görünür, kapatılabilir. Web'den alınan
  jeton cüzdanda ve hesap geçmişinde her jeton gibi görünür.

---

## 5 Aralık 2026: iPhone'da Google ve Apple ile giriş (kod)

- **Kurulum bekliyor, telefonda denenmeli:** iPhone sürümü için **Google ile devam et** ve Apple'ın kendi **Apple ile
  devam et** düğmesi. Kod ve sunucu hazır; Apple Developer hesabı olmadığı için iPhone'da hiç denenmedi. Açmak için
  [`SUNUCU.md`](SUNUCU.md) "Google ile giriş" 7. adım ve "Apple ile giriş". Android APK'da değişen bir şey yok (Apple
  düğmesi yalnız iPhone'da). Apple ile açılan hesap Android'de, iPhone'da Ayarlar'dan e-posta eklendikten sonra e-posta
  koduyla girer.

---

## 5 Aralık 2026: oda yetkileri sunucuda (eski ve yeni APK)

- **Özel oda üyeliği başvuruyla:** özel odada "Üye ol" yerine "Başvur" görünür; oda sahibi ya da yöneticiler onaylayınca
  üye olunur ve özel odaya girilir (şifreliyse üye şifresiz girer). Önceden herkes tek dokunuşla üye olup özel odanın
  kapısını ve şifresini aşabiliyordu. Oda ayarlarında özel odanın üyelik satırı "Katılma başvurusu" görünür; "Başvuru
  gerekmiyor" seçilirse "Özel odada üyelik başvuruyla olur; herkese açık üyelik için önce oda tipini değiştir" yazar.
  Eski APK'da da aynı (sunucudan geliyor). Daha önce bu yolla üye olanlar üye kalır. Telefonda denenmeli.
- **Yasaklar:** yönetici, oda sahibinin ya da Süper Yöneticinin koyduğu ve süresi dolmamış yasağı (kara liste dahil) yeniden
  "Odadan çıkar"la değiştiremez: "Odadan çıkarılamadı · Bu kişinin yasağını senden yetkili biri koydu; yalnızca o ya da
  oda sahibi değiştirebilir". Önceden 1 dakikalık çıkarmayla kara listeyi kendi yasağına çevirip kaldırabiliyordu.
- **Yetkili kontenjanı (15 Aralık 2026, sahiplerin kararı):** odanın toplam yetkilisi oda sahibi ve 1 Süper Yönetici dahil
  Lv.1 3, Lv.2 4 … Lv.14 16, Lv.15 20; her odada en çok 1 Süper Yönetici (1 Ocak 2027: ikisi de seviye seviye panelden değişir, `docs/SEVIYE_AYARLARI.md`). Sunucu uygular (eski APK'da da); yeni APK
  sayıları "sen dahil" gösterir, odada Süper Yönetici varken ikincisini yapma düğmesi nedenini söyler. Fazla Süper
  Yöneticiler göçle Yönetici oldu (en önce atanan kaldı); fazla yöneticiler çıkarılmadı, oda sınırın altına inene kadar
  yeni yönetici alınmaz.

---
## 4 Aralık 2026: oda arka planları panelden

- **Telefonda denenmeli:** Oda süslemesinin arka planları panelde **Mağaza › Oda arka planı** sekmesinden değişir: ad,
  fiyat, gün (süresiz olabilir), satış, sıra, resim; yeni arka plan eklenir, silinince alanlara kullanılmamış kısım iade
  edilir. Yeni APK panelin adını ve resmini gösterir; eski APK eklenenleri görmez, fiyatı değişeni almak isterse
  güncelleme ister ([`ODA_SUSLEMESI.md`](ODA_SUSLEMESI.md)).

---

## 4 Aralık 2026: oda kaydı, odalar sıralaması

- **Moderasyon geçmişi ve Oda günlüğü (gerçek odada):** artık yalnız bu telefonun bu ziyaretteki işlemlerini değil, sunucunun tuttuğu kaydı gösteriyor: odadaki tüm yetkililerin işlemleri, en yeni önce, 50'şer satır, "Daha fazla" ile devamı. Her satırda saat, yapan (adı ve ID'si), ne yaptığı ve kime. Yalnız oda sahibi ve yöneticiler görür. Platform ekibinin işlemi "Similar Club ekibi" diye görünür. Yeni kayda giren işlemler: yönetici ve DJ atama/alma, mikrofon kilidi, kuyruk reddi, üyelik kabul/ret, ayar değişikliği, odayı kapatma (eskiden kayda girmiyordu; bu güncellemeden önceki bu işlemler listede yok). Eski APK'da değişiklik yok. Telefonda denenmeli.
- **Sıralama › Odalar (gerçek sunucu):** Günlük/Haftalık/Aylık seçenekleri bu sekmede kalktı; ölçüt "Şu an odada" yazıyor. Sayı odada şu an olan kişi sayısıdır. Döneme göre tekil ziyaretçi sayısı sunucuda yok (eskiden yanlışlıkla "Tekil katılımcı" yazıyordu ve üç dönem aynı listeyi gösteriyordu).

---

## 3 Aralık 2026: masa, sıralama, profil, bonus

- **Oyun masası, Okey, Pişti, Batak, Ludo, Fiske:** yeni görünüm. Telefonda denenmeli.
- **Katkı sıralaması (odada ilk üç fotoğrafa dokununca):** yeni görünüm. Telefonda denenmeli.
- **Profil:** sesli tanıtım ve "odada" kapağın sağında birer düğme; odadaki düğme o odaya götürür, eski kartlar kalktı.
- **Haftalık bonus:** en az 10.000 elmas kuralı ve bonus tablosu Yayıncı Merkezi'ndeki kartta.

## 4 Aralık 2026: yayıncı ekranlarındaki para rakamları sunucudan (yeni APK)

- **Ajans hak edişi Coins Bank'a (6 Aralık 2026):** ajans sahibi Gelir › Ajans komisyonu ya da Ajans ofisi › Ödemeler'deki "Coins Bank'a aktar" ile kapanmış dönemin hak edişini seçtiği Coins Bank'a (Jeton Noktası) anında aktarır; Coins Bank ajansa TL öder. Yalnız yeni uygulamada; eski APK'da düğme yok, aktarılan ödeme listede "Ödendi" görünür.
- **Ajans komisyonu (Yayıncı Merkezi):** artık hep %40 yazmıyor; ajansın bu haftaki seviyesinin oranını (%35–%100) ve görünen seviyenin adını (Bronz ve üstü) sunucudan gösteriyor. Sunucu oranı göndermezse oran ve komisyon satırı hiç gösterilmez. Eski APK hâlâ %40 yazar (yalnız bilgi; kimsenin parası değişmez).
- **Elmasın dolar karşılığı (Gelir, Gelir detayı, Yayıncı Merkezi, Para çek, Coins Bank, ajans hesabı):** Canlı ayarlar › `diamonds_per_usd` değeriyle hesaplanıyor (eskiden hep 1.000 elmas = 1 $). Gelir detayındaki "Birikmiş çekilme" her talebin kendi yazılmış USD tutarını topluyor.
- **Para çek:** dolu gelen tutar, sunucunun tek talep sınırını ve bu haftadan kalan hakkı aşmıyor; kalan en azın altındaysa boş geliyor. Coins Bank yolunda (satış) ödeme sınırları yok: tutar çekilebilir bakiyeyle dolu gelir. Gelir'deki bilgi kutusu en az çekim tutarını sunucudan yazıyor.

## 4 Aralık 2026: çıkartma paketleri, mikrofon efektleri, ilişki geçmişi (yeni APK)

- **Çıkartma paketleri ve mikrofon efektleri:** sahip olunanlar artık sunucudan gelir. Yetkilinin verdiği (ya da ödül olarak gelen) paket ve efekt emoji panelinde ve mağazada açılır; geri alınan ya da süresi biten kapanır. Panel açılınca liste en çok dakikada bir yenilenir. Eski APK'da yetkilinin verdiği paket ve efekt hâlâ kilitli görünür.
- **İlişki Merkezi › Puan geçmişi** (eski adı Tüm geçmiş; kart "Kazanımlar ve kayıplar", eski adı "Son kazanılan deneyim"): bütün kazanım (+) ve kayıp (−) satırları nedeniyle, 30'ar 30'ar. **Bugünkü deneyim**'de her hedefin gece kaybı ve "?" kurallar ekranı (`iliski/kurallar`); birebir görüşme yeni satır. Gece kayıpları, seviye düşmesi ve 0'da / 3 hareketsiz günde bitiş sunucuda ([`ILISKI_PUAN_KURALLARI.md`](ILISKI_PUAN_KURALLARI.md)). Telefonda denenmeli.

---

## Paket 1'de düzelenler

- **Odadaki hareketli animasyonlar:**
  - Ücretli olanlar artık sunucuda ödeniyor ve odadaki herkes görüyor.
  - Daha önce sadece gönderenin telefonunda oynuyordu, jeton da sonunda geri dönüyordu.
  - Ücretsiz tepkiler de artık herkese gidiyor.
- **Mikrofondaki emoji tepkileri:** Artık herkes görüyor. Önceden sadece gönderende görünüyordu.
- **Moderasyon:** Gerçek odalardaki sahte "2 açık rapor" yazısı kaldırıldı.
- **Oda sahibinin ayarları (artık sunucuda, odadaki herkes görüyor):**
  - **Kapak:** Oda sahibi ve Süper Yönetici seçebiliyor.
  - **Oda teması:** Sadece oda sahibi.
  - **Odada hediye efektleri aç/kapa:** Sadece oda sahibi.
  - **Üst çubuktaki ayar düğmesi:** Oda sahibi ve yöneticilerde de görünüyor.

## Paket 2'de düzelenler (oda)

- **Geri tuşu:** Oda menüsünde iki adım geri doğru çalışıyor. Menüden başka ekrana gidip dönünce menü yeniden açılıyor.
- **Oda ayarları artık sunucuda, odadaki herkes için aynı:**
  - yavaş mod, yasaklı kelimeler, bot (girişte hoş geldin ve kurallar)
  - oda tipi, mikrofon izni (Lv.4), Patron koltuğu (Lv.3)
  - oda üyeleri (katıl, başvur, onayla, çıkar), kara liste
  - özel oda, kişi sınırı, odayı profilde göster, ekran görüntüsü engeli
- **Etkinlikler ve soru-cevap:** Sunucuda, odadaki herkes görüyor.
- **Başkalarının görünümü:** Çerçeve, sohbet balonu, giriş efekti ve konuşurken mikrofon efekti herkese görünüyor.

## Paket 3'te düzelenler (Aile)

- **Günlük görevler:** Sunucu, üyelerin gerçekten yaptıklarından sayıyor. Yoklama günde bir.
- **Haftalık sandıklar:** Ailenin haftası yetince açılıyor. Normal jeton veriyor (2 Ocak 2027'den beri hediyede de harcanır). Kişi başı haftada bir.
- **Aile sohbetinde hediye:** Sadece aileden birine gidiyor, sohbette görünüyor. Gelir'de ayrı satır.
- **Ailem ekranı:**
  - bu hafta, sıra, aktif üye, öne çıkanlar
  - aile odası (liderin açık odası)
  - seviye ayrıcalıkları, aile kuralları
  - liderin seçtiği etiket ve tema
- **Uyum Köşesi:** Ailedeki gerçek ikililer ve Çift hediyesi.
- **Diğer:** Keşfet'teki Aile kısayolu açıldı. Oda kartında oda sahibinin ailesi görünüyor.
- **PR #87 ile eklenenler:**
  - üye davet (lider ve yardımcı; davet edilen bildirim alır, Aile ekranında Katıl/Reddet)
  - çevrim içi üyeler, odadaysa "Git"
  - aile sıralaması (kendi ailen işaretli)
  - aileyi şikâyet
  - aile sohbetinde Görevler, Uyum Köşesi ve Ailem kısayolları

## Aile Faz 1

Ayrıntı: [`AILE_FAZ1.md`](AILE_FAZ1.md).

- **Aile kurmak:** koşullar ekranda (Cömertlik Lv.10 (6 Aralık 2026'dan; Yankı sayılmaz), hesap 7 gün, ceza yok), 5.000 jeton; ad, etiket, slogan, kategori, dil, arma ve renk.
- **Katılmak:** herkese açık, başvuruyla (notla), yalnız davetle, geçici kapalı; ailenin kendi koşulları; davet kodu; ayrılınca 24 saat bekleme.
- **Rütbeler:** Aile Reisi, Reis Yardımcısı (2), Aile Yöneticisi (5), Kıdemli Üye, Aile Üyesi; herkes kendi altındakine karar verir.
- **Reislik:** devir yeni reisin kabulüyle; reis devretmeden ayrılamaz; dağıtma 72 saat sonra, vazgeçilebilir.
- **Ekranlar:** Aileler (beş sekme, ad/ID/kodla arama), Aile kur, Aile Merkezi, Üyeler, Aile ayarları, Aile geçmişi.
- **Panel:** Aileler'de genel bakış, aile penceresi, durum (kısıtlı, askıda), içerik düzeltme, reis atama.
- **Kalkan:** "Haftalık aile bonusu (tahmini)" yazısı (hiç ödenmiyordu).

## Aile Faz 2

Ayrıntı: [`AILE_FAZ2.md`](AILE_FAZ2.md).

- **Aile sohbeti:** yanıt, @etiket, fotoğraf, sesli mesaj (60 sn), oda paylaşma, silme ("Bu mesaj silindi"), canlı gelir.
- **Duyurular:** megafonla yazılır, üstte en çok 3 sabit mesaj, aileye bildirim.
- **Yönetim:** yetkili, kendinden düşük rütbelinin mesajını siler, sohbette 1 saat–7 gün susturur.
- **Aile Asistanı:** hoş geldin, rütbe, yeni reis, seviye, haftalık özet, yıl dönümü; Canlı ayarlardan kapatılır ve sözleri değişir.
- **Aile odaları:** odanı aileye bağla (herkese açık, yalnız üyelere, etkinlik); Odalar'da ailenin etiketi ve kilit.
- **Tercihler:** sohbet bildirimi (her mesaj, etiketlenince, kapalı), duyurular, asistan, "Profilimde ailemi göster".
- **Panel:** aile penceresinde Sohbet sekmesi; silinenleri görür, gerekçeyle siler.

## Aile Faz 3

Ayrıntı: [`AILE_FAZ3.md`](AILE_FAZ3.md). Canlı ayarlar'dan açılana kadar kapalı.

- **Puanlar:** katkı (kişinin), aile deneyimi (seviye), birlik puanı (ortak görev); jetona ya da paraya dönmez.
- **Katkı kaynakları:** ziyaret, geçerli mesaj, aile odasında süre, aile üyeleriyle konuşma, görev, aktif yeni üye, farklı üyelerle konuşma, hediye; her biri günlük sınırlı, sunucu sayar.
- **On aile seviyesi** (Yeni Yuva → Similar Hanedanı, kapasite 30 → 250) ve **on kişisel seviye**; açıldığı gün her aileye üyelerini alacak başlangıç deneyimi.
- **Görev Merkezi:** günlük, haftalık, ortak ve özel dönem görevleri; ödül bir kez. Aile durumu: Çok Aktif, Aktif, Sakin, Hareketsiz.
- **Panel:** puan hareketleri, gerekçeli düzeltme ve geri alma, görev yönetimi.

## Aile Faz 4

Ayrıntı: [`AILE_FAZ4.md`](AILE_FAZ4.md). Canlı ayarlar'dan açılana kadar kapalı.

- **Haftalık prestij:** 100 üzerinden yedi parça (aktif üye, oran, görevler, sosyal, oda, devamlılık, hediye en çok %10); dakikada bir.
- **Hafta kapanışı:** Pazartesi 00:00; ilk üçe deneyim, prestij ve "Haftanın Ailesi" rozeti.
- **Sıralama:** Haftanın, Ayın, Yükselen, Yeni, En Aktif, En Başarılı Görev, Ülkende, Genel.
- **Aile Mücadelesi:** davet, kabul/ret, 1–7 gün, canlı tablo, kazanana deneyim + prestij + rozet; itiraz ve yönetim kararı. Bahis ve para yok.
- **Panel:** mücadeleler, itiraz kararı, durdurma.

## Aile Faz 5

Ayrıntı: [`AILE_FAZ5.md`](AILE_FAZ5.md). Canlı ayarlar'dan açılana kadar kapalı. Görseller sahiplerden bekleniyor (şimdilik 3B ikon ve renk).

- **Aile Hazinesi:** birlik puanıyla dört sandık; her biri listesinin sıradaki parçasını verir (şans yok). Ödül jetonlu eski sandıklar kapanır.
- **Koleksiyon:** ailenin rozet, çerçeve, sohbet teması, madalyası; kişinin unvan ve madalyası. Seviye, hafta, mücadele, anıt, sandık ve kampanyadan.
- **Birlik Anıtı:** her ay beş aşama, üyelerin birlikte yaptıklarından (hediye saymaz); her aşamada ödül ve kutlama.
- **Panel:** parça kataloğu, parça verme ve geri alma, anıt ayları.

## Aile Faz 6

Ayrıntı: [`AILE_FAZ6.md`](AILE_FAZ6.md).

- **Hile taraması (saatte bir):** aynı cihazdan birden çok üye, sık aile değiştirme, karşılıklı büyük hediye, birçok ailede görev ödülü. Tarama yalnız işaretler.
- **Yönetimin kararı:** incele, beklet (o ailedeki yeni puanlar bekler; kişi itiraz yazar), serbest bırak, son günlerin puanlarını geri al, temizle; hepsi gerekçeli ve denetim kayıtlı.
- **Performans:** aile sayımları gün ve zaman indeksleriyle; Birlik Anıtı tek sorguda. 10.000 aileyle yerel yük testi.
- **Panel:** Şüpheli sekmesi, genel bakışta bekleyen kayıtlar, sağlık uyarısı.

## Paket 4'te gelenler (bildirimler)

- **Aramalar çalacak:** Uygulama kapalıyken de çalacak, kendi zil sesiyle.
- **Bildirimler:** Mesaj, hediye ve takip bildirimleri gelecek.
- **Kurulum:** Kod hazır. Firebase dosyaları girilince açılır (aşağıda).

## Mağaza yönetimi (yeni APK)

- **Çalışıyor (yeni APK):** çerçeveler, giriş efektleri, sohbet balonları ve ses dalgaları finans panelinden yönetiliyor (Hediye ve mağaza › Mağaza).
  - Uygulamanın kendi eşyalarının adı, fiyatı, süresi, VIP seviyesi, satışta olup olmadığı ve sırası değişir.
  - Yeni çerçeve: saydam PNG yüklenir, fotoğrafın çevresine çizilir.
  - Yeni giriş efekti: video ya da SVGA yüklenir, odaya girenin adı isim plakasına yazılır.
  - Yeni sohbet balonu: iki renk ve yazı rengi, ya da köşeleri bozulmadan uzayan bir resim.
  - Yeni ses dalgası: on dört stilden biri ve renkleri; Parıltı'da dönen şekil resim olabilir. Son dokuz stil (Ekolayzır, Yıldız tozu, Kuyruklu yıldız, Kalp atışı, Çift yörünge, Ses dalgası, Alev çemberi, Kuzey ışıkları, Elektrik) yalnız yeni APK'da.
  - 18 yeni ses dalgası (28 Kasım 2026) mağazada: 4'ü her APK'da (eskide sade), 14'ü yeni APK'da. Liste: [`MAGAZA_YONETIMI.md`](MAGAZA_YONETIMI.md).
  - Yeni APK dalgaları Skia ile çizer: neon, parlama, alev, ışık perdeleri, şimşek; sese göre oynar. "Efektleri kapat" açıkken sade halka.
  - Resimli çerçeve takan konuşunca dalga çerçevenin iç boşluğunda, fotoğrafın kenarında görünür (önceden çerçevenin arkasında kalıp görünmüyordu).
  - Ücretsiz eşya (5 Aralık 2026): panelde fiyatı 0 olan eşya, süre paketi ve koltuk rengi "Ücretsiz" yazar, "Ücretsiz al" ile jeton düşmeden verilir (önceden telefon bunları atıyordu: mağazada da, sahibinin üstünde de görünmüyordu).
- **Eski APK'lar:** kendi mağazasını gösterir; değişen eşyayı alamaz ("uygulamayı güncelle"), yeni eşyaları görmez. Ücretsiz (fiyatı 0) eşyayı ve koltuk rengini satmaz ama sahibinin üstünde çizer; ücretsiz süre paketini hiç görmez (eşyanın diğer süreleri satılır).
- Ayrıntı: [`MAGAZA_YONETIMI.md`](MAGAZA_YONETIMI.md).

## Çarşı ve Çantam (yeni APK)

- **Çarşı:** Mağaza'nın yeni adı. Binek kalktı, tek ad Giriş efekti (23 Aralık 2026).
- **Çerçeve önizlemesi (Güncelleme 7):** Çerçeveler sekmesinde "Önizle" (ya da çerçevenin resmine dokunmak) çerçeveyi kişinin kendi fotoğrafıyla gösterir: büyük, odada mikrofonda (odanın kendi koltuk ölçüsüyle, yanında boş koltuklar) ve profilde. Panelden eklenen çerçeveler de aynı yoldan çizilir. Altındaki düğme Çarşı'nınki: fiyat (onay sorulur), Kullan / Çıkar ya da VIP kilidi. Önizleme hiçbir şey satın almaz, takmaz, sunucuya gitmez.
- **Çantam (Profil › Çantam):** kişinin bütün eşyaları sekmelerle (Hediyeler, Çerçeveler, Giriş efektleri, Sohbet balonları, Ses dalgaları); her birinde kalan gün, nereden geldiği ve Kullan.
  - Eşyalar artık sunucudan okunur: başka telefonda alınan ya da yetkilinin verdiği eşya da görünür.
- **Seviye ödülleri:** panelde bir VIP, Cömertlik ya da Yankı seviyesine eşya bağlanır (Seviye ve VIP › Seviye ve görev ödülleri); o seviyeye gelen Çantam'ında bulur.
- **Etkinlik ödülleri:** panelde bir etkinliğe eşya bağlanır (Etkinlikler › Ödül); etkinlik sürerken odaya giren herkes etkinlik bitince Çantam'ında bulur. Etkinlik sayfasında "Katılım ödülü" satırı.
- **Görev ödülleri:** panelde günlük "1 görüntülü arama yap" görevine eşya bağlanır (Seviye ve görev ödülleri › Görev); görevin ödülünü alan Çantam'ında bulur. Görevler ekranında eşyanın adı görünür.
- **Mağaza hediyesi (yeni APK, Aralık 2026):** Mağaza'daki kartın köşesindeki küçük 🎁 ile eşya başkası için alınır (Son sohbetler, Odadakiler, ID ile; süre, kısa not). Profilde ve odadaki kişi kartında "Mağazadan hediye et" kısayolu. Eşya alıcının Çantam'ına gider; alıcıya elmas ya da kazanç yazılmaz. Alıcıya bildirim ve sohbet kartı. Eski APK gönderemez, aldığını "Çarşı" olarak görür.
- **Eski APK'lar:** Çantam yok, Binek sekmesi durur; seviye ödülleri güncelleyince gelir.
- Ayrıntı: [`CANTA.md`](CANTA.md).

## Seviye ve VIP ayarları (yeni APK)

- **Rütbe yenilendi (yeni APK, 21 Kasım; [`SEVIYE_AYARLARI.md`](SEVIYE_AYARLARI.md)):** Şövalye … Dük; jetonla 7/30/90 gün paketleri, aynı kademe süreyi uzatır; 28 hak, yapılmayanlar "Yakında"; Rütbe artık VIP seviyesi vermez. Eski APK eski adları ve tek paketi (30 gün) gösterir.
- **Rütbe Faz 2 (yeni APK, 29 Kasım; [`RUTBE_MOTORU.md`](RUTBE_MOTORU.md)):** telefon rütbesini artık sunucudan okur (süre bitince kalkar, yönetimin verdiği rütbe görünür). Rütbe rozeti profilde, kişi kartında, koltukta, oda sohbetinde, oda kullanıcı listesinde, mesajlarda ve sıralamalarda; kullanıcı adı stili (kademeye göre 7 stil); oda kullanıcı listesinde Rütbeliler sekmesi; kademe tasarımlı kişi kartı; Rütbe Ayrıcalıklarım ekranı (aç/kapa, stil seçimi). Aile listelerindeki rozet Aile sistemiyle gelecek. Faz 3'ün ilk kısmı: rütbeli girişte "⚔️ Kont Ada aramıza katıldı", girişin rütbesini sunucu söyler (kişi kapatabilir), aynı kişinin giriş efekti dakikada bir, oda sahibi giriş efektlerini Hepsi / Hafif / Kapalı yapabilir (eski APK bilmez). Rütbe Hediyeleri rafı hazır; panelden hediye eklenince açılır (eski APK göstermez). Faz 4: Mesajlar'da kademe balonu ve kendi ekranında kademe tonu (Vikont+), profilde kademe bandı (Vikont+) ve ışıldayan kademe simgesi (Kont+), ziyaretçi geçmişi (Vikont son 3 gün, Kont+ hafta; eski APK da görür). Faz 5: oda karşılama mesajı (Kont+; odaya girene kendi ekranında sistem satırı, 24 saatte bir; eski APK göstermez). Faz 6: rütbe bitişine 7 gün / 3 gün / 24 saat kala, bitince, yenilenince ve yükseltilince SimilarClub Sistem bildirimi (eski APK da görür); alım onayında önizleme (yeni APK). Eski APK'lar rozet ve stili göstermez; rozetini gizleyen kişinin rütbesi onlarda da görünmez.
- **Rütbe aile ayrıcalıkları (yeni APK, 16 Aralık; [`RUTBE_MOTORU.md`](RUTBE_MOTORU.md) › Aile ayrıcalıkları):** Markiz ve üstü, ailesinde arma yetkisi varsa Aile ayarları › Görünüm › Rütbe armaları'ndan 6 rütbe armasından kademesine uyanı seçer (kilitliler "X ve üzeri rütbelerde açılır"); rütbe bitince arma ailede kalır. Eski APK bu armaları Çadır olarak çizer. Aile sohbetinde uzun bas › Çevir (Kont 50, Markiz 150, Dük 500 / gün): Google çeviri anahtarı girilene kadar görünmez ("Yakında"), girilince oda çevirisiyle birlikte açılır; hakkı olmayana kilitli görünür. Eski APK'da aile çevirisi yok.
- **Rütbe emojileri ve hediyeleri (yeni APK, 16 Aralık; [`RUTBE_MOTORU.md`](RUTBE_MOTORU.md)):** emoji panelinde Rütbe sekmesi, 20 hareketli emoji (Şövalye 3 … Dük 20); her gönderimi sunucu denetler. Eski APK sekmeyi görmez; gelen emojiyi mesajda resmiyle (ya da `⟦…⟧` yazısıyla) görür, odada görmez. Ekibin 10 Rütbe hediyesi kapalı gelir; fiyat onayından sonra panelden açılır, eski APK göstermez.
- **Rütbe Faz 9: görseller (yeni APK, 16 Aralık; [`RUTBE_MOTORU.md`](RUTBE_MOTORU.md)):** hareketli profil fotoğrafı (Vikont+; video ya da GIF'ten, sunucu kare WebP yapar), dinamik oda kapağı (Kont+; Odalar listesinde hareketli) ve rütbeyle ücretsiz özel oda arka planı (Markiz+; rütbe bitince kalkar). Eski APK durağan profil fotoğrafını ve durağan kapağı görür, rütbeyle arka plan başlatamaz; ücretli özel süsleme aynen duruyor.
- **Çalışıyor (yeni APK):** VIP, Rütbe, Cömertlik, Yankı ve Abonelik finans panelinden (Seviye ve VIP › Seviyeler ve VIP) ayarlanıyor; telefon ayarı katalogla alıyor.
  - VIP sayfası: seviye adları, puanları ve hangi hakkın hangi seviyede açıldığı.
  - Abonelik: hangi paket görünür, etiketi, uygulamada yazan fiyat.
  - Rütbe: kademe adı, fiyatı ve günü. Değişen kademe gösterilen fiyat ve günle alınır.
  - Seviye sayfası: Cömertlik ve Yankı puanları, grup adları; seviye düşmesi açıksa kuralı yazar.
  - Oda seviyesi (5 Aralık 2026'dan sonraki APK): Seviye ayarları › Oda'daki XP'ler. Oda ayarlarındaki "Oda seviyesi" satırı ("Lv.N için X XP daha" ve çubuğu) ve Oda Seviyesi ekranının kartları ("Gereken XP", "Sonraki seviye için", "Bu seviye için … XP daha") panelin eşikleriyle hesaplar; aynı sayfadaki oda istatistikleri kartıyla artık aynı sayıyı söyler. Önceden bunlar APK'nın içindeki tabloyla hesaplanıyordu: panelde eşik değişince oda Lv.2'yken "7.000 XP daha" ya da dolu çubuk ve "0 XP" görünebiliyordu.
- **Eski APK'lar:** seviyeyi kendi içindeki eşiklerle gösterir; sunucunun denetimleri herkes için ayara uyar. Panelde değişmiş Rütbe kademesini eski APK alamaz, "uygulamayı güncelle" görür. Oda seviyesinin kendisi (Lv.N) eski APK'da da sunucudan gelir; yalnız "kaç XP kaldı" çubuğu ve seviye kartlarındaki XP sayıları APK'nın içindeki tabloyla kalır.
- Ayrıntı: [`SEVIYE_AYARLARI.md`](SEVIYE_AYARLARI.md).

## Oda roketi (yeni APK)

- **Kapalı gelir:** finans panelinde Hediye ve mağaza › Oda roketi'nden açılır (şansla dağıtılan, nakde dönebilen ödül; hukuki değerlendirme gerekir).
- **Açılınca (yeni APK):** odanın adının altında roket düğmesi; odadaki hediyeler roketi doldurur (günde 5 seviye, 00:00'da sıfırlanır), seviye dolunca roket kalkar, ödüller o seviyeye katkı verenler arasında çekilir (normal jeton ya da birkaç günlük mağaza eşyası).
- **Telefonda denenmeli:** kalkış gösterisi ve roket penceresi gerçek telefonda henüz denenmedi. Güncelleme 7 (yeni APK): düğme "Lv.2 · %12,9" yazar; kalkış ekrandaki ve sıradaki hediyeleri bekler, sonraki hediyeler kalkışı bekler. İki telefonla, videolu bir hediyeyle seviye doldurularak denenmeli.
- **Eski APK'lar:** roketi göstermez; hediyeleri roketi doldurur, kazandıkları hesaplarına geçer. Ayrıntı: [`ODA_ROKETI.md`](ODA_ROKETI.md).

## Paket 5'te gelenler

- **Ajans kazançları:** Gerçek dosya olarak (Excel'de açılır) paylaşılıyor.
- **Mesajda fotoğraf:**
  - Yayıncıyla kalp seviyesi 3'te açılıyor.
  - Diğer kişilerle karşılıklı takipte açılıyor.
  - Depo (R2) 9 Kasım'da kuruldu.
- **Alt menü:** "Benzerler" artık "Ana Sayfa". Odalar'ın simgesi mikrofon oldu.

## Tasarım yenilemesi (3 Aralık 2026, yeni APK)

- **Sıcaklık:** sohbet ettikçe yükselen eski "sohbetteki kalp" artık alev simgesiyle Sıcaklık. İlişkinin Kalp Seviyesi'nden ayrı; puan kuralları değişmedi.
- **İlişkide 10 hareketli kalp:** her Kalp Seviyesi'nin kendi kalbi var. Mikrofonda yan yana oturan çiftin arasında seviye yükseldikçe kalp büyür; ışık, yükselen minik kalpler, halka, yıldız ve ışınlar eklenir. Biri konuşunca kalp sesle büyür ve eşine kalp gönderir; ikisi birden konuşunca kalpler saçılır. "Animasyonları azalt" ve "Efektleri kapat" durdurur.
- **İlişki Merkezi ve Çiftler Sıralaması** yeniden tasarlandı. Sıralama Odalar'daki banner'dan ve oda içinde sağda kayan simgeden (ilk sırada roket, ikinci sırada Çiftler) açılır.
- **20 yeni sohbet balonu** mağazada (30 gün, 400–3.000 jeton; fiyat panelden değişir). **Rütbeye özel 5 balon** ayrı, satılmaz.
- **Rütbe çerçevesi:** 5 kademenin ışıklı, hareketli çerçevesi. Kendi çerçevesini giymeyen Rütbe üyesi kademesininkini giyer.
- **Görüşme:** geri tuşu görüşmeyi bitirmez, küçük pencereye alır. Bitince yeni ekran ve Kapat düğmesi var. Cevaplanmayan arama sohbete "Cevapsız arama" satırı düşürür.
- **Odalar banner'ları** kutusuna sığar; görselleri yenilendi.

## Kalp, arama ve Bağlar (yeni APK)

- **Sıcaklık (eski adı sohbetteki kalp):** iki kişinin yakınlığı, Bağlar'dan ayrı.
  - Hediyeler, ücretli mesaj ve dakikalar doldurur (jeton başına 1 puan). Sohbet de doldurur: yazılı ve sesli her mesaj 2 puan, günlük sınır yok (30 Ara 2026; önce günde en çok 60).
  - Konuşmayınca yavaş düşer: puan 7 gün tam sayılır, sonra her 14 günde yarıya iner.
  - 5.000 jetonluk bir hediye görüntülü aramayı hemen açar (kalp seviyesi 3). Sesli arama seviye 2'de.
  - Sayıların hepsi Canlı ayarlar › Birebir ve eşleşme'den değişir.
- **Arama öncesi:** ücretli aramada bir kez sakin bir not: "Bu arama ücretlidir; dakika başına … jeton ücret kesilir."
- **Değişen ücret (Aralık 2026, yeni APK):** mesaj ve arama, sohbetin ya da arama notunun gösterdiği ücretle gider.
  Ücret arada değiştiyse (ya da sohbet ücreti henüz okumadan "ücretsiz" görünüyorsa) mesaj gitmez, arama çalmaz, jeton
  düşmez: mesajda yeni ücret ve "tekrar dene", aramada "Ara · dakikası … jeton" düğmesi çıkar. Eski APK'lar bugünkü
  gibi o anki ücreti öder. Ücret göstermeyen yerler de eskisi gibi o anki ücretle gider: Selam düğmesi, etkinlik ve oda
  paylaşımı, sohbetteki cevapsız arama satırından geri arama, odadaki Mesajlar penceresinden arama.
- **Arama sırasında:** ödeyen taraf dakika ücretini ve harcadığını görmez; arama bitince yalnız süreyi görür (harcama cüzdan geçmişinde ve Aramalar listesinde). Kazanan taraf her dakika kazandığı elması ve büyüyen toplamı görür, 5 dakikada bir daha büyük bir teşvik notu çıkar; bitişte kazandığı elması görür.
- **Aramada ses nereden çıkar (27 Aralık 2026, yeni sürüm):** sesli arama ve sesli Hemen Tanış **ahizeden** başlar; eskiden
  odanın ses ayarını kullandığı için kendiliğinden hoparlörden geliyordu. Görüntülü arama hoparlörden başlar. Kulaklık ya da
  Bluetooth bağlıysa ses oradan gelir, arama sırasında takılınca da ona geçer. Görüşme ekranındaki hoparlör düğmesi açar,
  kapatır. Sesli aramada telefon kulağa gelince ekran kararır. Arama bitince odanın sesi eskisi gibi hoparlörden sürer;
  odaların ses ayarına dokunulmaz. Kural: `app/src/lib/call-output.ts`, telefon tarafı `app/modules/similar-call-audio`.
- **Odadayken dış arama (27 Aralık 2026, yeni AAB + IPA):** telefon ya da WhatsApp araması yanıtlanınca odadaki mikrofon
  kendiliğinden kapanır ("ARAMADA"), arama bitip odaya dönünce kendiliğinden açılır; kapalı bıraktıysa kapalı kalır. Android'de
  oda aramadan önceki ses düzeyi ve hoparlörüyle döner. Oda sesi arama boyunca susar, koltuk ve oda sürer; bağlantı koparsa yeri tutulur. Android 9 ve öncesinde yalnız telefonun kendi araması
  tanınır. Gerçek telefonda ve iPhone'da denenmeli. Kural: ODA_OTURUMU.md.
- **Oyun arama sanılmaz (28 Aralık 2026, 1.2.11'den sonraki sürüm, Android):** oda açıkken sesli sohbeti olan bir oyuna
  geçince odanın sesi susuyor, mikrofon da odaya dönene kadar kapalı kalıyordu. Artık oda çalar; oyun mikrofonu kendi
  kullanmıyorsa odadaki mikrofon da açık kalır. Gerçek WhatsApp ve telefon araması eskisi gibi. Sanal telefonda denendi, gerçek
  oyunla ve kulaklıkla denenmeli. Kural: ODA_OTURUMU.md.
- **Ekrandaki uygulama mikrofonu alır (30 Aralık 2026, yeni AAB + IPA):** başka bir uygulama mikrofonu tutunca oda bunu arama sanıp
  susuyordu; kişi odadayken de duyamıyor, konuşamıyordu. Artık Android'de Similar Club ekrandaysa ses ve mikrofon odanındır.
  Açılamayan mikrofon kendiliğinden yeniden denenir. Telefonun kendi aramasında ve iPhone'da sarı uyarıya "Aramada değilim" kondu.
  Kural: ODA_OTURUMU.md.
- **Yarım kalan arama ve eşleşmeler (Aralık 2026):**
  - **Sunucu (eski APK dahil):** Hemen Tanış'ta beklerken çıkan kişiyi sunucu tam o anda biriyle eşleştirmişse, eşleşme artık çıkışta ücretsiz kapanır. Eskiden çıkan kişinin telefonunda ekransız sürüyordu: karşı taraf sessiz bir görüşme görüyor, ödeyen dakika ücreti ödüyordu. Ayrıntı: [`HEMEN_TANIS.md`](HEMEN_TANIS.md) › Beklerken çıkış.
  - **Yeni APK:** arama kurulurken ("Aranıyor…" yazarken) basılan İptal aramayı iptal eder; eskiden arama karşı tarafta çalmaya devam ediyor, küçük pencereye düşüyordu. Geri tuşu eskisi gibi aramayı küçültür. Görüşme bittikten sonra geç gelen ses bağlantısıyla artık görüşme odasına girilmez; eskiden telefon boş bir görüşmede kalabiliyor, odalar sessiz kalıyor, mikrofon "Görüşmedesin" diyordu. Telefon görüşmenin bittiğini görmeden "açık görüşme yok" bilgisini alırsa da görüşme odasından çıkar. Telefonda denenmeli.
- **Aramada hediye:** arama ekranındaki hediye düğmesiyle gönderilir; alan "🎁 … gönderdi" notunu görür. Yeni APK'da iki tarafta da hediyenin animasyonu sessiz oynar. Telefonda denenmeli.
- **Mesajda hediye animasyonu (Güncelleme 7, yeni APK):** Mesajlar'dan (odadaki Mesajlar penceresi dahil) gönderilen hediyenin animasyonu gönderenin ekranında hemen oynar; alanın ekranında sohbeti açınca bir kez oynar (açılışta en yeni oynatılmamış hediye, sohbet açıkken gelen her yeni hediye). Hediye satırı hediyenin resmi ve adıyla kart olarak görünür, karta dokununca animasyon yeniden oynar. Profilden, Anlar'dan, aramadan ve aile sohbetinden gönderilen hediyenin animasyonu da gönderenin ekranında oynar. Oda gibi Efekt ayarlarına uyar (efektler kapalıysa, "yalnız büyük hediyeler" ya da "hareketi azalt" açıksa oynamaz). Eski APK'lar hediye satırını yazı olarak görür, animasyon yok. Video bir pencere (Modal) içinde ilk kez burada oynuyor: telefonda denenmeli.
- **Mesajlar'da çevrimiçi durumu (Aralık 2026, yeni APK):** yeşil nokta, "Çevrimiçi" süzgeci, sohbetin başlığındaki "Çevrimiçi" ve odadaki Mesajlar penceresi artık sunucunun sohbet listesinden gelir (15 saniyede bir; açık sohbette birkaç saniyede bir, 5 Aralık 2026'dan beri yeni APK'da sohbette bir şey olunca hemen, yoksa 30 saniyede bir). Kişi "Çevrimiçi durumumu göster"i kapattıysa ya da aranızda engel varsa çevrimiçi görünmez. Eski APK'lar eskisi gibi Keşfet'in ya da takip listesinin son söylediğini gösterir (bazen yanlış ya da eski).
- **Sahte hediye satırı (sunucu, eski APK dahil):** "Hediye gönderdi: …" diye başlayan yazılı mesaj reddedilir ("Hediye satırını yalnızca gerçek bir hediye yazar…"); bu satırı yalnız sunucu, gerçek hediyeyle yazar. Dolandırıcının sahte hediye göstermesini önler.
- **Hediye paneli rafları (Güncelleme 7, yeni APK):** İkili rafının adı **Çift** (altındaki yanlış "%2 yakınlık" yazısı kalktı; aile görevindeki "Çift hediyesi" de bu adla); **Çantam** rafı yazı yerine 3B çanta simgesi, üstünde kaç çeşit hediye olduğunu gösteren rozet. Odalar listesindeki "İkili" sekmesi ve "En Uyumlu İkili" sıralaması aynı kaldı. Eski APK'lar eski adları gösterir.
- **Global hediye (Güncelleme 7, yeni APK):** yönetici 300.000 jeton ve üstü bir hediyeyi Hediyeler'de "Global" işaretler (kutu finans panelinde sonra gelecek; sunucu hazır). Biri onu **bir odada** gönderince, ülke ayrımı olmadan, bütün odalarda bant ve sohbet satırı çıkar: "Kaan → Artemis’e 🚀 Roket gönderdi"; sohbetten, profilden, aile sohbetinden ve Anlar'dan gönderilen duyurulmaz. Banda dokununca o odaya gider; özel ya da şifreli odada, "Bulunduğum odayı göster" kapalıyken ya da ad gizliyken oda adı yazmaz, dokununca yalnız kapanır. Video yalnız gönderildiği odada oynar. Hediye panelinde Global sekmesi ve rozet; Gizlilik'te "Adım genel duyurularda görünmesin". Eski APK'lar duyuruyu görmez. Telefonda denenmeli: iki telefon, iki ayrı oda. Ayrıntı: [`HEDIYE_YONETIMI.md`](HEDIYE_YONETIMI.md) › Global hediye.
- **Bağlar:** "Aile ve Dost" boşken Kardeş, Bacı, Ağabey, Abla, Yenge, Enişte ve Kanka resimleri ve fiyatlarıyla görünür. Başkasının profilinde birine dokununca fiyat bir kez sorulur, sonra istek gider.
- **Bağlar, Güncelleme 7 (madde 3, 3a, 3b; [`BAGLAR.md`](BAGLAR.md)):**
  - **Bağ hediyesi yeniden (yeni APK):** bağın olan kişiye aynı bağ hediyesi normal hediye olarak, istediğin adette gider ve bağ puanı getirir (odanın Aile ve Dost rafından, profilde her bağın "Bağ hediyesi gönder" düğmesinden). Eski APK'da bağı olan kişiye bağ hediyesi gitmez, "uygulamayı güncelle" denir.
  - **Puan düşüşü ve kendiliğinden bitiş (sunucu, eski APK dahil):** hediyesiz gecelerde puan %10 (en az 10) düşer; 30 gün hediyesiz bağ biter, 3 gün önce uyarı. Eski APK'nın kurallar yazısı hâlâ "Puan düşmez" der: duyuru gerekir (`DENETIM.md`).
  - **Lv20'ye kadar ve işaretler (yeni APK):** seviyeye göre büyüyen halkalı bağ işareti profilde, rozette ve odada (odada Lv1'den). Eski APK seviyeyi doğru gösterir, çizimi eskidir; Lv11 ve üstünde puanı seviyenin içindeki ilerleme olarak yazar ("200 / 1500 puan", çubuk doğru).
  - **Engel bağı bitirir (sunucu, eski APK dahil):** engelleyince aradaki bağ sessizce biter, kimseye bildirim gitmez; engel kalkınca beklemeden yeniden kurulur.
  - **Sınırsız bağ (sunucu):** Aile türleri ve Kanka kişi başına 1000, Çift 1, bekleyen istek 1000 (23 Aralık 2026'dan önce 10); aynı iki kişi arasında her türden birer bağ (yeni uygulama sürümüyle; [`BAGLAR.md`](BAGLAR.md)).
  - **SimilarClub Sistem'de bağ bildirimleri (sunucu, eski APK'da Duyuru kartı):** her değişiklik bir kez; push'a dokununca yeni APK Bağlar sekmesini açar (eskiden boş Bildirimler).
  - **Bağı bitir (yeni APK):** her satırda görünür düğme; bekleme süresi panelden.
  - **Panelden bağ işaretleri (yeni APK, 21 Kasım; [`BAGLAR.md`](BAGLAR.md)):** panelde Hediyeler › Bağ işaretleri: her bağ türünün 20 seviyesine durağan resim, hareketli WebP ya da SVGA ve boyut. Yeni APK odada ve profilde tasarımı çizer (tasarım bir üst tasarıma kadar sürer); eski APK kendi işaretini çizer. Telefonda denenmeli: hareketli WebP'nin odada oynaması ve büyük boyutun yüzlere taşması.
  - Telefonda denenmeli: odadaki işaretin büyüklüğü ve "Lv" etiketinin okunması küçük ekranlı telefonlarda.
- **Güzellik ve filtre (yeni AAB + IPA; [`GUZELLIK.md`](GUZELLIK.md)):** 40 ayar, 4 hazır set, 36 filtre; görüntülü aramada (Güzellik düğmesi), odada kamera koltuğunda (✨ ya da koltuk menüsü) ve Ayarlar › Görünüm ve erişilebilirlik'te. Herkese açık, Android ve iPhone. Kapatma: panel › Canlı ayarlar › Kapalı özellikler. Telefonda denenmeli (liste belgede).
- **Görüntülü arama kalitesi (yeni AAB + IPA; [`ARAMA_KALITESI.md`](ARAMA_KALITESI.md)):** standart 720p'nin hız sınırı 1,7 → 2,5 Mbps; isteyen 1080p'yi kendisi seçer (aramada üst çubuktaki 720p / 1080p düğmesi, Ayarlar › Görünüm ve erişilebilirlik). Aynı düğme giden ve gelen gerçek kaliteyi gösterir. Telefonda denenmeli (liste belgede).
- **Maske (görüntülü arama ve eşleşme, kadınlar, Android):** kendi küçük görüntüsünün altındaki **Maske** düğmesi sırayla Kapalı → Göz maskesi → Mozaik yüz → Emoji yüz yapar. Güzellik düğmesi de oraya taşındı. Seçim telefonda kalır, bir sonraki aramada da açık başlar.
  - **Yenilendi (27 Kasım 2026, sahiplerin şikâyeti: maske yüzü takip etmiyor, kayıyor, çirkin):**
    - Yüzü artık Google ML Kit buluyor. Modeli APK'nın içinde geldiği için internet gerekmez. Yüzü saniyede 25 kereye kadar arıyor ve göz noktalarını da veriyor.
    - Maske yüzü takip ediyor: yüz hareket ederken bir sonraki bulmaya kadar hareket yönünde öne taşınıyor, böylece geride kalmıyor. Duran yüzde titremesin diye yumuşatılıyor.
    - Kafa yana eğilince maske de eğiliyor. Boyutu yüze göre ayarlanıyor; yüz yana dönünce de küçülmüyor.
    - Maskeler yeniden çizildi:
      - Göz maskesi: lacivert saten, altın kenar ve süsleme, köşelerde taşlar.
      - Emoji yüz: her telefonda aynı görünen, çizilmiş gülen yüz.
      - Mozaik yüz: daha ince kareler.
    - ML Kit bir telefonda çalışmazsa eski yüz bulucu devreye girer.
  - Kural aynı: Yüz bulunamazsa (yüz çevrik, karanlık, ekrandan çıkmış) görüntünün tamamı iri karelere bölünür; bir hata olursa siyah gider. Yüz hiçbir zaman maskesiz gitmez.
  - **Telefonda nasıl denenir:** İki telefonla görüntülü ara. Karşı telefonda şunlara bak:
    - Maske yüze oturuyor mu?
    - Kafayı hızlı sağa sola çevirince ve öne arkaya gidince maske yüzün üstünde kalıyor mu?
    - Kafayı yana eğince maske de eğiliyor mu?
    - Kamera çevrilince ya da yüz ekrandan çıkınca yüz bir an bile görünüyor mu? (Görünmemeli.)
  - Kendi maske görselleriniz olursa (saydam PNG) çizilenlerin yerine onlar konabilir.
  - iPhone'da ve eski APK'larda maske düğmesi görünmez.

## Otomatik mesaj, 5 dakika kuralı ve SimilarClub Sistem (yeni APK)

Ayrıntı: [`OTOMATIK_MESAJ.md`](OTOMATIK_MESAJ.md).

- **5 dakika kuralı (sunucu, eski APK dahil):** yayıncıya giden ücretli mesajın elması ancak yayıncı 5 dakika içinde cevap verirse geçer. Cevap gelmezse jeton erkeğe geri döner. Eski APK'daki yayıncı geri sayımı görmez ama kural onu da kapsar.
- **Elmas göstergesi (yeni APK):** yayıncı, gelen ücretli mesajın altında "💎 +240 Elmas · 04:35 kaldı" görür; cevap verince "kazanıldı", süre geçince "Ödül süresi doldu". Erkek kendi mesajının altında yalnız kendi jetonunu görür (bekliyor, ödendi, iade edildi).
- **Otomatik Mesajlarım (yeni APK, Yayıncı Merkezi):** onaylı kadın yayıncı 10 mesajını kendi yazar ya da varsayılan kalır; günde 10 otomatik mesaj, çevrimiçiyken yeni erkek kullanıcılara gider. Karşı tarafta "Otomatik mesaj" yazar.
- **Hazır cevap (yeni APK):** sohbette ⚡ düğmesi, günde 10 hak. Bitince yazarak cevap verip kazanmaya devam eder.
- **Erkeğin ücretsiz sohbet başlangıcı (yeni APK):** varsayılan açık; ilk seferde Mesajlar'da ne olduğu anlatılır, "İstemiyorum" ile kapanır. Anlatılmadan (eski APK) hiç gitmez. Ücretsizdir, elmas kazandırmaz.
- **Abone rozeti (31 Aralık 2026, yeni sürüm):** aboneliği süren kişinin seviyelerinin yanında taç; profilde, Ben'de ve odadaki kişi kartında, herkes görür; bitince kalkar. Panelden kapanır (Seviye ve VIP ayarları › Abonelik).
- **Otomatik mesajları kapatmak (31 Aralık 2026, yeni sürüm):** VIP › Abonelik'te "Otomatik mesaj al" anahtarı; yalnız abone kapatır, abonelik bitince mesajlar yeniden gelir, yenilenince seçim geri döner.
- **Mesaj Performansım (yeni APK):** ortalama cevap süresi, 5 dakikada cevap oranı, kazanılan ve kaçırılan elmas; bugün, 7 gün, 30 gün, tarih aralığı.
- **Ajans ofisi › Mesaj performansı (yeni APK):** ajansın yayıncıları tek tek, yalnız sayılar.
- **SimilarClub Sistem:** Mesajlar'daki "Similar Ekibi" yeni APK'da bu adla açılır, cevap yazılamaz. Arama kazancı, görüşme bilgisi, günlük mesaj özeti, PK sonucu, roket, etkinlik, çanta hediyesi, bonus ve uyarılar buraya düşer. Eski APK'da aynı bildirimler Similar Ekibi'nde ödül/duyuru kartı olarak görünür.
- **Telefonda denenmeli:** geri sayım, hazır cevap penceresi, iki telefonla 5 dakika içinde ve sonra cevap.
- **Panel:** bütün sayılar ve metinler finans paneli › Canlı ayarlar › Otomatik mesaj ve SimilarClub Sistem'de kendiliğinden görünür. Rapor sayfası (yayıncı, ajans, şüpheli ikililer) için sunucu hazır, panel sayfası henüz yok.

## Güncelleme 7: fotoğraflar ve "Şu an odada" (yeni APK)

- **Başkalarının fotoğrafı (madde 1):**
  - Oda ayarlarındaki yönetici, DJ, atılan ve susturulan listeleri, oda davetleri, Gelir ve jeton geçmişi, davet kodunu veren kişi artık fotoğrafla geliyor.
  - Yeni APK: görünüm okuması başarısız olursa kendiliğinden yeniden deneniyor (5 ve 15 saniye), hâlâ yüzü gelmeyen kişi 30 saniyede bir yeniden soruluyor; açılamayan fotoğraf 3 ve 20 saniye sonra bir daha deneniyor.
  - Hâlâ görünmeyen biri olursa: o kişinin ID'si ve hangi ekranda olduğu (mikrofon, Balkon, sohbet, Mesajlar). Fotoğrafını eski bir APK'da seçip hiç yeni APK açmamış biri, profilini bir kez açınca fotoğrafı sunucuya gider.
- **"Şu an odada" (madde 15):** Birinin profilinde bulunduğu oda yine görünüyor: "Şu an odada: <oda> · Git". Şifreli odada "Şifreli oda · girişte şifre sorulur". Kişinin "Bulunduğum odayı göster" ayarına uyar (başta açık); engellenen kişiye, giremeyeceği odada ve bire bir görüşmede görünmez. "Git" ile (profil, ajans sohbeti, aile) gelen için odadaki herkes "Kaan, Artemis'i takip ederek geldi" görür, Artemis hâlâ odadaysa. Eski APK'lar profilde odayı göstermez ve girişte yine "X odaya girdi" yazar. **Telefonda denenmeli:** satır, ses sunucusunun (LiveKit 1.9.1) giriş anahtarındaki katılımcı özelliğine dayanıyor; bilgisayarda değil, gerçek iki telefonla denenmeli.
- **Sohbette "Şu an odada" (15 Ara 2026, yeni APK):** Birebir sohbetin üst çubuğunda, arama düğmelerinin solunda, karşı taraf bir odadaysa profildeki mor oda hapı küçük boyda görünür; dokununca o odaya gider (takip ederek gelmiş sayılır, şifreli odada kilit simgesi ve kapıda şifre). Kurallar profildekiyle aynı ve sunucudan gelir (`GET /api/user` `room`): "Bulunduğum odayı göster" kapalıysa, engel varsa, giremeyeceği, dinlenen ya da özel odada görünmez; engellediğim kişide de görünmez. Sohbet ekrana gelince ve açık kaldıkça 45 saniyede bir yeniden okunur (her mesajda değil). Uzun oda adı "…" ile kısalır; dar ekranda hap küçülür, isim yerini korur. Eski APK'larda değişiklik yok.

## Özel albüm (yeni APK)

- **Ne yapar:** Ajanstaki onaylı yayıncılar profillerinin Vitrin sekmesine en çok 12 fotoğraflık bir özel albüm koyar. Başkaları albümde kaç fotoğraf olduğunu ve fiyatını görür, "X jetonla aç" ile açar. Açan kişi albümü (sonradan eklenenler dahil) hep görür.
- **Fiyat:** Herkese aynı, panelde **Canlı ayarlar › Özel albüm** (başta 500 jeton). 0 yazılırsa özel albüm kapanır; önceden açanlar görmeye devam eder.
- **Para:** Jeton açandan düşer, yayıncıya hediye gibi elmas olarak geçer (jetonun kilidiyle), ajans komisyonu hediye gibi işler. Finans paneline "ozel_album" adlı hediye olarak gider. Aynı kişi ikinci kez ödemez.
- **Fotoğraflar onaysız hemen görünür** (sizin kararınız). Sorunlu olan panelde Kullanıcılar ya da Şikâyetler › "Özel albüm" ile kaldırılır; kaldırılan fotoğrafı albümü açmış olanlar da görmez. Mağaza riski için [`DENETIM.md`](DENETIM.md).
- **Eski APK'lar:** Özel albümü görmez; yeni APK ile gelir. Demoda yok (yalnız canlı sunucuda).

## Ses tanıtımı (yeni APK)

- **Ne yapar:** Profiline en çok 15 saniyelik bir ses kaydı eklersin; profiline bakan herkes dinler. Profil sekmesinde "Ses tanıtımı ekle" kartı var: mikrofona basıp konuşursun, yeniden basınca durur (15 saniyede kendiliğinden durur), dinlersin, beğenirsen kaydedersin. Kayıt varken kartta oynat düğmesi ve "Değiştir" çıkar; kayıt penceresinden silinir.
- **Kim görür:** Profiline bakabilen herkes. Profilin gizliyse yalnız takip ettiklerin dinler (albüm gibi). Seni engelleyen kişi profilini zaten göremez.
- **Sınırlar:** En az 1, en çok 15 saniye. Sunucu dosyayı kendisi okuyup süresini ve gerçekten ses olduğunu kontrol eder; yanlış dosyayı reddedip siler.
- **Odadayken kayıt yapılamaz:** Odanın mikrofonuyla çakışmasın diye "Önce odadan çık" der.
- **Yönetim:** Panelde Kullanıcılar ve Şikâyetler'de "Ses tanıtımı" düğmesi: dinlenir, sebebiyle kaldırılır, denetim kaydına yazılır.
- **Demo:** Kayıt yalnız bu telefonda kalır. Web'de kayıt yapılmaz ("Telefonda kaydedilir").
- **Eski APK'lar:** Ses kaydını görmez ve kaydedemez; yeni APK ile gelir.
- **Telefonda denenmeli:** Kayıt ve çalma gerçek telefonda (Android ve iPhone) denenmeli; bilgisayarda yalnız görünüm denendi.

## Profil izleri: 💩 Kaka ve 💧 Su (G7 APK)

Güncelleme 7'de geldi; 20 Kasım'da "Muzip hediyeler" ile değişti (aşağıda). Ayrıntı: [`PROFIL_IZLERI.md`](PROFIL_IZLERI.md).

## Muzip hediyeler (yeni APK 1.1.0, sunucu bu dalda; canlıda değil)

- **Raf adı Muzip** (eski adı Kutlama). Eski APK'lar "Kutlama" yazmaya devam eder.
- **Pilot çiftler:**
  - 💩 **Kaka Şakası** → Kaka İzi → 💧 **Temizlik Suyu**: hazır.
  - 🩴 **Terlik Geldi!** → Kırık Cam → **Cam Tamiri**: panelden kurulur, adımlar
    [`HEDIYE_YONETIMI.md`](HEDIYE_YONETIMI.md).
  - Fiyatları siz verirsiniz. Süre 24 saat.
- **Yeni iz türleri panelden**, uygulama güncellemesi olmadan: ad, saydam iz resmi (sunucu piksel piksel denetler),
  dakika cinsinden süre, aç/kapat. Yeni APK yüklenen resmi çizer. G7 APK yalnız Kaka İzi'ni çizer, öteki türlerde
  hediyenin küçük resmini gösterir.
- **Aynı anda tek iz:** iz varken başka türün hediyesi düz hediye gider (iz değişmez, uygulama göndermeden önce ve sonra
  söyler); aynı tür izi yeniler ama hiç kısaltmaz.
- **Gizlilik › "Kimler profilime iz bırakabilir?":** Herkes / **Yalnız takip ettiklerim** (varsayılan) / Kimse.
  "Profilime iz bırakılmasın" artık mevcut izi kaldırmaz.
- **Ücretsiz kaldırma yok** (sizin kararınız; risk [`DENETIM.md`](DENETIM.md)'de).
- **Birden çok alıcı:** izi kabul etmeyen yalnız kendisi reddedilir, jeton düşmez, ötekilere gider.
- **Eski APK (f9671d9 ve öncesi):** iz kurallı hiçbir hediyeyi görmez (Kar Topu ve Domates At de kalktı).
- **Yönetim › Hediyeler › "İz türlerini önizle":** türler telefonun kendi çiziminde, gerçek koltuk (30/52/96/112), kart
  (78) ve profil (96) boylarında; açık/koyu zemin, VIP ve mağaza çerçevesiyle. Canlı sürümde yalnız yönetici açar.
- **Panel:** İz türleri sayfası, hediye formunda tür listesi ve dakika, `markart` yüklemesi: panel deposunun aynı adlı
  dalında hazır, birleşmedi.
- **Telefonda denenmeli:**
  - İki telefonla odada Terlik Geldi! → Cam Tamiri ve Kaka Şakası → Temizlik Suyu: koltuk, kart, profil, sohbet
    satırı, düşüş, su ve parıltı.
  - 30 ve 52 boyundaki koltukta kırık camın okunması: geçici resim ince, gerçek sanat daha kalın çizgili olmalı.
  - "Yalnız takip ettiklerim"de soluk hediye ve red cümlesi.
  - Kaka İzi olan birine Terlik Geldi!: göndermeden önceki uyarı, gönderdikten sonraki sohbet satırı, iz değişmeden
    kalması.
  - Birden çok kişiye gönderim.
  - G7 APK'nın aynı odada yeni bir türü (rozetle) göstermesi.
  - Düşük donanımda performans.

## Depo (R2): kuruldu, az yer kaplıyor

- **Kurulum:** Anahtarlar 9 Kasım'da girildi, sunucuya yazıldı. Fotoğraf ve şarkı yükleme açık.
- **Fotoğraflar küçülüyor:** Telefon fotoğrafı yüklenmeden önce küçülüyor.
  - Profil: 640 piksel. Anlar ve sohbet: 1280 piksel. Duyuru: 1600 piksel.
  - Bir fotoğraf 3–8 MB yerine yaklaşık 150–300 KB tutuyor.
  - Fotoğrafın içindeki gizli bilgiler (çekildiği yer, telefon) da siliniyor.
- **Kullanılmayan dosyalar siliniyor:**
  - değişen profil fotoğrafı
  - sahibinin sildiği An (şikâyeti açıksa kanıt olarak kalır)
  - kütüphaneden çıkan şarkı
  - kaldırılan duyuru
  - silinen hesabın bütün dosyaları (UK GDPR)
- **Sınırlar:** Anlar sadece fotoğraf alıyor (video yok), Anlar ve sohbet fotoğrafı en fazla 8 MB.

---

## Belge 1: Güncellemeler

| No | Madde | Durum | Not |
|---|---|---|---|
| 1 | Her yer simetrik ve okunur | Telefonda denenmeli | 38 ekranın ilk görünümüne telefon boyunda (360 genişlik) bakıldı, bulunan çakışmalar düzeltildi (PR #87). Kaydırınca görünen kısımlara ve sadece canlı sürümde açılan ekranlara telefonda bakılmalı |
| 2 | Para Çek'te Jeton Noktası | Çalışıyor | Aktif Jeton Noktası yoksa "Şu an aktif Jeton Noktası yok" yazar |
| 3 | "Yayıncı ata" kalksın | Çalışıyor | |
| 4 | Ajans koduyla katılma, 3 gün kuralı | Çalışıyor | 3 günü geçen kişi ajanssız kalır, sadece transferle bir ajansa girer |
| 5 | Transfersiz ayrılamaz, ikinci hesap ilk ajansa | Çalışıyor | İkinci hesap kuralı aynı telefonda geçerli |
| 6 | Erkek yayıncı olamaz, erkekten komisyon yok | Çalışıyor | |
| 7 | Gelir'de tüm kazanç ayrıntısı | Çalışıyor | |
| 8–11 | Balkon, Aile, yeni rütbe adları | Çalışıyor | |
| 12 | Anlar'da paylaşım ve hediye | Seviyeyle açılır | Paylaşım Yankı Lv.5'te açılır. Fotoğraf yükleme açık (R2 kuruldu). Hediye çalışıyor |
| 13 | Oda menüsünde geri tuşu | Telefonda denenmeli | İki adım geri ve menüye dönüş Paket 2'de geldi |
| 14 | Oda kartında tüm ayrıntılar | Çalışıyor | Kapak, oda üyeleri ve oda sahibinin ailesi var |
| 15 | Oda ayarlarında her şey | Çalışıyor | Hepsi sunucuda. Mikrofon izni Lv.4, Patron koltuğu Lv.3 odada açılır |
| 16 | "Odayı şikâyet et" gizlensin | Çalışıyor | |
| 17 | Efekt ayarları | Çalışıyor | Başkalarının giriş efekti, çerçevesi ve sohbet balonu da görünüyor |
| 18 | Emoji: ücretsiz/ücretli | Çalışıyor | Konuşurken çıkan mikrofon efekti de herkese görünüyor |
| 19–22 | Yönetici sıralaması (sahip, Süper Yönetici, Yönetici) | Çalışıyor | Etkinlikler de sunucuda |
| 23 | Çarpı penceresi üstten açılsın | Çalışıyor | |
| 24 | Mikrofon kuyruğu (el kaldırma) | Çalışıyor | Başta kapalı, Oda ayarlarından açılıyor. Sahne odası kuyruk açık açılır ve kapatılamaz (önceden kuyruksuz açılmış Sahne odalarının kuyruğu da açıldı) |
| 25 | Mikrofon değişikliği herkeste aynı | Telefonda denenmeli | |
| 26 | Küçük mikrofon, büyüyen sohbet | Çalışıyor | |
| 27–28 | Eski oyun ve hediye maddeleri | Kaldırıldı | 28 Kasım 2026'da APK'dan çıktı, 30 Kasım 2026'da sunucudan ve veritabanından silindi (aşağıda "Oyunlar APK'dan çıktı"). |

## Belge 2: Güncelleme 2

| No | Madde | Durum | Not |
|---|---|---|---|
| 1 | Yayına katılma modu herkeste aynı | Telefonda denenmeli | |
| 2 | Mikrofon gürültü engelleme | Telefonda denenmeli | preview-94'ten beri APK'da |
| 3 | Aile | Yarım | Hepsi sunucuda (Paket 3). PR #87: üye davet, çevrim içi üyeler, sıralama, şikâyet, sohbet kısayolları. İki eksik: haftalık aile bonusu sadece tahmin olarak görünüyor, ödemesi senin kararın. Sandıktaki çerçeve ve sohbet balonu henüz verilmiyor, sadece jeton |
| 4 | Yayıncı profilinde ajans ve aile | Çalışıyor | |
| 5 | Profilde kırmızı/mavi cinsiyet simgesi | Çalışıyor | |
| 6 | Ajans sahibinin ana ekranı | Çalışıyor | |
| 7 | Haftalık/aylık kazanç ve dışa aktarma | Telefonda denenmeli | Artık gerçek dosya (.csv, Excel'de açılır). USD sütunları 5 Aralık 2026'dan beri ekrandaki değerle aynı (1.000 elmas = 1 USD, Canlı ayarlar); eski APK'ların dosyası 5 kat düşük yazar |
| 8 | Referans ajanslar | Çalışıyor | |
| 9–12 | Eşleşme (3 hak, 58 saniye, ücretler) | Çalışıyor. Ücretsiz eşleşme süresi dolunca kesilir. Erkek, ajans ya da aile sahibi olsa da öder (6 Aralık 2026) | İki karşı cinsten hesap aynı anda aramada olmalı |
| 13 | Birebir: mesaj, sesli/görüntülü arama | Kurulum bekliyor | Uygulama kapalıyken arama çalması Firebase dosyaları girilince açılır |
| 14, 16–18 | Ücretler, karşılıklı takipte mesaj ücretsiz | Çalışıyor | Ücretler sadece onaylı ajans yayıncısıyla konuşunca görünür. Yönetim panelinden değişir |
| 15 | Kalp seviyesiyle arama açılması | Telefonda denenmeli | Arama kilitleri çalışıyor. Mesajda fotoğraf depo kurulunca açıldı: iki kadın ya da iki erkek arasında karşılıklı takip yeter (biri yayıncıysa sıcaklık Lv.3 de açar); erkek ile kadın arasında takip yetmez, sıcaklık Lv.3 gerekir; yönetici ve Coins Bank hesabı herkese gönderir (30 Aralık 2026) |
| 19 | Mesajda hediye | Çalışıyor | Yeni APK'da animasyonu iki tarafta da oynar (Güncelleme 7); telefonda denenmeli |
| 20 | Ayarlar'da sürüm ve güncelleme | Çalışıyor | |
| 21 | Oda sesi kapat düğmesi | Çalışıyor | |
| 22–33 | ⋯ menüsü düzenlemesi | Çalışıyor | Çıkanlar odanın adına/resmine dokununca açılan oda kartında |
| 34 | Oda çantası | Kaldırıldı | 28 Kasım 2026'da APK'dan çıktı, 30 Kasım 2026'da sunucudan silindi |
| 35 | Emoji paneli geri tuşuyla kapansın | Çalışıyor | |
| 36 | Küçült/Büyüt | Telefonda denenmeli | preview-96: Küçült'te mikrofonlar numaralı küçük bir şerit, sohbet kalan yeri alır |
| 37 | Mesajda büyük emoji | Çalışıyor | |
| 38 | Mikrofon sayısına göre boyut | Çalışıyor | |
| 39 | Yazarken mikrofonlar kapanmasın | Telefonda denenmeli | |
| 40 | @bahset | Yarım | Bahsetmeli mesaj iletişim filtresine takılıyordu. Düzeltmesi PR #87'de, sonraki APK'da gelir. Güncelleme 7 (yeni APK): görülmeden geçen bahsetme için sohbetin üstünde "Senden bahsedildi" düğmesi, dokununca o mesaja gider; telefonda denenmeli |
| 41–42 | Kişi kartı | Çalışıyor | Güncelleme 7 (yeni APK): tasarımdaki gibi; profil ID'si (dokununca kopyalanır) ve ülkesi, Cömertlik ve Yankı seviyesi (VIP'nin gizlediği gizli kalır), VIP seviyesi, madalyaları (dokununca profilin Onur sekmesi). Eski APK eski kartı gösterir. Sonraki güncelleme: adının yanındaki kutuda kişinin giriş efekti döner (odaya girince ne görünüyorsa: videosu telefonda varsa video, yoksa küçük çizili bant; yalnız VIP'de VIP bandı; Hareketi azalt'ta duran bant, Düşük veri'de video yok; kart video indirmez), hiçbir şey takmayanda kutu yok; dar telefonda kutu daralır; telefonda denenmeli. **22 Kasım (yeni APK):** sahiplerin net tasarımına göre yeniden dizildi: fotoğraf, ad, altında ID ve ülke, yanında giriş kutusu; tek sıra rozet (yaş, Yankı, Cömertlik, VIP, kalp); ajans ve Aile; üç duvar; Bahset · Takip · Mesaj · Hediye; Profili gör · Yönet · Şikâyet et. Kart kodla çizilen mor neon kart; VIP 1–10'un süsü tam haliyle üst kenara oturur. İlgi alanları, takipçi, madalyalar ve mikrofon/rol satırı karttan kalktı (profilde duruyor); kart artık sunucudan madalya istemez. Eski APK eski kartı gösterir |
| 43–44 | DJ yetkisi | Çalışıyor | **24 Kasım (yeni APK):** DJ modu: oda sahibi ve DJ'ler mikser ya da DJ kontrolcüsünü (USB-OTG ses kartı, kablo) bağlayıp mikrofondan müzik kalitesinde, işlemesiz canlı yayın yapar; giriş seçilir, odada "Canlı DJ" şeridi. Telefonda (USB ses kartıyla) denenmeli. [`DJ_MODU.md`](DJ_MODU.md) |
| 43–44 | Telefon sesi | Yazıldı, telefonda denenmedi | **26 Aralık (yeni AAB):** oda sahibi, yöneticiler ve DJ'ler telefonda (YouTube, Spotify…) çalanı mikrofonundan odaya verir; Android 10 ve üstü, her seferinde Android'in izniyle. **1 Ocak (yeni IPA):** iPhone'da da aynı düğme, iOS 27.2 ve üstü; gerçek iPhone'da denenmedi. [`TELEFON_SESI.md`](TELEFON_SESI.md) |
| 45 | Telefondan müzik çalma | Telefonda denenmeli | Depo (R2) kuruldu, şarkı yükleme açık · **15 Aralık:** oda boşalıp yeniden açılınca oda sahibinin eklediği parçalar çalma listesinde kalır (önceden liste her seferinde boşalıyordu; yönetici ve DJ'lerin ekledikleri yine temizlenir, kütüphaneler hep kalıcıydı). **Yeni APK:** müzik çubuğu odanın üstünde yüzer (koltuklar kaymaz), sürüklenir, köşedeki düğmeyle küçük hap olur (oynat/durdur, ×) ve kulaklık düğmesiyle uygulama arka plandayken de çalar (varsayılan kapalı; yalnız müzik, oda sesi değişmez). |
| 46 | "Benzer" yerine "Ana Sayfa" | Çalışıyor | Alt menüde de "Ana Sayfa" |
| 47 | Cinsiyet filtresi kalksın | Çalışıyor | |
| 48 | Öne çıkanlar | Çalışıyor | Onaylı yayıncı ya da harcama yapan biri olunca dolar |
| 49–50 | Çevrim içi ve Yeni kullanıcı sekmeleri | Çalışıyor | |
| 51 | Dünya simgesiyle filtre | Çalışıyor | |
| 52 | Anlar'da Yankı Lv.5 | Çalışıyor | |
| 53 | Anlar'da spam ve görüntü filtresi | Yarım | Yazı filtreleniyor. Resimleri otomatik denetlemek için bir hizmet seçilmeli |
| 54 | Anlar'da yorum, silme, beğeni | Çalışıyor | |
| 55 | Odalar bannerları | Çalışıyor | Sadece "Sana yakın" sekmesinde |
| 56 | Yönetimin etkinlik bannerı | Çalışıyor | Resim yükleme açık (R2 kuruldu) |
| 57–58 | Mesajlar üst bölümleri | Çalışıyor | |
| 59 | Similar Ekibi duyuruları | Çalışıyor | Telefona bildirimi Firebase girilince gelir |
| 60 | Çevrim içi hizmet | Çalışıyor | Sık sorulanlar, destek talebi ve e-posta var. Genel sorulara yapay zekâ yanıtı hazır ama **kapalı** ([`DESTEK_YAPAY_ZEKA.md`](DESTEK_YAPAY_ZEKA.md)) |

---

## Oyunlar APK'dan çıktı, API oyunlarına yer açıldı (28 Kasım 2026, sahiplerin isteği)

| Madde | Durum | Not |
|---|---|---|
| Uygulamanın kendi oyunları, oda masaları, zar düellosu ve şans hediyesi | Kaldırıldı | Kodu, görselleri ve sesleri yeni APK'da yok. **30 Kasım 2026:** sunucudan ve veritabanından da silindi (`183_oyun_temizlik`); eski APK'larda bu ekranlar boş kalır ya da reddedilir, jeton düşmez. Bekleyen paralar sahiplerine "Eski işlem: iade" olarak döndü, eski oyun bakiyesi sıfırlandı. Geçmişteki satırlar gelir geçmişinde "Eski işlem" adıyla görünür. |
| Oyunlar (API oyunları) | **APK'da yok** | Uygulamadaki Oyunlar ekranları 30 Kasım 2026'daki temizlikte (`90e107f`) silindi: sağlayıcı eklense de bugünkü APK'da Oyunlar kartı, kısayolu ve oda menüsü görünmez. Sunucu tarafı (`game-providers.mjs`) duruyor. Geri koymak sahiplerin kararı (avukat görüşü, mağaza beyanı; [`DENETIM.md`](DENETIM.md) Kritik 1) ve yeni APK ister. ([`API_OYUNLARI.md`](API_OYUNLARI.md)) |
| **Oyun masası** (Okey, Pişti, Batak; 2 Aralık 2026 · Ludo ve Fiske; 22 Aralık 2026, yeni mağaza sürümüyle gelir) | Telefonda denenmeli | Odada ücretsiz masa: jeton, elmas, ödül yok. Sunucu dağıtır, boş koltukta bot oynar, sesler sürer. Tarayıcıda telefon boyunda denendi; gerçek telefonda ve birkaç gerçek kişiyle denenmedi. Görseller bizim çizimimiz, yenisi gelince değişir. ([`MASA_OYUNLARI.md`](MASA_OYUNLARI.md)) |
| Oda çantası ve oda zarfı | Kaldırıldı | Sahiplerin kararı: APK'dan çıktı (oda menüsü, düşen çanta, kart). **30 Kasım 2026:** sunucudaki kodu, ayarları ve tabloları da silindi; açık çantaların jetonu sahiplerine iade edildi. Eski APK'larda menüde "Yakında" kalır, çanta atılamaz. |
| Oda roketi | Değişmedi | Sahiplerin kararı: kalıyor. Kapalı gelir, panelden açılır. |
| Filtre kelimeleri | Temizlendi | Yeni APK'nın kodunda, yorumlarında, ekran yazılarında, görsel adlarında ve sunucudan okuduğu cevaplarda kumar ya da eski oyunları çağrıştıran söz yok (`app/tests/store-words.test.ts`, `server/api/test/app-words.test.mjs` bunu her seferinde denetler). Oda kuralı yazısı: "Müstehcen, şiddet içeren ve yasa dışı içerik yasak." |
| Uygulamadaki eski Yönetim ekranı | Kaldırıldı | Zaten hiçbir yerden açılmıyordu; kodu silindi. Yönetim yalnız panel sitesinde. |

## Kalanlar: tam liste

**Yarım kalan işler (benim):**
- PR #87 birleştirme bekliyor: @bahset düzeltmesi, Aile eksikleri, simetri düzeltmeleri.
- Aile sandığındaki çerçeve ve sohbet balonu: mağazaya eklenince sandıktan verilir.
- Gezinme sadeleştirme planı: sana gösterilecek.

**Kurulum bekleyenler (senin):**
- **Bildirimler (Firebase):** Arama çalması, mesaj, hediye ve duyuru bildirimleri için. GitHub Secrets'a iki dosya:
  - `GOOGLE_SERVICES_JSON`: Firebase'in Android dosyası (paket adı com.similarclub.app).
  - `FCM_SERVICE_ACCOUNT`: Firebase hizmet hesabı anahtarı.
- **Haftalık aile bonusu:** Şu an sadece tahmin gösteriliyor. Ödenecekse kuralını sen belirle.
- **Resim denetimi:** Anlar'daki resimleri otomatik denetlemek için bir hizmet seçilmeli.
- **Kadın yüz doğrulaması (30 Kasım 2026):** Kod hazır, Canlı ayarlardaki gün boşken kapalı. Kadın hesaplar yüz
  doğrulamasıyla (profil fotoğrafı, aynı yüz araması, yapay zekâ cinsiyet tahmini) doğrulanır; gün gelince doğrulamayan
  kadın cinsiyetsiz görünür ve kadın hesap özellikleri kapanır. Panel › Doğrulamalar. Yeni APK gerekir; eski APK
  ret cümlesini görür ([`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md)).
- **Kimlik ve yüz doğrulaması (Didit, 26 Kasım 2026):** Kod hazır: Ben › Kimlik Doğrulamam, para çekmede kimlik şartı
  (Canlı ayarlar, varsayılan kapalı), mavi rozet. Didit hesabı, iki iş akışı, webhook ve GitHub sırları girilince
  çalışır ([`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md) › Kurulum). Yeni APK gerekir; eski APK'da Kimlik Doğrulamam hâlâ eski
  uyarıyı gösterir. **Telefonda denenmeli:** Didit sayfasının tarayıcıda kamerayı açması ve uygulamaya dönüş.

**Telefonda denenecekler:** Bu listede "Telefonda denenmeli" yazan maddeler.

**Güvenlik ve yayın öncesi:**
- Finans paneli şifresini değiştir, iki adımlı doğrulamayı aç, WhatsApp'ta sabitlenmiş giriş mesajını sil. Sonra eski giriş bilgisi panelden silinir.
- Yayından önce test modu kapatılmalı: test jeton yükleme ve deneme girişi kapanır.
- Odada müzik için müzik lisansı (PRS/PPL).
- Play Store için mağaza paketi (AAB).

**Çalışıyor ama sınırlı:**
- Çevrim içi hizmette anlık sohbet yok; sık sorulanlar, destek talebi ve e-posta var.
- Odalar bannerları sadece "Sana yakın" sekmesinde.
- Kulüp (PR #36) senin isteğinle bekletiliyor.

## Mesajlar: yanıtla, geri al, ücretli fotoğraf (27 Kasım 2026)

- **Yanıtla:** Bir mesaja basılı tutup "Yanıtla" denir. Yazma kutusunun üstünde alıntı görünür; gönderilen mesajın üstünde de alıntı durur. Eski APK'lar yalnız yazıyı görür.
  - Bağlantı kopup yanıt gidemezse "Tekrar dene" yanıtı alıntısıyla gönderir; alıntı gönderirken hemen baloncukta görünür. (5 Aralık 2026'ya kadar tekrar denenen yanıt alıntısız gidiyordu; bu düzeltme yeni APK'da.)
- **Geri al:** Kendi mesajına basılı tutup gönderdikten sonraki 2 dakika içinde "Geri al" denebilir. Bu, yazı ve ücretsiz fotoğraf için geçerli; iki tarafta da "Bu mesaj geri alındı" görünür. Mesaj moderasyon için sunucuda saklanır.
  - Ücreti ödenmiş mesaj geri alınamaz. Bunlar: erkeğin yayıncıya attığı ücretli mesaj, yayıncının bu mesaja kazanç getiren cevabı ve açılmış ücretli fotoğraf.
  - Eski APK, mesajı geri alınmadan önce almışsa mesajı görmeye devam eder. Telefona gelen bildirim de geri alınamaz.
- **Ücretli fotoğraf:** Onaylı yayıncı, kendisine ödeme yapan kişiye fotoğraf butonundan "Özel fotoğraf gönder · 120 elmas kazan" (2 Ocak 2027'ye kadarki sürümlerde "Ücretli gönder · 120 jeton") ile fotoğraf atar.
  - Karşı taraf kilitli bir kart görür: fiyat, geri sayım ve "Aç" butonu. Açarsa 120 jeton düşer ve yayıncıya 120 elmas geçer (ücretli mesaj gibi, ajans payı dahil).
  - 2 dakika içinde açılmazsa alıcıda silinir. Yayıncı kendi tarafında "Açılmadı, silindi" görür.
  - Fiyat Canlı ayarlar › Birebir ve eşleşme › Ücretli fotoğraf'tan değişir; 0 yapılırsa özellik kapanır. Kalp seviyesi şartı yoktur, çünkü açıp açmamak alıcının seçimidir.
  - Eski APK'larda kart yerine "Ücretli fotoğraf (120 jeton). Açmak için uygulamayı güncelle." yazısı görünür; fotoğrafın adresi eski uygulamaya hiç gitmez.

## Dinamik oda sıralaması (29 Kasım 2026)

- Odalar › Popüler artık sunucunun 100 puanlık sıralamasıyla dizilir: benzersiz kullanıcı, konuşma, kalma süresi, hediye,
  yazılı sohbet, tekrar gelen. Puan her dakika hesaplanır; sayılar Canlı ayarlar › Oda sıralaması'ndan değişir; panelde
  Oda sıralaması sayfasından oda sabitlenir ve her odanın puan dökümü görülür. Ayrıntı: [ODA_SIRALAMA.md](ODA_SIRALAMA.md).
- Telefon odadayken dakikada bir kısa etkinlik raporu gönderir (konuşma, yazma, AFK). Eski APK rapor göndermez ve listeyi
  kendi içinde kişi sayısına göre dizer.

## Açılış ekranı (yeni APK; 30 Kasım 2026, taslak)

- Uygulama açılıp logo animasyonu bitince yönetimin etkinlik afişi tam ekran çıkar. Sağ üstte "5 Atla" her saniye
  azalır; sıfırda ya da Atla'ya basınca ana sayfa açılır. Afişe dokunmak bağlantısını açar. Varsayılan: her açılışta.
- Panelde Duyuru ve etkinlik › Açılış Ekranı. Test için "Çok Yakında" afişi yayında gelir (31 Aralık 2026'ya kadar).
- Görsel inmediyse afiş o açılışta çıkmaz; açılış hiç beklemez. Eski APK afiş görmez. Ayrıntı: [ACILIS_EKRANI.md](ACILIS_EKRANI.md).

## Toplu güncelleme (29 Kasım 2026)

1. **Odaya giriş:** "Bağlanılıyor…" yazısı kalktı (internet yoksa ya da bağlanılamazsa yine söylenir). Telefon giriş
   iznini beklerken ses oturumunu açıp ses sunucusuna bağlantıyı önceden hazırlıyor; giriş daha kısa sürer.
2. **Koltuk rengi:** Lila her odanın ücretsiz rengi; Gümüş dahil diğer bütün renkler ücretli (Gümüş 2.000 jeton,
   panelden değişir). Renk almamış odalar lila görünür. Eski APK lilayı tanımaz, kendi varsayılanını çizer.
3. **Ajansa katıl** yalnız Ben › Yayıncı Ol'da (ajansı olmayan kadınlar; 23 Aralık 2026'dan beri Ben'deki kutuda). Profildeki "Ajans yok · Katıl", Mesajlar'daki
   Ajansım (ajansı olmayana) ve Yayıncı Merkezi'ndeki katıl bağlantıları kalktı.
4. **Ajans kur** ajans ekranında yok; Ajans Başvurusu bannerı yalnız başvuru formunu açar. Eski APK eskisi gibi açar.
5. **Jeton Noktası adı uygulamada Coins Bank.** Hesap geçmişindeki satırlar sunucuda eski adla yazılır, uygulama Coins
   Bank gösterir.
6. **Coins Bank jeton satışı:** alıcı 8 haneli ID ile bulunur (mesaj atmış olması gerekmez); yazanlar fotoğraf, ID ve
   ne zaman yazdığıyla listelenir, ad ya da ID ile süzülür; seçilen kişi ID'siyle ayrı kartta durur.
7. **Elmas bozdurma:** yayıncının bozdurduğu elmas bankaya elmas olarak geçer (jeton ve %3 yok); banka Gelir › Çevir ile
   jetona çevirir. Coins Bank hesabı para çekemez ve elmas bozduramaz.

## Standart koltuk varsayılan (30 Kasım 2026)

- Boş mikrofonların varsayılanı artık **Standart**: renksiz, sade cam koltuk (ortasında +). Ücretsiz, her odada seçili gelir.
- **Lila dahil** diğer bütün koltuk renkleri ücretli (2.000 jeton, panelden değişir).
- Rengi seçilmemiş odalar Standart'a döner. Satın alınmış renkler süreleri boyunca kalır.
- Eski APK'lar Standart'ı tanımaz, onu kendi varsayılan renkleriyle çizer: 29 Kasım APK'sı lila, daha eskiler gümüş.
- Telefonda denenmedi.


## Çarşı: daha sık kartlar, 7/15/30 gün (30 Kasım 2026)

- Çarşı kartları kısaldı: resmin üstündeki boşluk ve kart içi boşluklar daraldı.
- "Önizle" fiyat ya da Kullan düğmesinin yanında duruyor. Fiyat çok uzunsa (12.000) yalnız göz simgesi görünür.
- 30 günlük ürünler 7 ve 15 gün seçenekleriyle de satılıyor; fiyatlar 30 günlük fiyatın %35 ve %60'ı. Panelden değişir (Canlı ayarlar › Çarşı süre paketleri).
- Eski APK'lar: süre seçeneği 21 Kasım (Güncelleme 8) sonrası APK'larda görünür. Daha eskiler ana süreyi ana fiyatla satmaya devam eder.
- Telefonda denenmedi.

## Oda seviyesi renk ve rozet sistemi (29 Kasım 2026)

- **15 seviyenin her birinin kendi adı, rengi ve rozeti var.** Adlar ve renkler sahiplerin rozet sayfasındakiyle aynı:
  Başlangıç, Gelişim, Samimiyet, Birlik, Yükseliş, Keşif, Öncü, Seçkin, İtibar, Kudret, Zirve, Işıltı, Asalet, Destan,
  Efsane. Rozetler sahiplerin gönderdiği 15 ayrı görsel. Eski "Bronz, Gümüş, Elmas…" grup adları kalktı.
- Rozetler her yerde değişti: oda kartındaki seviye satırı, oda ayarları, profildeki oda seviyesi ve odalar listesi.
- **Oda Seviyesi ekranı:** her seviye kendi renginde tek bir sayfa.
  - Seviye kartı, kutular, şerit, paneller, oklar ve zemin, bakılan seviyenin rengine geçer.
  - Odanın kendi seviyesi ve XP'si başlığın altında yazar, şeritte küçük bir ev işaretiyle gösterilir.
  - Kartta şunlar var: rozet ve tabelası, gereken XP, odanın o seviyeye göre durumu (açık, odanın seviyesi ya da "X XP
    daha"), kişi, yönetici, DJ ve mikrofon sayısı.
  - Altta o seviyede açılanlar, önceki seviyelerden gelenler ve "Oda nasıl yükselir?" bölümü var.
  - Ekran standart bir telefonda kaydırmadan sığıyor.
- Yazıların hepsi her seviyenin renginde okunur (WCAG AA). Açık renklerde (sarı, altın, turkuaz, gümüş) zemin, yazı
  okunacak kadar koyulaşır; tabelalar ve isim etiketleri seviyenin kendi rengindedir.
- Sayılar değişmedi: XP eşikleri, kişi sınırları, yönetici, DJ, mikrofon ve açılan haklar sunucunun kurallarından gelir.
- Telefonda denenmedi; tarayıcıda 15 seviyenin hepsi tek tek açılıp bakıldı. Uygulama testleri geçiyor.

## Oda seviyesi tablosu düzeldi (29 Kasım 2026)

- **Oda Seviyesi ekranı:** oda kartındaki seviye kutusu kalktı; yerinde "Oda seviyesi Lv.N · Lv.N+1 için X XP daha" satırı var. Dokununca Yankı ve VIP ekranlarının görünümünde ayrı bir ekran açılır: üstte odanın kendisi (kapak, ad, seviye, XP çubuğu), ortada sağa sola kaydırılan 15 seviye kartı (rozet, kademe adı, gereken XP, açık/kilitli, kişi, yönetici, DJ, mikrofon), altta o seviyede açılanlar, o seviyedeki odanın tüm hakları ve "Oda nasıl yükselir?". Oda ayarlarındaki "Oda seviyesi" satırı da bu ekranı açar.
- Oda kartındaki seviye tablosu artık elle yazılmış bir listeden değil, sunucunun gerçekten uyguladığı kurallardan
  çıkıyor: her seviyenin gereken XP'si, kişi sınırı (Canlı ayarlar), yönetici, DJ ve mikrofon sayısı, ve o seviyede ne
  açıldığı (Patron koltuğu Lv.3, oda şifresi ve mikrofon izni Lv.4, 12 mikrofon Lv.8, 15 mikrofon Lv.15, arka planlar,
  Oda Efsanesi Lv.10). Panelden Patron koltuğu ya da mikrofon izni seviyesi değişirse tablo da değişir.
- Eski tabloda Patron koltuğu Lv.10'da yazıyordu ve odada olmayan şeyler (özel oda hediyeleri, özel tema…) vardı;
  kaldırıldı. "XP kaynakları" satırı da düzeldi: yalnızca odada gönderilen hediyeler sayılır (1 jeton = 1 XP).

## İz satırlarında hediyenin kendi resmi (30 Kasım 2026)

- Panelde resmi değişen bir iz hediyesi (Kar Topu → Büyülü Meşale) odadaki sohbet satırında eski emojisiyle (❄️)
  görünüyordu. Yeni APK'da satır hediyenin resmiyle başlar ve hediyeleri bugünkü adlarıyla yazar. Temizleyen hediye
  de adıyla geçer. Aynısı Muzip rafının notunda ve kendi profilimdeki notta.
- Oda dışındaki bildirim (sunucu, eski APK'lar dahil) resmi olan hediyeyi adıyla yazar.
- Eski APK'lar odada emojiyi göstermeye devam eder.
- Telefonda denenmedi; uygulama ve sunucu testleri geçiyor.

## Hızlı kontroller ve Cilveli Mod (29 Kasım 2026)

- Odanın üst çubuğundaki ayarlar düğmesi (oda sahibi ve yöneticiler) artık ekranın üstünden aşağı inen kısa bir **Hızlı kontroller** paneli açar:
  Cilveli Mod (aç/kapat), Sohbeti temizle, Mikrofon istekleri, Yayın modu, Müzik, Patron koltuğu, Moderasyon ve Tüm
  ayarlar. Oda kartındaki "Oda ayarları" eskisi gibi tam sayfayı açar.
- **Sohbeti temizle**: onaydan sonra odadaki herkesin ekranında sohbet silinir, yerine "Sohbet X tarafından temizlendi"
  yazar. Eski APK'lar bu komutu görmez; onlarda sohbet kalır.
- **Cilveli Mod**: açıkken mikrofondaki herkesin altında, bu odada bugün aldığı hediyelerin toplam jetonu pembe kalpli
  bir etikette görünür. Gece 00:00'da (Türkiye saati) herkes sıfırlanır. Sahip veya yönetici mikrofondaki birine
  dokunup **Cilveyi sıfırla** derse o kişi şu andan itibaren yeniden sayılır. Mod kapatılıp yeniden açılırsa herkes
  sıfırdan başlar. PK açılırsa PK süresince değerler 0'dan başlar (PK'daki kişide PK puanı görünür); PK bitince
  "PK öncesi + PK'da alınan" gösterilir. Gece yarısını geçen PK'da değerler 00:00'da sıfırlanmaz, PK bitene kadar başından sayılır (24 Aralık 2026). Mikrofonda cilvesi en yüksek olan kişinin yüzünün sol üstünde sürekli bir taç durur (eşitlikte ikisinde de; hediye yokken taç yok). Cilve para hareketi değildir, sadece gösterimdir. Eski APK'lar değerleri görmez.
- **Kalabalık oda (5 Aralık 2026):** Odadaki her telefon her hediyeyi duyar. Önceden her telefon her hediyeden 0,8 saniye
  sonra, hepsi aynı anda, uygulama arka plandayken bile sunucuya soruyordu: 200 kişilik bir odada saniyede 100–200 istek.
  Yeni APK değerleri PK puanı gibi okur: hediyeden sonra telefon, son okumasının üstünden en az 4 saniye geçmesini
  bekler, üstüne rastgele en çok 1 saniye ekler. Bu yüzden sessiz bir aradan sonraki hediye çoğu zaman 1,4 saniyede
  görünür; telefon son 4 saniye içinde zaten sorduysa (odaya girdikten sonraki ilk saniyelerde, mod ya da PK yeni
  açılıp kapandığında, 15 saniyelik okumanın hemen ardından) en geç 5 saniyede. Önceden hep 0,8 saniyeydi: odaya
  girip hemen tek bir hediye gönderen kişi etiketin 3–5 saniyede değiştiğini görebilir, bu bir arıza değildir. Art
  arda gelen hediyelerde telefon en çok 4–5 saniyede bir sorar, telefonlar aynı ana yığılmaz, arka plandaki telefon
  hediyeler için sormaz (ekrana dönünce en geç 15 saniyede okunur). Sunucu da odanın değerlerini herkes için bir kez
  okur: eski APK'lar hep birlikte sorsa da veritabanına bir kez gidilir (yük testi `cilve-load.mjs`, 200 kişi, 10
  hediye: yaklaşık 1.900 okuma yerine 10, [`YUK_TESTI.md`](YUK_TESTI.md)). Bir hediye geldiğinde ya da yetkili modu kapatırken
  veya birini sıfırlarken o an süren bir okuma artık eski değeri saklayıp telefonlara geri vermez.
- Telefonda denenmedi; sunucu testleri (`server/api/test/cilve.test.mjs`, `cilve-cache.test.mjs`) ve uygulama testleri
  (`app/tests/cilve-live.test.ts` dahil) geçiyor.

## Bildirim ayarları sunucuda (Aralık 2026, yeni APK)

- Ayarlar › Bildirimler'deki anahtarlar ve "Bildirimleri ertele" artık hesapta saklanıyor ve **telefona gelen
  bildirimleri** de durduruyor (önceden yalnız uygulama içindeki listeyi süzüyordu, sunucu bildirimleri hepsini
  gönderiyordu). Erteleme sunucunun saatiyle işler, hesabın bütün telefonlarına geçer.
- Anahtarlar: **Sosyal** (mesaj, takip, ziyaret, hediye, Anlar yorumu, bağ, koruma, aile sohbeti), **Takip ettiğin
  odalar açılınca**, **Davetler** (oda, PK, aile), **Etkinlik hatırlatmaları**, **Ajans bildirimleri** (asistanlık
  teklifleri, pay değişiklikleri). Ödeme ve hak ediş, hesap, güvenlik, aramalar ve ekibin zorunlu duyuruları hiç
  kapanmaz ve ertelenmez.
- **Hayran kulübü** anahtarı kalktı: böyle bir bildirim yoktu, anahtar hiçbir şeyi değiştirmiyordu. "Takip ettiklerin
  canlı yayında" da gerçekte "takip ettiğin oda açıldı" bildirimini yönettiği için adı değişti.
- **Seviye düşüşü** (VIP, Cömertlik, Yankı) artık uygulamadaki Bildirimler listesinde de görünüyor ("VIP 5 → VIP 4: 30
  gündür jeton yüklemedin…"); dokununca seviye sayfası açılır. İlk açılışta son 7 günün düşüşleri gelir.
- **VIP düşünce ayrıcalıklar kalkar** (sahipler, 16 Aralık 2026): seviyesi yetmeyen VIP eşyası (mağaza, VIP seti)
  çıkarılır, Çantam'da "VIP N gerekli" diye kilitli durur, başkaları görmez; seviye gelince yeniden takılır. Kilitleme
  hakkı kalmayan oda sahibinin oda şifresi kalkar, sahibine bildirim gider. Gizlilik ayarları önceden de sıfırlanıyordu.
  Sunucu tarafı eski APK'lar için de geçerli; kilitli görünüş yeni APK ile gelir. Rütbe bitince ya da askıya alınınca da
  başka hakkı olmayanın oda şifresi kalkar; üst kademe bitip alttaki sürünce kısa bildirim gider. VIP seti eşyaları
  seviyeye ulaşınca kendiliğinden takılır (boş yuvaya ya da alt seviyenin set eşyasının yerine).
- Uygulama içindeki Bildirimler listesi de aynı anahtarlara uyar: "Takip ettiğin oda açıldı" yalnız **Takip ettiğin
  odalar açılınca**, oda davetleri yalnız **Davetler** kapanınca gizlenir (Sosyal'i kapatmak onları gizlemez).
- Aile sohbetinde susturulma bildirimi bir yaptırım olduğu için hiç kapanmaz ve ertelenmez (aile sohbeti mesajları
  Sosyal'e bağlı kalır).
- Eski APK: kendi anahtarları eskisi gibi yalnız telefondaki listeyi süzer. Seçimler hesaba ait: kullanıcı yeni APK'da
  bir türü kapatır ya da ertelerse, aynı hesaptaki eski APK'lı telefonlara da o bildirim gitmez ve eski uygulamada bunu
  gösteren ya da geri açan bir anahtar yoktur (yeni APK'dan geri açılır). Hiç yeni APK kullanmamış hesap bugünkü gibi
  her bildirimi alır. Seviye düşüşü eski APK'da yine yalnız telefon bildirimi olarak gelir.
- Telefonda denenmedi; sunucu (`notify-prefs.test.mjs`) ve uygulama (`notify-prefs.test.ts`) testleri geçiyor.

## Ayarlar sadeleştirmesi (27 Kasım 2026)

Sahiplerin isteğiyle Ayarlar'dan şunlar kalktı:

- **Kimler ulaşabilir:** "Bana kimler mesaj gönderebilir?" ve "Beni kimler arayabilir?" seçenekleri kalktı. Artık herkes mesaj atabilir ve arayabilir; engellenen kişiler yine ulaşamaz. Daha önce kısıtlama seçmiş olanların seçimi sunucuda saklı ama uygulanmıyor, eski APK'lar da "Herkes" görüyor. `REACH_CHOICES=1` ile geri açılır (`privacy.mjs`).
- **Animasyon ve giriş efektlerini kapat:** düğme kalktı; efektler odada Efektler bölümünden kapatılıyor. Bu ayarı daha önce açmış olanlarda yeni sürümle kapalı başlar.
- **İşlem geçmişi** satırı kalktı. Hareketler cüzdanda duruyor.
- **Aktif oturumlar** bölümü kalktı. Bu yüzden kullanıcı başka cihazdaki oturumunu uygulamadan kapatamıyor.

## Dans Pisti (Aralık 2026, yeni APK; taslak, kapalı gelir)

- Odada hazır müzik çalarken jöle karakterler sohbetin üstünde, vuruşa uyarak dans eder; odaya gelen hediyeler pistin
  seviyesini (1–5) yükseltir. Sahip, yönetici ya da DJ açar. Yalnız gösteri: kazanç, şans ya da dağıtım yok.
- Bitti: sunucu, uygulama, altı kendi şarkımız, beş seviyenin dansı ve arka resmi. Panelde hazır müzik sayfası ayrı
  depoda yapılıyor. Telefonda denenmeden `dance_on` açılmamalı.
- Eski APK'lar şarkıyı duyar, pisti görmez.
- Telefonda ve iPhone'da denenmedi; sunucu ve uygulama testleri geçiyor. [`DANS_PISTI.md`](DANS_PISTI.md)

## Yönetici odayı açar (17 Aralık 2026, yeni APK)

- Odalar › Odalarım › Katıl'da yönetici olduğum odalar hep listede (boş ya da kapalıyken de; kapalıysa kapakta
  "Kapalı"). Kapalı odaya tek dokunuş: oda sahibinin odası olarak açılır ve yönetici içeri girer. Açılamayan odada
  dokununca nedeni yazar.
- Açılmaz: kalıcı kapatılmış oda, sahibi askıda ya da silinmiş oda, yöneticinin yasaklı olduğu ya da sahiple
  engelleştiği oda.
- Panel: Canlı ayarlar › Oda kuralları › Oda › "Yönetici kapanan odayı açar" (varsayılan açık).
- Eski APK'lar listeyi görmez; yönetici odaya girince oda yine açılır (bu zaten vardı).
- Telefonda denenmedi; sunucu ve uygulama testleri geçiyor. [`CANLI_ODA.md`](CANLI_ODA.md)

## Şikâyet kanıtları (17 Aralık 2026, yeni APK)

- Şikâyet penceresi her yerde aynı: neden, "Ne oldu?" ve en çok 3 ekran görüntüsü. Dolandırıcılık ve Taciz veya
  hakaret seçilince "Ne oldu?" zorunlu (en az 10 karakter); diğer nedenlerde isteğe bağlı. Listede "Tehdit" adlı bir
  neden yok; eklenirse o da zorunlu olur.
- Odada kişi kartından ya da sohbet satırından yapılan şikâyet, o kişinin telefonda görünen son 10 oda satırını (saatiyle)
  ve odayı kendiliğinden ekler.
- İki kişi arasında özel mesaj varsa sunucu son 20 mesajı şikâyete kopyalar (geri alınanlar işaretli); mesaj sonra
  silinse de kanıt kalır. Bu sunucu canlıya çıkınca eski APK'ların şikâyetlerinde de olur.
- Panel: Şikâyetler › her satırda **Kanıtlar** (kanıtı olanda sayısıyla).
- Eski APK: şikâyeti önceki gibi gönderir (açıklama ve fotoğraf yok, not "Oda: …").
- Telefonda denenmedi; sunucu, uygulama ve panel testleri geçiyor. [`SUNUCU.md`](SUNUCU.md)

## Şikâyet edilen satırlar (26 Aralık 2026)

- Kişi şikâyetinde pencere, o kişinin yazdıklarını listeler (en yeni 30; önce 4'ü, sonra "Önceki satırlar"): bulunduğum ya
  da son 30 dakikada çıktığım odadaki satırları ve bana yazdığı özel mesajlar. En çok 10 satır seçilir. Kişi kartında,
  profilde, sohbet menüsünde ve bire bir görüşmede aynıdır. Sistemin onun adına gönderdiği otomatik mesajlar listede yok.
- Satır, en az 10 karakterlik açıklama ya da ekran görüntüsünden biri olmadan Gönder açılmaz; eksik olan düğmenin
  üstünde yazar. Dolandırıcılık ve Taciz veya hakaret'te açıklama yine zorunlu. Aile şikâyetinde de açıklama ya da ekran
  görüntüsü gerekir.
- Seçilen satır reklamsa uyarı düşer: özel mesaj tek şikâyetle, oda satırı 10 dakikada iki kişiyle susturur (satıra
  dokunarak yapılan şikâyetle aynı kural).
- Panel: Kanıtlar'da en üstte "Şikâyet edilen satırlar"; otomatik mesajda "Sistem gönderdi"; uygulamanın yazdığı oda adı
  açıklama diye görünmez; hiçbir şey yoksa listede ve pencerede "Kanıt yok". İtiraz ayrıntısında da seçilen satırlar görünür.
- Otomatik mesaj şikâyeti kimseyi susturmaz ve otomatik yaptırım sayısına girmez.
- **Eski uygulama:** bu sunucu canlıya çıkınca bomboş şikâyet ondan da geçmez; "Ne olduğunu en az 10 karakterle yaz ya da
  ekran görüntüsü ekle" yazar. Odadaki satırları kendiliğinden giden ya da şikâyet ettiği kişiden mesaj almış olanınki
  geçer. Satır seçme yeni sürümle gelir.
- Telefonda denenmedi. [`SUNUCU.md`](SUNUCU.md)

## Ben'de ajans kutusu (23 Aralık 2026, yeni APK)

- Ben'de Oyun merkezi'nin hemen altında yeni kutu (oyunlar kapalıysa Odam kartının altında). Listedeki dört satır oraya
  taşındı: Ajans merkezi, Yayıncı Merkezi, Ajans sohbet grubu, Yayıncı ol. Asistan merkezi satırı listede kaldı.

| Kim | Kutuda |
| --- | --- |
| Kadın ajans sahibi | Ajans Merkezi, Yayıncı Merkezi, Ajans Sohbet Grubu |
| Erkek ajans sahibi, ajans ekibi | Ajans Merkezi, Ajans Sohbet Grubu |
| Ajanslı yayıncı kadın | Yayıncı Merkezi, Ajans Sohbet Grubu |
| Ajanssız yayıncı kadın | Yayıncı Merkezi, Ajansa Geç |
| Yayıncı olmayan, ajansı olmayan kadın | Yayıncı Ol; isteği onay bekliyorsa "Bekliyor" yazar |
| Diğerleri | kutu yok |

- 24 Aralık 2026: bu kutu ile üstteki Jeton Kazan · Ailem · Arkadaşını Getir kutusu küçüldü; ikonları Oyun merkezi'ndekilerle
  aynı boyda (40), kutular 144 yerine 94 yüksek.

- Kimse eskiden açtığı sayfayı kaybetmedi. Tek yeni erişim: ajanslı yayıncı kadın ajansının sohbetine buradan girer
  (sunucu zaten izin veriyordu). Ajansın öbür ekranları ona yine kapalı.
- Telefonunda başka bir hesap yayıncıysa Yayıncı Ol eskisi gibi çıkmaz.
- Kural `app/src/lib/me-view.ts` `benTiles`, testi `app/tests/ben-tiles.test.ts`. Sunucuda değişiklik yok; eski
  APK'lar satırları listede görmeye devam eder.
- Telefonda denenmedi; telefon boyutunda önizlemede denendi.

## Reklam ölçümü (27 Aralık 2026, yeni AAB)

- TikTok reklamından gelen kurulum ve üyelik TikTok'a bildirilir; yalnız izin verenlerde, yalnız Android'de. Anahtar
  (`TIKTOK_APP_SECRET`) girilene kadar kapalıdır: izin sorulmaz, SDK başlamaz. [`REKLAM_OLCUMU.md`](REKLAM_OLCUMU.md)
- Küçültülmüş derlemeyle sanal telefonda denendi (TikTok'a bağlantı kapalıyken); gerçek telefonda ve TikTok panelinde
  denenmedi.

## Yükleme kaynağı (30 Aralık 2026, yeni AAB)

- Yeni üyenin uygulamayı nereden yüklediği (Google ya da TikTok reklamı, davet bağlantısı, Google Play) üyelikte bir kez kendi
  sunucumuza yazılır; yalnız Android, ekranda bir şey görünmez. Panel, reklamdan gelenlerin harcamasını gösterir.
  [`YUKLEME_KAYNAGI.md`](YUKLEME_KAYNAGI.md)
- Google Play'den gerçek yüklemeyle denenmedi.

## Google Play değerlendirme penceresi (2 Ocak 2027, yeni AAB)

- "Similar Club'ı Google Play'de değerlendir" adlı kendi penceremiz, iki düğmeyle: **Değerlendir** Play'deki sayfamızı açar
  ve o telefonda bir daha sorulmaz; **Daha sonra** (geri tuşu, dışına dokunmak ve uygulamayı kapatmak da) 7 gün sonraki ilk
  uygun çıkışta yeniden sorar. 27 Aralık'ta gelen Google'ın kendi penceresinin yerini aldı; onu gören de yeniden sorulur.
- Ne zaman: uygulamayı en az 3 ayrı gün açmış biri, en az 5 dakika kaldığı odadan kendi isteğiyle çıkıp ana sekmelerden
  birine dönünce, 2,5 saniye sonra.
- Açılmaz: odadan çıkarılana, oda kapanınca, başka odaya geçene, aramadayken, sohbetin, cüzdanın ya da bir formun üstünde.
  Açıkken gelen arama pencerenin üstüne çıkar.
- **Ödül yok:** Google Play değerlendirme karşılığında ödül vermeyi yasaklar ve kimin oy verdiğini söylemez. Bu yüzden
  "oy verene kadar" değil "Değerlendir'e basana kadar" sorulur, panelde sayısı yoktur; puanlar Play Console › Puanlar ve
  yorumlar'da görünür.
- Yalnız Google Play sürümünde; iPhone'da, önizleme ve Huawei APK'sında yok. Sunucuda ve panelde değişiklik yok.
- Kural `app/src/lib/play-review-core.ts`, pencere `app/src/components/play-review.tsx`, testi
  `app/tests/play-review.test.ts`. Gerçek telefonda denenmedi.

## Fotoğraf düğmelerinde kamera (30 Aralık 2026, yeni AAB + IPA)

- Fotoğraf düğmesine basınca fotoğraflar doğrudan açılır, önlerinde kamera durur. "Kamera mı, galeri mi" diye bir soru yok.
- Telefona göre (`app/src/lib/photo-grid.ts` › `gridWay`):
  - **iPhone** ve **Android 12 ve altı:** kendi ızgaramız, ilk kare kamera. iPhone ilk açılışta galeri izni sorar; Android'de
    kullanılan depolama izni uygulamada zaten vardı (şarkı listesi).
  - **Android 14 ve üstü** (fotoğraf seçicisi güncel): telefonun kendi ızgarası penceremizin içinde açılır, kamera düğmesi
    üstünde durur. Fotoğraf izni istenmez; Google kendi ızgarasının içine kare koydurmuyor
    (`app/modules/similar-photo-grid`, `androidx.photopicker` 1.0.0-beta01).
  - **Android 13** ve seçicisi güncel olmayan 14: bir kamera karesi, bir de galeriyi açan kare. Fotoğrafları göstermek
    Google'ın özel iznini (`READ_MEDIA_IMAGES`) isterdi; `plugins/with-no-media-read` onu kapalı tutar.
- iPhone'da yalnız bazı fotoğraflara izin verildiyse sonda "Daha fazla seç" karesi çıkar; izin yoksa kameranın yanında
  "Galeriyi aç" karesi durur ve telefonun galerisi izinsiz açılır.
- Profil fotoğrafı, kapak ve oda görselleri kendi ekranımızda çerçevelenir (kaydır, iki parmakla büyüt). Kapak artık iPhone'da
  da kendi oranında kesilir.
- Nerede: özel mesaj, aile sohbeti (Ekle › Fotoğraf), Anlar, profil fotoğrafı, albüm, özel albüm, kapak resmi, üyelikteki
  profil fotoğrafı, oda kapağı ve süslemesi, etkinlik ve aile kapağı, destek talebi.
- Yalnız galeri kalanlar: şikâyet kanıtı (ekran görüntüsü istenir), hareketli profil fotoğrafı ve oda kapağı (video ya da
  GIF). Yüz doğrulaması değişmedi.
- Kimin fotoğraf gönderebileceği, ücretli fotoğraf, içerik taraması ve boyut kuralları aynı.
- Görüntülü aramada ya da kamera koltuğunda kameran açıkken ikinci kamera açılmaz; "önce görüntünü kapat ya da galeriden
  seç" denir. Kamera izni yoksa ayarlara götüren düğme çıkar.
- Android kamera açıkken uygulamanın penceresini kapatırsa çekilen fotoğraf kendiliğinden gönderilmez; fotoğraf düğmesine
  yeniden basınca "Yarım kalan fotoğraf" olarak sunulur (kırpılan yerlerde sunulmaz).
- Kod `app/src/components/photo-picker.tsx`, `photo-grid.tsx`, `photo-cut.tsx`; testleri `app/tests/photo-grid.test.ts` ve
  `photo-ask.test.ts`. Gerçek telefonda denenmedi.

## Aramada jeton bitince (31 Aralık 2026, sunucu + yeni AAB + IPA)

- Gelen aramayı jetonsuz açan erkek "<ad> seni aradı · Konuşmak için jeton yükle." ve altın "Jeton yükle" düğmesini görür;
  "Tekrar ara" çıkmaz. Süren arama ve ücretli Hemen Tanış jetondan bitince de "Jeton yükle" çıkar.
- Jeton gelince "Jetonun hazır" açılır; "Haber ver" yayıncıya ücretsiz "Şimdi müsaitim, arayabilirsin" gönderir (arama
  başına bir kez, 24 saat içinde). Yayıncı isterse yeniden arar. Ayrıntı: [`ARAMA_JETON.md`](ARAMA_JETON.md).
- **Telefonda denenmeli**: gerçek satın alma, bildirim ve iPhone denenmedi.

## Odada büyük kameralar (1 Ocak 2027, yeni AAB + IPA)

- Kameralı düzenlerde görüntüler kenardan kenara, mikrofonlar küçük; çerçeveli küçük profil resmi kalktı, yalnız ad (PK ya da
  Cilveli Mod açıkken puan) kaldı. Takım PK'da kameralar artık ekranda kalır.
- Yeni düğmeler: "Görüntüyü büyüt" (izleyen için), "Kamerayı çevir" (kendi görüntünde), Güzellik ve filtre › **Yakınlaştır**.
- Ayrıntı: [`ODA_MODLARI.md`](ODA_MODLARI.md), [`GUZELLIK.md`](GUZELLIK.md).
- **Telefonda denenmeli** (hiçbiri gerçek telefonda denenmedi):
  - Android ve iPhone'da yakınlaştırma; filtre kapalı ve açık, ön ve arka kamera.
  - Kamerayı çevirince ses kesiliyor mu, öteki telefonda görüntü donuyor mu? Hızlı hızlı çevir, çevirirken kapat.
  - Büyütünce görüntü birkaç saniyede netleşiyor mu? Küçültünce ötekiler geri geliyor mu?
  - 4, 7 ve 12 kamerada ısınma ve veri; eski sürümlü telefon odayı görüyor mu?
  - Takım PK, hediye uçuşu, tepki, masa oyunu açıkken sahne.

## Oda kamerası arka planda açık kalır (1 Ocak 2027, yeni AAB + IPA)

- Kamera açıkken uygulamadan çıkınca, WhatsApp sesli aramasında ve normal aramada görüntü kapanmaz. Arama yokken ekran
  kilitlenince kapanır, kilit açılınca gelir. Kapalı kamera kendiliğinden açılmaz.
- Bildirimde "Kameran açık, oda seni görüyor" ve **Kamerayı kapat** düğmesi. Kural, Play beyanı:
  [`KAMERA_ARKA_PLAN.md`](KAMERA_ARKA_PLAN.md).
- iPhone'da (iOS 18 ve üstü) görüntün küçük yüzen pencerede kalır; pencere kapatılırsa kamera odaya dönünceye kadar kapanır.
  Deneme listesi: [`KAMERA_ARKA_PLAN_IPHONE.md`](KAMERA_ARKA_PLAN_IPHONE.md).
- **Telefonda denenmeli** (gerçek telefonda denenmedi):
  - Gerçek WhatsApp sesli ve görüntülü araması, normal arama; telefon kulaktayken görüntü.
  - Samsung ve Xiaomi'de 15 dakika arka planda; ısınma ve pil.
  - Ekran kilidi, parmak izi ve yüzle açma; bildirim düğmesi kilit ekranında.
  - Güzellik, filtre ve yakınlaştırma açıkken arka plan; ön ve arka kamera.
