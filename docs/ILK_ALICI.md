# İlk alıcılar

Sahip, 2 Ocak 2027: Google reklamından gelenlerin kaçı üyelikten sonraki 7 gün içinde ilk gerçek jeton ödemesini yapıyor,
bir ilk alıcı kaça geliyor? Ayrıca yayıncı başına 6 aktif erkek hedefi; aktif sayılmak için ödeme gerekmez.

Bu rapor kendi kayıtlarımızdandır ve herkesi sayar; Google'a giden ayrı ve izinli ölçüm: [`GOOGLE_OLCUMU.md`](GOOGLE_OLCUMU.md).
Kaynağı:
`server/api/ad-buyers.mjs` (`GET /api/admin/ads/first-buyers?from=&to=`), panelde Muhasebe › Reklam ödemeleri › **İlk alıcılar**.

| İstenen | Nereden |
|---|---|
| Üye olma | `users` (kaynağı: `user_install_source`, [`YUKLEME_KAYNAGI.md`](YUKLEME_KAYNAGI.md)) |
| Odaya girme, odada 10 dakika | `presence_log` ve `room_presence`; aynı odada bağlı geçen 600 saniye. İki dakikaya kadar kopma aynı oturumdur, kopuk süre sayılmaz |
| Yazma ya da görüşme | elle yazılmış `messages`, bağlanan `calls`; otomatik mesajlar sayılmaz |
| Hediye | `gift_events` |
| Jeton Yükle'yi açma, ödemeyi başlatma | `shop_steps` (göç 363): uygulama `POST /api/me/shop-step` ile bildirir, yalnız hesabın ilk 8 gününde yazılır. Kartla başlatma `store_orders`'tan |
| İlk ödeme, satış | `purchases`: mağaza ve kart, sunucunun doğruladığı. Deneme ödemesi ve ödenmemiş sipariş sayılmaz |
| İade | tam iade `purchases.status`, kartta kısmi iade `store_reviews` (en son bildirilen toplam). Alıcı silinmez, parası düşer |
| Coins Bank | ayrı sütun: parayı kimin verdiği kayıtta yok, kişi "ödedi" sayılmaz |

Kurallar:

- Kaynağı bilinmeyen kişi reklama yazılmaz. Google Play'den gelmiş olmak reklamdan gelmiş olmak değildir.
- İlk 24 ve 168 saat kişinin kendi üyeliğinden sayılır. Süresi dolmayanlar ayrıca yazılır.
- Maliyet = süresi dolan günlerin bütün reklam gideri ÷ o günlerin ilk alıcıları. Alıcı ya da gider yoksa "Hesaplanamıyor".
  Kampanyanın tamamıdır, yalnız erkeklerin maliyeti değildir.
- Satış mağaza, yayıncı ve ajans payı düşülmeden yazılır; kâr değildir. Abonelikler jeton alımı olmadığı için yoktur.
- Uygulamadan gelen iki bildirim beklenmez, hatası yutulur: satın almayı geciktirmez, durdurmaz.

Kapatma: uygulamayı güncellemeden önceki kod tabloyu okumaz; geri dönüş için `migrations/down/363_shop_steps.down.sql`.
