# Oda süslemesi: arka planlar panelden (Mağaza › Oda arka planı)

Oda süslemesinin arka planları (ücretsizler `bg1`–`bg4` ve ücretli raf `rb-…`) artık panelden yönetilir. Panelde
**Hediye ve mağaza › Mağaza**'ya yeni bir sekme geldi: **Oda arka planı** (ayrı bir sayfa değil). Yetki: `app.shop`.

Oda süslemesinin genel kuralları (özel görsel, kapak, denetim) [`SUNUCU.md`](SUNUCU.md) › Oda süslemesi ve oda kapağı'nda.

## Panelde ne yapılır

- **Düzenle:** ad, fiyat (0 = ücretsiz), gün (0 = süresiz), satışta / satış dışı, sıra (yukarı / aşağı) ve resim.
  Ücretsiz arka planlarda fiyat yerine açıldığı oda seviyesi (Lv.1–15) değişir.
  Var olan ücretsiz arka planın seviyesi 1 Ocak 2027'den beri panel › Odalar ve oyunlar › Oda seviyeleri'nden değişir
  (orada taşınır ya da kapatılır); yenisi eklenirken ilk seviyesi burada seçilir. Aynı ekran "Kendi resmi ücretsiz arka
  plan" ve "Hareketli oda kapağı" haklarının seviyesini, seviye başına ücretsiz koltuk rengi sayısını da tutar.
- **Ekle:** kendi resmiyle yeni ücretli ya da ücretsiz arka plan (1080 × 1920 dikey önerilir; JPEG/PNG/WebP, en çok
  4 MB). Kimliği sunucu verir (`rbg…`).
- **Orijinale dön:** uygulamanın kendi arka planını derlenmiş haline döndürür; silinmişse geri getirir.
- **Sil:** onay penceresi ne olacağını söyler:
  - Arka planı alan herkesin **kullanılmamış kısmı** jeton olarak iade edilir: süresi başlamamış ya da süresiz olan
    alımın tamamı, süren alımın kalan gün oranı (aşağı yuvarlanır). Yalnız jetonla alınanlar iade edilir.
  - İade, alımda harcanan jetonların kanalı ve kilidiyle yeni jeton lotlarına yazılır; defter referansı
    `roombg:<hak>:iade` (sunucunun yaptığı, uygulama alamaz). Aynı silme iki kez iade etmez (ikinci silme 404).
  - Hak `kaldırıldı` nedeniyle geri alınır; arka plan onu gösteren odalardan kalkar (oda son ücretsiz süslemesine ya
    da tema görünümüne döner), odadakilere anında duyurulur.
  - Denetim kaydına (`app.room-bgs.delete`) kime ne kadar iade edildiği yazılır.

## Uygulama (yeni APK)

- Katalog `GET /api/catalog?roombg=1` → `roomBgs.items`: her arka planın adı, bölümü, fiyatı, günü (`null`: süresiz),
  seviyesi, satışta mı, resmi (`url`). Katalog sürümü (`v`) ve `/api/config` sürümü panelde her değişiklikte değişir.
- Süsleme ekranı (`GET /api/rooms/decor?bgs=2`) panelin adlarını, resimlerini ve sürelerini gösterir; süresizde
  "Süresiz", fiyatı 0 olanda "Al" yazar. Resim sunucudan çizilir; gelmezse uygulamanın kendi resmi çizilir.
- Alırken gösterilen fiyat ve gün gönderilir; değiştiyse jeton düşmez, ekran yeni fiyatı gösterir (`price_changed`).
- Bozuk ya da eksik girdi atlanır, uygulama çökmez (`app/src/data/room-bgs.ts`, `app/tests/room-bgs.test.ts`).

## Eski APK'lar

- Panelin **eklediği** arka planları hiç görmez (istek bayrağı yok → listelenmez).
- Uygulamanın kendi arka planlarını derlenmiş resimle görür; ad, fiyat ve gün sunucudan gelir. **Günü** panelde
  değiştirilen ücretli arka planı almaya çalışırsa jeton düşmez, **güncelleme iste** (`update_required`) cevabı alır:
  eski uygulama gösterdiği günü göndermez, ekranında hangi sürenin yazdığı bilinemez (sayfa açıkken gün değişmiş
  olabilir). Fiyatı değiştirilen arka planı ekranda gördüğü yeni fiyatla alır; eski fiyatı gönderirse jeton düşmez,
  yeni fiyat söylenir. Fiyat göndermeyen çok eski uygulama yalnız fiyatı ve günü derlenmiş haliyle aynı olanı alır.
- Süresiz yapılan (gün 0) ücretli arka plan eski uygulamanın rafında görünmez.
- Panelin eklediği ücretsiz bir arka planı gösteren odada eski uygulama tema görünümünü çizer.

## Kurallar

- Satış dışı bırakılan ücretsiz arka plan, onu zaten gösteren odalarda kalır; yeni oda seçemez.
- Satış dışı bırakılan ücretli arka planı alanlar süreleri bitene kadar kullanır.
- Ücretsiz arka plan silinince iade olmaz (alınmadı); odalardan kalkar.
- finance-sync silme iadelerini panele ayrıca göndermez (defterde `roombg:…:iade` olarak durur).

## Teknik

- Sunucu: `server/api/room-bgs.mjs` (katalog, panel uçları, silme ve iade), `room-decor.mjs`, migration
  `212_room_bgs.sql` (`room_bgs` tablosu, `revoked_why` için `kaldırıldı`), yükleme türü `roombgart` (`media.mjs`).
- Testler: `server/api/test/room-bgs.test.mjs`; para karışık testinde (`money-fuzz`) arka plan silme ve geri getirme.
- Panel: `web/pages/app-room-bgs.js`, `server/app-admin.ts` (`APP_ROUTES`, `UPLOADS.roombgart`).
