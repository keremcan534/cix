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

Eski sürümlerde ve telefon izin vermediğinde eskisi gibidir: arka planda kapanır, dönünce açılır. iPhone kendi işi bitene
kadar böyledir (`IOS_CAM_AWAY`).

## Google Play beyanı (bu sürüm yüklenirken bir kez)

Play Console › Uygulama içeriği › **Ön plan hizmeti izinleri** yeni bir tür ister: **Camera**. Doldurulmadan sürüm
gönderilemez.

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
  kullanılır: bizim olması gereken kamera boşsa görüntü kapatılır, 1,5 saniye boş kalınca yeniden açılır (`livekit-engine.ts`).
- Testler: `app/tests/cam-away.test.ts`, `cam-taken.test.ts`.
