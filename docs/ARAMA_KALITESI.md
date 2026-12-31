# Görüntülü arama kalitesi

Sahiplerin kararı (1 Ocak 2027): **720p standart olsun, isteyen kişi 1080p'yi kendisi seçsin.** Birebir görüntülü arama, Eşleşme ve Hemen Tanış için geçerlidir. Yalnız uygulama değişti: yeni AAB + IPA gerekir, sunucuda ve panelde iş yok. **Telefonda henüz denenmedi.**

## Ne değişti

| | Önce | 720p · Standart (herkes) | 1080p · Yüksek (seçen) |
|---|---|---|---|
| Kamera | 1280×720, 30 kare | aynı | 1920×1080, 30 kare |
| En çok hız | 1,7 Mbps | **2,5 Mbps** | **4 Mbps** |
| Zayıf internette indiği boylar | 360p, 180p | aynı | 540p, 180p |

- **Seçim yerleri:** aramada üst çubukta kalkanın solundaki **720p / 1080p** düğmesi; Ayarlar › Görünüm ve erişilebilirlik › **Görüntülü aramada kameran**. Seçim telefonda kalır, sonraki aramalarda da geçerlidir.
- Seçim kişinin **kendi kamerası** içindir; gelen görüntüyü karşı taraf seçer.
- Arama sürerken seçilince kamera yerinde yeni boyla başlar (ön/arka çevirme gibi). Kapalı kamera seçimle **açılmaz**.
- Düşük veri modu açıkken 1080p seçili olsa da 720p gider. Kamerası 1080p vermeyen telefonda da 720p gider. İkisi de pencerede yazar.
- Ses ayarları, oda kamerası (360p) ve görüntü biçimi (VP8) değişmedi. Eski sürümle arama aynı biçimde sürer.

## Ölçüm penceresi

Aramadaki kalite düğmesi, pencere açıkken iki saniyede bir WebRTC'nin kendi sayılarını okur: giden ve gelen boy, kare, hız, görüntüyü küçülten sebep (internet ya da telefon) ve kodlayıcının adı. **Hiçbir yere kaydedilmez, gönderilmez.**

## Bilgisayardaki ölçüm (1 Ocak 2027)

Gerçek LiveKit sunucusu (yerel, 1.9.1) ve Chrome ile, yapay yüz videosuyla ölçüldü. Telefon ölçümü değildir. Puan VMAF'tır: 100 kusursuz; temiz / kumlu görüntü.

| Gönderilen | Puan |
|---|---|
| 360p, 450 kbps | 34 / 34 |
| 720p, 1,7 Mbps (eski) | 70,0 / 69,4 |
| **720p, 2,5 Mbps (yeni standart)** | **73,1 / 72,3** (en kötü kare 54 → 61) |
| 720p, 3 Mbps | 74,3 / 73,5 |
| 1080p, 2,5 Mbps | 83,3 / 81,8 |
| **1080p, 4 Mbps (seçenek)** | **88,3 / 86,3** |

1,7 → 2,5 Mbps **küçük** bir kazançtır; asıl fark hareketli karelerdedir. Büyük fark 1080p'de ve görüntünün 360p'ye düşmemesindedir.

| Serbest internette | Önce | 720p | 1080p |
|---|---|---|---|
| Giden (katmanların toplamı) | 2,3 Mbps | 3,0 Mbps, ~23 MB/dk | 5,0 Mbps, ~37 MB/dk |
| Gelen | 1,7 Mbps | 2,5 Mbps, ~18 MB/dk | 3,9 Mbps, ~29 MB/dk |
| Bir aramanın sunucu trafiği (giriş + çıkış, iki kişi) | 7,9 Mbps | 11,0 Mbps (+%40) | 17,7 Mbps (+%125) |
| Kodlanan nokta (ısı, pil) | 1 kat | 1 kat | ~2,3 kat |

- **Zayıf internet:** 0,7–2,7 Mbps gönderme ve 0,4–2,2 Mbps alma sınırlarında yeni standart eskisiyle aynı boylara iniyor: ~2 Mbps altında 360p, üstünde 720p. Ses kaybı en çok %1.
- **1080p'nin zayıf yanı:** gönderme hızı ~3,5 Mbps altındaysa 540p, ~0,7 Mbps'de 180p gidiyor (standart orada 360p verir). Bu yüzden standart değil, seçenek.
- **Seçim anı:** uygulamanın kendi koduyla iki tarayıcı arasında: karşı taraf yeni boyu 0,1–0,2 saniyede gördü, en uzun kare boşluğu 70 ms. Telefonda kamera daha geç açılabilir.
- İlk yazılışta görüntü odadan çıkarılıp yeniden konuyordu ve karşı taraf siyah kalıyordu. Bu yüzden kalite **her zaman yerinde** değişir (`turn`, `app/src/lib/call-media.ts`).

## H.264 donanım kodlaması: değerlendirildi, değiştirilmedi

- **Android:** VP8 zaten telefonun donanımıyla kodlanır, çipte yoksa yazılıma düşer. H.264'e geçmek çoğu telefonda ek kazanç vermez; üç boyu birden kodlamak çipten çipe değişir, küçük 180p katmanı bazı çiplerde sorunludur. H.264'te kare hızı katmanı da yoktur: sunucu zayıf alıcıya kareyi yarıya indiremez. **Önerilmez.**
- **iPhone:** VP8 hep yazılımla, H.264 donanımla kodlanır. Isı ve pil kazancı burada olabilir. **Aday yalnız iPhone'dur**, o da pencerede "Görüntünü şu an telefonun küçültüyor" yazısı iPhone'da sık görünürse, ayrı bir iş olarak.

## İki telefonla denenecekler

Android ↔ iPhone ve Android ↔ Android. Her adımda karşı taraf görüntünün siyah kalmadığını ve sesin kesilmediğini söylesin.

1. Standart arama: iyi Wi-Fi'da pencere **Giden 720p**, ~30 kare yazıyor mu? Kodlayıcı satırının ekran görüntüsü alınsın (iki telefonda ayrı).
2. Ayarlar'dan 1080p seçip ara: Giden 1080p mi, gözle fark var mı?
3. Arama sürerken 720p → 1080p → 720p.
4. 1080p'deyken ön/arka kamera çevir: 1080p kalıyor mu?
5. Kamera kapalıyken kaliteyi seç: kapalı kalmalı. Açınca yeni kaliteyle gelmeli.
6. Kaliteyi seçer seçmez kamerayı kapat: kapalı kalmalı, kamera ışığı sönmeli.
7. Mobil veride ve zayıf çeken yerde: görüntü küçülüp geri büyüyor mu, ses akıyor mu?
8. Düşük veri modu açıkken 1080p: 720p gitmeli ve pencere bunu söylemeli.
9. Güzellik ve maske açıkken kaliteyi değiştir: ikisi de görüntüde kalmalı.
10. Güzellik açık, 1080p, 10 dakika arama: telefon ısınıyor mu, "telefonun küçültüyor" yazısı çıkıyor mu, pil yüzde kaç düştü?
11. Yeni sürüm ↔ 1.2.12: iki yönde ara, arama sürerken kaliteyi değiştir.
12. Eski, zayıf bir Android'de standart arama: eskisine göre takılma var mı?
13. Eşleşme'de aynı düğme.
