# Rüzgâr Gülü: odadaki çark

Sahiplerin kararı (24 Aralık 2026): silinen Rüzgâr Gülü baştan tasarlanıp geri geldi, ama uygulamanın içinde değil.
Yörünge gibi ([`YORUNGE.md`](YORUNGE.md)) sitemizdeki bir web oyunudur ve API oyunları'ndan
([`API_OYUNLARI.md`](API_OYUNLARI.md)) bağlanır. **Kodu, resmi ve sözleri APK'da yoktur** ("uygulamada kodu olmasın"):
uygulama yalnız "odadaki oyun simgesi" için bir yer tutar, simgenin resmini ve adını da sunucu verir. Çark yeni sürüm
çıkmadan değişir; simge yerinin kendisi bir kez yeni sürüm ister.

## Kim, nerede görür

- **Yalnız odada**, roket simgesinin hemen üstünde. Oyun merkezinde ve odanın Oyunlar listesinde **yoktur**.
- **Cömertlik ya da Yankı seviyesi 6 ve üstü** olan görür (biri yeter). Altındaki hiçbir şey görmez: kilit ya da "seviye 6
  gerekli" yazısı da çıkmaz; oyunun adresini isteyene sunucu "Oyun bulunamadı" der. Yöneticiler seviyesiz görür.
- iPhone'da şimdilik kapalıdır (Şanslı hediye gibi, `isIphone`).
- Uygulamada oyunun adı **Rüzgâr**'dır; "Rüzgâr Gülü" ve JACKPOT yalnız sayfada ve panelde yazar
  (`app/tests/store-words.test.ts`, `server/api/test/app-words.test.mjs`).
- Simgeye dokununca oda alttan yarım ekranla açılır (oda sürer). Tam ekranla yarım ekran aynı görünür, aynı döner.

## Oyun

- Üç çark: **Klasik** 100, **Yüksek** 250, **Zirve** 550 jeton. Bir basışta 1, 10 ya da 50 tur.
- Her turun küçük bir payı o çarkın **JACKPOT**'una girer; JACKPOT gelen hepsini alır, sonra baştan birikir.
- **Günde bir ücretsiz tur** (sahipler, 30 Aralık 2026: "sadece 1 yere", "kazanma şansı düşük olsun"): yalnız Klasik'te, 1
  turda. Hak varken büyük düğmede fiyat yerine "Ücretsiz" yazar. Oyunu gören herkesin hakkıdır, gece 00.00'da (Türkiye)
  yenilenir, birikmez. İhtimalleri ayrıdır (`FREE_ODDS`): çoğunlukla en küçük dilim gelir, ortalaması yaklaşık 25 jetondur;
  JACKPOT çıkmaz, JACKPOT'a pay da girmez. Ücretli turlar ve %80'leri değişmez.
- Kazananlar, bugün ve geçmiş listesi yoktur. **Sayfada oran, sınır, ihtimal yazmaz**; yeni metin eklerken de yazılmaz.
- Rüzgâr efekti yavaş yavaş artar, hafif kalır. "Binek" sözü kullanılmaz: çerçeve, giriş efekti, hediye.
- Çevirince çark hemen kurulur; cevap gecikirse kendi kendine dönmeyi sürdürür, sonuç gelince o dilimde yavaşça durur.
  İkinci dokunuş sonucu hemen gösterir.

| Çark | Ödüller (Çarşı'daki kimliği) |
|---|---|
| Klasik | Zipi Sihirbaz (hediye `a28`), Çarklar 30 gün (`sf27`), Uçan Halı 7 gün (`se101`) |
| Yüksek | İstanbul Ekspresi 15 gün (`se98`), Atlantis Hazinesi 30 gün (`sf68`), Pırlanta Yüzük (hediye `c13`) |
| Zirve | Kraliyet Masalı 15 gün (`se8`), EjderYA 30 gün (`sf105`), Süper Otomobil (hediye `a25`) |

Resimleri sayfadadır (`website/ruzgar/img/esya/`), adları ve değerleri Çarşı'dan okunur. Bir ödül Çarşı'da kapanırsa o çark
da kapanır; yeniden açılınca kendiliğinden döner.

## Kazanılan nereye gider

- **Hepsi kazananın çantasına.** Hediye soru sorulmadan girer; kişi onu istediği odada, istediği zaman, istediği kişiye
  hediye panelindeki **Çantam**'dan gönderir.
- **Çantam'dan atılan hediye normal hediyedir** (sahipler, 30 Aralık 2026: "hediye hediyedir"): yayıncının elması ve Yankı'sı,
  PK, oda seviyesi, oda roketi, Dans Pisti, Patron koltuğu, bağ puanı ve global duyuru jetonla atılan gibi işler. Atan jeton
  harcamadığı için Cömertlik'i artmaz; ajans komisyonu doğmaz.
- **Çerçeve ve giriş efekti zaten varsa** sorulur: "Bu zaten sende var. Başkasına göndermek ister misin?" *Evet, gönder*
  kişi seçtirir (8 ya da 12 haneli ID ile arama ve odadakiler), *Çantamda kalsın* süresine eklenir. Pencere kapatılırsa
  eşya çantada kalır. Göndermek için 30 dakika vardır.
- **Kraliyet Masalı** her kazanışta sorulur (`ask`): herkese uymaz.
- Eşyanın süresi doluysa (en uzun süre) yerine Çarşı değeri kadar jeton verilir.
- Çarktan gelen hediye çantada Çarşı fiyatından fazlasına sayılmaz (`backpack.mjs` `bagPrice`).

## Para kuralları

| Ayar (Canlı ayarlar › Oyunlar) | Varsayılan | Ne yapar |
|---|---|---|
| `wind_house_pct` Kasa payı | %20 | Harcanan jetonun uzun vadede bizde kalan payı; kalanı (%80) geri döner. İki kez sorulur, 5–28 arası. |
| `wind_min_wealth`, `wind_min_charm` | 6, 6 | Simgeyi gören en düşük Cömertlik / Yankı seviyesi (biri yeter). 0: herkes. |
| `wind_free_on` Günde 1 ücretsiz tur | 1 | 0: ücretsiz tur yok, sayfa eskisi gibi. |
| `provider_max_bet` ve öteki oyun sınırları | | Çark için geçmez: turların fiyatı bellidir (`game-provider-rules.mjs` `boundsOf`). |

- **%80'in içinde her şey sayılır:** jeton, JACKPOT payı ve başlangıcı, Çarşı eşyası (Çarşı fiyatıyla) ve hediyeler
  (yayıncıya yazdığı da: fiyatının 1,5 katı, `GIFT_COST`).
- Çarşı'da bir ödülün fiyatı değişince çark ihtimallerini kendisi yeniden ayarlar, %80 yine tutar (`wind-rules.mjs`
  `oddsOf`). Fiyat tutturulamayacak kadar oynarsa o çark bekler.
- Jeton yalnız API oyunları cüzdanından geçer (`debit`, `credit`, `rollback`): harcama Cömertlik'e, günlük harcama
  sınırına ve finansa öteki oyunlardaki gibi işler. Sağlayıcı komisyonu düşülmez. Kazanç bandı bu oyun için çıkmaz.
- Ekip test hesaplarının JACKPOT'u ayrıdır; ödülleri yalnız kendi aralarında gider ([`EKIP_TEST.md`](EKIP_TEST.md)).
- Panel › Ana panel › **Oyun kazancı** penceresinde Rüzgâr Gülü'nün kendi tablosu vardır: harcanan, verilen jeton, verilen
  ödül, bize kalan, geri dönüş, JACKPOT şimdi (`GET /api/admin/wind/summary`). Oyunlar tablosu yalnız jetonu sayar.
- Ücretsiz turlar o tabloya ve %80'e girmez, altında ayrı yazar (`free`). Jetonları doğrudan cüzdana yazılır (`ugurlu`, `wind:free:…`),
  bahis ve oyun cüzdanı kaydı doğmaz; panelde "Ücretsiz verilen coinler"de kendi satırıdır, finansta `ruzgar_ucretsiz`.

## Nasıl çalışır

- **Sayfa:** `website/ruzgar/` → `https://similarclub.online/ruzgar/`. Yalnız gösterir. Açılış belirteci adreste `#`'ten
  sonra gelir. `oyun.js` oyun, `cizim.js` diskin çizimi, `ayar.js` kesilen resimlerin ölçüleri. Bir dosya değişince
  `index.html` ve içindeki `?v=` artırılır.
- **Sunucu:** `server/api/wind.mjs`, sayılar `wind-rules.mjs`; Yörünge ile ortak yanı `own-games.mjs` (cüzdanı içeriden
  imzalı çağırma, belirteç, profil fotoğrafı).
- **Önce yazılır, sonra ödenir:** tur `wind_spins`'e yazılır, jeton alınır; sonuç, JACKPOT ve çantaya girenler tek işlemde
  yazılır; kazanç sonra ödenir. Aynı `ref` bir kez döner. Yarım kalan 15 saniyede bir ve sunucu açılırken tamamlanır;
  sonucu yazılamayan turun jetonu geri verilir.
- **Ücretsiz tur** (`free: true`) tek işlemde yazılır, çekilir ve ödenir; günde bir olması veritabanında kilitlidir (göç 345,
  `wind_spins.free_day`).
- **Bağlantı koparsa** sayfa aynı `ref` ile yeniden ister; cevap yine gelmezse turu telefonda tutar, bağlanınca ya da oyun
  yeniden açılınca sonucu gösterir.
- **Kapatılınca** simge kaybolur, açık sayfa "şu an kapalı" der.
- Kayıtlar (`wind_spins`, `wind_prizes`) 180 gün saklanır; hesap silinince gider.

## Açma sırası

1. Panel, sonra uygulama sunucusu birleşir ve kurulur (göç 339). Sağlayıcı **kapalı** gelir, kimse bir şey görmez.
2. Site yüklenir: `website/ruzgar/`. Simge resmi de oradadır, önce bu olmalı.
3. Uygulamanın simge yeri olan yeni sürümü çıkar. Eski sürümler simgeyi göstermez, başka bir şeyleri değişmez.
4. Panel › **API oyunları** › sağlayıcı **Similar Club Rüzgâr**'ı açın. Oyun **Yöneticiler ve test hesapları** durumunda
   bekler. Canlı ayarlar › Oyunlar da açık olmalı.
5. Telefonda deneyin: simge, üç çark, ses, Jeton yükle dönüşü, ID yazarken klavye, arka plana alıp dönme.
6. Herkese açmak ve kapatmak: oyunun yanındaki düğme.

## Testler

`server/api/test/wind.test.mjs` (oran, ödüllerin değeri, aynı istek, aynı anda çok istek, JACKPOT, çanta, gönderme, erişim, yarım
kalan tur, ücretsiz tur, özet), `money-fuzz.test.mjs` (karışık işlemlerde para), `app/tests/api-games.test.ts` (odadaki simge), panelde
`tests/oyun-ozeti.test.ts`.
