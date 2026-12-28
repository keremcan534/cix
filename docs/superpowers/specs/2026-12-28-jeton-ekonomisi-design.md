# Jeton Ekonomisi ve Satış Tahmini: tasarım

**İstek (sahipler, 28 Aralık 2026):** yönetim panelinde, gerçek kayıtlardan çalışan bir analiz sayfası: 16 metrik, 3/7/14
günlük ortalamalar, güven aralıklı ve geçmişte sınanmış satış tahmini, hepsi telefonda okunan grafiklerle. Taslak resmi
ve tanımlar onaylandı ("evet"), hediye tüketim sayılır.

## Tanımlar

- **Sayılan hesaplar:** Coins Bank (bugün ya da eskiden toptan stok almış), yönetici ve test hesapları (Canlı ayarlar ›
  test_ids, ekip test hesapları, duman testi hesapları) dışındaki herkes. Silinen hesabın geçmişi kalır.
- **Satın alınan:** Google Play, App Store, web mağazası, Coins Bank'ın kişiye satışı, parası ödenmiş yönetim yüklemesi.
  Paketin yanındaki hediye jeton bonustur. Deneme alımı sayılmaz.
- **Brüt harcama:** hesaptan harcanan her jeton. **Net tüketim** = brüt − iade edilen harcama − geri kazanılan (API
  oyunları ve Şanslı hediye).
- **Hediye tüketimdir** (jeton biter, karşıya elmas geçer). Jetonun jeton olarak el değiştirmesi yalnız Coins Bank
  satışında olur; o da tüketim değil, satın almadır.
- **İade edilen satış ve geri alınan yükleme** hiçbir günün satışına, orana ya da tahmine girmez.
- **Ayrı satırlar:** mağaza iadesi (geri alınan jeton), bonus ve ücretsiz (kaynağıyla), elmastan çevrilen.
- **Aktif:** son 14 günde jeton hareketi olan. **Stok süresi** = aktiflerin bakiyesi ÷ günlük net tüketim (hiç satış
  olmazsa). **RTP** = kazanılan ÷ (oynanan − iptal edilen tur).
- **Biten gün:** Türkiye günü bitince. Bugün ortalamaya girmez; önceki 7 günün aynı saatine kadarkiyle karşılaştırılır.
  Oranların ortalaması toplamların oranıdır (günlük oranların ortalaması değil).

## Tahmin

"Şu an"dan başlayan 24/48/72 saat ve 7 gün; geçmiş de aynı saatte kesilen pencerelerdir, yarım gün hiç girmez.

- **Her ödeyen için:** alım aralığı (kendi geçmişi, azsa herkesinkine yaklaştırılır), son alımından beri geçen süre,
  bakiyesinin alım eşiğine o süre içinde inip inmeyeceği, son iki günde jeton oynatıp oynatmadığı, genelde aldığı tutar.
  Benzer durumdakilerin geçmişte gerçekten ne aldığından bir katsayı öğrenilir (az örnekte genele yaklaştırılır).
- **İlk kez alacaklar:** son 7 geçmiş gün için, o andan sonra ilk kez alanların ortalaması.
- **Kendini düzeltme:** son 14 geçmiş tahmin gerçekleşenden genelde az ya da çok çıktıysa düzenli alanların toplamı o
  oranda düzeltilir (ilk denemede büyük alıcılar eksik tahmin ediliyordu).
- **Geçmiş sınaması:** her geçmiş gün için yalnız o andan önceki kayıtlarla yeniden tahmin edilir. Sapma = |fark|
  toplamı ÷ gerçekleşen toplamı; yanında düz 7 günlük ortalamanın sapması.
- **Aralık:** 10 seferin 8'i. Modelin kendi belirsizliği, geçmiş sapmalar gerektiriyorsa genişletilir.
- **Veri yetersiz:** 14 gün öğrenme + 7 sınama penceresi (24 sa 21, 48 sa 22, 72 sa 23, 7 gün 27 tam gün), en az 30 alım,
  10 ödeyen ve 10 tekrar alım yoksa sayı verilmez, neyin eksik olduğu yazılır.

## Yollar

1. **Sunucu hesaplar, panel çizer (seçilen).** `GET /api/admin/economy/analysis`; biten günler bellekte tutulur (kayıt
   yalnız eklenir), canlı veritabanına her açılışta tüm geçmiş okutulmaz. Tablo ve göç yok.
2. Günlük özet tablosu: yeniden başlatmada hızlı, ama kişi kişi yeni bir tablo (veri kopyası, silme, sıfırlama) demek;
   geçmiş 23 günken gereksiz. Kayıt büyürse buna geçilir.
3. Panelin kendi defterinden: orada bakiye ve oyun hareketi yok; metriklerin yarısı çıkmaz.

## Parçalar

- `server/api/coin-economy-rules.mjs`: hareketin türü (SQL), günler, ortalamalar, dağılımlar. Saf.
- `server/api/coin-forecast.mjs`: tahmin ve sınaması. Saf.
- `server/api/coin-economy.mjs`: salt okunur sorgular, önbellek, uç.
- Panel `web/pages/coin-economy.js` + `web/bar-chart.js`; `GET /api/app/economy/analysis` (`reports.view`, ajans
  kullanıcısı göremez).

## Yok

Excel, bildirim, kampanya tahmini. Uygulamada değişiklik yok. Ana paneldeki "Gidişata göre tahmin" kalır.
