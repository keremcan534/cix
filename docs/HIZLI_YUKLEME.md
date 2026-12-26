# Hızlı yükleme: hediye, emoji ve Çarşı

Hediye resimleri, videoları, emojiler ve Çarşı'nın çerçeveleri telefona nasıl gelir, neden yavaştı, ne değişti
(26 Aralık 2026). Yeni bir görsel türü eklemeden önce buraya bakın.

## Neden yavaştı (26 Aralık 2026 canlı ölçümü)

| Yer | Ölçülen | Sebep |
| --- | --- | --- |
| Hediye videosu | 175 klip, 492 MB; 10 Mbps'te hepsi 6,5 dakika | Sırayla ve **raf sırasıyla** iniyordu: kimsenin göndermediği hediye, her odada görülenden önce. Sıradaki bir klip gerektiğinde öne de geçmiyordu. |
| Hediye videosu | tek kopma | İnternet bir an gidince bütün sıra saniyeler içinde "başarısız" sayılıyor, uygulama yeniden açılana kadar gelmiyordu. |
| Hediye videosu | uygulama ilk 200 klibi okur | 175 klip var. 200 geçilince sonrakiler hiç inmeyecek, inmişse silinecekti. |
| Hediye simgesi | 100 simge, 4,9 MB | Android'in resim önbelleği 40 MB; hareketli çerçeveler tek başına 187 MB. Çarşı ya da kalabalık oda simgeleri önbellekten atıyor, her açılışta yeniden iniyordu. |
| Emoji sekmesi | 76 animasyon, 5,4 MB | İnternetle ilgisi yok: durağan görünen her yüz için bir animasyon oynatıcısı açılıyordu. |
| Çarşı | 117 çerçeve kartı, 31 MB | Sekme açılınca **ekranda olmayanlar dahil** hepsi çizilip iniyordu; durağan resimler 587 KB'a varan PNG idi. |

Sunucunun kendisi yavaş değil: yanıt 50 ms, dosyalar bir yıl önbellekli.

Önceki işler (videoların sunucudan gelmesi 14 Kasım, 320 piksel simgeler 3 Aralık, iPhone indirmesi 19 Aralık) yerinde
duruyor; hiçbiri sırayı, önbelleğin boyutunu, emoji oynatıcılarını ve Çarşı'nın hepsini çizmesini ele almamıştı.

## Sunucu (birleşince herkeste, eski uygulamada da)

- **Kliplerin sırası** (`fx-order.mjs`): son 14 günde en çok gönderilen hediyeler ve en çok takılan giriş efektleri başta,
  ardından roket, dans ve 14 günden yeni klipler, sonra ötekiler. Altı saatte bir arka planda sayılır. Eski uygulama da
  listeyi baştan indirdiği için hemen yararlanır; 200 sınırı en az izlenenlere denk gelir.
- **Çerçevenin hafif resmi** (`thumbs.mjs`, `?w=640`): panelden yüklenen durağan çerçeve ve giriş efekti ikonu katalogda
  WebP kopyasıyla verilir; en çok 640 piksel, kalite 90, saydamlığı durur. Örneklerde %62–76 küçük. Hareketli resim değişmez.
- **Kopyalar önceden hazır** (`startThumbWarm`): dakikada bir, katalogdaki kopyası olmayan simge ve çerçeve hazırlanır.
  **Panelden yüklenen yeni ürün için kimsenin bir şey yapması gerekmez.**
- **`GET /api/catalog?have=<etiket>`**: değişen bir şey yoksa 186 KB yerine iki satır döner. `have` göndermeyen eski
  uygulamanın cevabı aynıdır.
- Mağaza 500 ürünü geçerse eski uygulamanın okuduğu ilk 500'e satıştakiler girer.

## Uygulama (yeni derleme ister)

- **Klip sırası** (`lib/fx-videos`): gereken klibin ayrı yolu var, sıradakileri beklemez. Hediye kutusunda hediyeye
  dokununca videosu gelmeye başlar. İnternet gidince sıra bekler, aynı klipten sürer (30 sn–5 dk, uygulama öne gelince
  hemen). Önden en çok 600 MB iner, telefonda en çok 900 MB durur; 500 MB'tan az yeri kalan telefonda önden inmez.
- **Resim önbelleği 300 MB** (`modules/similar-image-cache`, `plugins/with-image-cache.js`): Android'de Fresco, iPhone'da
  `URLCache`. Yer azalınca küçülür.
- **Simgeler önden iner** (`lib/gift-icons`): katalogdan 4 saniye sonra, dörder dörder, her rafın ilk 12'si önce, en çok 400.
  Gelmeyen simgenin yerinde boşluk yerine emojisi durur. Düşük veri modunda inmez.
- **Emoji sekmesi durağan resimle** (`assets/reactions/duygu/*.webp`): animasyon yalnız gerçekten oynarken açılır.
- **Çarşı** (`lib/shelf-rows`, `app/magaza`): yalnız ekrana yakın satırlar çizilir ve iner; hareket yalnız ekrandaki satırdadır.
- **Hediye kutusu** (`lib/use-grow`): 24 hediye çizilir, kaydırdıkça artar.
- Katalog kopyası 300.000 harflik parçalarda saklanır (Android tek satırda 2 MB'tan fazlasını geri okuyamaz). Sınırlar:
  5.000 klip, 5.000 mağaza ürünü, 500 emoji paketi.

## Bugün ve on katı büyük katalog

Canlı katalogun kendisi ve on kere çoğaltılmış hali, bilgisayarda hesaplandı. Telefonda ölçülmedi.

| | Bugün: önce | Bugün: sonra | 10 kat: önce | 10 kat: sonra |
| --- | --- | --- | --- | --- |
| Oynatmaların %80'ini kapsayan videolar hazır (10 Mbps)¹ | 306 sn | 131 sn | 2.825 sn | 891 sn |
| 200 sınırı yüzünden hiç oynamayacak oynatma¹ | %0 | %0 | %86 | %29 (eski uygulama), %0 (yeni) |
| Çarşı çerçeveler sekmesi açılınca | 117 kart, 31 MB | 10 kart, 8 MB | 1.170 kart, 242 MB | 10 kart, 8 MB |
| Çarşı'da gezip hediye kutusuna dönünce yeniden inen | 4,9 MB | 0 | 48,9 MB | 0 |
| Değişmemiş katalogun yeniden okunması | 186 KB | 0,1 KB | 1,8 MB | 0,1 KB |

¹ Hediyelerin ne sıklıkla gönderildiği varsayımdır (Zipf dağılımı); canlı sayılar okunmadı, sunucu kendisi sayar.

Yeni uygulama on kat katalogda önden 600 MB indirir; listenin altındaki bir klip ilk gerektiğinde iner.

### Çarşı'nın akıcılığı

Eski ve yeni kodun son kullanıcı derlemesi, bilgisayar tarayıcısında, işlemci dört kat yavaşlatılmış, 375×812 ekran,
aynı canlı katalog. Sayılar telefonun kendisi değildir; eski ile yeniyi kıyaslar.

| Çerçeveler sekmesi | Önce | Sonra | 10 kat: önce | 10 kat: sonra |
| --- | --- | --- | --- | --- |
| Çizilen kart | 128 | 24 | 1.154 | 24 |
| Ekran dururken | 5 kare/sn | 60 kare/sn | 2 kare/sn | 88 kare/sn |
| Normal kaydırma | 4 kare/sn | 33 kare/sn | ölçüm bitmedi (100 sn) | 38 kare/sn |
| Çok hızlı kaydırma | 5 kare/sn | 19 kare/sn | ölçüm bitmedi | 9 kare/sn |

Çok hızlı kaydırmada yeni satırlar o anda çizildiği için kart kısa süre geç görünebilir.

## Animasyonlu emoji eklenince

`TOOLS=<klasör> node scripts/emoji-stills.mjs` durağan resimleri yeniden çizer (klasörde `puppeteer-core` ve
`lottie-web`). Unutulursa `tests/fast-loading.test.ts` kalır. İlk karesi boş ya da yüzsüz olan üç emoji
`stills-at.json`'da ortadaki karesiyle çizilir.

## CDN (yapılmadı)

Dosyaları Cloudflare üzerinden dağıtmak şimdi önerilmiyor: Türkiye'den yanıt zaten 50 ms, geciken indirilen boyuttu.
Alan adının Cloudflare'e taşınmasını ister. Sunucunun aylık trafiği (Oracle'da 10 TB ücretsiz, yeni bir telefon 492 MB
indirir) dolmaya başlarsa ya da kullanıcılar başka bölgelere yayılırsa yeniden bakılır. Adresler değişmez dosyalar için
sürümlü ve bir yıl önbellekli olduğundan kod tarafında yapılacak iş yoktur.
