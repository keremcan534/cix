# Aile — Faz 4 (rekabet ve sıralama)

Şartnamenin 10, 16 ve 23. bölümleri: haftalık prestij, sıralama listeleri, haftanın ödülleri ve Aile Mücadelesi.
Önceki fazlar: [`AILE_FAZ1.md`](AILE_FAZ1.md), [`AILE_FAZ2.md`](AILE_FAZ2.md), [`AILE_FAZ3.md`](AILE_FAZ3.md). Ekran görüntüleri: [`aile-faz4/`](aile-faz4/).

**Kapalı gelir.** Canlı ayarlar › Aile rekabeti › "Haftalık sıralama ve Aile Mücadelesi" 0 iken sıralama eskisi gibi
(Keşfet'in haftalık listesi) görünür ve mücadele açılamaz. Faz 3'ün yeni seviyeleri de açık olmalı (prestij onların
günlük sayımlarından hesaplanır).

**Rekabet kapalıyken sıralama: haftalık aile puanı (sahipler, 21 Aralık 2026).** Aileler sekmesi ve Keşfet › Haftanın
artık haftanın jetonuna göre değil, aile puanına göre dizilir; tek büyük gönderen aileyi taşımasın diye. Her üye bu
hafta (aileye katıldığından beri): hediye gönderdiyse ya da aile sohbetine yazdıysa **10 puan**; her **250 jeton
hediye 1 puan, en çok 20**; her **5 geçerli mesaj 1 puan, en çok 10** (silinmemiş, Aile gelişimindeki en az harf
kadar). Ailenin puanı üyelerinin toplamı, dakikada bir sayılır (`family_stats.points`, göç `312_family_rank_points`).
Rakamlar Canlı ayarlar › Aile rekabeti › "Rekabet kapalıyken: haftalık aile puanı"ndan değişir. Aile özetindeki
haftalık sıra ve Aile Asistanı'nın haftalık özeti de puana göre. Eski uygulama listeyi kendisi jetona göre dizdiği
için yeni sürüme kadar jetonla görünür.

## Ne değişti

**Haftalık prestij (100 üzerinden, dakikada bir, bütün aileler tek seferde):**

| Parça | Puan | Nasıl |
| --- | --- | --- |
| Aktif üye | 20 | Haftada bir şey yapan farklı üye sayısı / hedef (20) |
| Aktivite oranı | 15 | Aktif üye / üye sayısı (küçük ailede en az 5 sayılır) |
| Görevler | 20 | Alınan görev ödülü / (üye × 5) |
| Sosyal etkileşim | 15 | Geçerli mesaj + farklı kişiyle konuşma / hedef (300) |
| Oda aktivitesi | 10 | Aile odalarında üye-dakika / hedef (3.000) |
| Devamlılık | 10 | Geçen hafta aktif olanlardan bu hafta da gelenlerin oranı |
| Hediye | 10 | Logaritmik: 500.000 jeton tamamını verir; çok fazlası fark yaratmaz |

VIP ya da ajans puan vermez. Bütün hedefler panelden değişir.

**Hafta kapanışı.** Her Pazartesi 00:00'da (Türkiye) haftanın prestiji ve sırası saklanır; ilk üç aileye bir kez
deneyim (3.000 / 2.000 / 1.000), kalıcı prestij (300 / 200 / 100) ve "Haftanın Ailesi" rozeti yazılır, ailenin
sohbetine haber düşer. Aile Asistanı'nın haftalık özetindeki sıra artık prestije göre.

**Sıralama ekranı.** Ailemin bu haftaki prestiji, yedi parçanın çubukları, sıram, geçen haftası, toplam prestij ve
rozetler. Listeler: Haftanın, Ayın, Yükselen (geçen haftaya göre; 14 günden eski aileler), Yeni (son 30 gün), En
Aktif, En Başarılı Görev, Ülkende, Genel (toplam deneyim). Her listede ilk 50 ve benim ailem. Liste 30 saniyede bir
yenilenir (her açılışta yeniden hesaplanmaz). Ülkende listesi profildeki ülkelerden birini (TR, AZ, DE, NL, CY) alır;
başka bir değer gelirse ailenin kendi ülkesi gösterilir (Aralık 2026: uydurma ülke adlarıyla sunucunun belleği
şişirilemesin diye).

**Aile Mücadelesi.** Reis ya da Reis Yardımcısı (Aile yetkileri › Aile Mücadelesi) başka bir aileyi Aile ID'siyle 1, 3
ya da 7 günlük mücadeleye davet eder. Karşı ailenin yetkilisi kabul ederse ertesi gün 00:00'da başlar; 48 saat cevap
gelmezse davet düşer. Bir aile aynı anda tek mücadelede olur. Puan, iki ailenin üyelerinin o günlerde yaptıklarından
canlı hesaplanır: oda dakikası, sohbet, farklı kişilerle konuşma, alınan görevler, aktif üyeler ve hediye — hediye
toplamın en çok %10'u olabilir. Bitince kazanana 2.000 deneyim, 100 prestij ve "Mücadele galibi" rozeti, diğerine
300 deneyim (berabere: ikisine de) bir kez yazılır. Başlamadan iki aile de iptal edebilir; başladıktan sonra yalnız
yönetim durdurur. Bitişten sonraki 24 saat içinde iki aile de itiraz yazabilir; yönetim panelden "Sonuç geçerli" ya
da "Geçersiz say" der (geçersizde ödüller geri alınır: deneyim, prestij, rozet ve Aile Faz 5'in "Mücadele Galibi"
madalyası, takılıysa çıkar; ailenin geçerli başka bir galibiyeti varsa madalya onunla kalır). Bahis, jeton ya da para
yoktur.

**Panel › Aileler › Mücadeleler.** Bütün mücadeleler (itiraz edilenler üstte), iki tarafın puan dökümü, itiraz metni
ve kimin yazdığı (ad, 8 haneli ID); karar ve durdurma gerekçeyle, denetim kaydına yazılır.

## Eski uygulamalar

Eski uygulamanın Aile sıralaması ve Keşfet listesi bugünkü gibi çalışır. Mücadele ve prestij yalnız yeni uygulamada.

## Ayarlar ve geri alma

Canlı ayarlar › Aile rekabeti: anahtar, prestij hedefleri, küçük aile sınırı, ilk üçün ödülleri, mücadele ödülleri,
hediye payı (en çok %10), itiraz süresi; Aile yetkileri › Aile Mücadelesi. Anahtar kapanınca sayım durur; saklanan
haftalar ve rozetler kalır. Göç `149_family_compete` yalnız ekler.

## Bilerek bu fazda olmayanlar

Mücadele türleri (oyun başarıları, ortak oda etkinliği) şimdilik tek puan tablosunda; ayrı türler ve sezonlar ileride.
Rozetlerin görseli Faz 5'teki koleksiyonla gelir (şimdilik adıyla görünür).
