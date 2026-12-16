# Rütbe ayrıcalık motoru (Faz 1)

Sahiplerin "SimilarClub — Master Rank & Privilege System v1.0" şartnamesinin (Rütbe Sistemi Şartnamesi) Faz 1'i:
bütün Rütbe ayrıcalıklarının tek bir yerden yönetilmesi. Her ayrıcalık özelliği (çeviri, dinamik kapak, rütbe
emojileri…) "bu kişi bunu şu an kullanabilir mi, kotası ne kadar kaldı" sorusunu buraya sorar; ekranlar yalnız buradan
gelen durumu gösterir. Mevcut durum ve her ayrıcalığın eksikleri: [`RUTBE_DURUM_MATRISI.md`](RUTBE_DURUM_MATRISI.md);
sonraki fazlar ve sahiplerin kararları: [`RUTBE_FAZ_PLANI.md`](RUTBE_FAZ_PLANI.md).

Bu faz **hiçbir yeni ayrıcalığı açmaz**, fiyatları ve süreleri değiştirmez, para almaz. Uygulamadaki Rütbe ekranı aynı
kalır; "Yakında" yazıları ancak ilgili özellik bitince kalkar (sonraki fazlar).

## Ne değişti

- **Merkezi ayrıcalık listesi** (`server/api/rank-privilege-rules.mjs`): şartnamenin 25 ayrıcalığı (`RANK_BADGE` …
  `RANK_PRIVILEGE_SETTINGS`), her birinin adı, açıklaması, grubu (Kimlik ve Prestij, Profil, Sesli Oda, Sohbet,
  Hediyeler ve Emojiler, Aile, Özel Koleksiyonlar), kota türü, kullanıcının kapatıp kapatamayacağı, oda sahipliği ve
  moderasyon gerekip gerekmediği, VIP ile birleşme kuralı ve uygulamadaki sabit ekran anahtarı.
- **Başlangıç matrisi**: şartnamenin §4 tablosu aynen (emoji 3/6/10/15/tümü; ziyaretçi geçmişi 3/7/15/30 gün; dinamik
  kapak 1/3/5 oda; oda arka planı 1/3 oda; oda ve aile çevirisi günde 50/150/500). Adminden değişir.
- **Ne kadar hazır olduğu** kodda yazılı, panelden değiştirilemez: yeni bir ayrıcalık adı eklemek o özelliği
  çalıştırmaz (şartname §33). Bugün yalnız **Rütbe rozeti** ve **giriş animasyonu** kısmen var (giriş bandında rütbe
  simgesi). Diğerleri "yapılıyor", "medya bekliyor", "harici servis bekliyor" ya da "Aile sistemi bekliyor".
- **Seviye ayarlarıyla tek kaynak**: rozet, profil çerçevesi ve giriş ekranı bugün Seviyeler › Rütbe'deki haklardan
  okunur (`badge`, `frame`, `entry_greeting`); yeni sayfada gösterilir, iki yerde ayarlanmaz.
- **Üyelik**: rütbe yine `entitlements` satırlarıdır (satın alınan `buy`, yönetimin verdiği `admin`). Motor kişinin
  aktif kademesini, bitişini, kaynağını ve durumunu söyler: aktif / askıda / süresi bitmiş / yok. Süre bitince haklar o
  anda kapanır (her okumada `now()` ile bakılır, iş beklenmez). Kalıcı ürünler, envanter ve tercihler silinmez.
- **Askıya alma**: yönetim bir kişinin rütbe ayrıcalıklarını gerekçeyle durdurabilir; üyelik süresi işlemeye devam
  eder. Askıdayken rozeti başkalarına görünmez, Seviye ayarlarındaki rütbe hakları (gizlilik, oda şifresi, sessiz
  ziyaret, seviyeleri gizle) de durur, yeni rütbe satılmaz (jeton alınmaz). Kaldırınca hepsi geri gelir.
- **Kişinin tercihleri** (Rütbe Ayrıcalıklarım ekranı için): rozeti gizle, balonu kapat gibi aç/kapa ayarları sunucuda
  saklanır, telefon değişince kalır, rütbe bitince de silinmez. Bir ayrıcalığı kapatmak üyeliği etkilemez.
- **Günlük kota**: her kullanım bir işlem kimliğiyle bir kez sayılır (tekrar deneme hak yemez); aynı anda gelen
  istekler kotayı aşamaz; başarısız işlem hak yemez (geri verilir). Gün 00:00'da (Türkiye saati) yenilenir.
- **Sürümlü ayarlar**: matrisin her kaydı yeni bir sürümdür (silinmez, değiştirilmez); kim, ne zaman, hangi
  ayrıcalıkları değiştirdi görünür. Her kayıt ve askı `audit_events`'e yazılır.
- **Ek jeton ücreti** (özel oda arka planı, şartname §22): alanı var ama **0'dan başka değer kaydedilmez**; sahipler
  karar verene kadar canlı tahsilat açılamaz.

## Kurallar

- Kontroller sunucuda: `hasPrivilege`, `validatePrivilegeAccess` (oda gibi bir kaynakta sahiplik de ister),
  `privilegeQuota`, `remainingQuota`, `consumePrivilegeQuota(opId)`, `refundPrivilegeQuota`, `privilegesOf`,
  `privilegeMatrix`, `rankPrivileges(kademe)`, `membershipOf`, `rankTierOf` (`server/api/rank-privileges.mjs`).
- Durumlar (şartname §6): `available` (Kullan / Aktif), `off` (Etkinleştir), `rank_required` (Rütbeni Yükselt),
  `expired` (Rütbeni Yenile), `quota_exhausted` (Kullanım Hakkın Doldu), `suspended` ve `disabled` (Geçici Olarak
  Kullanılamıyor), `soon` (Yakında). Kilitli bir ayrıcalık "kapalı" diye açık görünmez.
- Bir rütbe yönetim yetkisi vermez (şartname §38): başkasının odasını değiştirme, atılmaya karşı koruma, oda
  sıralamasında puan, aile puanı yok. Sahiplik isteyen ayrıcalıkta oda sahibi ya da yetkilisi olmak şart.
- VIP / Abonelik ile birleşme (şartname §37): her ayrıcalığın kuralı yazılı (`MAX`, `SUM`, `OVERRIDE`, `UNION`,
  `EXCLUSIVE`; örn. çeviri `SUM`: VIP 10 + Kont 50 = 60). Özellik geldiğinde bu kuralla birleşir.
- Oda sahipliğiyle atanan haklarda (dinamik kapak, oda arka planı) kaç atama yapıldığını özellik kendisi motora
  bildirir (`registerAssignments`); bugün atanmış bir şey yok.

## Faz 2: kimlik ve prestij (29 Kasım)

- **Rütbe artık sunucudan okunur.** Telefon rütbeyi girişte, dakikada bir, satın aldıktan sonra ve Rütbe ekranları
  açılınca sunucudan okur: süre bitince kalkar, yönetimin verdiği ya da başka telefondan alınan rütbe görünür, askıdaki
  rütbe telefonda da hak vermez. Eskiden telefon yalnız kendi satın aldığını biliyordu.
- **Rütbe rozeti** (`RANK_BADGE`): profil, kişi kartı, koltuk, oda sohbeti, oda kullanıcı listesi, mesajlar ve
  sıralamalar. Kişi gizleyebilir; gizleyenin rütbesi kimseye görünmez (eski APK'larda da), ayrıcalıkları sürer.
- **Kullanıcı adı stili** (`RANK_USERNAME_STYLE`): Gül, Gökyüzü, Simgeli (Şövalye), Altın (Vikont), Gün batımı (Kont),
  Kutup ışığı (Markiz), Işıltı (Dük). Yalnız renk; yönetici ya da moderatör işaretine benzeyen yazı yok. Seçim rütbe
  bitince saklanır, yenileyince geri gelir.
- **Rütbeliler sekmesi** (`RANK_MEMBER_LIST`): oda kullanıcı listesinde; yalnız rütbesi süren ve görünmeyi seçenler,
  kademe, geliş sırası ve kimliğe göre. Odanın kendi sırası ve sıralama puanı değişmez.
- **Özel profil kartı** (`RANK_PROFILE_CARD`): kişi kartı kademenin renklerinde, köşede kademe simgesi ve hafif ışık
  (az hareket isteyen telefonda durur). Takip, mesaj, hediye, engel ve şikâyet düğmeleri aynı.
- **Rütbe Ayrıcalıklarım** (`RANK_PRIVILEGE_SETTINGS`): her ayrıcalığın durumu (Aktif, Kapalı, Kilitli, Süresi bitti,
  Yakında…), aç/kapa, stil seçimi; Rütbe sayfasından açılır.
- Rütbe sayfasındaki "Rütbeliler listesi" (eski adı "VIP listesi"), "Özel profil kartı" (eski adı "Profil kartı
  çerçevesi") ve "Renkli kullanıcı adı" artık "Yakında" değil; kademesini sunucu söyler.
- `152_rank_choices.sql`: kişinin seçtiği stil. Görünüm (`GET /api/looks`) `rank` alanını taşır.
- Denenmeyen: oda içindeki görünümler (kişi kartı, koltuk, Rütbeliler sekmesi) yerelde ses sunucusu olmadığı için
  ekranda görülmedi; tip denetimi, lint ve testler geçti. Gerçek telefonda bakılmalı.

## Faz 3, ilk kısım: giriş animasyonu kuralları (29 Kasım)

- **Kural sunucuda:** kişinin görünümü (`rank.entry`) girişinin rütbesini gösterip göstermeyeceğini söyler: kademesi
  açıyor mu (Seviyeler › Rütbe › "Giriş karşılaması" artık gerçekten uygulanıyor), kişi kapatmadı mı, askıda ya da
  gizli değil mi. Kişi Rütbe Ayrıcalıklarım'dan kapatabilir; VIP ya da mağaza girişi varsa o yine görünür.
- **Ad ve rütbe:** giriş bandında "⚔️ Kont"; odanın sohbetinde "⚔️ Kont Ada aramıza katıldı" (panelin verdiği kademe
  adıyla). Bir hediye ya da para işlemi değildir.
- **Dakikada bir:** aynı kişinin giriş efekti bir telefonda en fazla dakikada bir görünür (gir-çık ile tekrar oynamaz).
  Bu kural VIP ve mağaza giriş efektleri için de geçerli.
- **Oda sahibi sınırlar:** Efekt ayarları › Oda geneli › "Odada giriş efektleri": Hepsi / Hafif (yalnız bant, tam ekran
  video yok) / Kapalı. Oda kuralıdır (`rules.entryEffects`), yalnız oda sahibi değiştirir; eski APK'lar bilmez,
  efektleri göstermeye devam eder.
- Telefonun kendi ayarları aynen geçerli: Giriş efektleri kapalı, Animasyonları azalt, Hafif efektler, ses tercihleri.
- **Eksik:** kademeye özel giriş animasyonları (medya). O gelene kadar ayrıcalık "kısmen var" sayılır. SVGA/MP4 sesi
  gerçek Android ve iOS telefonlarda denenmeli.

## Faz 3, ikinci kısım: Rütbe Hediyeleri altyapısı (29 Kasım)

- Hediyelerde yeni raf **Rütbe** ve **en düşük rütbe** (panel › Hediyeler; [`HEDIYE_YONETIMI.md`](HEDIYE_YONETIMI.md)).
- Gönderimde sunucu kademeyi denetler (ödeme kimliğinden sonra; rütbesi biten birinin gerçekleşmiş hediyesinin tekrarı
  yine "tekrar" yanıtı alır). Hediye jetonla gönderilir; alıcıya rütbe şartı yok.
- Dük (5) hediyeleri "Özel Rütbe hediye kataloğu"dur (`RANK_EXCLUSIVE_GIFT_CATALOG`).
- Raf boşken bu ayrıcalıklar "Yakında" kalır; ilk hediye eklenince kendiliğinden açılır (görsel ve fiyatı olmayan bir
  hak satılmaz).
- Uygulamanın hediye panelinde **Rütbe** rafı (boşken görünmez), kilitli hediyede "Kont ve üzeri rütbelere özel" ve
  "Rütbeni Yükselt".
- **Bekleyen:** 10 hediyenin görseli, videosu ve fiyatı (sahipler). Rütbe emojileri: telefondan telefona gittikleri
  için sunucu gönderimi denetleyemiyor; şartname sunucu denetimi istiyor, bu yüzden ayrı bir tasarım kararı gerekiyor.

## Faz 4: sohbet ve profil (29 Kasım)

- **Mesaj balonu (Vikont+):** Mesajlar'da rütbelinin mesajları kademe renginde balonda (beyaz yazı, açık ve koyu temada
  okunur); hem kendi ekranında hem karşı tarafta. Aile sohbetindeki balon Aile sistemiyle gelecek, bu yüzden "kısmen
  var". Kişi kapatabilir.
- **Sohbet teması (Vikont+):** kişinin kendi Mesajlar ekranının üstünde kademe renginde hafif bir ton; yalnız kendisi
  görür. Kapatılabilir.
- **Profil arka planı (Vikont+):** profilin kapak alanında kademe renginde bir bant ve çerçeve; kodla çiziliyor, görsel
  gerekmiyor. Kademe görselleri gelirse onlarla değiştirilir ("kısmen var").
- **Profil animasyonu (Kont+):** kapağın köşesinde kademe simgesi, yavaşça ışıldar. Telefonda "Animasyonları azalt"
  ya da "Hafif efektler" açıksa durur; kişinin bilgilerinin üstüne binmez, dokunmayı engellemez ("kısmen var";
  animasyon dosyaları gelirse onlarla).
- **Ziyaretçi geçmişi (Vikont 3 gün, Kont 7, Markiz 15, Dük 30; panelden değişir):** rütbeli kişi kendi günlerindeki
  ziyaretçilerini adıyla görür, daha eskileri bulanık kalır; ziyaret bildiriminde de ad gelir. Abonelik yine bütün
  haftayı açar (ikisinden büyüğü geçer). Gizli (sessiz) ziyaretler hiç yazılmadığı için görünmez. Ziyaretler bugün
  **7 gün** saklanıyor: Markiz ve Dük de şimdilik 7 gün görür; 15 ve 30 gün saklama kararı sizde (karar listesi 8).
  Askıdaki ya da süresi biten rütbe açmaz. Şövalye'de bu hak yok.
- Görünüm (`GET /api/looks` › `rank`) dört alan daha söyler: `bubble`, `chatTheme`, `profileBg`, `profileAnim`.
  `GET /api/me/visitors` yeni `days` alanı ekler (rütbenin gün sayısı; 0: yok). Eski uygulamalar bunları okumaz;
  eski uygulamada rütbeli kişi kendi günlerindeki ziyaretçileri görür, sayı bütün haftanınkidir.
- **Bekleyen:** hareketli profil fotoğrafı (sunucuda güvenli dosya çözümleme ve moderasyon gerekiyor; bugün yükleme
  dosyanın içini doğrulamıyor, Faz 0 bulgusu).

## Faz 5: oda karşılama mesajı (29 Kasım)

- **Kim yazar:** odanın sahibi ya da Süper Yöneticisi, rütbesi bu hakkı veriyorsa (Kont ve üstü; panelden değişir).
  Oda bilgisi › **Karşılama mesajı**: yaz, önizle, aç/kapat, kaldır. Emoji olur; `{ad}` yazılan yere girenin adı gelir.
  En çok 120 karakter (panelden 20–300). İletişim süzgecinden geçer (telefon, link, hesap adı reddedilir), odanın
  duyurusu gibi.
- **Kime görünür:** odaya giren herkese kendi ekranında, odanın sohbetinde **sistem satırı** olarak ("👋 Hoş geldin
  Ayşe!"); kimsenin mesajı gibi görünmez, DM gitmez. Aynı kişiye aynı odada 24 saatte bir (panelden 1–168 saat). Yazan
  kendisi görmez; yazanla engelleşen görmez.
- **Ne zaman susar:** yazanın rütbesi biterse, askıya alınırsa, hakkı Rütbe Ayrıcalıklarım'dan kapatırsa ya da odadaki
  görevi giderse mesaj görünmez ama silinmez (rütbe geri gelince yine görünür). Kapatmak ve kaldırmak rütbe istemez;
  sahibin yazdığını Süper Yönetici değiştiremez.
- Mesaj odanın sahibine bağlı: oda kapanıp yeniden açılınca kalır (Oda süslemesi gibi).
- **Moderasyon:** panel › Rütbe ayrıcalıkları › Kişinin rütbesi'nde yazdığı karşılama mesajları; gerekçeyle
  **Kaldır** (denetim kaydına metniyle yazılır). Hesap silinince mesajları da silinir.
- Eski uygulamalar karşılama mesajını göstermez (yeni uç); başka hiçbir şeyleri değişmedi.

Faz 5'in geri kalanı neden yapılmadı:

| Ayrıcalık | Neden bekliyor |
| --- | --- |
| Dinamik oda kapağı (R3 1, R4 3, R5 5 oda) | Faz 9'da yapıldı (aşağıda). |
| Özel oda arka planı (R4 1, R5 3 oda) | Faz 9'da yapıldı (aşağıda; sahiplerin kararı: rütbeye ücretsiz). |
| Oda giriş müziği (R4+) | Lisanslı ses dosyaları. |
| Oda ve aile mesaj çevirisi (R3+) | Çeviri sağlayıcısı ve bütçe kararı (sonra Faz 8 ve "Aile ayrıcalıkları"nda yapıldı; anahtar girilince açılır). |
| Gelişmiş Aile arması (R4+) | Aile sistemi (sonra "Aile ayrıcalıkları"nda yapıldı). |
| Kişiselleştirilmiş giriş efekti (R5) | Şablonlar ve onay kuyruğu; giriş efekti medyası. |

## Faz 6: satın alma yaşam döngüsü (29 Kasım)

- **Bildirimler** (SimilarClub Sistem sohbeti, telefona da bildirim; yeni kategori **Rütbe süresi ve yenileme**,
  Canlı ayarlar › Sistem bildirimleri'nden kapatılabilir): rütbenin bitişine **7 gün**, **3 gün** ve **24 saat** kala
  ("Kont rütbenin sona ermesine 3 gün kaldı. Ayrıcalıklarını kullanmaya devam etmek için rütbeni yenileyebilirsin."),
  **bitince**, **yenilenince** (aynı kademe yeniden alınınca) ve **yükseltilince**. Her biri bir kez; sunucu bir adımı
  kaçırdıysa yalnız en acil olanı gider; iki günden eski bitişler için hiç gitmez. Eski APK'lar da görür (Similar
  Ekibi kartı).
- "Bitiş" bütün rütbenin bitişidir: Kont alınınca Vikont aynı anda işlemeye devam eder; Kont biterken Vikont'un günü
  varsa rütbe bitmiş sayılmaz.
- Yönetimin verdiği rütbe için zaten "hediye edildi" bildirimi gidiyor; yenileme/yükseltme bildirimi yalnız satın almada.
- **Alım önizlemesi** (Rütbe sayfası, "Al"dan sonra onayda): şu anki rütbe ve kalan gün, alınacak kademe ve paket,
  ücret, yeni süre (yenilemede eklenen gün, yükseltmede "hemen açılır"), açılacak haklar ve yükseltmede "alttaki
  rütbenin kalan günü aynı anda işler; mahsup edilmez". Fiyatı yine sunucu belirler; politika değişmedi.
- Uygulama açıkken rütbe bitince haklar en geç bir dakika içinde kalkar (telefon rütbesini dakikada bir okur).

## Faz 8: sahiplerin kararları (29 Kasım)

- **Ziyaretler 30 gün saklanır** (önce 7): rütbe kendi günlerini görür (Vikont 3, Kont 7, Markiz 15, Dük 30), Abonelik
  haftayı; ikisinden büyüğü geçer. Gizlilik metni §5'e yazıldı (`docs/yasal`; site sayfaları `siteye-aktar.py` ile
  yeniden üretilmeli).
- **Kademe eşyaları** (panel › Rütbe ayrıcalıkları › Kademe eşyaları): her kademeye Mağaza'dan bir **çerçeve**, **mikrofon
  efekti** ve **giriş efekti** bağlanır. Bağlanana kadar ayrıcalık uygulamada "Yakında"; bir kademeye bağlanınca açılır.
  Kendi eşyası bağlanmamış kademe bir alttakinin eşyasını giyer. Kişi kendi eşyasını taktıysa o görünür; çıkarınca
  rütbeninki gelir; Rütbe Ayrıcalıklarım'dan kapatabilir; askıda ya da süresi bitince giyilmez. Eşyalar önce
  Mağaza'ya yüklenir (SVGA, video). Her bağlama denetim kaydına yazılır. Eski APK'lar Mağaza eşyasını tanıdıkları kadar
  gösterir.
- Rütbe sayfasındaki "Profil çerçevesi" çerçeve bağlanana kadar "Yakında".
- **Oda giriş müziği (Markiz ve üstü):** ekibin ürettiği 5 kısa müzik (Zafer, Kristal, Saray, Yıldız, Davul; 3–4 sn,
  kendi üretimimiz, lisans gerekmez; `app/scripts/make-entry-music.mjs` yeniden üretir). Kişi Rütbe Ayrıcalıklarım'dan
  dinleyip seçer; seçmezse çalmaz. Odaya girince, odadakilerin telefonunda hediye/efekt sesleri açıksa ve oda sahibi giriş
  efektlerini "Hepsi"nde bıraktıysa kısık sesle, konuşmaları kısmadan çalar; aynı kişi için 5 dakikada bir (panelden
  30 sn–1 sa). Görünümde `rank.music` ve `musicWait`; eski APK'lar çalmaz.
- **Oda mesaj çevirisi (Kont 50, Markiz 150, Dük 500 / gün):** başkasının oda mesajının altında **Çevir**; çeviri
  Türkçe gelir, orijinal silinmez ("Orijinali göster"). Sağlayıcı **Google Cloud Translation**. Her çeviri günün
  hakkından bir düşer (00:00'da yenilenir); başarısız ya da önbellekten gelen çeviri hak yemez, aynı dokunuş iki kez
  sayılmaz. **Günlük toplam sınır**: bütün kullanıcılar için günde 200.000 karakter (panelde Rütbe ayrıcalıkları ›
  Oda mesaj çevirisi › "Günlük toplam sınır"); dolunca o gün herkes için durur. Google'a yalnız mesaj metni gider (ad,
  kimlik yok); çeviriler 30 gün önbellekte. Gizlilik metni §5'e yazıldı.
  - **Açmak için:** Google Cloud'da Translation API'yi açıp bir API anahtarı oluşturun; GitHub › Settings › Secrets ›
    Actions'a `GOOGLE_TRANSLATE_KEY` olarak ekleyin. Sonraki yayında çeviri kendiliğinden açılır; anahtar yokken
    "Yakında".
  - Aynı anahtar **aile mesaj çevirisini** de açar (aşağıda); günlük toplam sınır ikisi için birdir.

## Aile ayrıcalıkları (16 Aralık)

- **Gelişmiş Aile arması (Markiz ve üstü):** ailesinde arma değiştirme yetkisi olan (Aile yetkileri › Aile profili;
  varsayılan Reis ve Reis Yardımcısı) ve rütbesi bu hakkı veren kişi, Aile ayarları › Görünüm › **Rütbe armaları**'ndan
  ailesine bir rütbe arması seçer. Altı arma, her biri bir kademeden: Şövalye Kalkanı (Şövalye), Vikont Gülü (Vikont),
  Kont Kalesi (Kont), Markiz Yıldızı (Markiz), Dük Tacı ve Dük Güneşi (Dük); kişi kendi kademesine kadar olanları seçer
  (varsayılan matriste Markiz dördünü, Dük altısını). Kilitliler "X ve üzeri rütbelerde açılır" yazar. Sunucu seçimde
  hem rütbe hakkını hem aile yetkisini yeniden kontrol eder.
  - **Rütbe bitince arma ailede kalır.** Arma ailenindir, bir kez seçilmiştir (adı gibi); değiştirilene kadar herkes onu
    görür. Rütbesi bitmiş (ya da askıya alınmış) kişi yeni bir rütbe arması seçemez, bıraktığı rütbe armasına geri
    dönemez; ailenin diğer ayarlarını kaydetmek taşıdığı arma yüzünden hiç reddedilmez; herhangi bir yetkili sıradan bir
    armaya geçebilir. (Rütbe bitince armanın kendiliğinden düşmesi istenirse küçük bir değişiklik; sahiplerin kararı.)
  - Kuruluşta da seçilebilir (sunucu aynı kontrolü yapar; hakkı yoksa kuruluş hiçbir ücret alınmadan reddedilir), ama
    uygulama bunu şimdilik yalnız Aile ayarları'nda gösteriyor.
  - Görseller kodla çizildi (`app/scripts/rutbe-arma.py`, Python + Pillow; `assets/icons/rutbe-arma-*.png`, 192 px);
    altın, gül ve gece mavisi; Dük'e doğru zenginleşir. Codex ile güzelleştirilebilir (aynı dosya adları).
  - **Başkaları ne görür:** ailenin göründüğü her yerde (aile sayfası, listeler, sıralamalar, oda çipleri, profil) yeni
    APK'lar rütbe armasını çizer. **Eski APK'lar** tanımadıkları arma kimliği için kendi ilk armalarını (Çadır) çizer;
    bozulmaz. Panel arma adını gösterir.
- **Aile mesaj çevirisi (Kont 50, Markiz 150, Dük 500 / gün):** aile sohbetinde başkasının yazdığı mesaja ya da duyuruya
  uzun basınca **Çevir**; çeviri satırın yerine gelir, altında "Orijinali göster". Oda çevirisiyle aynı sağlayıcı,
  önbellek ve günlük toplam sınır; kendi günlük hakkı vardır (oda hakkından ayrı). Telefon yalnız mesajın kimliğini
  gönderir, metni sunucu kendi okur (yalnız kişinin kendi ailesinin, silinmemiş, yazılı satırı). Başarısız ya da
  önbellekten gelen çeviri hak yemez. Hakkı olmayan (Vikont ve altı) menüde kilitli "Çevir · Kont ve üzeri" görür;
  süresi biten ya da askıdaki rütbede kilitli.
  - **Anahtar yokken** iki çeviri de "Yakında": menüde Çevir hiç görünmez, istek reddedilir. **Sahiplerin tek adımı:**
    Google Cloud'da Translation API anahtarını GitHub › Settings › Secrets › Actions'a `GOOGLE_TRANSLATE_KEY` olarak
    eklemek; sonraki yayında oda ve aile çevirisi birlikte, kendiliğinden açılır. Anahtarı yalnız sahipler girer.

## Yakında olanlar açıldı (16 Aralık)

- **Mikrofon efekti** (`RANK_MIC_EFFECT`): kendi ses dalgası takmayan rütbelinin mikrofonunda kademesinin halkası (Şövalye … Dük, `mf-rutbe-1…5`). Mağazadan aldığı efekt her zaman önce gelir; kapatınca, askıda ya da rütbe bitince kalkar.
- **Giriş efekti** (`RANK_ENTRY_EFFECT`): kendi giriş efekti yoksa kademenin kendi giriş bandı (Şövalye kalkan, Vikont kılıç, Kont kartal, Markiz ok, Dük aslan ve taç). Eskiden herkes için düz VIP bandıydı.
- **Profil arka planı ve animasyonu** (`RANK_PROFILE_BACKGROUND`, `RANK_PROFILE_ANIMATION`): profilin üstünde kademenin resmi (Codex ile çizildi, `app/assets/rank/profil-rutbe-N.webp`) ve kademeye göre artan ışık parçacıkları.
- **Kişiselleştirilmiş giriş efekti** (`RANK_CUSTOM_ENTRY_EFFECT`, Dük): Rütbe Ayrıcalıklarım'da 5 şablon (Taç, Aslan, Saray, Anka, Gemi), 6 renk ve en çok 30 karakterlik bir yazı seçilir, önizlenir ve ekibe gönderilir. Panelde onaylanınca odalara girişte bu bant ve yazı görünür ("odaya girdi" yerine). Ret ve kaldırma gerekçeyle, kişiye bildirim gider. Yeni istek beklerken onaylı olan görünmeye devam eder. Tablo `rank_custom_entries` (migration 270; veri kopyasında var, hesap silinince silinir). Şablon ve renkler `rank-catalog.mjs` ↔ `app/src/data/rank.ts` (test ayrılığı yakalar). Eski uygulamalar alanı tanımaz: rütbeli girişi eskisi gibi görür.
- **Susturma**: hiçbir VIP, rütbe, ajans ya da seviye başkasının odasında susturulmaktan korumaz; oda sahibi kendi odasında susturulamaz; platform yetkilileri (yönetici, moderatör) oda içinden susturulamaz (sahiplerin kararı). `test/room-mute-privilege.test.mjs`.

## Rütbe emojileri ve hediyeleri (16 Aralık)

- **Rütbe Emojileri** (`RANK_PREMIUM_EMOJI`, artık hazır): ekibin çizdiği 20 hareketli emoji (Şövalye Kalkanı … Görkem;
  özgün, 128 px hareketli WebP, `server/api/tools/rank-art.py` yeniden çizer; Codex ile güzelleştirilebilir, dosya adı
  ve boyutu aynı kalmak şartıyla). Emoji panelinde **Rütbe** sekmesi: kademe sırayla ilk N'yi açar (Şövalye 3, Vikont 6,
  Kont 10, Markiz 15, Dük 20; panelden değişir), kilitlinin üstünde kilit, dokununca "Kont ve üzeri rütbelerde açılır",
  altta "Rütbeni Yükselt".
  - **Her gönderimi sunucu denetler.** Odada telefon gönderemez: sunucuya sorar (`POST /api/rooms/rank-emoji`), sunucu
    rütbeyi ve sırayı denetleyip odaya kendisi duyurur; yeni uygulama başka bir telefonun gönderdiği Rütbe emojisini
    çizmez. Özel mesajda, aile ve ajans sohbetinde satır kaydedilmeden denetlenir. Rütbe bitince ya da askıya alınınca
    gönderilemez; gönderilmiş olanlar mesajlarda kalır.
  - Mikrofonda oturan için emoji koltuğun üstünde, oturmayan için sohbet satırıdır (oda susturması geçerli).
  - **Eski APK'lar** sekmeyi görmez, gönderemez. Gelen bir Rütbe emojisini: sunucunun emoji listesini okuyan APK'lar
    mesajlarda resmiyle çizer (katalogda kapalı paket); daha eskisi `⟦rutbe-…⟧` yazısını görür. Odada eski APK Rütbe
    emojisini hiç görmez (sunucunun yeni paketini tanımaz).
- **Rütbe Hediyeleri** (`RANK_EXCLUSIVE_GIFT`, `RANK_EXCLUSIVE_GIFT_CATALOG`, artık hazır): ekibin 10 hediyesi (her
  kademeye iki; Dük'ün ikisi Dük kataloğu), görselleri sunucuyla gelir. **Kapalı gelirler**; fiyat önerisi ve açma
  adımları [`HEDIYE_YONETIMI.md`](HEDIYE_YONETIMI.md) › Rütbe rafı. Hiçbiri rafta değilken Rütbe sayfası bu hakları
  "Yakında" gösterir (bilerek: boş raf satılmaz); yönetim ilkini rafa koyunca kendiliğinden açılır.
- Veritabanı: yeni migration yok. 10 hediye sunucu ilk açılışta bir kez ekler (`rank-gift-seed.mjs`, kayıt `shop_seeds` `rank-gifts:1`; yönetim silse ya da adını değiştirse de tekrar eklenmez), her biri denetim kaydıyla.
- Testler: `server/api/test/rank-emoji.test.mjs`, `rank-gift-seed.test.mjs` (ekibin hediyeleri); `app/tests/rank-emoji.test.ts`.
- Gerçek telefonda bakılmalı: emoji panelinde Rütbe sekmesi ve hareketli resimler, odada koltuk üstü ve sohbet satırı,
  hediye panelinde Rütbe rafı (hediyeler rafa konunca).

## Faz 9: Rütbe görselleri (16 Aralık)

Ortak yol (`server/api/anim-media.mjs`): telefon kısa bir video ya da GIF seçer ve olduğu gibi depoya yükler (`animsrc`,
yalnız rütbesi bu hakları verene). Sunucu dosyayı geri okur, ne olduğuna **baytlarından** bakar (MP4/MOV, WebM, GIF;
telefonun dediğine değil), ffmpeg ile **kare, sessiz, döngülü bir hareketli WebP** yapar (en çok panelin saniyesi,
kilobaytı ve pikseli; sığmazsa daha düşük kaliteyle yeniden dener, yine sığmazsa "daha kısa ya da daha sade bir video
seç" der), yaptığını yine baytlarından denetler (WebP, hareketli, kenar ve süre sınırda) ve kaynağı siler. Dönüşümler
tek tek yapılır (sunucunun tek çekirdeği); kuyruk doluysa "biraz sonra tekrar dene". Sunucuda ffmpeg yoksa (Dockerfile
kurar) "şu an hazırlanamıyor".

Hakkın ömrü (`server/api/rank-media.mjs`): görselin gösterileceği son an rütbenin bitişi olarak saklanır; rütbe bitince
o anda durur, iş beklenmez. Kişi kapatınca, yönetim askıya alınca ya da kaldırınca hemen; yenileme ve panelde matris
değişikliği 5 dakikada bir bakılarak işlenir.

- **Hareketli profil fotoğrafı (Vikont+; panelden 1–5 sn, 256–3072 KB, 128–512 px):** Rütbe Ayrıcalıklarım ›
  "Hareketli profil fotoğrafı": video ya da GIF seç, değiştir, kaldır; kilitliyse "Vikont ve üzeri rütbelerde açılır" ve
  "Rütbeni Yükselt". Durağan profil fotoğrafı **değişmez**: eski APK'lar ve hak durunca herkes onu görür. Başkaları
  profilde ve odadaki görünümde (`avatarAnimUrl`) hareketlisini görür; "Animasyonları azalt" açık telefonda durağan
  görünür. Hak durunca (rütbe bitti, askıda, kişi kapattı) dosya saklanır, hak geri gelince yine görünür; kişi kaldırınca
  ya da hesap silinince dosya silinir. **Moderasyon:** panel › Kullanıcılar › Fotoğraflar'da üçüncü resim olarak görünür
  ve gerekçeyle kaldırılır (`photo.clear`, `which: 'animated'`); şikâyet edilen kişide de aynı yer. Otomatik içerik
  denetimi yok (profil fotoğrafında da yok).
- **Dinamik oda kapağı (Kont+; aynı anda Kont 1, Markiz 3, Dük 5 açık oda):** yalnız oda sahibi, oda ayarları › Oda Kapağı
  › "Hareketli kapak (Rütbe)": video ya da GIF seç, değiştir, kaldır. Sunucu hareketli kare WebP'yi ve **ilk karesinden
  durağan bir JPEG kapak** yapar: eski APK'lar ve hak bitince herkes bu durağan kapağı görür (`coverUrl`, değişmedi);
  yeni uygulama Odalar listesinde ve "sana en yakın oda" kartında hareketlisini (`coverAnimUrl`) gösterir. Bugün bir
  kişinin aynı anda tek açık odası olduğu için kota fiilen 1 odadır; sayım açık odalardaki görünen hareketli kapaklardır
  (oda kapanınca yer boşalır). Aynı odanın kapağını değiştirmek kota istemez. Hak durunca hareketli kapak saklanır, durağan
  kapak görünür; hak dönünce geri gelir. Düz bir kapak koymak, kapağı kaldırmak, yönetimin kapağı kaldırması
  (`/api/admin/rooms/cover/remove`, ikisini birden siler, denetim kaydında hareketli kapak da yazar), oda kapanması ve hesap
  silinmesi hareketli kapağı da götürür. Panelin Şikâyetler › Oda görselleri penceresinde hareketli kapak da görünür.
  Sınırlar: panel bu hakka ayrı sınır vermediği için hareketli profil fotoğrafınınkiler (5 sn, 3072 KB, 512 px).
- **Özel oda arka planı (Markiz+; aynı anda Markiz 1, Dük 3 oda):** oda ayarları › Oda Süslemesi › Kendi görselin: süre
  dışındaki sahip "Rütbenle ücretsiz kullan" ile kendi görselini **jeton ödemeden** arka plan yapar (sahiplerin kararı,
  RUTBE_FAZ_PLANI #12; panelin "ek jeton ücreti" 0'da kalır). Süre ücretli süslemenin süresidir (canlı ayar, 30 gün) ama
  **rütbenin bitişini geçmez**; yenilenen rütbe süreyi 30 güne kadar uzatır. Süre içinde değiştirmek (günde 10) ve
  kaldırmak ücretli süredeki gibi ücretsizdir. Rütbe biter, askıya alınır ya da yönetim hakkı kapatırsa süre o an biter,
  oda ücretsiz süslemesine döner ve görsel silinir (askı kalkınca yeni görsel yüklenir). Ücretli alım (5.000 jeton / 30
  gün) **aynen** duruyor; rütbe süresi sürerken açılmaz, rütbe süresi bitince açılır; ücretli süreye rütbe dokunmaz.
  Görsel sunucuda baytlarından denetlenir (JPEG/PNG/WebP, hareketsiz, makul boyut). Yönetim Şikâyetler › Oda
  görselleri'nden kaldırır (ücretli olandaki gibi; panelde "Rütbe hakkıyla" yazar). Eski APK'lar rütbe süresini ücretli
  bir süre gibi görür (görseli değiştirip kaldırabilir), rütbeyle başlatamaz. Bir kişinin tek açık odası olduğu için kota
  fiilen 1'dir.

## Uçlar

| Uç | Ne yapar |
| --- | --- |
| `GET /api/ranks/privilege-matrix` | Her kademenin her ayrıcalıktan ne aldığı: açık mı, kota, en düşük rütbe, yapılmadıysa `soon`. |
| `GET /api/ranks/me` | Kendi rütbem: kademe ve adı, `membershipStatus`, `expiresAt`, `source` (`buy` / `admin`). |
| `GET /api/ranks/me/privileges` | Şartname §36'daki yanıt: her ayrıcalık için durum, `available`, `active`, kota, kullanılan, kalan, `routeKey`. |
| `GET /api/ranks/me/usage` | Bugünkü kota kullanımım. |
| `GET` / `PATCH /api/ranks/me/preferences` `{prefs}` | Kendi aç/kapa tercihlerim (yalnız kapatılabilen ayrıcalıklar). |
| `GET /api/admin/ranks/privileges` | Yönetici: tanımlar, yürürlükteki matris, bugünkü değerler, kademe başına rütbesi süren kişi sayısı. |
| `POST /api/admin/ranks/privileges/save` `{doc, rev, note?}` | Yönetici: matrisi yeni sürüm olarak kaydeder; arada başkası kaydettiyse `409 stale`. |
| `POST /api/admin/ranks/privileges/reset` `{rev, note?}` | Yönetici: şartnamenin başlangıç matrisine döner (yeni sürüm). |
| `GET /api/admin/ranks/privileges/versions` | Yönetici: son sürümler, kaydeden, değişen ayrıcalıklar. |
| `GET /api/admin/ranks/user?id=` | Yönetici: kişinin rütbesi, dönemleri (satın alma / yönetim), askı geçmişi, kullanımı, tercihleri, ayrıcalıkları. |
| `POST /api/admin/ranks/suspend` / `unsuspend` `{userId, reason}` | Yönetici: rütbe ayrıcalıklarını gerekçeyle durdurur / geri açar. |
| `GET /api/me/visitors` | Profil ziyaretçileri; rütbenin ziyaretçi geçmişi günleri `days` (Faz 4). |
| `GET /api/rooms/welcome?room=` | Oda sahibi / Süper Yönetici: karşılama mesajı, yazma hakkım (`right`), `maxChars`, `repeatHours`, `variable` (Faz 5). |
| `POST /api/rooms/welcome` `{room, text?, enabled?}` | Yazar ya da açar (rütbe hakkı gerekir), kapatır (gerekmez). |
| `POST /api/rooms/welcome/remove` `{room}` | Kaldırır (rütbe gerekmez; sahibinkini yalnız sahip). |
| `POST /api/rooms/welcome/take` `{room}` | Giren telefon bir kez sorar: gösterilecek metin (adıyla) ya da `null`; gösterim sayılır. |
| `POST /api/translate` `{text, place: 'room', opId}` | Oda mesajını Türkçeye çevirir: `{text, from, cached, remaining}` (Faz 8). |
| `POST /api/translate` `{messageId, place: 'family', opId}` | Ailemin sohbetindeki bir satırı Türkçeye çevirir (metni sunucu okur; aile çevirisi hakkı). |
| `GET /api/family/rank-emblems` | Rütbe armaları: hakkımın durumu, hangi kademeden açıldığı, her arma için `unlocked` ve `fromName`. |
| `GET /api/admin/ranks/items` · `POST /api/admin/ranks/items/save` `{key, tier, sku}` | Yönetici: kademe eşyaları (çerçeve, mikrofon efekti, giriş efekti) ve Mağaza'daki seçenekler; `sku: null` bağı kaldırır (Faz 8). |
| `POST /api/admin/ranks/welcome/remove` `{owner, reason}` | Yönetici: bir odanın karşılama mesajını gerekçeyle kaldırır (denetim kaydı). |
| `GET /api/me/animated-avatar` · `POST /api/me/animated-avatar` `{url}` · `POST /api/me/animated-avatar/remove` | Hareketli profil fotoğrafım: durum, yap (yüklenen video ya da GIF'ten), kaldır (Faz 9). |
| `POST /api/rooms/cover/animated` `{room, url}` · `POST /api/rooms/cover/animated/remove` `{room}` | Odamın hareketli kapağı: yap (yüklenen video ya da GIF'ten; ilk karesi durağan kapak olur), kaldır (durağan kapak kalır) (Faz 9). |
| `POST /api/rooms/decor/custom/rank` `{room, url}` | Odamın özel arka planı rütbemle, ücretsiz (Faz 9). |

Tanıtım rütbesi vermek ve süreyi gerekçeyle uzatmak mevcut Ekonomi ucundan yapılır (`POST /api/admin/economy/grant`,
`noble-1` … `noble-5`, gün), böylece satın almadaki zincir kuralları aynen geçer.

## Eski uygulamalar

Hiçbir eski yanıt değişmedi; yalnız yeni uçlar ve `GET /api/economy`'de yeni `rankSuspended` alanı eklendi. Askıdaki
bir kişinin rozeti eski uygulamalarda da görünmez (`looks.noble` boş gelir).

## Veritabanı

`150_rank_privileges.sql`: `rank_privilege_versions`, `rank_user_preferences`, `rank_privilege_usage`,
`rank_privilege_usage_events`, `rank_suspensions`. Geri alma: tablolar yeni ve başka hiçbir şey onları okumaz; silinip
`schema_migrations` satırı kaldırılırsa eski hal döner. Kişiye ait olanlar veri kopyasında (`my-data.mjs`).

## Testler

`server/api/test/rank-family.test.mjs` (rütbe arması: kademe, aile yetkisi, kuruluş, rütbe bitince; aile çevirisi:
kota, önbellek, başka aile, silinmiş satır, sağlayıcı hatası, askı), `rank-translate.test.mjs` ve
`rank-translate-off.test.mjs` (anahtar yokken iki çeviri de "Yakında"),
`server/api/test/rank-privilege-rules.test.mjs` (matris, doğrulama, durumlar, birleşme) ve
`server/api/test/rank-privileges.test.mjs` (yetki, satın alma, yönetimin verdiği ve süresi biten rütbe, tercihler,
sürümler ve denetim kaydı, askıya alma ve bugünkü haklar, kişi sayfası, 60 eş zamanlı istekte 50'lik kotanın aşılmaması,
tekrar deneme, başarısız işlemin hak yememesi, kademe ve yönetici ayarının uygulanması).
