# Açılış Ekranı

Sahiplerin isteği (30 Kasım 2026): önemli etkinlikleri duyurmak ve tanıtmak için uygulama açılınca tam ekran bir afiş. Örnek olarak başka bir uygulamanın ekran kaydını gönderdiler; o kayıttaki kurgu alındı, içeriği değil:

1. Logo animasyonu biter.
2. Tam ekran afiş açılır. Üstünde isteğe bağlı olarak başlık, etkinlik günleri ve büyük bir geri sayım ("2 Gün") durur.
3. Sağ üstte "5 Atla" düğmesi her saniye bir azalır. Sıfırda ya da Atla'ya basınca ana sayfa açılır.
4. Afişe dokunmak, verilen yeri açar (bir etkinlik, sıralama, VIP…).

Sahiplerin kararı: afiş varsayılan olarak **her açılışta** gösterilir, isteyen Atla'ya basar.

Banner Yönetimi'nin ([`BANNER_YONETIMI.md`](BANNER_YONETIMI.md)) yanında durur: aynı ekip, aynı durumlar (Taslak, Yayında, Planlandı, Pasif, Süresi doldu), aynı "günde bir kez" sayımı.

## Panelde

**Duyuru ve etkinlik › Açılış Ekranı** (yetki: `app.notices`, Banner Yönetimi ve Duyurular'la aynı ekip).

- **Üstte:** şu an telefonlarda gösterilen afiş, telefon biçiminde. Atla sayacı canlı sayar.
- **Liste:** her afişin durumu, gösterim aralığı, süresi, günde kaç kez gösterildiği, bağlantısı ve son 7 günün görüntülenme, dokunma ve atlama sayısı. Aç/kapa, düzenle, kaldır.
- **Performans:** son 7, 30 ya da 90 günün sayıları, afiş afiş.
- **Yeni / düzenle** (pencerede canlı önizleme var):

| Alan | Kural |
| --- | --- |
| Başlık | 2–60 karakter. "Yazıları göster" açıksa afişin üstünde altın renkte görünür. |
| Etkinlik günleri | Başlangıç ve bitiş günü, isteğe bağlı. Başlığın altında "1.12.2026 – 26.12.2026" diye görünür. |
| Geri sayım hedefi ve yazısı | Boşsa sayaç yok. Doluysa ortada büyük sayı: bir günden fazla kaldıysa "N Gün", sonra "N Saat", sonra "N Dakika". Zamanı gelince sayaç kalkar. Yazı en çok 40 karakter (ör. "Başlangıca kalan"). |
| Geri sayımın yeri ve boyu | Önizlemede sayaç **tutulup sürüklenir** (ok tuşlarıyla da kayar, ortaya yaklaşınca ortalanır); telefonda görselin aynı noktasında durur, ekrandan taşmaz. "Eski yerine al" düğmesi geri döndürür. Boyu büyük ya da küçük (koyu zeminli kutu). Seçilmezse ortada ve büyük. Sahipler, 31 Aralık 2026: sayaç hep ortadaydı, görselin kendi "2027" yazısının üstüne biniyordu. 1.2.12 ve öncesi yalnız eski yerinde büyüğü çizebilir; başka seçimde o telefonlarda sayaç hiç görünmez, afiş temiz kalır. |
| Dokununca açılır | Bağlantı yok, Etkinlik Merkezi'nde bir etkinlik (numarasıyla), sıralamalar, Çarşı, VIP, Cüzdan, Görevler, Aile, Davet ya da uygulama içi bir yol. |
| Görsel | Hazır "Çok Yakında" afişi, hazır yazısız "Sahne" ya da yükleme. Yüklenen görsel dikey olmalı (telefon ekranı gibi, en iyisi 1080 × 1920). JPEG, PNG ya da WebP, en çok 5 MB, en az 540 piksel genişlikte, boy/en oranı 1,6 ile 2,45 arası. Sunucu dosyanın kendisinden ölçer. |
| Yazıları göster | Görselin kendi yazısı varsa kapatılır. Geri sayım yine görünür. |
| Ekranda kalma süresi | 3–15 saniye, varsayılan 5. Atla düğmesi bu sayıdan geri sayar. |
| Atla ne zaman çalışır | Hemen (varsayılan) ya da N. saniyeden sonra. O zamana kadar düğme soluk durur. |
| Günde kaç kez | Her açılışta (varsayılan) ya da bir telefonda günde 1, 2, 3, 5, 10 kez. Panelde değiştirilen afiş baştan sayılır. |
| Gösterim başlangıcı ve bitişi | Boşsa hemen ve süresiz. |
| Yayında | Yeni afiş kapalı gelir. |

Aynı anda birden çok afiş yayındaysa **en son yayına gireni** gösterilir (başlangıcı, yoksa ilk açıldığı an).

Görselde dikkat: telefonlar 9:16'dan uzun olduğu için afişin iki yanından biraz kesilir (1080 genişlikte yaklaşık 110'ar piksel). Önemli yazılar kenarlardan içeride olmalı. Sağ üst köşede Atla düğmesi durur.

## Hazır afişler

Test için sahiplerin istediği "Çok Yakında" afişi uygulamanın içinde (`app/assets/acilis/cok-yakinda.webp`): perdeli bir sahne, spot ışıkları, altın "ÇOK YAKINDA" yazısı, "Büyük bir etkinlik geliyor", ortada markanın kalbi.

"Sahne" aynı sahnenin yazısız hâlidir (`sahne.webp`). Başlık ve geri sayımla kullanılır: görsel hazırlamadan afiş yapılabilir.

Panelde önizlemeleri var (`web/img/intro/`). Tasarımın kaynağı `docs/acilis/poster.html`. Yanına Plus Jakarta Sans yazı dosyaları ve `assets/brand/logo.png` konup Chrome ile 1080 × 1920 ekran görüntüsü alınarak üretilir.

`180_intro_screens.sql` "Çok Yakında" afişini **yayında** ekler: her açılışta, 5 saniye, 31 Aralık 2026 23:59'a kadar. Sahipler panelden kapatır ya da yerine kendi afişlerini koyar.

## Uygulamada

- Afiş, logo animasyonu bittikten sonra açılır. Animasyon sürerken cevap ve görsel arka planda iner. Açılışı **hiç bekletmez**.
- Animasyon bittiğinde görsel hazır değilse (en çok 1,2 saniye daha beklenir) o açılışta afiş gösterilmez.
- Son cevap telefonda saklanır. Bir sonraki açılışta sunucu geç kalırsa saklanan afiş gösterilir. Sunucu "yayında afiş yok" derse saklanan da gösterilmez.
- Yalnız giriş yapmış ve sunucuya bağlı (canlı) uygulamada açılır. Bir açılışta bir kez gösterilir.
- Oturum o açılışta sonradan açıldıysa (yeni kayıt) gösterilmez.
- Bildirimden doğrudan bir odaya, aramaya ya da sohbete açılınca gösterilmez.
- Android'in geri tuşu Atla gibidir (Atla çalışmaya başladıktan sonra).
- Bağlantısı olan afişin altında "Ayrıntılar için dokun ›" yazar.

## Sayım

- Telefon afişi gösterince, afişe dokununca ve Atla'ya basınca bildirir (`POST /api/intro/seen`).
- Her kişi her afiş için günde bir kez görüntüleme, bir kez dokunma ve bir kez atlama sayılır. Sayılar günlük toplamdır (`intro_stats`), kişi bilgisi tutulmaz.
- "Günde bir kez" sunucunun belleğinde tutulur. Sunucu yeniden başlarsa aynı gün bir kişi bir kez daha sayılabilir.

## Eski APK

Eski uygulamalar `GET /api/intro`'yu hiç çağırmaz, afiş görmez. Hiçbir eski cevap değişmedi.

## Teknik

- **Sunucu:** `server/api/intro-screens.mjs`. Görselin biçim denetimi `intro-rules.mjs`'te.
  - Yönetici uçları: `GET/POST /api/admin/intro-screens`, `/toggle`, `/remove`, `/stats`.
  - Telefon uçları: `GET /api/intro`, `POST /api/intro/seen`.
  - Her yönetici işlemi `audit_events`'e yazılır (`intro.create|update|toggle|remove`).
  - Telefonların cevabı 30 saniye önbellekte tutulur (`INTRO_CACHE_MS`). Panelden bir değişiklik önbelleği hemen boşaltır.
- **Göç:** `180_intro_screens.sql` (`intro_screens`, `intro_stats`). Satırlar silinmez, kaldırılan afiş `removed_at` alır. `intro_screens` kişinin veri kopyasına girmez (yalnız hangi yöneticinin değiştirdiğini tutar; `my-data-tables.mjs`).
- **Göç:** `350_intro_countdown_spot.sql` (`countdown_x`, `countdown_y`: sayacın ortası, ekran yüksekliğinin binde biri olarak, x ekranın ortasından; ikisi boşsa eski yeri. `countdown_size`). Telefon hedefi `countdownAt`'ten okur; `countdownTo` yalnız eski yerinde ve büyükken doludur (eski uygulamalar için).
- **Yükleme türü:** `intro` (yalnız yönetici; `media.mjs` `KINDS`, `FILE_KEY`; panelde `UPLOADS`). Şirketin dosyasıdır, hesap silinince silinmez.
- **Uygulama:**
  - Kurallar: `src/lib/intro-screen.ts`.
  - Sunucu çağrıları: `src/lib/live/intro-screen.ts`.
  - Ekran: `src/components/intro-screen.tsx` (`app/_layout` içinde, giriş yapmış uygulamada).
  - Animasyonun bittiği an: `components/fx/intro` `whenOpeningOver`.
- **Panel:** `web/pages/app-intro.js`. Uçlar `server/app-admin.ts` `APP_ROUTES` içinde.

## Sonraki adımlar (bu işte yok)

Sahiplerin gönderdiği örnekte iki şey daha vardı; ayrı iş olarak önerildi:

1. **Ana sayfa ve sekme çubuğu teması:** etkinlik sürerken ana sayfanın üst bandı ve alt sekme çubuğu etkinliğin görseliyle süslenir. Açılış ekranına "temayı da uygula" seçeneği ve iki ek görsel (üst bant, sekme çubuğu) gerekir.
2. **Bildirim izni penceresi:** açılıştan sonra "Bildirim iznini açarsan önemli sosyal ve ödül bilgilerini kaçırmazsın!" penceresi (İptal / Onayla / Bir daha hatırlatma).
