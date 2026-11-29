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

## Sahiplerin kararları (29 Kasım 2026)

1. **Çalışan haklar açık, olmayanlar "Yakında".** Şartname dışı "Yakında" haklar da kaldırılmadı; yapılana kadar
   "Yakında" yazmaya devam eder.
2. **Profil çerçevesi:** kademe çerçevesi panelden bağlanana kadar "Yakında"; bağlanınca kendiliğinden açılır.
3. **Yükseltme fiyatı:** bugünkü gibi. Üst kademe hemen başlar, alttakinin süresi işlemeye devam eder, mahsup yok.
4. **Yenileme fiyatı:** aynı; yenilemek aynı kademeyi aynı fiyata yeniden almak.
5. **Rütbe hediyeleri:** 10 hediyenin görseli ve jeton fiyatı sahiplerden; rütbe yalnız kilidi açar, hediye jetonla.
6. **Çeviri:** Google Cloud Translation, günlük üst sınırla.
7. **Oda arka planı ek jeton ücreti:** kapalı.
8. **Ziyaretler 30 gün saklanır;** gizlilik metnine yazıldı (`docs/yasal`, §5).
9. **Askıya alma:** askıdayken üyelik süresi işler, iade yok.
10. **Medya:** giriş müziği sesleri bizden (ekip üretir); çerçeve, mikrofon efekti ve giriş animasyonu panelden
    bağlanınca "Yakında" kalkar, bağlanana kadar "Yakında".
11. **Ziyaretçileri rütbe de görür** (şartnamedeki gibi; panelden tek tıkla kapatılabilir).
12. **Özel oda arka planı rütbeye ücretsiz** (Markiz 1, Dük 3 oda), ama yüklenen resimler denetlenmeye başlayınca
    açılır; o güne kadar "Yakında".
13. **Rütbe emojileri:** "Yakında".

Son durum ve birleştirme sırası: [`RUTBE_SON_RAPOR.md`](RUTBE_SON_RAPOR.md).
