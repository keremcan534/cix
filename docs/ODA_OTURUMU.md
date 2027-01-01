# Küçültülebilir Canlı Oda ve Oda Oturumu

Bu belge "Küçültülebilir Canlı Oda, Arka Plan Sesli Oturum ve Uygulama İçi Gezinme" şartnamesinin uygulamasını ve teslim raporunu (şartname §12) içerir. **Önce şunu bilmek gerekir:** uygulamada gerçek bir ses altyapısı yoktur. Odadaki ses ve mikrofon baştan beri simülasyondur (konuşma halkaları, mikrofon düğmesi). Bu çalışmada oturum yönetimi, küçültme, gezinme ve tüm hata durumları gerçek olarak kuruldu; ses motoru ise değiştirilebilir bir arayüzün arkasında **simülasyon** olarak kaldı. Gerçek ses ve arka plan sesi, bir ses sağlayıcısı (LiveKit veya Agora) seçilip development build alındığında eklenecek; gerekli yapılandırma aşağıda hazır.

## 1. İncelenen mevcut mimari

- Expo SDK 58, expo-router (Stack), React Native 0.88. Ekranlar `app/src/app`, bileşenler `app/src/components`.
- Oda ekranı tek bir rota dosyasıydı (`app/src/app/oda/[id].tsx`, ~2000 satır). Oda üyeliği (`lib/room-presence`), PK (`lib/pk`), bire bir görüşme ve cihaz paylaşımı (`lib/media`) modül düzeyinde "sunucu" durumları olarak `useSyncExternalStore` ile okunuyor.
- Kök düzeyde, rota yığınının üstünde çalışan katmanlar zaten vardı (`MatchLayer`, `GamesBridge`). Oda oturumu da bu kalıba oturtuldu.
- Ses: yok. Mikrofon düğmesi yerel bir `useState` idi; ekran kapanınca oturum da kapanıyordu (`router.back()` = odadan çıkış).

## 2. Değiştirilen ve eklenen bileşenler

| Dosya | Görev |
|---|---|
| `app/src/lib/audio-engine.ts` (yeni) | Ses motoru arayüzü (`connect`, `reconnect`, `disconnect`, `setPublishing`, `setRoute`) ve simülasyon motoru. Kural: aynı anda en fazla bir oda bağlantısı; aynı odaya `connect` hiçbir şey yapmaz; mikrofon yalnızca `setPublishing(true)` iken yayınlanır. Bağlantı/yeniden bağlantı/eşzamanlılık sayaçları tutar. |
| `app/src/lib/room-session.ts` (yeni) | Ekrandan bağımsız oturum yöneticisi: aktif oda, durum (bağlanıyor / bağlı / yeniden bağlanıyor / kesildi / bitti), istenen mikrofon ile gerçekten giden ses, izin, kesinti (telefon, ses odağı), ses çıkışı, ön/arka plan, yeniden bağlanma (1-2-4-8-16 sn), çıkış penceresi, oda değiştirme onayı, bildirimler. |
| `app/src/lib/room-session-persist.ts` (yeni) | Aktif odayı cihazda saklar (yalnızca oda kimliği ve adı, 30 dk geçerli). Yeniden açılışta güvenli geri dönüş için. |
| `app/src/components/room/room-host.tsx` (yeni) | Rota yığınının üstünde tek oda örneği. Oda tam ekranda değilken aynı örnek gizli kalır ve mini kart gösterilir. Uygulama ön/arka plan olaylarını ve ağ durumunu oturuma iletir. |
| `app/src/components/room/session-ui.tsx` (yeni) | Çıkış penceresi, mini oda kartı, kenar sekmesi, oda değiştirme onayı, "odadan çıkarıldın / oda sona erdi" penceresi, kısa bildirimler, yeniden açılış kartı, oda içi bağlantı bandı, "Ses ve bağlantı testi" paneli. |
| `app/src/components/room/live-room.tsx` (taşındı) | Eski oda rotası; artık `LiveRoom({ id, via, full })`. Mikrofon oturumdan okunur, mikrofonda olma / yönetim susturması / bire bir görüşme durumu oturuma bildirilir, oda tarafından çıkarılma algılanır. Küçültülünce açık paneller kapanır, yalnızca görsel döngüler (konuşma halkaları, koltuk tepkileri, efektler) durur. |
| `app/src/app/oda/[id].tsx` (yeni içerik) | Hafif rota: odayı açar (açıksa aynı oturumu geri getirir), sistemin geri hareketi ve tüm rota kaldırma işlemlerini `usePreventRemove` ile yakalayıp çıkış penceresini açar. |
| `app/src/app/_layout.tsx` | `RoomHost` kök katmana eklendi. |
| `app/src/components/room/parts.tsx` | Mikrofon düğmesine "açık ama ses gitmiyor" durumu eklendi (nedeni kısa yazıyla ve ekran okuyucu etiketiyle). |
| `app/src/lib/room-presence.ts` | `useOnline()` kancası. |
| `app/tests/room-session.test.ts` (yeni) | 21 test (aşağıda). |

## 3. Mini oda ve navigasyon mimarisi

- **Tek örnek:** Oda arayüzü `RoomHost` içinde bir kez çizilir. `/oda/<id>` rotası yalnızca "oda tam ekranda" anlamına gelir: yol `/oda/<aktif oda>` ise oda tam ekran, değilse aynı örnek gizli (`display: none`) kalır ve mini kart görünür. Ekranlar kendi mini oda örneğini oluşturmaz.
- **Çıkış penceresi:** Sistem geri tuşu, odadaki kapatma (X) düğmesi, tarayıcının geri düğmesi ve rotayı kaldıran her gezinme aynı yoldan geçer: `usePreventRemove` gezinmeyi durdurur ve çıkış penceresini açar (`components/room/leave-sheet.tsx`): iki büyük yuvarlak seçenek, "Küçült" ve "Çıkış", altında "Şu an popüler" başlığıyla o an en kalabalık dört açık oda (bulunulan oda, kendi odan, şifresini bilmediğin oda ve engellediğin kişinin odası hariç; `lib/room-picks.ts`). "Küçült" durdurulan gezinmeyi bir kez sürdürür; "Çıkış" önce oturumu kapatır, sonra gezinir; bir popüler oda bu odayı oda geçişi gibi kapatır (mikrofon, ses bağlantısı, üyelik; `leaveForRoom`) ve o odayı yeniden sormadan açar. Pencere kapatılırsa (arka plana dokunma, geri tuşu, Esc) hiçbir şey değişmez. Art arda basılan geri tuşları yalnızca aynı pencereyi açar; çıkış yalnızca "Çıkış" veya bir popüler oda ile olur. "Animasyonları azalt" açıkken pencere kaymadan belirir ve düğmeler yaylanmaz.
- **Odalar arası kaydırma (21 Kasım):** Odanın sahnesinde (koltukların olduğu üst kısım) parmağı yukarı kaydırmak sıradaki açık odaya, aşağı kaydırmak bir öncekine geçirir. Sıra "Şu an popüler" ile aynıdır (en kalabalık önce); kendi odan, şifresini bilmediğin oda ve engellediğin kişinin odası atlanır (`lib/room-picks.ts` `swipeRoom`). Geçiş, popüler odaya geçiş gibi bu odayı kapatır ve yenisini açar. Mikrofondaysan ya da odayı yönetiyorsan önce sorulur. Sohbet alanı kendi kaydırmasını korur; yazarken, emoji paneli açıkken ve sahne kendisi kaydırılırken (çok kalabalık düzen, küçük telefon) bu hareket çalışmaz. Listenin ucunda sohbete "Sırada başka açık oda yok." yazılır. İsteyen bunu üç nokta › **Efektler ve ses** › Oda › "Kaydırarak oda değiştirme" ile kapatır (28 Aralık 2026): yalnız o kişiyi etkiler, telefonda saklanır (`settings.roomSwipe`), ilk değeri açıktır; "Tüm efektleri kapat" buna dokunmaz. Kapalıyken sahne kaydırmayı hiç almaz, uç yazıları da çıkmaz (`stageSwipes`).
- **Hediye panelinde kaydırma (21 Kasım):** Hediyelerin üstünde sola kaydırmak sonraki rafa (Popüler → Çift → …), sağa kaydırmak öncekine geçer; seçilen rafın sekmesi görünür yere kayar.
- **Odadan başka ekrana geçiş:** Odadan bir profil, mesaj veya cüzdan açılırsa oda otomatik küçülür (odadan çıkılmaz); o ekrandan geri dönülünce oda tam ekran olur.
- **Büyütme:** Mini karta dokununca, odanın rotası yığında duruyorsa ona dönülür (`router.dismissTo`), yoksa yeni rota açılır. Her iki durumda `openRoom` aynı odayı "aynı oturum" olarak döndürür: yeniden bağlanma, yeniden katılım, ikinci ses oturumu yoktur (test: bağlantı sayacı 1, yeniden bağlanma 0).
- **Mini kartı kapatma:** X düğmesi doğrudan çıkış yapmaz; "Odayı küçültülmüş görünümden kaldır" ile "Odadan çık" seçenekleri sunulur. Gizlenen kart, sağ kenarda küçük bir sekmeye dönüşür; sekmeye dokununca kart geri gelir. Kartı sağa kaydırmak da gizler, yukarı/aşağı kaydırmak üst/alt konuma taşır.
- **Konum:** Sağ alt. Sekmeli ekranlarda alt menünün üstünde, sağ altta yüzen düğmesi olan sekmelerde (Odalar, Anlar) düğmenin üstünde; diğer ekranlarda alttaki çubukların üstünde. Sohbet ekranlarında (bire bir, aile, ajans sohbeti) en yeni mesajları ve yazma alanını örtmemek için üstte. Klavye açıkken ve görüşme/eşleşme ekranlarında yalnızca kenar sekmesi görünür.
- **Başka oda:** Bir odadayken başka bir oda açılırsa önce sorulur ("Başka bir odaya geçilsin mi?"). Onaylanırsa eski oda düzgün kapatılır, sonra yenisi açılır; aynı anda iki bağlantı olmaz. Vazgeçilirse önceki ekrana dönülür, eski oda sürer.

### Mini oda durumları (gerçek oturum durumundan)

| Durum | Kartta |
|---|---|
| Bağlı, dinliyor | "Dinliyorsun", kapakta ses rozeti |
| Mikrofon açık ve ses gidiyor | "Mikrofonun açık", turkuaz mikrofon düğmesi |
| Mikrofon açık ama ses gitmiyor | Neden: "Mikrofon izni yok", "Telefon görüşmesi sürüyor", "Oda yönetimi mikrofonunu kapattı"… (sarı) |
| Mikrofon kapalı | "Mikrofonun kapalı" |
| Bağlanıyor / yeniden bağlanıyor | "Bağlanıyor…" / "Yeniden bağlanıyor…" (sarı), ses rozeti yok |
| Bağlantı kesildi | "Bağlantı kesildi" (kırmızı) ve yeniden dene düğmesi |
| Odadan çıkarıldı / oda sona erdi | Kırmızı neden; X veya karta dokunma kartı kaldırır |
| Mikrofon daveti bekliyor | "Mikrofon daveti · aç" |

Kartta oda kapağı (yuvarlatılmış kare, durum renginde kenar) kullanılır; kişi avatarıyla karışmaz. Başlığın yanında mikrofondaki kişi sayısı gösterilir.

## 4. Oturumun ekran yaşam döngüsünden ayrılması

- Oturum (`lib/room-session`) hiçbir ekrana bağlı değildir; ekranlar yalnızca okur. Oda ekranı küçülse, gizlense veya başka ekrana geçilse oturum sürer.
- **Çıkış sırası** (`endRoom`): mikrofon isteği kapatılır → mikrofon yayını durdurulur → ses bağlantısı kapatılır → kayıt silinir → oturum kalkar → oda bileşeni kaldırılır ve oda üyeliğinden çıkılır (`exitRoom`, sunucu sayaçları ve Balkon anında güncellenir).
- **Oda tarafından bitirme:** Odadan çıkarılma (sunucu listeden düşürür) veya odanın kapanması oturumu "bitti" durumuna alır; neden kullanıcıya gösterilir, kapatılınca temizlenir. Giriş reddi (ör. çıkarılma sonrası 10 dk yasak) oturumu iz bırakmadan kapatır.
- **Mikrofon:** "İstenen" (`micWant`, kullanıcının düğmesi) ile "gerçekten giden" (`micSending`) ayrıdır. Ses yalnızca: mikrofonda oturuyorsa, yönetim susturmamışsa, bire bir görüşme yoksa, izin varsa, telefon görüşmesi/ses odağı kaybı yoksa, bağlantı varsa ve (arka plan sesini desteklemeyen motorda) uygulama ön plandaysa gider. Motor her durum değişiminde bu tek kurala göre yayını açar/kapatır. Yaşam döngüsü olayları kullanıcının ayarını değiştirmez; uygulama içi bire bir görüşme (`holdForCall`) bunun tek istisnasıdır.
- **Dış arama (sahip, 27 Aralık 2026):** telefon ya da başka uygulamanın araması (WhatsApp, Telegram…) **yanıtlanınca** odadaki mikrofon kendiliğinden kapanır; arama bitip kişi odaya dönünce kendiliğinden açılır. Aramadan önce kapattığı mikrofon kapalı kalır; aramadayken yetkili indirdiyse ya da susturduysa açılmaz. Çalan, reddedilen, cevapsız arama hiçbir şeyi değiştirmez. Arama sürerken odanın sesi de o telefonda susar (sahip: "evet, kısılsın"): konuşmalar, müzik, efektler, masa ve ekran videosu; mikrofonda olmayanlarda da. Arama bitince, kişi daha odaya dönmemiş olsa da, aramadan önceki düzeyiyle sürer; "Oda sesi" ayarı değişmez. Kimse odadan ya da mikrofondan düşürülmez: bağlantı koparsa arama boyunca yeniden denenir (5 denemeden sonra da) (`server/api/call-hold.mjs`, SUNUCU.md).
  - **Boş görünen mikrofona herkes oturur (sahip, 31 Aralık 2026: "neden böyle bir şey gösteriyoruz"):** aramada bağlantısı kopanın mikrofonu başkasına kapatılmaz. 27 Aralık'tan beri sunucu o koltuğu en çok 60 dakika ayırıyordu; ekranda boş göründüğü için oturmak isteyen "Bu mikrofondaki kişi telefon görüşmesinde" uyarısını görüyordu. Kopan dönünce koltuğu boşsa eski yerine oturur. Doluysa oturan kalır, dönen boş bir mikrofona, o da yoksa Balkon'a geçer ve odada kalır (`seat-settle.mjs`, `freeMic`; en çok 3 saniye içinde). Kilitli mikrofon, sahibine ayrılmış 1. koltuk ve yalnız üyelere açık mikrofon kuralı dönene de uygulanır; herkese açık 1. koltuk en son verilir. Oda sahibi 1. koltuğuna dönerse eskisi gibi öncelik onundur. İş yalnız sunucudadır, her uygulama sürümünde geçerlidir.
  - Aramayı `lib/outside-call` söyler; hiçbir telefon izni istenmez. Android (`modules/similar-room-service` `OutsideCalls`): telefonun kendi araması ses kipinden (`MODE_IN_CALL`), uygulama aramaları mikrofonu kullanan başka uygulamanın arama kalitesindeki kaydından ya da kaydın yanında çalan arama sesinden. iPhone (`modules/similar-outside-call`): CallKit'in arama listesi; WhatsApp, Telegram, FaceTime de oradadır.
  - **Oyun arama değildir (28 Aralık 2026):** sesli sohbeti olan bir oyun da mikrofonu arama kalitesinde açar. 1.2.11 bunu arama sanıyordu: oyundayken oda susuyor, mikrofon da odaya dönene kadar kapalı kalıyordu. Arama, müziği ve oyunu susturur; oyun kendi sesini çalmaya devam eder. Bu yüzden uygulama arka plandayken, yanında oyun, müzik ya da video sesi çalan kayıt arama sayılmaz; oyun sonradan sussa da sayılmaz (en az 3 saniye birlikte sürdüyse). Odanın kendi müziği sayıma girmez (`ownMusic`), yani müzik dinlerken gelen arama yine aramadır. Oyun mikrofonu kullandığı sürece odadaki mikrofon eskisi gibi ona bırakılır (`lib/mic-yield`), oyun bırakınca bir saniye sonra geri gelir.
  - **Ekrandaki uygulama mikrofonu alır (sahip, 30 Aralık 2026: "aktif pencere kontrolü alır"):** Android'de başka bir uygulamanın araması yalnız Similar Club arka plandayken aramadır. Kişi uygulamaya dönünce oda beklemeden çalar, mikrofonu açılır; Android mikrofonu ekrandaki uygulamaya verir, WhatsApp'ta konuştuğu kişi onu o sırada duymaz. Oda mikrofonunu kapatırsa mikrofon WhatsApp'a geçer, karşısındaki onu duyar; yeniden açınca oda geri alır. Uygulamadan çıkınca arama sürüyorsa oda yeniden susar. Neden: mikrofonu arama kalitesinde açık tutan her uygulama arama gibi görünür, Android hangisi olduğunu söylemez; aramada olmayan bir kişi odadayken duyamıyor, konuşamıyordu. Telefonun kendi araması (`MODE_IN_CALL`) ve iPhone'daki aramalar ekrandayken de sürer, mikrofon onlarındır.
  - **"Aramada değilim" (30 Aralık 2026):** telefon arama kipinde takılı kalırsa ya da iPhone'da liste yanılırsa sarı uyarıdaki düğme odayı hemen açar (`OutsideCalls.notCall`; o kip değişene, iPhone'da o arama bitene kadar sayılmaz). Basılınca neyin arama sanıldığı sunucu günlüğüne yazılır (`not on a call:`).
  - **Açılamayan mikrofon (30 Aralık 2026):** iki uygulama mikrofonu aynı anda açınca Android birini açamayabiliyor; oda mikrofonu açık gösterirken ses gitmiyordu. Telefon bunu söyleyince (`MicStartGuard` → `onMicFailed`) mikrofon 1, 2, 4, sonra 8 saniyede bir kendiliğinden yeniden açılır. Yalnız kişi uygulamadayken ve mikrofonu açık bıraktıysa; arka planda asla denenmez, dönünce açılır (sahip, 30 Aralık 2026).
  - **Oda, aramadan önceki sesiyle döner (sahip, 27 Aralık 2026):** Android'de oda da arama gibi çalar ve telefonun arama ses düzeyini paylaşır; aramada kısılan ses odada da kısık kalırdı. `RoomSound` aramadan önceki düzeyi ve hoparlörü tutar, arama bitince bir kez geri verir. Arada kulaklık takıldıysa ya da çıkarıldıysa dokunmaz: her çıkışın kendi düzeyi vardır. Uygulamanın "Konuşma sesi" ayarı da yeniden verilir; "Oda sesi" kapalıysa kapalı kalır. Sıra değişmez: arama biter → telefonun oda ses kipi döner (`checkCallMode`) → mikrofon sıfırdan açılır, ses düzeyi verilir. Kipi 2 saniyelik bekçiye bırakmak yetmez: mikrofon ondan önce, normal kipte açılabiliyordu.
  - Sınırlar: Android 9 ve öncesinde yalnız telefonun kendi araması görülür. iPhone çalma sesinde de uygulamaların sesini kendisi keser.
- **Sesli mesaj kaydı (sahip, 1 Ocak 2027):** odadayken sesli mesaj (özel sohbet, aile sohbeti) ve ses tanıtımı kaydedilir. `lib/room-take` kaydı başlatmadan `voiceTake(true)` ile oda mikrofonunu gerçekten bırakır (`mic-yield` `recording`), oda sesi `focus_loss` ile susar, koltuk kalır. Kayıt bitince (gönderildi, iptal, süre doldu, hata, izin yok, sohbet kapandı, uygulamadan çıkıldı) yükleme beklenmeden `voiceTake(false)` çağrılır. `micWant` değişmediği için kapalı mikrofon kapalı kalır; kayıt sırasında indirilen kişide kapatılır. Oda müziği yalnız kaydeden telefonda susar, odanın saatinden sürer; telefon sesini odaya verme mikrofonla gittiği için kayıt boyunca odada susar. iPhone'da kayıttan sonra ses ayarı odanınkine geri alınır (`roomAudioBack`); gerçek iPhone'da denenmedi.
- **Uygulama kapanırsa:** Oda kimliği oturum başında ve arka plana geçerken diske yazılır. Yeniden açılışta aynı oturumun sürdüğü varsayılmaz: ana sayfada "“…” odasındaydın" kartı çıkar; "Yeniden bağlan" ile yeni bir katılım yapılır ve mikrofon kapalı başlar. Aynı odanın bağlantısıyla doğrudan açılırsa (bildirim, web'de yenileme) oda açılır, yine mikrofon kapalı başlar ve kullanıcıya bildirilir.

### Şartname §9 durumları

| Durum | Davranış | Nerede doğrulandı |
|---|---|---|
| Geri tuşuna art arda basma | Yalnızca çıkış penceresi açılır | Tarayıcı testi (3 hızlı basış) |
| Pencereyi kapatma | Oturum değişmez | Birim + tarayıcı (Vazgeç, Esc, tarayıcı geri) |
| Mini odayı büyütme | Aynı oturum, bağlantı sayacı 1, sohbet korunur | Birim + tarayıcı |
| Mini görünümü kaldırma | Bağlantı ve mikrofon sürer, kenar sekmesi | Birim + tarayıcı |
| Açıkça çıkma | Mikrofon → bağlantı → üyelik sırası | Birim + tarayıcı |
| Arka plana alma / ön plana gelme | Üyelik ve mikrofon ayarı korunur; bu motor arka planda ses çalamadığı için ses "duraklatıldı" gösterilir, dönüşte bildirilir | Birim + tarayıcı (sayfa görünürlüğü) |
| Mikrofon izni kaldırma | Ses gitmez, ayar korunur, uyarı ve bant | Birim + tarayıcı (test paneli) |
| Ses odağı kaybı / geri gelme | Duraklar, geri gelince kaldığı gibi sürer | Birim + tarayıcı (test paneli) |
| Dış arama (telefon, WhatsApp…) | Yanıtlanınca mikrofon kapanır, bitip odaya dönünce kendiliğinden açılır; oda sesi arama boyunca susar, bitince döner; koltuk ve oturum sürer | Birim + sanal Android telefon; iPhone'da denenmedi |
| Bluetooth bağlanma/ayrılma | Ses çıkışı değişir, bildirilir | Birim + tarayıcı (test paneli) |
| Ağ kesilmesi | "Yeniden bağlanıyor (n. deneme)", 5 deneme sonra "Bağlantı kesildi" + yeniden dene; ağ dönünce aynı oturum (yeni katılım yok) | Birim + tarayıcı |
| Sunucunun odayı kapatması | "Oda sona erdi", kaynaklar serbest | Birim + tarayıcı (test paneli) |
| Odadan çıkarılma | "Odadan çıkarıldın", yasak süresince yeniden giriş reddedilir | Tarayıcı (test paneli) |
| Uygulamanın sonlandırılması ve yeniden açılış | Yeniden bağlan kartı / mikrofon kapalı geri dönüş | Tarayıcı (sayfa yenileme) |
| Mikrofonu açıkken arka plana geçme | Ayar korunur; bu motorda ses gitmez ve öyle gösterilir | Birim + tarayıcı |
| Odadayken sesli mesaj kaydı | Mikrofon ve oda sesi kayıt boyunca susar, bitince eski hâline döner; koltuk sürer | Birim + sanal Android telefon; iPhone'da denenmedi |
| Başka uygulamada sesli görüşme | Ses odağı kaybı olarak ele alınır | Birim |

Oda içindeki "Menü › Ses ve bağlantı testi" paneli bu olayları (arka plan, ağ, telefon, ses odağı, Bluetooth, izin, çıkarılma, oda kapanışı, web'de yeniden açılış) tetikler ve motorun durumunu (bağlantı sayısı, eşzamanlı bağlantı, yayın) gösterir. Gerçek motorda bu olaylar işletim sisteminden gelecek; panel yalnızca prototip içindir.

## 5. Android arka plan sesi — **uygulanmadı**, plan hazır

Gerçek ses motoru olmadan Android'de ön plan hizmeti (foreground service) çalıştırmak, sessiz bir bildirimle kullanıcıyı yanıltır ve Google Play'in ön plan hizmeti türü beyanında gerekçesiz kalır. Bu yüzden eklenmedi. Motor seçildiğinde:

- Odaya katılırken (uygulama ön plandayken; Android 14 bu türü yalnızca ön planda başlatmaya izin verir) `microphone|mediaPlayback` türünde ön plan hizmeti başlatılır; "Gece Sohbeti · canlı odadasın" bildirimi "Odaya dön" ve "Odadan çık" eylemleriyle gösterilir. `endRoom` hizmeti durdurur.
- Ses odağı: `AUDIOFOCUS_GAIN` (iletişim) istenir; `LOSS_TRANSIENT` → `audioFocus(true)`, geri gelince `audioFocus(false)`; dış arama → `phoneCall()` (yapıldı: `lib/outside-call`). Bluetooth/kablolu kulaklık değişimleri → `setRoute()`.
- İzin kaldırılırsa (`RECORD_AUDIO`) → `setPermission(false)`.

## 6. iOS arka plan sesi — **uygulanmadı**, plan hazır

`UIBackgroundModes: audio` gerçek ses çalmayan bir uygulamada App Store incelemesinde reddedilme nedenidir (Yönerge 2.5.4); bu yüzden eklenmedi. Motor seçildiğinde:

- `AVAudioSession` kategorisi `playAndRecord`, mod `voiceChat`, seçenekler `allowBluetooth`, `defaultToSpeaker`; odaya katılırken etkinleştirilir, `endRoom` ile kapatılır.
- Kesinti bildirimi (`began` → `audioFocus(true)`; `ended` + `shouldResume`; dış arama ayrı: `lib/outside-call`) ve rota değişimi bildirimi (`setRoute`) oturuma bağlanır.

## 7. Eklenen izinler ve platform yapılandırmaları

**Bu çalışmada hiçbir izin veya platform yapılandırması eklenmedi** (gerekçe yukarıda). Motor seçildiğinde `app.json`'a eklenecekler:

```jsonc
// iOS
"ios": { "infoPlist": {
  "NSMicrophoneUsageDescription": "Odada konuşabilmen için mikrofonuna erişmemiz gerekiyor.",
  "UIBackgroundModes": ["audio"]
} },
// Android
"android": { "permissions": [
  "RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS", "BLUETOOTH_CONNECT",
  "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MICROPHONE", "FOREGROUND_SERVICE_MEDIA_PLAYBACK",
  "POST_NOTIFICATIONS"
] }
```

Ayrıca sağlayıcının config plugin'i (LiveKit: `@livekit/react-native-expo-plugin` + `@config-plugins/react-native-webrtc`; Agora: `react-native-agora` ve plugin'i) ve bir development build (`eas build --profile development`) gerekir; Expo Go bu modülleri içermez. Motor `lib/audio-engine.ts` arayüzünü uygulayıp `setEngine()` ile takılır; oturum ve ekranlar değişmez.

## 8. Test edilen cihazlar ve işletim sistemi sürümleri

- **Gerçek cihaz: yok.** Android veya iOS cihazda test yapılmadı.
- Birim testleri: Node 22 yerleşik test koşucusu (`npm test`), 21 oda oturumu testi dahil 77 test, tümü geçiyor.
- Arayüz: web derlemesi (`expo export --platform web`), başsız Chromium (Playwright), 390×844 görünüm.

## 9. Gerçek cihaz test sonuçları

Yapılmadı. Şartname gerçek cihaz testini zorunlu tutuyor; bu madde açık. Özellikle Android geri tuşu, iOS kaydırarak geri hareketi, klavye olayları ve arka plan sesi yalnızca cihazda doğrulanabilir.

Web'de doğrulananlar: kapatma düğmesi ve tarayıcı geri düğmesi pencereyi açıyor (adres `/oda/r1`'de kalıyor), Vazgeç/Esc oturumu değiştirmiyor, 3 hızlı kapatma yalnızca pencereyi açıyor, küçültme sonrası ana sayfa / Mesajlar / bire bir sohbette mini kart görünüyor (sohbette yazma alanıyla çakışmıyor), büyütünce sohbet korunuyor ve bağlantı sayacı 1 / yeniden bağlanma 0, kartı gizleme → kenar sekmesi → geri getirme, karttan çıkış, çıkıştan sonra tarayıcı geri düğmesinin odayı geri getirmemesi, oda değiştirme onayı (vazgeç / geç; en fazla 1 eşzamanlı bağlantı), izin/telefon/ağ/arka plan olayları, sayfa yenilemede mikrofon kapalı geri dönüş, ana sayfada yeniden bağlan kartı, çıkarılma penceresi ve yasak süresince giriş reddi. Önceki oda ve PK tarayıcı testleri (sohbet okuma konumu, Balkon sayaçları, davet, PK akışları, odalar arası PK) yeni yapıda yeniden çalıştırıldı ve geçti.

## 10. Pil ve ağ tüketimi

Gerçek cihazda pil ölçümü yapılmadı. Web derlemesinde Chrome DevTools Protocol ile 30 sn'lik pencerelerde ana iş parçacığı süresi ölçüldü (yalnızca karşılaştırma için bir gösterge; pil ölçümü değildir):

| Durum | Betik süresi | Toplam görev süresi | Ağ isteği |
|---|---|---|---|
| Oda yok (ana sayfa) | 0,0 ms/sn | 2,1 ms/sn | 0 |
| Oda tam ekran | 80,8 ms/sn | 183,1 ms/sn | 1 (görsel) |
| Oda küçültülmüş (ana sayfa + mini kart) | 7,4 ms/sn | 8,7 ms/sn | 0 |
| Oda küçültülmüş, uygulama arka planda | 5,7 ms/sn | 7,8 ms/sn | 0 |

Küçültülünce iş yükü yaklaşık 10 kat düşüyor: konuşma halkası döngüsü, koltuk tepkileri, efektler ve animasyon katmanı yalnızca oda ekrandayken çalışıyor. Kalan yük prototipteki "sunucu" simülasyonudur (sohbet, katılım, PK olayları); gerçek üründe bunlar sunucudan gelir. Yeniden bağlanma artan bekleme ile 5 kez denenir, sonra durur ve kullanıcıya bırakılır (sürekli deneme yok).

## 11. Başarısız testler ve bilinen sınırlamalar

- Başarısız otomatik test yok.
- Gerçek ses, gerçek mikrofon, arka plan sesi, Android ön plan hizmeti, iOS ses oturumu yok (simülasyon motoru).
- Ses odağı, Bluetooth ve izin olayları işletim sisteminden değil test panelinden geliyor.
- Web'de yazılım klavyesi olayı olmadığı için "klavye açıkken kenar sekmesi" davranışı yalnızca kodda; cihazda doğrulanmadı.
- Mini kart sürüklenerek serbestçe konumlanmaz; yalnızca üst/alt konum ve sağa kaydırarak gizleme var.
- Oda küçükken gelen mikrofon daveti kartta görünür; davet penceresi oda açılınca çıkar (30 sn süre devam eder).
- Uygulama kapanınca kayıt 30 dk geçerli; daha eski kayıt için yeniden bağlanma önerilmez.

## 12. Tamamlanmamış özellikler

1. Gerçek ses motoru (LiveKit veya Agora) ve development build — sağlayıcı seçimi gerekiyor.
2. Android ön plan hizmeti, bildirim eylemleri ve ses odağı entegrasyonu.
3. iOS `AVAudioSession` yapılandırması, kesinti ve rota bildirimleri.
4. İzinlerin `app.json`'a eklenmesi (motorla birlikte).
5. Gerçek cihazlarda (en az bir Android 14+, bir iOS 17+) arka plan sesi, telefon görüşmesi, Bluetooth ve pil testleri.
