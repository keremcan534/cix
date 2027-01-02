# Oda kamerası arka planda

1 Ocak 2027, sahiplerin isteği: odada kamerası açık olan uygulamadan çıkınca ya da telefonla konuşunca görüntüsü kapanmaz.

## Kural (Android ve iPhone aynı)

| Durum | Kamera |
|---|---|
| Kamera açık, uygulamadan çıktı | Açık kalır |
| Kamera kapalı | Hiçbir durumda kendiliğinden açılmaz |
| WhatsApp sesli araması ya da normal arama | Açık kalır. Mikrofon kapanır, oda sesi susar, ikisi de dönüşte gelir (önceki kural) |
| Aramada ekran kulakta karardı ya da kilitlendi | Açık kalır |
| Arama yokken ekran kilitlendi | Kapanır, kilit açılınca geri gelir |
| Kilitliyken kapanmışken kilit ekranından arama açıldı | Kapalı kalır, kilit açılınca gelir |
| Başka uygulama kamerayı aldı (WhatsApp görüntülü) | Görüntü kapanır, hata çıkmaz, kişi odadan düşmez; kamera boşalınca ya da uygulamaya dönünce yeniden açılır |
| Bildirimde "Kamerayı kapat" | Odada da kapanır |
| Oda küçültüldü, koltuktan inildi, düzen kamerasız oldu, uygulama içi arama başladı | Eskisi gibi kapanır |

Eski sürümlerde ve telefon izin vermediğinde eskisi gibidir: arka planda kapanır, dönünce açılır. iPhone'da küçük
yüzen pencere gerekir, iOS 18 ve üstü: [`KAMERA_ARKA_PLAN_IPHONE.md`](KAMERA_ARKA_PLAN_IPHONE.md).

## Google Play beyanı (bu sürüm yüklenirken bir kez)

Play Console › Uygulama içeriği › **Ön plan hizmeti izinleri** yeni bir tür ister: **Camera**. Doldurulmadan sürüm
gönderilemez.

2 Ocak 2027'de bakıldı: form yalnız yüklenmiş paketlerdeki izinleri gösterir, *Camera* bölümü bu AAB yüklenmeden çıkmaz,
önceden doldurulamaz. Öbür üç türde form yalnız bir kutu ve video bağlantısı istiyor; aynıysa kutu işaretlenir, bağlantı
yapıştırılır. Aşağıdaki yazılar form açıklama isterse diye hazır.

- **Kullanım alanı:** *Background Camera Streaming*
- **Özelliğin açıklaması:**

> Similar Club is a live voice and video room app. A user who sits on a camera seat can press "Kamerayı aç" (Turn camera on)
> to stream their camera live to the other people in the room. The camera service starts only after that press, while the app
> is on screen. If the user then switches to another app, for example to answer a call or a message, their video goes on so
> the room does not lose them. An ongoing notification says "Kameran açık, oda seni görüyor" (Your camera is on, the room can
> see you) and has a "Kamerayı kapat" (Turn camera off) button. The camera stops when the user turns it off, leaves the
> camera seat or the room, or locks the phone outside a call. The app does not record or store the video.

- **Görev ertelenirse (deferred):**

> The user has just pressed the button to go live on camera. If the start is delayed, the people in the room do not see them
> and the button looks broken.

- **Görev kesilirse (interrupted):**

> The live video stops for everyone in the room while the user is still taking part, and they have to come back to the app to
> continue.

- **Video bağlantısı:** 30–40 saniyelik ekran kaydı, liste dışı YouTube bağlantısı olabilir. Sırası: kameralı odaya gir ›
  kamera koltuğuna otur › **Kamerayı aç** › ana ekrana çık › bildirimi aşağı çek, yazı ve düğme görünsün › **Kamerayı kapat**
  › odaya dön, kameranın kapandığı görünsün. Kayıtta başka kişinin yüzü olmasın.

## Teknik

- Karar: `app/src/lib/cam-away.ts` (saf kural, sözleşme dosyanın başında). Telefonun söyledikleri: `lib/cam-away-phone.ts`.
  Odada tek yer: `live-room.tsx` `camLive`.
- Android (`app/modules/similar-room-service`): `RoomCamera` kilidi ve kameranın boşaldığını dinler. `RoomAudioService`
  kamera istenirken `camera` türünü de alır; yalnız uygulama ekrandayken alınabilir, arka planda bırakılabilir. Android 10 ve
  altında böyle bir tür yoktur. Bildirim kamera açıkken ayrı, sessiz ama katlanmayan bir kanaldan çıkar, düğme görünsün diye.
- Ses motoru kamerayı başka uygulamanın aldığını söylemez ve kendisi yeniden açmaz. Android'in "bu kamera artık boş" haberi
  kullanılır: bizim olması gereken kamera boşsa görüntü kapatılır; telefonun **hiçbir** kamerası 1,5 saniye
  kullanılmıyorsa yeniden açılır (`livekit-engine.ts`). Başka uygulama arka kamerayı açınca bizim ön kamera da düşer ve boş
  görünür ama açılmaz, o yüzden hepsine bakılır. Art arda en çok 4 kez denenir, sonra uygulamaya dönünce.
- Testler: `app/tests/cam-away.test.ts`, `cam-taken.test.ts`.

## Ne denendi

2 Ocak 2027, sanal Android telefon, kendi deneme sunucumuz; odadaki ikinci kişi her saniye gelen görüntüyü saydı:

- Uygulamadan çıkınca görüntü kesilmedi. Bildirimde yazı ve düğme görünüyor.
- Arama yokken kilitlenince kapandı, kilit açılınca (uygulama arkadayken de) geldi.
- Normal arama: kamera açık kaldı, ekran kapalıyken de; mikrofon kapandı, odaya dönünce geldi.
- Başka uygulama kamerayı alınca görüntü kapandı; bırakınca arka planda, bırakmadan odaya dönülünce de geri geldi.
- Bildirimdeki "Kamerayı kapat" odada da kapattı, dönünce kapalı kaldı.
- Hiçbirinde kişi odadan düşmedi.

**Gerçek telefonda denenmedi:** WhatsApp sesli ve görüntülü araması, ekranın kulakta kararması, şifreli kilit ekranı, Samsung ve
Xiaomi'nin pil ayarları, uzun süre arkada kalınca ısınma ve pil, güzellik/filtre açıkken arka plan.
