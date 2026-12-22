# Yörünge: sitemizdeki canlı roket oyunu

Sahiplerin kararı (22 Aralık 2026): silinen Canlı Yörünge geri geldi, ama uygulamanın içinde değil. Sitemizdeki bir web
oyunudur ve uygulamaya API oyunları'ndan ([`API_OYUNLARI.md`](API_OYUNLARI.md)) TingU oyunları gibi bağlanır. Kodu ve
sözleri APK'da yoktur; yeni sürüm gerekmez.

## Oyun

- Herkes aynı roketi izler. **Geri sayımda** (10 sn) jetonla **yakıt** alınır; bir turda birkaç kez eklenebilir.
- **Tek / Çift** (sahipler, 22 Aralık 2026): alt panelin en solundaki düğme. Çift'te aynı tura iki yakıtla girilir; her
  birinin miktarı, otomatik kaçışı ve Kaç düğmesi ayrıdır, biri inerken öteki uçmayı sürdürür. İkinci yakıt roketteyken
  Tek'e geçilmez. Düğme yalnız sunucu `seats: 2` derse görünür: sayfa sunucudan önce de yüklenebilir.
- Geri sayım bir halkanın içindedir: on ışık saniye saniye söner, son üçte kızarır, sonunda "Kalkış!" çıkar.
- Roket rampadan kavisle çıkar, yükseldikçe dikleşir. Kalkınca çarpan büyür: 2× 9 sn, 10× 31 sn, 100× 61 sn.
- Kalkış saate bağlıdır, çarpana değil (sahipler, 22 Aralık 2026: "platformdan geç uzaklaşıyor, ivmesi belli olmuyor"):
  roket rayı bir saniyede, gittikçe hızlanarak boydan boya geçer (bu sırada ekran durur), rayın ucundan fırlar; kamera
  peşine takılınca üs aşağıda kalır ve 2 saniyede ekrandan çıkar. Hız 5 saniye eşit artar, sonra daha yavaş artmayı sürdürür;
  yıldızlar kameranın hızıyla akar ve hız arttıkça uzar. Rüzgâr 3. saniyede küçük başlar, 7. saniyede tam olur, öyle kalır.
- **Oda ile tam ekran aynı uçar** (sahipler, 22 Aralık 2026: "tam ekran gibi olmalı", "aynı uçmuyorlar"): rampa solda ve
  yakın, roketin açısı, hızı ve zamanı iki ekranda birdir; odada yalnız yükseklik ekrana sığdırılır. Yükseklik çizgisi de
  aynı oranda dolar ve aynı çarpanları yazar.
- Sağdaki **yükseklik çizgisi** roketin hangi çarpanda olduğunu gösterir; roket yükseldikçe basamaklar aşağı kayar.
- Yükseldikçe gökyüzü değişir (gezegenin üstü, 2–3×'te derin uzay, 8–14×'te galaksi); ay, istasyon, göktaşı, halkalı
  gezegen ve galaksi yanından geçer. Görseller gerçekçidir (sahipler, 22 Aralık 2026: çizgi film gibi durmasın); alev,
  duman, patlama, bidonlar ve konsol da aynı gün Codex'le (OpenAI) üretildi. Oda boyunda oyuncu
  tablosu roketin üstünde biter, içinde kaydırılır.
- Çarpanın rengi her yerde aynıdır: 2×'in altı mavi, 5×'in altı yeşil, üstü turuncu.
- Roket yükselirken sayının üstünde **övgü sözleri** çıkar: 1,1× GÜZEL, 1,5× SÜPER, 2,5× HARİKA, 4× MÜKEMMEL, 6× MÜTHİŞ,
  10× İNANILMAZ, 20×, 50×, 100× ve 200× EFSANE. Yazı ciddidir (sahipler, 22 Aralık 2026: çizilmiş balon harfler "komik
  duruyor" diye kaldırıldı): sayının yazı tipi, metal parlaklık. Her söz kendi biçiminde gelir, kimi harf harf (`oyun.js`
  `CHEER`, `ENTER`).
- Roket uçarken kendi ekseninde döner ve havayı yarar (sahipler, 22 Aralık 2026: "roketin hızlı olduğunu görsel olarak
  ifade edecek"): burnunda yoğunlaşan buhar, gövdeye ve kanatlara dolanan sarmal akım, yanlardan geçen rüzgâr; 2×, 5×,
  10×, 20×, 50× ve 100×'te bulut konisi açılıp arkaya süpürülür (`oyun.js` `wind`, `burstThrough`). Yarım dönüşün 36
  karesi `img/roket-don.webp`'dedir (satırda 9; `roket.webp`'den üretildi). Hareketi azaltan telefonda dönüş ve akım yok.
- Oyuna girenler sahnenin solunda tablo halindedir: yakıtı üstte, kaçtığı çarpan altında; kaçmamışsa "–", patladıysa
  "yandı". Her satırda kişinin profil fotoğrafı vardır (sahipler, 22 Aralık 2026); fotoğrafı yoksa adının ilk harfi.
  Üstte tur numarası yazar (`orbit_rounds.id`; cüzdandaki `r<numara>`). Alttaki şeritte son patlamalar durur; **Daha
  fazla** ile hepsi açılır: son 100 tur, en yenisi başta (sahipler, 22 Aralık 2026: küçük
  sayılar, çok veri); üstünde son 50 uçuşun ne kadar yükseldiğini gösteren çizelge. Eski oyundaki "kaç tur hangi aralıkta patladı" tablosu yok
  (sahipler: oyunda oran yazmaz).
- Patlamadan **Kaç**'a basan roketten fırlar, paraşütü açılır (kendisininki turkuaz ve altın) ve yakıtını o çarpanla
  geri alır; kazanç jeton jeton cüzdana uçar, bakiye sayarak artar. Roketteyken patlarsa yakıt yanar.
- **Otomatik kaçış:** yakıttan önce seçilen çarpanda kendiliğinden iner. Çarpan ile − ve + tuşları hep görünür;
  kapalıyken onlara dokunmak otomatik kaçışı da açar. Çift'te bidon ve otomatik kaçış satırları aynı düzendedir
  (− | gösterge | +); Oto ile çarpanı ortadaki tek tuştur (sahipler, 22 Aralık 2026: "çok fazla boşluk hissi var").
  Tek / Çift'in simgesi bir ve iki paraşüttür, bidon değil ("karışıklık olmasın").
- Müzik iki parçadır (`ses/bekle.mp3`, `ses/ucus.mp3`; sahiplerin Gemini hesabında bu oyun için yapıldı): yerdeyken sakin,
  motorlar ateşlenince uçuş müziği; patlayınca kesilir, sonra sakin olan yavaşça döner. Hoparlörün yanındaki nota müziği
  kısma sürgüsünü açar (sona kadar kısınca kapanır, telefonda hatırlanır); hoparlör her şeyi susturur. Parça değişirse
  `oyun.js` içindeki `SONGS` dönüş noktaları da değişmeli.
- Patlayınca turun **ilk üçü** kürsüye çıkar (sahipler, 22 Aralık 2026: "kazananın egosu nerede?"): ortada altın kupasını
  kaldıran şampiyon, iki yanında ikinci ve üçüncü, arkada spot ışıkları ve altın konfeti. Sıra çarpana göredir, ödüller
  sayarak artar. Birinci oyuncunun kendisiyse başlık "ŞAMPİYON SENSİN" olur. Adlar kısaltılır (Ayş**), fotoğrafları
  basamağın madeninden çerçeveyle adlarının yanında durur.
- **Fotoğrafın adresi kimliği vermez:** deponun adresinde kişinin sunucu kimliği geçtiği için sayfaya uydurma bir ad gider
  (`GET /api/orbit/face/<ad>`). Gizlilik › "Adım genel duyurularda görünmesin" diyenin fotoğrafı kimseye, seni engelleyenin
  fotoğrafı sana gelmez; yerlerinde harf durur.
- Yeni tur 5 sn sonra başlar. Sayfası açık kimse yoksa tur açılmaz.
- **Sayfada sınır, oran, ihtimal yazmaz** (sahipler, 22 Aralık 2026). Yeni metin eklerken de yazılmaz.

## Para kuralları

| Ayar (Canlı ayarlar › Oyunlar) | Varsayılan | Ne yapar |
|---|---|---|
| `orbit_house_pct` Kasa payı | %20 | Kaçış hangi çarpanda olursa olsun uzun vadede en çok %80 döner (sahipler, 22 Aralık 2026: önce %10, aynı gün %20). Tek bir turda ya da günde dönen, harcanandan çok olabilir. Turların yaklaşık bu kadarı rampada patlar. Yeni turdan başlar. Her değişikliği iki kez sorulur. |
| `orbit_max_win` Bir kişinin bir turdaki en çok kazancı | 250.000 jeton | Kazancı buraya varan kendiliğinden iner. Bir turdaki yakıt bunun yarısını geçemez. Çift'te sınır iki yakıtın **toplamınadır**: ikisi de toplam yakıtın sınıra vardığı çarpanda iner. |
| `provider_max_win_x` (bütün oyunlar) | 500 kat | Çarpanın tavanı; roket daha yukarı çıkmaz. |
| `provider_min_bet`, `provider_max_bet` (bütün oyunlar) | 10, 5.000 | Bidonlar bu aralıktan gösterilir; bir kişinin bir turdaki yakıtı da en çok bu kadardır (Çift'te her yakıt için ayrı). |

- Jeton yalnız API oyunları cüzdanından geçer: yakıt `debit`, sonuç `credit` (kayıpta 0), iade `rollback`. Eski casino
  tabloları ve ayarları dönmedi. Harcama Cömertlik'e, kazanç duyurusu ve oyun raporları öteki oyunlardaki gibi işler.
- Çift'teki ikinci yakıt cüzdanda ayrı bir turdur (`r<tur>.2`): birinin sonucu ötekini kapatmaz, raporda iki tur sayılır.
- Kendi oyunumuz olduğundan panelin Oyunlar karesinde ve finansta **sağlayıcı komisyonu düşülmez**.

## Nasıl çalışır

- **Sayfa:** `website/yorunge/` → `https://similarclub.online/yorunge/`. Yalnız gösterir. Açılış belirteci adreste
  `#`'ten sonra gelir, sunucu kayıtlarına düşmez. Uygulamanın köprüsünü kullanır (Jeton yükle, titreşim, kapat).
- **Tur servisi:** API sunucusunda `server/api/orbit.mjs`, sayılar `orbit-rules.mjs`. Patlama noktasını, turu ve kaçış
  anını yalnız sunucu belirler. Patlama noktası roket patlamadan sayfaya gitmez.
- **Oyun kartının ikonu** `img/ikon-2.webp`. Yenisi başka adla yüklenir ve adresi panelden (ya da göçle) değişir: uygulama
  aynı adresteki eski resmi saklar.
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
istek, iki yakıtın ayrı sonuçlanması ve ortak sınırı, oyunun kapanması, yeniden başlamada iade, patlama noktasının sızmaması, erişim, hesap silme, komisyon.
