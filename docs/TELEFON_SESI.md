# Telefon sesi (telefonda çalanı odaya vermek)

Sahiplerin isteği (26 Aralık 2026): "telefonda çalıyorsam odaya gitsin". Mikrofon müziği gürültü sanıp siler; bu yüzden
YouTube'dan çalan şarkı odaya gitmiyordu. Karar: telefonun kendi sesi alınır ve odaya verilir. Android 10 ve üstünde var;
**iPhone'da iOS 27.2 ve üstü için yazıldı (1 Ocak 2027), gerçek iPhone'da henüz denenmedi** (aşağıda “iPhone”).

## Ne yapar

Odada **Menü › Müzik › “Müzik ekle”nin yanındaki telefon simgesi › Başlat**. Ses giderken simge dolu renkli olur, altında
“Telefonunun sesi odaya gidiyor” satırı, duraklatma simgesi ve **Durdur** çıkar. Android ekran paylaşma izni sorar (her seferinde; bunu
uygulama kaldıramaz), onaylanınca YouTube gibi bir uygulamada ne çalıyorsa odadakiler duyar. Ekran görüntüsü
alınmaz. Oda arkada açık kalır, telefonda "Telefonunun sesi odaya gidiyor" bildirimi durur ve **Durdur** düğmesi vardır.

- **Odaya giden ses:** çubukla ayarlanır.
- **Sesim de gitsin:** kapatılınca yalnız telefonda çalan gider. Bu kapalıyken yayın biterse mikrofon da kapatılır; kişi
  sesinin gitmediğini sanırken odaya duyulmaz.
- **Duraklat / Devam et** (1 Ocak 2027): Android'in izni saklanamaz, her yeni başlatmada sorulur. Duraklatınca yalnız izin
  açık kalır: telefonda çalan odaya gitmez, odanın müzik yeri boşalır (başkası çalabilir), bildirim "duraklatıldı" der.
  Devam edince Android sormaz, sunucu yeniden sorulur; o arada odada müzik başladıysa devam etmez, duraklatılmış kalır.
  Mikrofondan inince, odadan çıkınca, DJ modu açılınca ya da Durdur'a basınca izin biter. "Sesim de gitsin" kapalıyken
  duraklatılırsa kişinin sesi de gitmez, sayfa bunu yazar.
- Başlat'ın üstünde Android'in penceresi önceden anlatılır (şifre ve mesaj yazısı Android'in kendi yazısıdır).
- Odadaki herkes üstte "… telefonundan çalıyor" şeridini görür.
- 5 saniye ses gelmezse sayfada yazar: ya müzik açılmamıştır ya da o uygulama sesini vermiyordur.

## Kurallar

- Verebilen: oda sahibi, yöneticiler ve DJ'ler (müzik çalabilenlerin aynısı). Mikrofonda olmak gerekir.
- Odada aynı anda tek müzik: odanın listesi çalarken ya da YouTube ekranı açıkken başlamaz.
- Biri telefonundan çalarken müzik yetki sırası geçerlidir (sahip > Süper Yönetici > Yönetici > DJ): yalnız **daha üst**
  yetkili parça başlatabilir, o zaman telefon sesi durur. Aynı ya da alt yetkili "… şu an telefonundan çalıyor" yanıtını alır.
  Listeye eklenen parça bekler, üstüne başlamaz. Odanın YouTube ekranı da aynı sırayla açılır.
- Kalite ve bir odada kaç kişi olacağı DJ modunun ayarlarından gelir (`dj_live_kbps`, `dj_live_per_room`): DJ modundaki biri
  ile telefonundan çalan biri aynı yeri paylaşır.
- Mikrofondan inince, odadan çıkınca ya da yetki alınınca kendiliğinden biter.
- Canlı ayarlar › Odalar › **Telefon sesini odaya verme** (`phone_sound_on`): 0 yapılınca kimse açamaz. O an açık olan sürer.

## Bağlı sonuçlar

- **Mikrofon ve oda sesi ayarları değişmez.** Yankı giderme, gürültü engelleme, ses ayarı ve "Ham mikrofon" açıkken de aynı
  çalışır; müzik bunların **ardından** karışır. Özellik kapalıyken mikrofonun yolunda ek bir şey yoktur.
- **Mikrofon kapanırsa müzik de durur:** ses aynı mikrofon akışından gider. Ses motorunda Android için ikinci bir ses yolu
  yok (WebRTC m150 kaynağına bakıldı). Bu yüzden koltuk da "konuşuyor" halkası yakar ve ses monodur.
- **Bazı uygulamalar sesini vermez.** YouTube uygulaması verir, **Chrome vermez** (kendi ayarında yasak; 26 Aralık 2026,
  Android 16). Chrome'da açılan YouTube sayfası da bu yüzden gitmez. Spotify, YouTube Music ve TikTok denenmedi.
- Telefonda çalan her video ve ses gider. Aramalar, zil ve bildirim sesleri ile uygulamamızın kendi sesleri gitmez.
- Ekran PIN'le kilitlenince de sürer (Android 16, görüntü alınmadığı için). Kilitte durduran bir telefon olursa uygulama
  söyler, yeniden açılır.
- Bildirim sessizdir ama "sessiz" sınıfında değildir: Android o sınıfta iki bildirimimizi tek satırda toplayıp **Durdur**
  düğmesini gizliyordu.
- YouTube Premium olmadan YouTube, ekranından çıkılınca susar; oda arkadayken YouTube ekranda kalmalıdır.
- **Eski uygulama:** duyar; yalnız şeridi ve düğmeyi görmez. Android 10'dan ve iOS 27.2'den eski telefonda düğme çıkmaz; o
  telefondaki kişi duyar, veremez.

## iPhone

Pencere, düğme, izin sırası, ses çubuğu, “Sesim de gitsin”, şerit ve kapanma Android'dekiyle aynıdır. Farkları:

- **Duraklat / Devam et** aynı koddur: Apple'ın akışı açık kalır, ses odaya gitmez, devam edince iPhone yeniden sormaz.
  Başlat'ın üstündeki açıklama iPhone'un kendi sorusunu anlatır. Duraklatılmışken iPhone'un paylaşma işareti durur.
- **iOS 27.2 şart.** Apple'ın yolu (ScreenCaptureKit) iPhone'a iOS 27 ile geldi. iOS 27.0'da “kendi sesimi alma” ayarı işlemiyordu:
  odadakilerin sesi odaya geri dönerdi. Apple forumunda bir geliştirici 27.2 beta 2'de düzeldiğini ölçtü (konu 842854);
  Apple'ın sürüm notunda yazmıyor. Bu yüzden ilk denenecek şey yankıdır.
- Başlat'ta iPhone kendi ekran paylaşma penceresini açar. iPhone kendi işaretini gösterir; bizim bildirimimiz yoktur, durdurma
  uygulamadan ya da iPhone'un işaretinden yapılır. Ekran görüntüsü kullanılmaz, atılır.
- **Hangi uygulamanın sesi gider, bizce denenmedi.** Geliştiricilerin yazdığı: Apple Music ve SomaFM verir; Zoom ve Teams aramasının sesi
  boş gelir. YouTube, Spotify, TikTok için bilgi yok.
- Mikrofon açıkken iPhone öbür sesleri kısar; alınan sesi de kısıp kısmadığı bilinmiyor.
- **Apple hesabında yapılacak iş yok:** ek uygulama parçası, App Group, yetki ya da profil gerekmez; imzasız IPA ve TestFlight aynı kalır.
- **App Store riski:** `screen-capture` arka plan modunu incelemenin nasıl karşıladığı bilinmiyor. Sürüm gönderilirken inceleme notuna:

> In a voice room, the host can choose to share the audio playing on their device with the people in the room (the phone icon
> in the room's music sheet). The user starts it with a button and confirms the system's own sharing picker every time, and
> can stop it from the app or from the system's indicator. The screen-capture background mode is used only for this, while
> the user is in the room. Only audio is used; screen images are discarded, never stored or sent.

## Google Play beyanı (bu sürüm yüklenirken bir kez)

Play Console › Uygulama içeriği › **Ön plan hizmeti izinleri** yeni bir tür ister: *Media projection*. Kısa bir video da
istenir (odada Müzik › telefon simgesi › Başlat › izin › YouTube'da müzik). Açıklama için hazır yazı:

> In a voice room, the host can choose to share the audio playing on their device (for example a music app) with the people
> in the room. The user starts it with a button, confirms Android's own capture dialog every time, sees an ongoing
> notification while it runs, and can stop it from the app or the notification. Only audio is captured; no screen image is
> recorded, stored or sent.

## Teknik

- Android: `app/modules/similar-phone-sound`. `SimilarPhoneSoundModule` izni sorar (`MediaProjectionManager`; Android 14 ve
  üstünde yalnız tüm telefon seçilebilir), `PhoneSoundService` (`mediaProjection` türünde ön plan servisi) kaydı başlatır,
  `PhoneCapture` sesi alır (`AudioPlaybackCaptureConfiguration`: medya, oyun; kendi uygulamamız hariç), `PhoneMix` mikrofon
  karesine ekler (60 ms geriden, en çok 250 ms).
- iPhone: aynı modülün `ios/` klasörü. `PhoneCapture` Apple'ın penceresini açar ve sesi alır (`SCContentSharingPicker`, `SCStream`,
  `excludesCurrentProcessAudio`), `PhoneMix.h` Android'dekiyle aynı biçimde karıştırır, `SPPhoneMix` onu WebRTC'nin
  temizlemeden sonraki adımına takar (`addCapturePostProcessor`; yalnız açıkken takılı). `app.json`: `screen-capture` arka
  plan modu ve `NSScreenCaptureUsageDescription`. Karıştırma kuralları `tests/native/phone-mix.cpp` ile bilgisayarda çalışır
  (C++ derleyicisi yoksa atlanır, CI'da atlanmaz).
- Android'de karışma yeri: `modules/similar-denoise` `AiDenoise.setAfter`, bütün temizlemeden sonra.
- `similar-room-service` `OtherMics`: telefonun sesinin alınması başka uygulamanın mikrofonu sayılmaz; sayılsaydı arka planda
  mikrofonumuz bırakılırdı.
- Uygulama: `lib/live/phone-sound.ts` (sıra: sunucu, telefon, ses motoru; ve bitişler), `lib/phone-sound.ts` (gerçek parçalar, telefona uyan yazılar),
  `lib/livekit-engine.ts` `setDjMode({ phone: true })` (yalnız izin kalitesi), `components/room/phone-sound.tsx` (satır, sayfa, şerit).
- Sunucu: `server/api/dj-live.mjs` `source: 'phone'`; LiveKit özniteliği `dj: "phone"` (eski uygulamalar yalnız `"1"` okur).
  `music.mjs` parça başlatmadan, `room-video.mjs` YouTube ekranını açmadan önce sorar (`phoneSoundOf`, `phoneMakesWay`).

## Sanal telefonda denendi (26 Aralık 2026, Android 16)

Odadaki ikinci kişinin duyduğu ses saniye saniye ölçüldü. Geçenler:

- Deneme müziği ve YouTube uygulaması odaya kesintisiz gitti; üstüne konuşunca ikisi de duyuldu (48 kHz).
- YouTube öndeyken 10 dakika sürdü, 26 konuşmanın hepsi ulaştı. 12 kez aç-kapa yapıldı, mikrofon her seferinde eskisi gibi kaldı.
- Ses çubuğu, "Sesim de gitsin", mikrofonu kapatıp açma, bildirimden durdurma, izinde vazgeçme, PIN'li kilit, odadan çıkma.
- Sesini vermeyen uygulamada uyarı yazısı; mikrofonda değilken ve oda müziği çalarken uyarı.
- Yetki: yönetici şarkı başlatınca DJ'nin telefon sesi durdu; sahibin telefonu çalarken DJ başlatamadı.

Sanal telefonun kendi mikrofonu, bilgisayar yüklenince okuma hatası verip susar (`pcm_readi failed`, telefon sesi kapalıyken de).
Bu bizim hatamız değildir; denerken önce buna bakılır.

## Gerçek iPhone'da denenecekler (iOS 27.2 ya da üstü)

1. **Yankı (önce bu):** ikinci bir kişi odada konuşsun; telefon sesi açıkken kendi sesini geri duyuyor mu? Duyuyorsa özellik iPhone'da açılmaz.
2. Başlat'a basınca iPhone'un penceresi açılıyor mu; vazgeçince “Başlat” geri geliyor mu, mikrofon etkilenmiyor mu?
3. YouTube, Spotify, Apple Music, TikTok: çalan ses durmadan odaya gidiyor mu, yeterince yüksek mi?
4. Başka uygulama öndeyken 10 dakika kesintisiz sürüyor mu? Ekran kilitlenince ne oluyor?
5. “Sesim de gitsin” kapalıyken yalnız müzik mi gidiyor; ses çubuğu işliyor mu?
6. Uygulamadan ve iPhone'un kendi işaretinden durdurunca şerit ve satır kalkıyor mu; mikrofon eskisi gibi mi?
7. Açıkken hediye ya da oyun sesi odaya karışıyor mu? (karışmamalı)
8. Duraklatıp 10 dakika bekledikten sonra Devam et: iPhone yeniden sormadan ses geliyor mu?
9. iOS 27.2'den eski bir iPhone'da uygulama açılıyor mu, simge gizli mi?

## Gerçek Android telefonda denenecekler

1. YouTube Music, Spotify, TikTok: hangisinin sesi gidiyor?
2. Hoparlörden çalarken karşı tarafta yankı ya da çift ses var mı? Kulaklıkla nasıl?
3. Samsung ve Xiaomi'de uygulama arkadayken 10 dakika kesintisiz sürüyor mu?
4. Duraklatıp 10 dakika bekledikten sonra Devam et: izin sorulmadan ses geliyor mu, bildirim yazısı değişiyor mu?
5. Kapattıktan sonra mikrofon eskisi gibi mi (gürültü engelleme, yankı)?
