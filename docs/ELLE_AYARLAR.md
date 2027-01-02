# Panelden elle değişen kurallar

Sahiplerin isteği (19 Kasım 2026): "her şeyde elle değişiklik yapabilelim". Uygulamanın içine yazılı kalan sayılar
adım adım finans panelinin **Canlı ayarlar** sayfasına taşınıyor. Canlı ayarlar'da her değişiklik önizleme cümlesiyle
gelir, sebep ister, kimin değiştirdiği kayda geçer ve geri alınabilir. Boş bırakılan (null) ayar varsayılana döner.
Panel ayarları sunucudan okur: yeni bir ayar panel güncellemesi olmadan görünür.

## Zaten panelde olanlar

Mesaj, arama ve eşleşme fiyatları; kalp seviyeleri; hediyeler (fiyat dahil, bağ hediyeleri de), mağaza, emojiler;
Seviye ve VIP; Çevir kuru; para çekme sınırları; ödüller; API oyunları; oda süslemesi; patron koltuğu; yetkilisiz oda;
etkinlikler; otomatik mesaj; Oda roketi (hedefler ve ödüller, kendi sayfasında); aile çekim sınırı ve aileden ayrılma
bekleme süresi.

## Destek yapay zekâsı (2 Aralık)

Canlı ayarlar › Destek: `support_ai_on` (kapalı gelir), `support_ai_total_usd` (190, yalnız düşürülür) ve
`support_ai_daily_usd` (5; 1–20). Açmak ya da yükseltmek ikinci onay ister. Ayrıntı:
[`DESTEK_YAPAY_ZEKA.md`](DESTEK_YAPAY_ZEKA.md).

## 1. adım (19 Kasım): Bağlar, Koruma

| Grup | Ayar | Varsayılan |
| --- | --- | --- |
| Bağlar | Çift bağı: kişi başına en fazla | 1 |
| Bağlar | Aile bağları (Kardeş, Bacı, Ağabey, Abla, Yenge, Enişte): türü başına en fazla | 1000 (Güncelleme 7'den önce 3) |
| Bağlar | Kanka bağı: kişi başına en fazla | 1000 (Güncelleme 7'den önce 5) |
| Bağlar | Bekleyen istek: en fazla | 1000 (23 Aralık 2026'dan önce 10) |
| Bağlar | İsteğe cevap süresi | 3 gün |
| Bağlar | Bağ bitince bekleme (aynı kişi, aynı tür) | 7 gün |
| Bağlar | Sohbetten günlük bağ puanı: en fazla | 10 |
| Bağlar | Hediyesiz gece düşen puan (`bond_drop_pct`) | %10 |
| Bağlar | Hediyesiz gece en az düşen puan (`bond_drop_flat`) | 10 puan |
| Bağlar | Hediyesiz kalan bağ biter (`bond_idle_end_days`; 0: hiç bitmez) | 30 gün |
| Bağlar | Bitmeden önce uyarı (`bond_idle_warn_days`; 0: uyarı yok) | 3 gün |
| Bağlar | Seviye basamakları (`bond_levels`, Lv1–Lv20, 20 sayı, ilki 0; değişikliği iki kez sorar) | 0, 10, 30, 60, 100, 200, 400, 700, 1200, 2000, 3000, 4500, 6500, 9000, 12000, 16000, 21000, 27000, 35000, 45000 |
| Koruma | Hediye: 1 koruma puanı için jeton (8 Ara) | 250 jeton |
| Koruma | Günlük en az puan (8 Ara) | 6 puan |
| Koruma | Gece düşüşü (8 Ara; 0 olunca koruma biter) | 8 puan |
| Koruma | Koruma listesi: en fazla kişi | 50 |
| Koruma | Eşik: en fazla (8 Ara; Yankı'dan bağımsız) | 200 puan |
| Koruma | Eşik değiştirme aralığı | 7 gün |

- Bu adımdaki oda çantası ayarları, çanta 30 Kasım 2026'da silinince Canlı ayarlar'dan kalktı.
- **Değişiklik sonrakinden başlar:** kurulmuş bağ, bekleyen istek (cevap süresi) ve konmuş eşik kendi
  değeriyle sürer. Gece düşüşü ve bitiş sayıları bir sonraki geceden geçerlidir. Seviye basamakları değişince herkesin
  seviyesi yeni basamaklarla hesaplanır; seviyesi değişen bağın iki tarafına ilk hediyesinde ya da gece işinde
  SimilarClub Sistem bildirimi gider (Güncelleme 7, [`BAGLAR.md`](BAGLAR.md)).
- **Eski APK'lar:** sunucu yeni kuralı uygular. Bağlar ve Koruma yazılarındaki sayıları (3 gün, %10…) eski APK kendi içinden yazar; yeni APK katalogdan
  (`/api/catalog` `guard`, `bonds`) okur.

## 2. adım (19 Kasım): Aile

| Grup | Ayar | Varsayılan |
| --- | --- | --- |
| Aile görevleri | Her görevin puanı (sohbete mesaj, odada kalma, yeni üyeye hediye, yoklama, odada hediye, Çift hediyesi, sohbette hediye) | 1, 1, 3, 1, 2, 2, 2 |
| Aile görevleri | Aile odasında kalma: hedef | 15 dakika |
| Aile görevleri | Hediye görevleri: kaç jetonda bir puan (odada, Çift, sohbette) | 500, 350, 400 |
| Aile sandıkları | Her sandığın haftalık hedefi (Ahşap, Yeşil, Mavi, Kırmızı) | 10.000, 25.000, 50.000, 80.000 |
| Aile sandıkları | Her sandığın jetonu | 20, 50, 50, 100 |
| Aile sandıkları | Sandık için en az katkı | 1 |
| Aile | Her temanın aile seviyesi (Gece Moru, Kızıl Ay, Zümrüt Orman, Gece Mavisi, Altın Saray, Galaksi) | 1, 1, 4, 7, 10, 13 |

- **Sandık ödülü** normal jetondur (2 Ocak 2027'den beri hediyede de mağazada da harcanır); sandık başına en çok 1.000. İki katından fazla
  artış ya da yarıya düşüş ikinci onay ister.
- **Görev değişikliği** o günün ilerlemesine de uygulanır: sunucu puanları her açılışta yeniden sayar.
- **Eski APK'lar:** sandık hedefi ve jetonu, görev hedefi ve ilerlemesi sunucudan gelir, doğru görünür. Görev puanı
  (+1 puan) ve tema kilidi eski APK'da kendi değeriyle görünür; sunucu yeni kuralı uygular (tema reddedilirse nedeni
  yazılır). Yeni APK ikisini de sunucudan alır.
- **Panelde değişmeyenler:** aile kurma ücreti (500 jeton: eski APK'lar kendi fiyatını gösterir, ayrı bir iş ister) ve
  aile seviyesine göre haftalık bonus oranı (yalnız tahmin olarak gösteriliyor, ödemesi sizin kararınız).

## 3. adım (19 Kasım): Oda seviyeleri ve profil rozetleri

> 1 Ocak 2027: bu bölümdeki seviye ayarlarının hepsi panelde tek ekrana taşındı: Odalar ve oyunlar › Oda seviyeleri
> (docs/SEVIYE_AYARLARI.md).

| Grup | Ayar | Varsayılan |
| --- | --- | --- |
| Oda seviyeleri | Mikrofon izni: oda seviyesi | Lv.4 |
| Oda seviyeleri | Patron koltuğu: oda seviyesi | Lv.3 |
| Oda seviyeleri | Odanın yasaklı kelimeleri: en fazla | 30 |
| Oda seviyeleri | Lv.1 … Lv.15 oda: en fazla kişi | 50, 100, 200, 300, 500, 600, 800, 1.200, 1.350, 1.500, 1.750, 2.000, 2.500, 3.000, 5.000 |
| Profil rozetleri | Haftanın Yıldızı: haftanın ilk kaçı | 3 |
| Profil rozetleri | Cömert Kalp: farklı kişiye hediye | 10 |
| Profil rozetleri | Sosyal Kelebek: arkadaş sayısı | 20 |
| Profil rozetleri | Oda Efsanesi: oda seviyesi | Lv.10 |
| Profil rozetleri | Yükselen Yıldız: Yankı seviyesi / ilk kaç gün | Lv.5 / 30 gün |

- **Kişi sınırı en çok 5.000:** tek sunucu yoğun bir 200 kişilik odayı taşır ([`YUK_TESTI.md`](YUK_TESTI.md)).
  Sınırları yükseltmek sunucuyu büyütmeyi gerektirebilir.
- **Eski APK'lar:** sunucu yeni seviyeleri ve sınırları uygular. Oda ayarlarındaki kilitler ve "Lv.X sınırı" yazısı
  eski APK'da kendi değeriyle görünür; yeni APK katalogdan (`rooms`) okur. Rozetleri sunucu verir, her APK doğru
  gösterir.
- **Zaten panelde:** Cömertlik ve Yankı seviye eşikleri (Seviye ayarları).
- **Panelde değişmeyenler:** profil listeleri (burç, etiket, dil, ülke) ve profil formunun sınırları: uygulama
  bunları kendi içinden gösterir, yeni seçenek eski APK'da seçilemez; ayrı bir iş ister.

## Profil izleri (19 Kasım)

| Grup | Ayar | Varsayılan |
| --- | --- | --- |
| Profil izleri | Profil izi süresi (saat) | 24 saat |

Kaka gibi iz bırakan bir hediyenin izi alıcının profil fotoğrafında bu kadar kalır (izi temizleyen hediye gelirse daha
önce gider); en çok 168 saat. Hediyenin panelde kendi süresi varsa o geçer. Konmuş izlerin bitişi değişmez. **0: profil
izleri kapalı**: Kaka ve Su düz hediye olur, hiçbir iz görünmez (acil durdurma). Hangi hediyenin iz bıraktığı ya da
temizlediği Hediyeler sayfasında, hediyenin kendi ayarıdır. Ayrıntı: [`PROFIL_IZLERI.md`](PROFIL_IZLERI.md).

## Ajans statüsü (19 Kasım)

Aday ajans / aktif ajans kuralının sayıları (20 yayıncı, 10 × 10 USD kazanan, 20 altında adaya düşme, aylık 5 yeni
yayıncı, şart tutmazsa 5 puan düşüş, 90 gün pasif yayıncı) Canlı ayarlar › **Ajans statüsü**'nde. Ayrıntı:
[`AJANS_STATUSU.md`](AJANS_STATUSU.md).

## Dans Pisti (Aralık 2026)

| Grup | Ayar | Varsayılan |
| --- | --- | --- |
| Dans Pisti | Dans Pisti açık (`dance_on`; 1 açık, 0 kapalı) | 0 |
| Dans Pisti | 2. / 3. / 4. / 5. seviye (`dance_level_2` … `dance_level_5`) | 2.000 / 10.000 / 40.000 / 100.000 jeton |
| Dans Pisti | Seviye düşme süresi (`dance_drop_minutes`) | 10 dakika |

Kapatınca pist bütün odalardan birkaç saniyede kalkar, çalan müzik sürer. Ayrıntı: [`DANS_PISTI.md`](DANS_PISTI.md).

## Kazanç duyurusu (14 Aralık 2026)

Panelde: Hediye ve mağaza › Hediyeler › Kazanç duyurusu.

| Grup | Ayar | Varsayılan |
| --- | --- | --- |
| Kazanç duyurusu | Kazanç duyurusu (1 açık, 0 kapalı) | 1 |
| Kazanç duyurusu | Kazanç duyurusu: Şanslı en az kat | 50 |
| Kazanç duyurusu | Kazanç duyurusu: Şanslı en az kazanç | 10.000 jeton |
| Kazanç duyurusu | Kazanç duyurusu: oyunlar (1 açık, 0 kapalı) | 1 |
| Kazanç duyurusu | Kazanç duyurusu: oyunda en az kazanç | 10.000 jeton |
| Kazanç duyurusu | Kazanç duyurusu: oda roketi (1 açık, 0 kapalı) | 1 |
| Kazanç duyurusu | Kazanç duyurusu: roket en az seviye | 1 |
| Kazanç duyurusu | Kazanç duyurusu: Şanslı kazancını görmek için Cömertlik seviyesi | 2 |
| Kazanç duyurusu | Kazanç duyurusu: Şanslı kazancını görmek için Yankı seviyesi | 2 |
| Kazanç duyurusu | Kazanç duyurusu: oyun kazancını görmek için Cömertlik seviyesi | 6 |
| Kazanç duyurusu | Kazanç duyurusu: oyun kazancını görmek için Yankı seviyesi | 6 |

- Büyük Şanslı ve oyun kazançları ile patlayan oda roketleri bütün odalarda küçük bir bantla duyurulur. Test
  hesaplarının kazançları duyurulmaz. Odanın kendi Şanslı şeridi ayrıdır (Şanslı hediye ayarı › Duyuru çarpanı).
- Görme seviyesi (15 Aralık 2026): Şanslı kazancını Cömertlik ya da Yankı 2, oyun kazancını 6 ve üstü görür; kazanan,
  onaylı ajans sahipleri ve yönetici (admin) hesapları seviyesiz görür; moderatörler seviyeye tabidir. Roket bandında seviye yok.
  Ayrıntı: [`HEDIYE_YONETIMI.md`](HEDIYE_YONETIMI.md) › Kazanç duyurusu.

## Global hediye (19 Kasım, Güncelleme 7 madde 12)

| Grup | Ayar | Varsayılan |
| --- | --- | --- |
| Global hediye | Global hediye: en düşük fiyat | 300.000 jeton |
| Global hediye | Global hediye: iki duyuru arası (saniye) | 10 |
| Global hediye | Global hediye: animasyon bütün odalarda (1 açık, 0 kapalı) | 1 |

- **En düşük fiyat:** Hediyeler'de "Global" kutusu yalnız bu fiyattan itibaren işaretlenir. Yükseltirseniz altında kalan
  global hediyeler duyurulmaz (işaretleri durur, fiyat sınıra çıkınca yine duyurulur). İki katından fazla artış ya da
  yarıya düşüş ikinci onay ister.
- **Aralık:** bütün odalara en çok bu kadar saniyede bir duyuru gider; beklerken aynı kişinin aynı kişiye aynı hediyesi
  tek duyuruda toplanır (×3). 0: beklemeden.
- **Eski APK'lar:** duyuruyu hiç almaz; yalnız yeni APK gösterir. Ayrıntı: [`HEDIYE_YONETIMI.md`](HEDIYE_YONETIMI.md) ›
  Global hediye.
