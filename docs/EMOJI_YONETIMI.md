# Emoji yönetimi (Yönetim › Emojiler)

Emoji panelinin çıkartma paketleri ve çıkartmaları uygulama güncellemesi olmadan panelden yönetilir. Uygulamayla gelen 16
paket ve 200 çıkartma değiştirilebilir ve orijinaline döner; yöneticiler kendi paketlerini ve çıkartmalarını da ekler.
Sunucu: `server/api/emoji.mjs` (tablolar `070_emoji_packs.sql`, uygulamanın listesi `server/api/stickers.mjs`), uygulama:
`app/src/lib/emoji-live-core.ts` (katalogdan okuma), `app/src/lib/live/emoji-live.ts` (ekranlar için),
`app/src/components/ReactionArt.tsx` (resimler).

## Ne değişir

**Paket** (Duygular, Müzik, Eğlence, VIP, Penguen…):

| Alan | Not |
| --- | --- |
| Ad | 2–24 karakter; iki paket aynı adı taşımaz (eski uygulama paketi adıyla satın alır) |
| Fiyat | 0–1.000.000 jeton; 0 ücretsiz. Ücretsiz paket fiyat alınca mağazada satılır, satılan paket 0 olunca herkese açılır |
| VIP seviyesi | 0–15; fiyatı 0 olan paket yalnız VIP ile açılır (VIP paketi gibi), fiyatlı pakette mağaza VIP'i denetler |
| Rafta / Kapalı | Kapalı paket emoji panelinden ve mağazadan kalkar; gönderilmiş çıkartmaları mesajlarda çizilmeye devam eder |
| Sıra | Paketlerin sırası (emoji panelinin sekmeleri ve mağaza) |

**Sahne** (2 Aralık 2026): sahiplerin 28 animasyonu (7'si iki kişilik). Ücretsiz başlar, yalnız odada ayrı sekmededir ve yalnız mikrofonda oturan
gönderir; gönderenin fotoğrafının üstünde bir kez, sonuna kadar oynar (`app/src/lib/stage-emoji.ts`). Art arda en az 3 sn
beklenir. Eski APK bunu görmez.

- **Ücretliye çevirmek:** paketi fiyatlamak hepsini satılık yapar. Bazılarını satmak için **Yeni paket › Sahne paketi** açılır,
  fiyatı yazılır, animasyonlar o pakete taşınır. Paket odadaki emoji panelinde kendi sekmesinden alınır (Çarşı'da durmaz);
  alan kalıcı kullanır. Sahne animasyonu yalnız başka bir Sahne paketine taşınır; pakete yalnız Lottie eklenir. VIP sınırı,
  açma/kapama, ad, sıra ve dosya değiştirme öbür paketler gibidir.
- **Dans ve müzik:** dans edenler sekiz (kültürel danslar on altı) çizilmiş pozdur (`components/stage-dancer.tsx`), odadaki sesin vuruşunda poz değiştirir. Ses yalnız dans sürerken telefonda ölçülür
  (`lib/live/beat.ts`), kaydedilmez, gönderilmez. Müzik yoksa dakikada 120 vuruşla oynar. Çalma listesi için telefonda
  mikrofon izni gerekir. Oda küçültülünce ya da üstüne tam ekran bir pencere (Oyun masası, Oda Ayarları) açılınca
  dansçı olduğu pozda durur ve ses ölçümü de durur; oda yeniden görününce dans sürer (yeni APK).
- **Boyut:** fotoğrafın en çok 1,4 katı, kendi yerinden taşmaz (yan mikrofonun üstüne binmez).
- **İki kişilikler** (Çak Beşlik, Ritim Düeti, Bir Çayımı İç, Barışalım mı, Kahkaha Bulaşıcıdır, Halay Çek, Horon Çek): başlatan bekler (8 sn), mikrofondakilerde "Karşılık ver" çıkar, ilk cevap veren
  eşleşir; kimse vermezse yalnız biter (`lib/stage-emoji.ts`, oda sinyali `duet`). Karşılık vermek ücretsizdir.
- Bir animasyonun sahibi olmak telefonda denetlenir (öbür çıkartmalar gibi); satın alma ve fiyat sunucudadır.

**Penguen** (3 Aralık 2026): satışta (fiyatı paneldeki; ilk hâli 150 jeton). 24 çıkartmanın hepsi dokuz çizilmiş pozdur
(`components/sprite-sticker.tsx`); mikrofonda ve emoji panelinde Sahne boyunda çizilir (`lib/stage-emoji.ts isBigArt`), çalma
süresi ve yeri (oda, sohbet) değişmedi. Yeniden "Yakında" yapmak ya da fiyatını değiştirmek Yönetim › Emojiler'dendir. Daha
eski APK eski çizimi gösterir; emoji panelinde "Yakında" yazar, Çarşı'dan alınır.

Hamle odanın kendi paketidir (her çıkartması mikrofonlarda bir şey yapar): fiyat alamaz, ona çıkartma eklenmez.

**Çıkartma:** ad (1–24), emoji (yazı satırlarında ve resmin çizilemediği yerde görünür), resim, paketi (başka pakete
taşınabilir), rafta / kapalı, paketteki sırası.

**Resim:** saydam PNG ya da WebP (kare, 96–1024 px, önerilen 256 × 256) ya da **Lottie animasyonu** (JSON, en çok 10 sn,
resimleri dosyanın içinde), en çok 1 MB. Lottie telefonda Duygular gibi oynar; web sürümü emojisini gösterir. Dosya
bilgisayardan seçilir ya da bağlantısı yapıştırılır (`POST /api/admin/emoji/fetch`, hediyelerdeki **Bağlantıdan dosya**
kurallarıyla).

**Yeni paket** listenin başına, **yeni çıkartma** paketinin sonuna eklenir. Kimlikler `ep1`, `es2`… biçimindedir.

**Orijinaline dön:** uygulamanın paketi ya da çıkartması (ya da tek bir alanı) uygulamadaki haline döner; yüklenen resim
depodan silinir. Sırası, istenmedikçe yerinde kalır.

**Silme:** yalnız yöneticinin eklediği. Alınmış paket de silinir (4 Aralık 2026): alan herkese ödediği jeton iade edilir
ve haber gelir; gönderilmiş çıkartmalar mesajlarda görünmeye devam eder. Silme sürerken paket alınamaz ("şu an
güncelleniyor", jeton düşmez); o an ödemesi süren alım beklenip o da iade edilir, silindikten sonraki alım reddedilir.
Sahne ayarı sonradan değiştirilebilir (yalnız kendi paketiniz; Sahne için paketteki bütün çıkartmalar Lottie olmalı). Silinen çıkartma, gönderildiği mesajlarda emojisi ve adıyla görünür.

**Rütbe Emojileri** (16 Aralık 2026) burada yönetilmez: 20 hareketli emoji, Rütbe'nin kendi sekmesi; ayrıntı
[`RUTBE_MOTORU.md`](RUTBE_MOTORU.md) › Rütbe emojileri ve hediyeleri. Katalogda kapalı bir paket olarak (`rutbe`, `off`)
listelenir ki sunucunun emoji listesini okuyan eski APK'lar gelen bir Rütbe emojisini resmiyle çizsin; hiçbir panelde
sunulmaz, satılmaz.

## Telefona nasıl gider

- `GET /api/catalog?emoji=1` `emoji: { packs, gone }`: bütün paketler sırasıyla, her biri çıkartmalarıyla. Uygulamanın kendi
  resmi olan çıkartmada adres yoktur; değiştirilen ya da yöneticinin çıkartmasında `art: { url, kind: 'image' | 'lottie' }`.
  Kapatılanlar `off: true` ile listede kalır (çizilmeleri için), silinen yönetici çıkartmaları `gone` listesindedir.
- Katalog ve `/api/config` sürümüne (`v`) `emojiRev()` eklenir: bir değişiklikten sonra telefonlar kataloğu yeniden okur.
- Bu değişikliği taşıyan APK'dan itibaren emoji paneli, mağaza, paket sahipliği, mikrofondaki ve mesajlardaki çıkartmalar
  sunucunun listesini kullanır. Daha eski APK kendi derlenmiş paketlerini gösterir: yeni paket ve resimleri görmez.
- **Mağaza:** paket `pack-<id>` olarak buradaki fiyatla satılır (`economy.mjs` `sellable`). Eski uygulama paketi derlenmiş
  adı ve fiyatıyla alır (`/api/wallet/spend`, "Çıkartma paketi: Eğlence"): fiyat yükseldiyse "uygulamayı güncelle" der, jeton
  düşmez; düştüyse düşük fiyattan alır.

## Uçlar

| Uç | Ne yapar |
| --- | --- |
| `GET /api/admin/emoji` | Bütün paketler ve çıkartmalar; uygulamanınkilerin uygulamadaki değerleri (`original`), değişenler (`changed`), paneldeki resmi (`picture`: uygulamanın resmi `art/stickers/`, Lottie'de yok), kaç kişinin aldığı (`owners`), kurallar (`limits`) |
| `POST /api/admin/emoji/packs` `{name, price, minVip?, enabled?}` | Yeni paket |
| `POST /api/admin/emoji/packs/update` `{id, …}` | Paket (uygulamanınki de) |
| `POST /api/admin/emoji/packs/reset` `{id, fields?}` | Uygulamanın paketi orijinaline (`name`, `price`, `minVip`, `enabled`, `sort`) |
| `POST /api/admin/emoji/packs/delete` `{id}` | Kimsenin almadığı yönetici paketi, çıkartmalarıyla |
| `POST /api/admin/emoji/packs/order` `{ids}` | Paketlerin sırası |
| `POST /api/admin/emoji/stickers` `{pack, name, emoji?, art, artLink?, enabled?}` | Yeni çıkartma (`art`: önce `stickerart` olarak yüklenen dosya) |
| `POST /api/admin/emoji/stickers/update` `{id, …}` | Çıkartma (uygulamanınki de; `art: null` uygulamanın resmine döner) |
| `POST /api/admin/emoji/stickers/reset` `{id, fields?}` | Uygulamanın çıkartması orijinaline (`pack`, `name`, `emoji`, `enabled`, `sort`, `art`) |
| `POST /api/admin/emoji/stickers/delete` `{id}` | Yöneticinin çıkartması |
| `POST /api/admin/emoji/stickers/order` `{pack, ids}` | Bir paketin çıkartma sırası |
| `POST /api/admin/emoji/fetch` `{url}` | Bağlantıdan resim (PNG, WebP, Lottie JSON) |

Hepsi yönetici ister ve finans panelinden çağrılabilir (`panel.mjs` `PANEL_ROUTES`); her değişiklik `audit_events`'e
(`emoji.pack_*`, `emoji.sticker_*`, `emoji.fetch`) önce/sonra ve panel kullanıcısının adıyla yazılır.

## Saklama

`emoji_packs` ve `emoji_stickers` (070): uygulamanın paketi ya da çıkartması kimliğiyle bir satırdır, her boş sütun
"uygulamadaki gibi" demektir ve satır hiç silinmez (katalog sürümü yalnız artar). Yöneticinin paketi ve çıkartması kendi
satırıdır; silinen satır `deleted_at` ile kalır. Uygulamanın paket listesi sunucuda `stickers.mjs`'tedir;
`app/tests/server-catalog.test.ts` iki tarafın aynı kalmasını denetler. Paneldeki resimler: `server/api/art/stickers/`
(`python3 server/api/tools/panel-art.py`).

## Testler

- Sunucu: `server/api/test/emoji.test.mjs` (panel ve katalog, ad ve fiyat değişikliği ve mağaza, eski uygulamanın alışı,
  ücretsiz/satılık/kapalı paket ve VIP, yeni paket ve PNG/Lottie çıkartma, resim kuralları, uygulamanın çıkartmasını
  değiştirme ve taşıma, sıra, silme ve `gone`, bağlantıdan resim, yetki, denetim kaydı).
- Uygulama: `app/tests/emoji-live.test.ts` (katalogdan okuma, sıra ve kapatma, yönetici paketi, taşınan çıkartma, bozuk
  kayıtlar, emoji paneli sekmeleri, kopya), `app/tests/server-catalog.test.ts` (iki listenin aynılığı).
