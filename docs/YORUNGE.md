# Yörünge: sitemizdeki canlı roket oyunu

Sahiplerin kararı (22 Aralık 2026): silinen Canlı Yörünge geri geldi, ama uygulamanın içinde değil. Sitemizdeki bir web
oyunudur ve uygulamaya API oyunları'ndan ([`API_OYUNLARI.md`](API_OYUNLARI.md)) TingU oyunları gibi bağlanır. Kodu ve
sözleri APK'da yoktur; yeni sürüm gerekmez.

## Oyun

- Herkes aynı roketi izler. **Geri sayımda** (10 sn) jetonla **yakıt** alınır; bir turda birkaç kez eklenebilir.
- Geri sayım bir halkanın içindedir: on ışık saniye saniye söner, son üçte kızarır, sonunda "Kalkış!" çıkar.
- Roket rampadan kavisle çıkar, yükseldikçe dikleşir. Kalkınca çarpan büyür: 2× 9 sn, 10× 31 sn, 100× 61 sn.
- Sağdaki **yükseklik çizgisi** roketin hangi çarpanda olduğunu gösterir; roket yükseldikçe basamaklar aşağı kayar.
- Yükseldikçe gökyüzü değişir (gezegenin üstü, 2–3×'te derin uzay, 8–14×'te galaksi); ay, istasyon, göktaşı, halkalı
  gezegen ve galaksi yanından geçer. Görseller 22 Aralık 2026'da Codex'le (OpenAI) üretildi (roket, rampa, astronot ve
  paraşütler de); alev, patlama ve duman eski oyunun Blender çizimleridir.
- Çarpanın rengi her yerde aynıdır: 2×'in altı mavi, 5×'in altı yeşil, üstü turuncu. 5×, 10×, 20× ve sonraki büyük
  basamaklarda sayının üstünde "Müthiş!", "İnanılmaz!", "Efsane!" çıkar.
- Oyuna girenler sahnenin solunda tablo halindedir: yakıtı üstte, kaçtığı çarpan altında; kaçmamışsa "–", patladıysa "yandı". Alttaki şeritte son patlamalar durur; **Daha fazla** ile hepsi
  açılır: son 50 tur, en yenisi başta. Eski oyundaki "kaç tur hangi aralıkta patladı" tablosu yok (sahipler: oyunda oran yazmaz).
- Patlamadan **Kaç**'a basan roketten fırlar, paraşütü açılır (kendisininki turkuaz ve altın) ve yakıtını o çarpanla
  geri alır; kazanç jeton jeton cüzdana uçar, bakiye sayarak artar. Roketteyken patlarsa yakıt yanar.
- **Otomatik kaçış:** yakıttan önce seçilen çarpanda kendiliğinden iner.
- Patlayınca turun **ilk üçü** görünür. Adlar kısaltılır (Ayş**).
- Yeni tur 5 sn sonra başlar. Sayfası açık kimse yoksa tur açılmaz.
- **Sayfada sınır, oran, ihtimal yazmaz** (sahipler, 22 Aralık 2026). Yeni metin eklerken de yazılmaz.

## Para kuralları

| Ayar (Canlı ayarlar › Oyunlar) | Varsayılan | Ne yapar |
|---|---|---|
| `orbit_house_pct` Kasa payı | %20 | Kaçış hangi çarpanda olursa olsun uzun vadede en çok %80 döner (sahipler, 22 Aralık 2026: önce %10, aynı gün %20). Tek bir turda ya da günde dönen, harcanandan çok olabilir. Turların yaklaşık bu kadarı rampada patlar. Yeni turdan başlar. Her değişikliği iki kez sorulur. |
| `orbit_max_win` Bir kişinin bir turdaki en çok kazancı | 250.000 jeton | Kazancı buraya varan kendiliğinden iner. Bir turdaki yakıt bunun yarısını geçemez. |
| `provider_max_win_x` (bütün oyunlar) | 500 kat | Çarpanın tavanı; roket daha yukarı çıkmaz. |
| `provider_min_bet`, `provider_max_bet` (bütün oyunlar) | 10, 5.000 | Bidonlar bu aralıktan gösterilir; bir kişinin bir turdaki toplam yakıtı da en çok bu kadardır. |

- Jeton yalnız API oyunları cüzdanından geçer: yakıt `debit`, sonuç `credit` (kayıpta 0), iade `rollback`. Eski casino
  tabloları ve ayarları dönmedi. Harcama Cömertlik'e, kazanç duyurusu ve oyun raporları öteki oyunlardaki gibi işler.
- Kendi oyunumuz olduğundan panelin Oyunlar karesinde ve finansta **sağlayıcı komisyonu düşülmez**.

## Nasıl çalışır

- **Sayfa:** `website/yorunge/` → `https://similarclub.online/yorunge/`. Yalnız gösterir. Açılış belirteci adreste
  `#`'ten sonra gelir, sunucu kayıtlarına düşmez. Uygulamanın köprüsünü kullanır (Jeton yükle, titreşim, kapat).
- **Tur servisi:** API sunucusunda `server/api/orbit.mjs`, sayılar `orbit-rules.mjs`. Patlama noktasını, turu ve kaçış
  anını yalnız sunucu belirler. Patlama noktası roket patlamadan sayfaya gitmez.
- **Gizli anahtar** göçte üretilir, yalnız veritabanındadır; servis cüzdanı aynı sunucunun içinden imzalı çağırır.
- **Önce yazılır, sonra ödenir:** sonuç `orbit_fuel`'e yazılır, sonra cüzdana bildirilir. Aynı çağrı bir kez öder;
  yarım kalan 15 saniyede bir yeniden denenir.
- **Sunucu tur ortasında yeniden başlarsa** kaçmamış yakıt `rollback` ile geri verilir, kaçanın kazancı kalır.
- **Kapatılınca** yeni yakıt alınmaz, havadaki tur normal biter, sayfa "Yörünge şu an kapalı" der.
- Turlar tek API sürecinde döner. Birden çok süreç gerekirse önce burası değişmeli.
- Kayıtlar 30 gün saklanır; hesap silinince kişinin yakıt kayıtları silinir. Verilerimin kopyasında oyun işlemleri
  cüzdan kayıtlarıyla zaten vardır.

## Açma sırası

1. Panel, sonra uygulama sunucusu birleşir ve kurulur (göç 313). Sağlayıcı **kapalı** gelir, kimse bir şey görmez.
2. Site yüklenir: Actions › **Web sitesi** › `dene`, sonra `yukle` (kaynak: varsayılan dal).
3. Panel › **API oyunları** › sağlayıcı **Yörünge**'yi açın. Oyun **Yöneticiler ve test hesapları** durumunda bekler:
   yalnız yöneticiler ve Canlı ayarlar › Test hesapları'ndaki ID'ler görür.
4. Telefonda deneyin: odada ⋯ › Oyunlar ve Profil › Oyun merkezi; ses, Jeton yükle dönüşü, arka plana alıp dönme.
5. Herkese açmak: oyunun yanındaki düğme. Kapatmak: aynı düğme.

## Testler

`server/api/test/orbit.test.mjs`: kasa payı ve tavan, kaçış, otomatik kaçış, kayıp, sınırlar, aynı istek, aynı anda çok
istek, oyunun kapanması, yeniden başlamada iade, patlama noktasının sızmaması, erişim, hesap silme, komisyon.
