# Takvim ve Özel Günler

Burç sezonları ve özel günler (resmî tatiller, millî bayramlar, anma günleri, dinî günler, uluslararası günler, SimilarClub
etkinlikleri, kampanyalar) tek takvimde. Sahiplerin iki şartnamesi (Zodiac Season Engine, Special Days & Calendar Event
Engine) ve 6 Aralık 2026 kararları. Kod: `server/api/calendar.mjs`, kurallar `calendar-rules.mjs`, tablolar migration 233
ve 328 (yıllık setler). Panelde tarihler **Takvim ve Özel Günler**, ürünler **Hediye ve mağaza › Sezonluk** sayfasında.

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

- Etkinliğe mevcut hediyeler, mağaza ürünleri (çerçeve, giriş efekti, balon, ses dalgası, emoji paketi) ve ücretli oda
  arka planları bağlanır. Fiyat, görsel ve süre ürünün kendisinde kalır, kopyalanmaz.
- Bir etkinliğe (taslağa da) bağlı ürün **sezonluktur**: yalnız bağlı olduğu hazır etkinliklerden birinin satış tarihi
  açıkken satılır. Dışında raftan iner (eski uygulamalarda da), satın alma ve gönderme reddedilir ("… dönemi dışında").
- Sezonluk sayfasındaki **Düzenle**, uygulamanın kendi (eski) ürünlerinde de yeni ürün penceresinin aynısıdır. **Orijinaline dön**
  (⋯) görünüşü, adı ve fiyatı geri alır; satış durumuna dokunmaz. Liste (`choices`) eski ürünün uygulamadaki resmini ya da
  rengini ve değişen alanlarını (`changed`) verir.
- Kapalı ürün de bağlanır ve kapalı kalır; sezon onu açmaz, Sezonluk sayfasından siz açarsınız.
- Son sezonundan çıkarılan ürün kapanır ve kendi sayfasına döner: sezonu biten ürün kendiliğinden herkese satılmaz.
- Alınan ürünler, süreleri ve geçmiş sezon bitince de sahibinde kalır. Çantam'daki hediyeler her zaman gönderilir.
- Herkes her etkinliğin ürününü görür ve alır (burç sınırı yok). Hediye ekonomisi (jeton, elmas, ajans payı) değişmez.
- İçerik profilleri: Kutlama, Kampanya, Kültürel, Topluluk, Dinî, Anma. Anma günlerine hediye bağlanmaz (çerçeve ve bilgi
  bandı olur). "Başladı" ve "son gün" bildirimleri burç ve kutlamalarda açık, dinî ve anma günlerinde kapalı başlar.

## Yıllık setler (24 Aralık 2026)

Sahiplerin sözü: "her sene aynı şeyleri göndermeyeceğiz". Bir etkinliğin ürünleri yıl yıl ayrı durur
(`calendar_items.year`: satıldığı dönemin yılı; yeni yılı aşan Oğlak'ta başladığı yıl).

- Yalnız o yılın seti satılır. Yeni yılın seti hazırlanmadıysa sezon **ürünsüz** açılır; geçen yılınki kendiliğinden
  dönmez. Panel bunu 30 gün kala Sezonluk sayfasında ve menüdeki sayıyla söyler.
- Geçmiş set silinmez, satılmaz; bulunur ve tek adımda bu yıla (ya da gelecek yıla) alınır. Geçmiş sete ürün eklenmez.
- Aynı ürün birkaç yılın setinde olabilir. "Sezondan çıkar" yalnız o yıldan ya da bütün yıllardan çıkarır.
- Ayrı bir "set" tablosu yerine bağa yıl eklendi: ürün tek yerde kalır (fiyatı, videosu, alanları kopyalanmaz) ve satış
  kuralı tek sorguda biter.
- Yayındaki (hazır) etkinliğin o yılki seti boşaltılamaz; önce duraklatılır.
- Sezona bağlı yeni ürün (`season: {id, year?}` ile oluşturma) aynı işlemde bağlanır ve kapalı başlar: arada satılmaz.

## Hazır gelen taslaklar

12 burç; Yılbaşı, Sevgililer Günü, Kadınlar Günü, 18 Mart, 23 Nisan, 1 Mayıs, Anneler Günü, 19 Mayıs, Babalar Günü,
15 Temmuz, 30 Ağustos, 29 Ekim, 10 Kasım, Öğretmenler Günü; Ramazan ayı, Ramazan ve Kurban bayramları, beş kandil
(tarihleri Diyanet'in yıllık tablosundan girilir). Hepsi taslak gelir: hazır yapılmadan hiçbir şey görünmez.

## Uygulamada

Hediye panelinin **Sezonluk** rafı ve Mağaza'nın **Sezonluk** sekmesi bağlı hediyeleri ve ürünleri etkinliğin adıyla
gösterir. Sezonluk emoji paketi Çıkartma paketleri sekmesinde, oda arka planı odanın arka plan listesinde durur; ikisi de
yalnız sezonunda satılır.

## Henüz yok (sonraki adımlar)

Emoji paketi ve oda arka planının uygulamadaki Sezonluk sekmesinde de görünmesi, o günün hediyelerine ek İlişki puanı,
istatistikler, başarımlar.
