# Aile — Faz 5 (özgün ekosistem)

Şartnamenin 12, 17 ve 18. bölümleri: Aile Hazinesi, Birlik Anıtı ve koleksiyon. Önceki fazlar:
[`AILE_FAZ1.md`](AILE_FAZ1.md) … [`AILE_FAZ4.md`](AILE_FAZ4.md). Ekran görüntüleri: [`aile-faz5/`](aile-faz5/).

**Kapalı gelir.** Canlı ayarlar › Aile ekosistemi › "Aile Hazinesi, Birlik Anıtı ve koleksiyon" 0 iken hiçbiri
açılmaz ve eski haftalık sandıklar bugünkü gibi çalışır. Faz 3'ün yeni seviyeleri de açık olmalı.

**Sanat bekliyor.** Şartname bu fazın görsellerini (arma kütüphanesi, anıt aşamaları, aile çerçeveleri, sohbet
temaları, giriş efektleri) sizin çizimlerinizden istiyor; elimizde yok. Şimdilik her parça uygulamanın 3B ikonlarından
biri (ya da bir emoji) ve iki renkli bir geçişle çiziliyor; görseller gelince parça kataloğunda değiştirilir, kod
değişmez.

## Ne değişti

**Aile Hazinesi.** Ailenin birlik puanı (ortak görevlerden ve Birlik Anıtı'ndan) hazinede durur. Dört sandık var:
Bronz (100), Gümüş (300), Altın (700), Elmas (1.500 birlik puanı). Sandığı Aile Reisi ve Reis Yardımcısı açar (Aile
yetkileri › Hazineden sandık açma). Her sandık **şansa bağlı değil**: kendi listesinin sıradaki parçasını verir ve
sandığa basmadan önce içinden ne çıkacağı görünür. Puan yetmezse ya da listede parça kalmadıysa sandık açılmaz, puan
harcanmaz. Hazine para değildir: kimseye aktarılmaz, jetona ya da elmasa dönmez.

**Eski sandıklar kapanır (sizin 2 numaralı kararınız).** Anahtar açılınca ödül jetonu veren eski haftalık sandıklar
listelenmez; eski uygulama açmaya çalışırsa "Uygulamayı güncelle" cevabı alır, jeton verilmez. Anahtardan önce açılmış
bir sandığın cevabı kaybolup istek yeniden gelirse o açılışın cevabını alır (jeton ikinci kez verilmez).

**Koleksiyon.** Ailenin parçaları (rozet, çerçeve, sohbet teması, madalya) ve kişinin parçaları (unvan, madalya).
Nereden gelir: aile seviyesi (Lv.2 rozet, Lv.3 ve Lv.6 çerçeve, Lv.4 ve Lv.8 sohbet teması, Lv.10 Hanedan rozeti),
kişisel seviye (Lv.3 ve Lv.7 unvan, Lv.10 madalya), haftanın ilk üçü (7 günlük "Haftanın Ailesi"), Aile Mücadelesi
galibiyeti (madalya), Birlik Anıtı aşamaları (süreli rozet ve tema, tamamlayınca madalya), sandıklar ve yönetimin
kampanyaları. Ailenin parçalarını Reis ve yardımcı takar (Aile yetkileri › Aileyi düzenleme); kişi kendi parçalarını
kendisi takar. Takılı çerçeve Aile Merkezi'ndeki armayı çevreler, rozet adın yanında görünür, sohbet teması aile
sohbetinin arka planını renklendirir; profilde ailenin ve kişinin taktıkları da gelir. Aileden ayrılan kişinin o
aileden kazandığı parçalar "kalıcı" işaretliyse (unvan ve madalyalar) onunla kalır, değilse yeni ailesinde takılmaz.

**Birlik Anıtı.** Her ay beş aşamalı bir anıt: Temel Taşı (500), Birlik Sütunları (1.500), Aile Mührü (3.500), Işık
Kulesi (7.000), Birlik Anıtı (12.000 puan). Puan, üyelerin o ay birlikte yaptıklarından dakikada bir hesaplanır: aile
odasında dakika, geçerli mesaj, farklı kişilerle konuşma, günlük ziyaret, görev ve her gün gelen her üye. **Hediye ve
jeton anıtı yükseltmez.** Her aşama bir kez deneyim ve birlik puanı yazar (300/20 → 3.000/250), parçasını verir,
sohbete haber düşer; uygulama aşamayı her üyeye bir kez kutlama animasyonuyla gösterir. Aşama ödülleriyle birlikte
yazılır: ödül yazılamazsa (bağlantı kopması, sunucunun yeniden başlaması) aşama da görünmez ve sonraki dakikalık sayım
yeniden dener, bir ailenin hatası diğerlerinin ödülünü durdurmaz (Aralık 2026). Anıt her ay baştan kurulur;
kazanılanlar kalır.

**Aile Merkezi.** Yeni ekosistem açıkken kısayollarda "Hazine" ve "Birlik Anıtı" (Davet ve Uyum Köşesi yerine;
davet Üyeler'de, Uyum Köşesi sohbetin kısayolunda).

**Panel › Aileler.** Koleksiyon kataloğu (parça ekle, değiştir, aç/kapat; tür, kaynak, koşul, süre, kalıcılık,
görsel ve renkler), aile penceresinde ailenin ve üyelerinin parçaları, gerekçeyle parça verme ve geri alma (takılıysa
çıkar; kişi parçası üyenin 12 haneli ID'siyle) ve Birlik Anıtı ayları. Her işlem denetim kaydına yazılır. Süresi biten
parça takılı kalmaz: dakikalık sayımda çıkar.

## Eski uygulamalar

Eski uygulama hazineyi, anıtı ve koleksiyonu görmez; aile ekranları bugünkü gibi açılır. Anahtar açıkken eski
sandıklar listelenmez ve açılamaz (güncelle cevabı).

## Ayarlar ve geri alma

Canlı ayarlar › Aile ekosistemi: anahtar, dört sandığın birlik puanı, anıtın aşama puanları, deneyim ve birlik puanı
ödülleri; Aile yetkileri › Hazineden sandık açma. Parçalar panelin koleksiyon kataloğundan. Anahtar kapanınca sandık,
anıt ve koleksiyon kapanır, eski haftalık sandıklar geri gelir; kazanılan parçalar silinmez. Göç `170_family_ecosystem`
yalnız ekler (146–149 ve 170–171 Aile'nin; 150–159 diğer oturumların).

## Bilerek bu fazda olmayanlar

Kapak, oda teması, giriş efekti ve emoji türleri katalogda var ama şimdilik takılmıyor: görselleri ve odaya giriş
akışı sizin sanatınızla gelecek. Etkinlik takvimi (Etkinlik Merkezi'nin aile etkinlikleri) ayrı bir iş.
