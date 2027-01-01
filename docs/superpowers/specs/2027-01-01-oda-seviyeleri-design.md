# Oda seviyeleri ekranı: tasarım

**İstek (sahipler, 1 Ocak 2027):** Oda seviyeleri rehberindeki her ayrıntı panelden elle eklenip çıkarılabilsin: hangi seviyede ne açılır, ne verilir. Ekranın görünüşü sahiplerce onaylandı. Aynı gün istenen yenilikler: daha çok mikrofon düzeni, Nişan ve Balo, oda resmine ve kartın tamamına çerçeve, Seviye kutlaması, Lv.8'de kendi resmi ücretsiz arka plan, ücretsiz koltuk renkleri, hareketli kapak, yeni arka planlar, Lv.10'da 2, Lv.11'de 3, Lv.12'de 4, Lv.13–15'te 5 Süper Yönetici.

## Hedefler
- Tek ekran; kaydetmeden önce kaç odanın kaybettiği, kazandığı görünür; geçmiş ve geri alma.
- Yayından sonra hiçbir şey kendiliğinden değişmez: varsayılanlar bugünün canlı davranışıdır, yenilerin hepsi Kapalı gelir.
- Kimse mikrofondan ya da odadan atılmaz; kimsenin oda seviyesi değişmez.

## Hedef dışı
- 1 jeton = 1 XP, sahip ve yetkilinin dolu odaya girmesi, "Sade" teması: sabit. Kamera sayısı açık video düzenlerinden çıkar.
- Yeni etkinlik teması.

## Yollar
1. **Her değer bugünkü yerinde kalır, üstüne birleşik bir uç konur (seçilen).** Tek değer tek yerde; eski okuyanlar çalışmaya devam eder; kayıt tek işlemde olur.
2. Bütün değerleri yeni bir belgeye taşımak. Okuyan her yeri ve eski uygulamayı değiştirmek gerekir; iki yerde durma riski var.
3. Değerleri Canlı ayarlar'a tek tek eklemek. Yüze yakın ayar; taşıma, ekleme ve toplu önizleme olmaz.

## Eski uygulama
1.2.13 yeni düzenleri çizemez: gereken sürüm 1.2.14 olana kadar sunucu onları açtırmaz. Kapatma bilgisi yeni alanlarda gider; eski uygulamanın okuduğu sayılar 1–15 kalır.
