# Varlık kaynakları

Uygulamada kullanılan görsellerin, seslerin, yazı tipinin ve kütüphanelerin nereden geldiğini kayıt altına alır. Mağaza yayınından önce her satırın "Durum" sütunu "doğrulandı" olmalı (bkz. [YAYIN_HAZIRLIGI.md](YAYIN_HAZIRLIGI.md) madde 13).

## 1. Sahne fotoğrafları (`app/assets/bg/`)

`app/src/components/fx/scenes.ts` ve a88a234 numaralı commit, bu on fotoğrafın Unsplash'ten, ücretsiz Unsplash Lisansı ile alındığını ve 900×1600 boyutuna kırpıldığını söylüyor. Fotoğraf başına bağlantı ya da fotoğrafçı adı kaydedilmemiş, dosyaların EXIF bilgisinde de kaynak yok.

| Dosya | Kaynak | Fotoğrafçı | Durum |
| --- | --- | --- | --- |
| `sahne-aile.jpg` | Unsplash (bağlantı yok) | bilinmiyor | kaynak doğrulanmalı |
| `sahne-ana-sayfa.jpg` | Unsplash, [Milky way and mountains reflected in a serene lake](https://unsplash.com/photos/milky-way-and-mountains-reflected-in-a-serene-lake-HUYPJupBvwE) (26 Kasım 2026'da indirildi, 2400×1600'ün ortasından 900×1600 kesildi; Unsplash Lisansı: ticari kullanım serbest, kaynak gösterme zorunlu değil) | Pascal Debrunner | doğrulandı |
| `sahne-cuzdan.jpg` | Unsplash (bağlantı yok) | bilinmiyor | kaynak doğrulanmalı |
| `sahne-giris.jpg` | Unsplash (bağlantı yok) | bilinmiyor | kaynak doğrulanmalı |
| `sahne-kesfet.jpg` | Unsplash (bağlantı yok) | bilinmiyor | kaynak doğrulanmalı |
| `sahne-magaza.jpg` | Unsplash (bağlantı yok) | bilinmiyor | kaynak doğrulanmalı |
| `sahne-mesajlar.jpg` | Unsplash (bağlantı yok) | bilinmiyor | kaynak doğrulanmalı |
| `sahne-seviye.jpg` | Unsplash (bağlantı yok) | bilinmiyor | kaynak doğrulanmalı |
| `sahne-vip.jpg` | Unsplash (bağlantı yok) | bilinmiyor | kaynak doğrulanmalı |

Yapılacak: her fotoğrafı Unsplash'te bulup bağlantısını ve fotoğrafçısını tabloya yazmak. Bulunamayan fotoğraf kendi çekimimiz ya da lisansı belli bir görselle değiştirilmeli. Unsplash Lisansı atıf istemez ama kaynak kaydı ileride doğabilecek bir itirazda tek kanıtımız olur.

## 2. Yapay zekâyla üretilen görseller

Aşağıdaki görseller yapay zekâ araçlarıyla bu proje için üretildi. Yayından önce kullanılan aracın ticari kullanım koşulları okunmalı, üretim tarihi ve hesap bilgisi saklanmalı.

| Varlık | Araç | Commit (tarih) | Not |
| --- | --- | --- | --- |
| `assets/brand/logo.png` (marka işareti) | Sahiplerin 2026-11-19'da gönderdiği yeni logo (araç yazılmalı) | 2026-11-19 | Lacivert kareden şeffaf işaret olarak çıkarıldı (parlama yumuşak saydamlık). Uygulama ikonları `scripts/app-icons.py` ile bu dosyadan üretiliyor. Önceki logo: ChatGPT, d62c790 (2026-11-01). |
| `assets/art/` (185 ikon, 192 px) | ChatGPT | 5ec27cc (2026-10-28) | |
| `assets/icons/` | ChatGPT | 3ba3278 (2026-10-26) | Tek bir üretilmiş paftadan kesildi. |
| `assets/frames/` (profil çerçeveleri) | ChatGPT | 2858a8f (2026-10-26) | |
| Hediyeler, efektler, tepkiler | ChatGPT | 54a5e65 (2026-10-27) | [GORSEL_URETIM_LISTESI.md](GORSEL_URETIM_LISTESI.md) bölüm 1–3. |
| Mağaza görselleri | ChatGPT | e133f61 | |
| Oda görselleri | ChatGPT | 9966c82 | Planı: [ODA_GORSEL_LISTESI.md](ODA_GORSEL_LISTESI.md). |

Teslim paketleri: `SimilarClub_04_3D_20_DOGRULANMIS_TASLAK.zip` ve `SimilarClub_DUZELTME_04_TAM_05_ILK40_69_PNG_Claude.zip` (01–12 klasörleri). Bu paketler depo dışında, değişmeden saklanmalı.

Bölüm 5'in 41–55. maddeleri ile 6–12. bölümlerdeki taslaklar Font Awesome 4 (SIL OFL 1.1) siluetlerinden otomatik üretildi ve uygulamaya bağlı değil. Kullanılacaklarsa OFL koşulları (lisans metnini birlikte dağıtmak) geçerli olur; tercihen yeniden çizilmeli.

Teslim paketlerindeki dosya adlarında geçen eski adlar teslim kaydıdır; ekranda görünen adlar değişti, yeni çizimler yeni adlarla gelecek.

## 3. Yazı tipi

Plus Jakarta Sans, `@expo-google-fonts/plus-jakarta-sans` paketiyle gelir. Lisansı SIL Open Font License 1.1, telif sahibi "The Plus Jakarta Sans Project Authors". Lisans metni uygulamada Ayarlar › Açık kaynak lisansları ekranında gösteriliyor.

## 4. Kütüphaneler

Çalışma zamanı bağımlılıkları ve lisansları aynı ekranda listeleniyor. Liste `app/src/data/licenses.ts` dosyasında; bağımlılık değişince `app/` içinden `node scripts/licenses.mjs` ile yeniden üretilmeli. Şu an paketlerin çoğu MIT, `livekit-client` Apache-2.0.

## 4b. Ek yazı tipi, parıltı ve 3D jeton

- **Cinzel ve Cinzel Decorative** (telif: The Cinzel Project Authors; Decorative: Natanael Gama, ayrılmış ad "Cinzel"; yazı tiplerini değiştirmiyoruz), `@expo-google-fonts/cinzel` ve `@expo-google-fonts/cinzel-decorative` paketleriyle gelir. Lisans SIL Open Font License 1.1 (Plus Jakarta Sans ile aynı lisans): uygulamaya gömülerek ticari kullanılabilir, yazı tipi tek başına satılamaz. Eski oyun ekranlarının yazı tipiydi; ekranlar 28 Kasım 2026'da çıktı, paketler `app/package.json`'da ve lisans listesinde duruyor. Durum: doğrulandı (paketlerin `LICENSE_FONT` dosyası OFL 1.1, 2026-11-24).
- **Ana sayfa gökyüzünün parıltısı** (`app/assets/fx/yildiz-parilti.png`, 26 Kasım 2026): dört kollu küçük yıldız, Python ile kodla çizildi. Dış kaynak yok. Durum: doğrulandı.
- **3D altın jeton** (`app/assets/fx/coin-spin.png`): bizim çizimimiz. Jeton Blender'da modellenip çizildi (taç ve elmas bizim işaretimiz, kimsenin logosu değil). Dış kaynak yok. Durum: doğrulandı.

- **Dans Pisti** (`server/api/fx/pist/`, Aralık 2026): altı şarkı `app/scripts/pist-muzik.py` ile sıfırdan üretildi (hazır ses ya da örnek yok). Dans ve arka resim Blender'da, sahiplerin kendi jöle karakterleriyle çizildi (Meshy AI ile yapılan ayı kullanılmadı). Dış kaynak yok. Durum: doğrulandı.

## 5. Kişi fotoğrafları

Örnek kullanıcılar için gerçek yüz fotoğrafı kullanılmıyor. Mağaza derlemesinde (`EXPO_PUBLIC_DEMO=0`) örnek veride hiç dış görsel yok; demo derlemesinde oda kapakları ve anlar picsum.photos'tan rastgele manzara görselleridir.

## 6. Oyun sesleri

`app/assets/sfx/` (2 Aralık 2026, oyun masası): `card`, `move`, `tap`, `tick`, `win` Kenney ses paketlerinden (CC0, kaynak göstermek gerekmez); `turn` kodla üretildi. Eski oyunların öbür sesleri 28 Kasım 2026'da APK'dan çıktı.

Ludo (22 Aralık 2026): `dice`, `capture`, `launch` Kenney ses paketlerinden (CC0). `ludo-muzik.m4a` sahipler için Gemini ile üretildi
(sözsüz, 64 saniyelik kesintisiz döngü).

Fiske (22 Aralık 2026): `fiske-vur`, `fiske-tik`, `fiske-kenar`, `fiske-delik` kodla sıfırdan sentezlendi (hazır ses ya da örnek yok).
`fiske-muzik.m4a` sahipler için Gemini ile üretildi (sözsüz, 63 saniyelik kesintisiz döngü).

`app/assets/sounds/kasa.wav` (16 Aralık 2026, jeton yükleme bildirimi): kasa sesi, `app/scripts/make-coin-sound.mjs` ile sıfırdan sentezlendi (gürültü tıkı, iki çan vuruşu, bozuk para tıngırtısı; hazır ses ya da örnek yok). Android'de "Jeton yükleme" bildirim kanalının sesi. Durum: doğrulandı.

`app/assets/images/tables/` kart simgeleri: bizim, `app/scripts/make-table-art.py` çizer. Aynı klasördeki `.webp` resimler,
`katki-cerceve-*.webp` ve `katki-kursu.webp`: sahipler için Codex ile üretildi (3 Aralık 2026). Ludo'nun tahtası, pulları, roketleri, kareleri ve kapağı (`ludo-*.webp`,
`kart-ludo.webp`, `kece-ludo.webp`) da Codex ile üretildi (22 Aralık 2026; pulların üstündeki simge kendi logomuz); zarın yüzleri ve
yuvarlanışı ile duman ve ışık (`ludo-zar-*.webp`, `ludo-duman.webp`, `ludo-isik.webp`) kendi kodumuzla çizildi. Fiske'nin tahtası, pulları, diski, oku ve kapağı
(`fiske-*.webp`, `kart-fiske.webp`) Codex ile üretildi (22 Aralık 2026; pulların üstündeki simge kendi logomuz), köşe delikleri kendi kodumuzla çizildi.
