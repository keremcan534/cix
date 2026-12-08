# Takvim ve Özel Günler

Burç sezonları ve özel günler (resmî tatiller, millî bayramlar, anma günleri, dinî günler, uluslararası günler, SimilarClub
etkinlikleri, kampanyalar) tek takvimde. Sahiplerin iki şartnamesi (Zodiac Season Engine, Special Days & Calendar Event
Engine) ve 6 Aralık 2026 kararları. Kod: `server/api/calendar.mjs`, kurallar `calendar-rules.mjs`, tablolar migration 233.

## Nasıl çalışır

- Bir etkinliğin **gerçek günü**, **etkinlik tarihleri**, **satış tarihleri** ve **duyuru başlangıcı** ayrıdır. Örnek:
  Sevgililer Günü 14 Şubat; etkinlik 7–16 Şubat (7 gün önce, 2 gün sonra). Etkinlik tarihlerini değiştirmek gerçek günü
  değiştirmez.
- Saat Türkiye saatidir. Gün 00.00'da başlar; son günün ertesi 00.00'da biter. Artık yıllar ve yıl geçişleri (Oğlak
  22 Aralık – 19 Ocak) kendiliğinden doğru hesaplanır.
- Tarih türleri: her yıl aynı gün (29 Ekim), ayın belirli haftası (Anneler Günü: Mayıs 2. pazar), her yıl aynı aralık
  (burçlar), her yıl değişen gün (bayramlar, kandiller: yalnız doğrulanmış yıllık kayıttan), tek seferlik.
- Yıllık kayıt, her türün o yılki gününü elle değiştirmek için de kullanılır (erteleme, istisna). Doğrulanmamış kayıt
  hiçbir şey yapmaz; doğrulanmış tarihi olmayan dinî gün yayına çıkmaz.
- Durumlar: **Taslak** (hazırlanıyor), **Hazır** (tarihinde kendiliğinden çalışır), **Duraklatıldı** (takvim açamaz),
  **Arşiv**. Hazır yapmak için içerik bağlanmış ve önümüzdeki tarihi belli olmalı.
- Burçlar: 12'si hazır gelir; tarihleri sabittir, yenisi eklenmez; aynı anda tek burç vardır.

## Ürünler ve satış

- Etkinliğe mevcut hediyeler ve mağaza ürünleri (çerçeve, giriş efekti, balon, ses halkası, emoji paketi) bağlanır.
  Fiyat, görsel ve süre ürünün kendisinde kalır, kopyalanmaz.
- Hazır, duraklatılmış ya da arşivlenmiş bir etkinliğe bağlı ürün **sezonluktur**: yalnız bağlı olduğu hazır etkinliklerden
  birinin satış tarihi açıkken satılır. Dışında raftan iner (eski uygulamalarda da), satın alma ve gönderme reddedilir
  ("… dönemi dışında"). Taslağa bağlamak henüz bir şey değiştirmez.
- Alınan ürünler, süreleri ve geçmiş sezon bitince de sahibinde kalır. Çantam'daki hediyeler her zaman gönderilir.
- Herkes her etkinliğin ürününü görür ve alır (burç sınırı yok). Hediye ekonomisi (jeton, elmas, ajans payı) değişmez.
- İçerik profilleri: Kutlama, Kampanya, Kültürel, Topluluk, Dinî, Anma. Anma günlerine hediye bağlanmaz (çerçeve ve bilgi
  bandı olur). "Başladı" ve "son gün" bildirimleri burç ve kutlamalarda açık, dinî ve anma günlerinde kapalı başlar.

## Hazır gelen taslaklar

12 burç; Yılbaşı, Sevgililer Günü, Kadınlar Günü, 18 Mart, 23 Nisan, 1 Mayıs, Anneler Günü, 19 Mayıs, Babalar Günü,
15 Temmuz, 30 Ağustos, 29 Ekim, 10 Kasım, Öğretmenler Günü; Ramazan ayı, Ramazan ve Kurban bayramları, beş kandil
(tarihleri Diyanet'in yıllık tablosundan girilir). Hepsi taslak: içerik bağlanıp hazır yapılmadan hiçbir şey görünmez.

## Henüz yok (sonraki adımlar)

Panel sayfası (Takvim ve Özel Günler), uygulamadaki etkinlik bölümleri ve dinamik raf, otomatik bildirimler, oda arka
planlarının takvime bağlanması, o günün hediyelerine ek İlişki puanı, istatistikler, başarımlar.
