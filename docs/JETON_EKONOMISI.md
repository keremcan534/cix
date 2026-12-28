# Jeton Ekonomisi ve Satış Tahmini

Sahipler, 28 Aralık 2026: yönetim panelinde, gerçek jeton kayıtlarından çalışan analiz sayfası. Yeri: **Para › Jeton ve
ödemeler › Analiz › Jeton Ekonomisi ve Satış Tahmini**. Hiçbir şey yazmaz, tablosu ve migration'ı yoktur, uygulamada bir
şey değişmez. Tasarım kararları: [`superpowers/specs/2026-12-28-jeton-ekonomisi-design.md`](superpowers/specs/2026-12-28-jeton-ekonomisi-design.md).

Kod: `server/api/coin-economy.mjs` (okuma, saklama, uç), `coin-economy-rules.mjs` (hareketin türü, günler, ortalamalar),
`coin-forecast.mjs` (tahmin). Panel: `web/pages/coin-economy.js`, `web/bar-chart.js`. Testler: `test/coin-economy*.test.mjs`,
`test/coin-forecast.test.mjs`, panelde `tests/jeton-ekonomisi.test.ts`.

`GET /api/admin/economy/analysis?from=&to=` yöneticiye açıktır. Panelde `reports.view` ister, ajans kullanıcısı göremez.
Seçim yoksa son 30 tam gün ve bugün; en eski gün 90 gün öncesidir.

## Kim sayılır

Coins Bank (şimdi ya da eskiden toptan stok almış hesaplar), yönetici ve test hesapları (Canlı ayarlar › `test_ids`, ekip
test hesapları, duman testi) dışındaki herkes. Sayfa kaç hesabın dışarıda kaldığını yazar. Silinen hesabın geçmişi kalır.

## Sözler

| Söz | Ne |
|---|---|
| Satın alınan | Google Play, App Store, web mağazası, Coins Bank'ın kişiye satışı, parası ödenmiş yönetim yüklemesi. Hediyesi, sonradan iade edilen satış ve geri alınan yükleme hariç (yüklemenin bir parçası geri alındıysa kalanı sayılır). Tutar: mağaza alımında liste fiyatı (kesinti düşülmemiş), Coins Bank satışında gelir olarak kaydedilen tutar |
| Brüt harcama | Hesaptan harcanan her jeton |
| Net tüketim | Brüt − iade edilen harcama − geri kazanılan (oyunlar ve Şanslı hediye) |
| Hediye | Tüketimdir: jeton biter, karşıya elmas geçer. Jetonun jeton olarak el değiştirmesi (Coins Bank satışı) tüketim değil, satın almadır |
| Bonus ve ücretsiz | Ödeme karşılığı olmayan jeton, kaynağıyla. Satın almaya karışmaz |
| Satın alınan ÷ net tüketim | 1'in üstü: alınan jeton tüketilenden çok. Bonus ve elmastan çevrilen jeton orana girmez; bu yüzden 1'in altı, ellerdeki jetonun azaldığı anlamına gelmeyebilir |
| İade | İade edilen satış, geri alınan yükleme ve geri alınan bonus, gerçekleştikleri günün ayrı satırlarıdır. Harcama iadesi tüketimden düşülür |
| RTP | Oyunda kazanılan ÷ (oynanan − iptal edilen tur). Rüzgâr Gülü'nün eşya ödülleri jeton olmadığı için girmez. Şanslı hediye ayrı yazılır |
| Aktif | Son 14 günde jetonu hareket eden |
| Stok süresi | Aktiflerin bakiyesi ÷ günlük net tüketim: hiç satış olmazsa jetonun biteceği süre |
| Alım öncesi bakiye | Kişinin satın almadan hemen önceki jetonu |

Biten gün Türkiye saatiyle gece yarısı kapanır. **Bugün hiçbir ortalamaya girmez**; önceki 7 günün aynı saatine kadarki
ortalamasıyla karşılaştırılır. Oranların ortalaması, toplamların oranıdır.

"Jeton hesabı tutuyor mu?" kartı başlangıç bakiyesi + giren − çıkan = bitiş bakiyesi eşitliğini gösterir. Türü tanınmayan
bir hareket ya da tutmayan bir hesap varsa kart uyarır. **Jeton hareket ettiren yeni bir özellik** `coin-economy-rules.mjs`
içine türüyle eklenir; `test/money-fuzz.test.mjs` tanınmayan türde kırılır.

## Tahmin

"Şu an"dan başlayan 24, 48, 72 saat ve 7 gün. Geçmiş de aynı saatte biten 24 saatlik parçalara bölünür, yarım gün girmez.

- Daha önce alan herkes için: alım sıklığı, son alımından beri geçen süre, bakiyesinin alım yaptığı seviyeye inip
  inmeyeceği, son iki günde jeton oynatıp oynatmadığı, genelde aldığı tutar. Benzer durumdakilerin geçmişte gerçekten ne
  yaptığından düzeltilir.
- İlk kez alacaklar: son 7 geçmiş günün her birinden sonraki aynı sürede ilk kez alanların ortalaması.
- **Geçmişte ne kadar tuttu:** her geçmiş gün, yalnız o andan önceki kayıtlarla yeniden tahmin edilir ve gerçekleşenle
  karşılaştırılır (sonradan iade edilen satış iki tarafta da yoktur). Yanında "düz 7 günlük ortalama" ile sapma da yazar; düz ortalama daha iyiyse sayfa uyarır.
- **Aralık:** 10 seferin 8'inde gerçekleşenin içinde kalması beklenir; geçmiş sapmalar büyükse genişler.
- **Veri yetersizse sayı yok.** 24 saat 21, 48 saat 22, 72 saat 23, 7 gün 27 tam gün ister; ayrıca en az 30 alım, 10
  ödeyen ve 10 tekrar alım. Neyin eksik olduğu ve kaç gün sonra açılacağı yazar.

Kampanya, tatil ve reklam gibi olacakları bilmez. Ana paneldeki "Gidişata göre tahmin" ayrı ve daha kaba bir hesaptır, kalır.

## Bilinen sınırlar

- Kayıtlar 5 Aralık 2026 sıfırlamasıyla başlar. Daha önce ödeyen biri, sıfırlamadan sonraki ilk ödemesinde "yeni" görünür.
- Kabul bekleyen bağ isteğinde ya da cevap bekleyen ücretli mesajda tutulan jetonun satışı iade edilirse, o jeton iade
  değil tüketim görünür (kayıtta ayrı hareketi yoktur). Çok seyrektir.
- Excel, bildirim ve kampanya tahmini yoktur.

## Yük

Biten günler sunucunun belleğinde tutulur; yalnız bugün ve bakiyeler 10 dakikada bir okunur (`COIN_ECONOMY_CACHE_MS`). Aynı
anda bir okuma yapılır. İlk okuma 12 saniyeyi (`COIN_ECONOMY_WAIT_MS`) aşarsa sayfa kaç günün okunduğunu gösterip bekler. Okuma yarıda kalırsa
sebebi yazar ve bir dakika yeniden denenmez; son bir saatin sayıları varsa onlar gösterilir.
Denemede 830 bin hareketli 23 gün 1,6 saniye, 240 bin hareketli 90 gün 2,1 saniye sürdü; sonraki açılışlar birkaç
milisaniyedir. Kayıt çok büyürse günlük özet tablosuna geçilir.
