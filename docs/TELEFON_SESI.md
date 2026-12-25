# Telefon sesi (telefonda çalanı odaya vermek)

Sahiplerin isteği (26 Aralık 2026): "telefonda çalıyorsam odaya gitsin". Mikrofon müziği gürültü sanıp siler; bu yüzden
YouTube'dan çalan şarkı odaya gitmiyordu. Karar: Android'de telefonun kendi sesi alınır ve odaya verilir.

## Ne yapar

Odada **Menü › Müzik › Telefonunda çalanı odaya ver › Başlat**. Android ekran paylaşma izni sorar (her seferinde; bunu
uygulama kaldıramaz), onaylanınca YouTube, Spotify gibi bir uygulamada ne çalıyorsa odadakiler duyar. Ekran görüntüsü
alınmaz. Oda arkada açık kalır, telefonda "Telefonunun sesi odaya gidiyor" bildirimi durur ve **Durdur** düğmesi vardır.

- **Odaya giden ses:** çubukla ayarlanır.
- **Sesim de gitsin:** kapatılınca yalnız telefonda çalan gider. Bu kapalıyken yayın biterse mikrofon da kapatılır; kişi
  sesinin gitmediğini sanırken odaya duyulmaz.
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
- **Bazı uygulamalar sesini vermez** (korumalı yayınlar). Hangilerinin verdiği telefonda tek tek denenmeli.
- Telefonda çalan her video ve ses gider. Aramalar, zil ve bildirim sesleri ile uygulamamızın kendi sesleri gitmez.
- Yeni Android'lerde telefon kilitlenince Android bunu durdurur; uygulama söyler, yeniden açılır.
- YouTube Premium olmadan YouTube, ekranından çıkılınca susar; oda arkadayken YouTube ekranda kalmalıdır.
- **iPhone'da yok:** iPhone bir uygulamaya öbürünün sesini böyle vermez. iPhone'daki kişi duyar, veremez.
- **Eski uygulama:** duyar; yalnız şeridi ve düğmeyi görmez. Android 10'dan eski telefonda düğme çıkmaz.

## Google Play beyanı (bu sürüm yüklenirken bir kez)

Play Console › Uygulama içeriği › **Ön plan hizmeti izinleri** yeni bir tür ister: *Media projection*. Kısa bir video da
istenir (odada Müzik › Telefonunda çalanı odaya ver › Başlat › izin › YouTube'da müzik). Açıklama için hazır yazı:

> In a voice room, the host can choose to share the audio playing on their device (for example a music app) with the people
> in the room. The user starts it with a button, confirms Android's own capture dialog every time, sees an ongoing
> notification while it runs, and can stop it from the app or the notification. Only audio is captured; no screen image is
> recorded, stored or sent.

## Teknik

- Android: `app/modules/similar-phone-sound`. `SimilarPhoneSoundModule` izni sorar (`MediaProjectionManager`; Android 14 ve
  üstünde yalnız tüm telefon seçilebilir), `PhoneSoundService` (`mediaProjection` türünde ön plan servisi) kaydı başlatır,
  `PhoneCapture` sesi alır (`AudioPlaybackCaptureConfiguration`: medya, oyun; kendi uygulamamız hariç), `PhoneMix` mikrofon
  karesine ekler (60 ms geriden, en çok 250 ms).
- Karışma yeri: `modules/similar-denoise` `AiDenoise.setAfter`, bütün temizlemeden sonra.
- `similar-room-service` `OtherMics`: telefonun sesinin alınması başka uygulamanın mikrofonu sayılmaz; sayılsaydı arka planda
  mikrofonumuz bırakılırdı.
- Uygulama: `lib/live/phone-sound.ts` (sıra: sunucu, Android, ses motoru; ve bitişler), `lib/phone-sound.ts` (gerçek parçalar),
  `lib/livekit-engine.ts` `setDjMode({ phone: true })` (yalnız izin kalitesi), `components/room/phone-sound.tsx` (satır, sayfa, şerit).
- Sunucu: `server/api/dj-live.mjs` `source: 'phone'`; LiveKit özniteliği `dj: "phone"` (eski uygulamalar yalnız `"1"` okur).
  `music.mjs` parça başlatmadan, `room-video.mjs` YouTube ekranını açmadan önce sorar (`phoneSoundOf`, `phoneMakesWay`).

## Telefonda denenecekler

1. YouTube, YouTube Music, Spotify, TikTok, tarayıcı: hangisinin sesi gidiyor?
2. Karşı tarafta müzik temiz mi, üstüne konuşunca ikisi de duyuluyor mu? Hoparlörle ve kulaklıkla ayrı ayrı.
3. Uygulama arkadayken 10 dakika kesintisiz sürüyor mu?
4. Bildirimden durdurma, ekranı kilitleme, mikrofonu kapatıp açma, mikrofondan inme.
5. "Sesim de gitsin" kapalıyken konuşma gerçekten gitmiyor mu; yayın bitince mikrofon kapanıyor mu?
6. Kapattıktan sonra mikrofon eskisi gibi mi (gürültü engelleme, yankı)?
