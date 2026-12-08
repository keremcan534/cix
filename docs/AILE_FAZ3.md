# Aile — Faz 3 (gelişim ve görevler)

Şartnamenin 6–9, 11 ve 23. bölümleri: puan motoru, on aile seviyesi ve on kişisel seviye, görev merkezi, aile durumu.
Plan: [`AILE_SISTEMI_PLAN.md`](AILE_SISTEMI_PLAN.md); önceki fazlar: [`AILE_FAZ1.md`](AILE_FAZ1.md),
[`AILE_FAZ2.md`](AILE_FAZ2.md). Ekran görüntüleri: [`aile-faz3/`](aile-faz3/).

**Kapalı gelir.** Canlı ayarlar › Aile gelişimi › "Yeni aile seviyeleri ve görevler" 0 iken hiçbir puan yazılmaz,
seviye bugünkü gibi hediye gücünden gelir, Görevler eski ekranıyla açılır. 1 yapılınca aşağıdakilerin hepsi başlar.

## Ne değişti

**Puanlar.** Üç puan var. **Katkı puanı (AKP)**: üyenin kendi emeği; toplamı ve bu haftaki ayrı tutulur, başka
aileye taşınmaz. **Aile deneyimi (AXP)**: ailenin kalıcı seviyesi; her katkı puanı aileye 1'e 1 deneyim yazar
(katsayı panelden), ayrılanın katkısı ailede kalır. **Birlik puanı (ABP)**: yalnız ortak aile görevlerinden gelir.
Hiçbiri jetona, elmasa ya da paraya dönmez, satılmaz, devredilmez.

**Katkı nereden gelir (puan / günlük sınır, hepsi panelden değişir):**

| Kaynak | Puan | Günde en çok | Nasıl sayılır |
| --- | --- | --- | --- |
| Günlük ziyaret | 10 | 10 | Aile Merkezi ya da Görev Merkezi açılınca, günde bir |
| Geçerli sohbet mesajı | 5 | 25 | Aile sohbetinde en az 3 harf ve aynı kişinin bir önceki mesajını tekrar etmeyen mesaj |
| Aile odasında her 10 dakika | 10 | 60 | Sunucunun kendi oda kayıtlarından (bağlı odalar ve reisin odası), yalnız üyeyken geçen süre |
| Aile üyeleriyle sesli sohbet | 10 (5 dakika konuşma) | 30 | Oda sıralamasının dakikalık raporu; aynı odada başka bir aile üyesi varken |
| Görev tamamlama | görevin ödülü (20) | 100 | Ödül bir kez alınır |
| Aktif yeni üye kazandırma | 50 | 100 | Davetle ya da bağlantıyla gelen üye ilk 14 günde 50 katkıya ulaşınca, onu getirene |
| Farklı üyelerle etkileşim | 5 | 25 | Yanıt ya da @etiketle konuşulan her yeni kişi, günde bir kez |
| Hediye (her 1.000 jeton) | 5 | 50 | Kesinleşmiş hediyeler; kendine hediye sayılmaz |
| Etkinlik tamamlama | 30 | 60 | Etkinlikler Faz 5'te (Birlik Anıtı) gelir |

Sunucu sesi dinlemez, konuşma kaydedilmez; telefonun gönderdiği hiçbir sayı puana dönüşmez. Aynı olay iki kez puan
vermez (her hareket kaynağıyla bir kez yazılır).

**Seviyeler.** Aile: Yeni Yuva (0 / 30 kişi), Birlik (5.000 / 40), Güçlenen Aile (15.000 / 50), Köklü Aile (35.000 /
65), Büyük Aile (75.000 / 80), Saygın Aile (150.000 / 100), Seçkin Aile (300.000 / 125), Asil Aile (600.000 / 150),
Efsanevi Aile (1.200.000 / 200), Similar Hanedanı (2.500.000 / 250). Kişisel: Yeni Üye (0), Yol Arkadaşı (250),
Sadık Üye (750), Aile Dostu (1.500), Güvenilir Üye (3.000), Ailenin Gücü (6.000), Aile Muhafızı (12.000), Aile Onuru
(25.000), Aile Yıldızı (50.000), Aile Efsanesi (100.000). Kişisel seviye yetki vermez; profilde görünür. Adlar,
sınırlar ve kapasiteler Canlı ayarlar'dan değişir.

**Geçiş günü (sizin 4 numaralı kararınız).** Anahtar açıldığı an her aileye bir kez "başlangıç deneyimi" yazılır:
bugünkü üyelerini alacak en düşük seviyenin alt sınırı (45 üyeli aile 15.000 ile Lv.3 Güçlenen Aile'den başlar).
Bu kayıt puan hareketlerinde "Geçiş: başlangıç deneyimi" diye görünür ve panelden geri alınabilir. Kimse aileden
çıkarılmaz; kapasitesi aşılmış aile yalnızca yeni üye alamaz. Seviye düşerse duyurulmaz, yükselirse Aile Asistanı söyler.

**Görev Merkezi.** Görevler ekranı yerini Görev Merkezi'ne bırakır: ailenin seviyesi ve deneyim çubuğu, durum
(Çok Aktif / Aktif / Sakin / Hareketsiz), birlik puanı, kişisel seviyem ve bu haftaki katkım, bugün hangi kaynaktan
ne kadar kazandığım ve sınırlar, görevler (günlük, haftalık, ortak, özel dönem) ve son katkılarım. Bitmiş görevde
"Al" düğmesi çıkar; ödül bir kez. Başlangıç görevleri: Aile Merkezi'ne uğra, Ailene yaz (3 mesaj), Aile odasında 15
dakika, 3 farklı üyeyle konuş, haftada 120 dakika oda ve 30 mesaj; ortak: 10 üye odada 10'ar dakika (en az 5 üyeli
ailede), 15 üye sohbete yazsın. Bugünkü hediyeye dayalı günlük görevler yeni uygulamada yerini bunlara bıraktı.

**Aile durumu.** Son 7 günde üyelerin en az %60'ı aktifse Çok Aktif, %30'u Aktif, altı Sakin, hiç aktif üye yoksa
Hareketsiz. Durum tek başına seviyeyi düşürmez.

**Seviye düşüşü (8 Aralık 2026).** Canlı ayarlar › Aile gelişimi › "Puan kazanmayan ailenin seviyesi düşer" açıksa
(açık gelir: aile seviyeleri açıldığı gün düşüş de başlar, sonradan açmak sonra gelene haksızlık olur), aile 7 gün hiç aile deneyimi kazanmazsa 1 seviye düşer: deneyimi yeni seviyenin başlangıcına iner, Lv.1'in
altına inmez. Sayaç son kazanılan deneyimden, son düşüşten ya da geçişten başlar; bir puan bile sayacı sıfırlar. Düşüşten
2 gün önce Aile Asistanı aile sohbetine uyarı yazar, düşünce de söyler (ikisi de bildirimle; metinleri Aile Asistanı
ayarlarında). Düşüş puan hareketlerinde "Seviye düşüşü (puansızlık)" diye görünür, panelden geri alınabilir. Kimse
aileden çıkarılmaz; kapasitesi aşılan aile yalnız yeni üye alamaz. Gün, seviye ve uyarı süresi Canlı ayarlar'dan değişir.

**Panel › Aileler.** Aile penceresinde "Puanlar": seviye, deneyim, birlik puanı, geçiş tarihi; bütün puan hareketleri
(kim, kaynak, AKP/AXP/ABP); gerekçeli düzeltme (artı ya da eksi) ve geri alma. Geri alınan puan kişinin toplam
katkısından düşer; bu haftaki katkısından yalnız bu haftanın puanıysa düşer (5 Aralık 2026'ya kadar geçen haftanın
puanı da bu haftanınkinden düşüyordu). Aileler sayfasında "Görevler": görev ekle, değiştir, kapat. Her işlem denetim
kaydına yazılır.

## Eski uygulamalar

Aile listesinde ve Aile Merkezi'nde seviye ve kapasite eski alanlarla gelir (artık yeni değerler). Eski uygulamanın
Görevler ekranı ve sandıkları bugünkü gibi çalışır; yoklama ve görev satırları yalnız gösterimdir. Yeni alanlar
(deneyim, seviye adı, durum) yalnız yeni uygulamada okunur.

## Ayarlar ve geri alma

Hepsi Canlı ayarlar › Aile gelişimi'nde: açma anahtarı, katsayı, her kaynağın puanı ve günlük sınırı, geçerli mesajın
en az harfi, yeni üyenin aktif sayıldığı puan, durum sınırları, seviye tabloları. Anahtar kapatılınca seviye yeniden
hediye gücünden hesaplanır; yazılmış puanlar silinmez. Göç `148_family_growth` yalnız ekler.

## Bilerek bu fazda olmayanlar

Etkinlikler ve Birlik Anıtı (Faz 5), haftalık prestij ve Aile Mücadelesi (Faz 4), hile taraması (Faz 6). Aile
Asistanı'nın görev hatırlatması bu fazda yok.
