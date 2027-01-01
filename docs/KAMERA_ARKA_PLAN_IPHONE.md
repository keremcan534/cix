# Oda kamerası arka planda: iPhone

Odada kamera açıkken uygulamadan çıkınca kamera kapanmaz; iPhone'un şart koştuğu küçük yüzen pencere açılır ve kendi
görüntünü gösterir. Ortak kural `app/src/lib/cam-away.ts` (Android ile aynı). **Telefonda denenmedi.**

## Apple'ın şartları (kendi belgelerinden)

| Şart | Bizde |
| --- | --- |
| Uygulama iOS 18 SDK'sı ya da yenisiyle derlenecek ve `UIBackgroundModes` içinde `voip` olacak ([kaynak](https://developer.apple.com/documentation/avfoundation/avcapturesession/ismultitaskingcameraaccesssupported)) | iOS 27 SDK'sı; `voip` `app.json`'da |
| Kamera başlamadan `isMultitaskingCameraAccessEnabled` açılacak ([kaynak](https://developer.apple.com/documentation/avfoundation/avcapturesession/ismultitaskingcameraaccessenabled)) | WebRTC kitaplığının hazır ayarı; yalnız oda kamerası için açılır (`allowCameraAway`), aramanın ve güzellik stüdyosunun kamerası eskisi gibi |
| Görüntülü arama türü yüzen pencere (Picture in Picture) ([kaynak](https://developer.apple.com/documentation/avkit/adopting-picture-in-picture-for-video-calls)) | `app/modules/similar-beauty/ios/CameraAway.swift` |

Biz iOS 18 altında hiç denemeyiz; iOS 18 ve üstünde telefona sorarız. "Hayır" derse her şey eskisi gibi: arka planda kapanır,
dönüşte açılır. Hepsini kapatmak için `IOS_CAM_AWAY = false`.

## Ne zaman ne olur

| Durum | Kamera |
| --- | --- |
| Uygulamadan çıkış | Açık; pencere kendiliğinden açılır |
| Kamera kapalı | Hiç açılmaz, pencere de çıkmaz |
| WhatsApp sesli araması, normal arama | Kodumuz kapatmaz. Mikrofon ve oda sesi bugünkü gibi |
| Pencere ✕ ile kapatıldı ya da iOS 2 saniyede açmadı | Kapanır; odaya dönünce kişinin seçimi geri gelir |
| Arama yokken kilit | Kapanır; kilit açılınca ya da odaya dönünce açılır |
| Kamerayı başka uygulama aldı (WhatsApp görüntülü, FaceTime, Kamera), pencere kenara itildi, telefon çok ısındı | Görüntü durur, izleyen donmuş yüz değil kişinin fotoğrafını görür; iOS geri verince kendiliğinden sürer (`lib/camera-hold`) |

## iOS'un izin vermediği ya da belgede yazmayan

- Pencere zorunlu; düğme eklenemez, saklanamaz. Kenara itilirse iOS kamerayı durdurur.
- Kamerayı aynı anda yalnız bir uygulama kullanır: WhatsApp **görüntülü** aramasında oda görüntüsü durur.
- iOS pencereyi kimin kapattığını (kişi mi, telefon mu) söylemez; ikisinde de dönünceye kadar kapalıdır.
- Telefonun kilitlendiği yalnız parola varsa ve birkaç saniye geç öğrenilir. iOS kilitte pencereyi kendisi kapatırsa kamera kilit
  açılınca değil, odaya dönünce gelir.
- Normal ya da WhatsApp aramasında, ekran kulakta kararınca iOS'un pencereyi ve kamerayı sürdürüp sürdürmediği Apple'ın belgesinde
  yazmıyor; yalnız telefonda anlaşılır. iOS durdurursa görüntü dönüşte gelir.

## Güzellik ve yakınlaştırma

- **Yakınlaştırma** arkada işlemciyle yapılır (Accelerate), ekran kartı gerekmez; seçilen yakınlık korunur.
- **Güzellik ve filtre** ekran kartı ister. Apple arkadaki uygulamaya bunu genelde yasaklar
  ([kaynak](https://developer.apple.com/documentation/metal/preparing-your-metal-app-to-run-in-the-background)), ama iOS 18'den
  beri bu pencerede MTKView'a izin verdiğini yazar. Pencere açıkken denenir. iOS reddederse izleyenler dönüşe kadar
  **güzelliksiz** görüntüyü görür; pencere de aynı görüntüyü gösterdiği için kişi bunu fark eder.
- Çıkış ile pencerenin açılması arasındaki anda son işlenmiş kare yollanır, çıplak yüz görünmez.

## `voip` eklemek neyi değiştirir

Uygulamada PushKit ve CallKit ile arama açma yok; `voip` tek başına bildirim, çalma ya da ses davranışı eklemez. Odanın sesi yine
`audio` ile sürer. Mağaza incelemesi `voip`'i sorabilir (Yönerge 2.5.4). Hazır not, gönderilmedi:

> Similar Club provides live voice and video rooms and one-to-one voice and video calls over the internet (VoIP, WebRTC). The
> `voip` background mode is used so that a user who has turned on their camera in a live video room can stay visible to the
> others while briefly using another app, through the system's Picture in Picture for video calls
> (AVPictureInPictureVideoCallViewController with isMultitaskingCameraAccessEnabled). The Picture in Picture window is always
> visible while the camera runs in the background and shows the user their own camera; closing it turns the camera off. The
> camera never starts in the background by itself unless the user had already turned it on. To test: join a room, take a
> camera seat, turn the camera on, then go to the Home Screen.

## Telefonda denenecekler (iOS 18+, yeni derleme)

1. Kamera açık, ana ekrana çık: pencere açılıyor mu, başka telefonda görüntü akıyor mu, yön ve ayna doğru mu? Kamera kapalıyken pencere çıkmamalı.
2. WhatsApp sesli ve normal arama: aç, kulağa götür, bitir, dön. Görüntü, ses ve mikrofon?
3. Pencereyi ✕ ile kapat; kenara it; geri çek; dön.
4. Kilitle ve aç: hem odadayken hem başka uygulamadayken.
5. WhatsApp görüntülü arama ve FaceTime: odada fotoğraf mı görünüyor, bitince görüntü kendiliğinden geliyor mu, odadan düşüyor mu?
6. Güzellik ve 2× yakınlaştırma açıkken çık: izleyen ne görüyor?
7. Birebir görüntülü arama ve güzellik stüdyosu arka planda eskisi gibi mi? 15 dakika sonra ısı ve pil?
