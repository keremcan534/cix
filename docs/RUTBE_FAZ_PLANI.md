# Rütbe şartnamesi: faz planı ve sahiplerin kararları

Faz 0 (durum matrisi, [`RUTBE_DURUM_MATRISI.md`](RUTBE_DURUM_MATRISI.md)) ve Faz 1 (merkezi motor,
[`RUTBE_MOTORU.md`](RUTBE_MOTORU.md)) yapıldı. Her faz kendi taslak PR'ında gelir; bir ayrıcalığın "Yakında" yazısı
yalnız sunucu, uygulama, yetki, kota, süre bitimi, panel ve testleri bitince kalkar.

## Sonraki fazlar

| Faz | İçerik | Bağımlılık |
| --- | --- | --- |
| 2. Kimlik ve prestij (yapıldı, taslak PR) | Önce: uygulama kendi rütbesini sunucudan okusun (`/api/ranks/me/privileges`; bugün telefonda kalıyor). Rütbe ekranı motordan beslensin. Rozet (profil, kart, koltuk, oda mesajı, DM, aile, sıralama; gizleme), kullanıcı adı stili, Rütbeliler sekmesi, profil kartı, "Rütbe Ayrıcalıklarım" ekranı. Seviye ayarlarındaki rozet / çerçeve / giriş hakları motora taşınır. | Kademe rozet ve kart tasarımları (rozet görselleri var). |
| 3. Animasyon ve koleksiyon (giriş kuralları ve Rütbe Hediyeleri altyapısı yapıldı, taslak PR; emoji, çerçeve ve mikrofon efekti medya bekliyor) | Giriş animasyonu (sunucu kontrolü, 60 sn bekleme, oda sahibi sınırı), mikrofon efekti, Rütbe Emojileri sekmesi (gönderimde sunucu kontrolü ve oran sınırı), Rütbe Hediyeleri (rütbe kilidi; fiyat jetonla), R5 kataloğu, profil çerçevesi. | 20 emoji, 10 hediye, 5 çerçeve, 5 mikrofon efekti, giriş animasyonları; hediye fiyatları. |
| 4. Profil ve sohbet (balon, tema, profil bandı ve ışığı, ziyaretçi geçmişi yapıldı, taslak PR; hareketli profil fotoğrafı bekliyor) | Hareketli profil fotoğrafı (sunucuda güvenli çözümleme ve moderasyon), profil arka planı ve animasyonu, mesaj balonu (DM ve aile), sohbet teması, ziyaretçi geçmişi (rütbeye 3/7/15/30 gün). | Yükleme doğrulaması (dosya içi), tasarımlar. |
| 5. Oda ve aile (karşılama mesajı yapıldı, taslak PR; diğerleri bağımlılık bekliyor, [`RUTBE_MOTORU.md`](RUTBE_MOTORU.md)) | Dinamik oda kapağı (atama ve kota), özel oda arka planı, karşılama mesajı (sistem mesajı), giriş müziği, oda ve aile çevirisi, Aile arması, kişiselleştirilmiş giriş efekti (onay kuyruğu). | Çeviri sağlayıcısı, lisanslı sesler, Aile sistemi. |
| 6. Satın alma yaşam döngüsü (bildirimler ve alım önizlemesi yapıldı, taslak PR) | Yenileme ve yükseltme önizlemesi, bitişe 7 gün / 3 gün / 24 saat kala ve bitince bildirim, süresi biten atamaların geri dönmesi. | Yükseltme kararı (aşağıda). |
| 7. Doğrulama ve yayın | Gerçek cihaz testleri (SVGA/MP4 sesi Android ve iOS), performans, regresyon, özellik bayraklarıyla kademeli açılış. | Test telefonları. |

## Sahiplerin kararı gereken konular (önerimle)

1. **Ekranda kalan, şartnamede olmayan "Yakında" haklar.** Jeton hediye et (para aktarımı, hukuk), Dolu odaya girme
   ve Yayın engelleme (şartname §38 yasaklıyor), Gizli oda girişi (moderasyonu zorlaştırır): **kaldıralım.** Binekler,
   Odada rütbe koltuğu, Ülke dolaşımı, Sıralamada gizemli kimlik, Aile gizliliği: sonra karar.
2. **"Profil çerçevesi" ekranda açık görünüyor ama rütbeye özel çerçeve yok.** Çerçeveler gelene kadar **"Yakında"
   yapalım** (Faz 2'nin ilk işiyle birlikte).
3. **Yükseltme fiyatı.** Bugün üst kademe hemen başlar, alttakinin süresi aynı anda işlemeye devam eder (üst kademe
   biterken alttakinin günü kalmışsa ona dönülür), kalan değer mahsup edilmez. Önerim:
   **bugünkü gibi kalsın** (kullanıcıya böyle anlatıldı, para hesabı basit). Mahsup isterseniz yöntemi siz onaylayana
   kadar canlı tahsilat açılmaz.
4. **Yenileme fiyatı.** Bugün yenileme = aynı kademeyi aynı fiyata yeniden almak. Önerim: **aynı kalsın**.
5. **Rütbe hediyeleri.** 10 hediyenin (ve R5 kataloğunun) görseli ve jeton fiyatı sizden. Rütbe yalnız kilidi açar,
   hediye yine jetonla gönderilir, elmas dönüşümü bugünkü gibi.
6. **Çeviri sağlayıcısı.** Hangisi ve aylık bütçe? Önerim: Google Cloud Translation ile başlamak, günlük toplam üst
   sınırla. Sağlayıcı gelene kadar çeviri "Yakında" kalır.
7. **Özel oda arka planı ek ücreti.** Önerim: **kapalı kalsın** (şartnamenin varsayılanı).
8. **Ziyaretçi geçmişi 30 gün.** Bugün ziyaretler 7 gün saklanıyor; Dük için 30 gün olunca saklama süresi uzar.
   Önerim: 30 güne çıkaralım ve gizlilik metnine yazalım.
9. **Askıya alma.** Yönetim bir kişinin rütbe ayrıcalıklarını askıya aldığında üyelik süresi işlemeye devam ediyor
   (iade gerekmez). Önerim: böyle kalsın.
10. **Medya ve lisanslı sesler.** Tasarımcıdan beklenen dosyalar Faz 0 belgesinin sonunda listeli.
11. **Ziyaretçileri kim görür.** Daha önce "kimin baktığını yalnız Abonelik görür, Rütbe açmaz" kararı vardı;
    şartname ise Vikont ve üstüne ziyaretçi geçmişi veriyor. Faz 4 şartnameye göre yapıldı (Vikont son 3 günü, Kont
    ve üstü haftayı görür). Abonelik değerini korumak isterseniz panelde Rütbe Ayrıcalıkları › "Profil ziyaretçi
    geçmişi" tek tıkla kapatılır. Önerim: şartnamedeki gibi açık kalsın.
12. **Özel oda arka planı rütbeye ücretsiz mi?** Bugün odaya kendi resmini koymak süreli, ücretli bir ürün (Oda
    süslemesi). Şartname R4'e 1, R5'e 3 odada veriyor. Önerim: rütbeye ücretsiz verelim ama yükleme moderasyonu gelene
    kadar açmayalım.
13. **Rütbe emojileri.** Emojiler telefondan telefona gidiyor, sunucu gönderimi göremiyor; şartname sunucu denetimi
    istiyor. Önerim: rütbe emojileri sunucudan geçen oda mesajı olarak gönderilsin (ayrı bir iş).

Son durum ve birleştirme sırası: [`RUTBE_SON_RAPOR.md`](RUTBE_SON_RAPOR.md).
