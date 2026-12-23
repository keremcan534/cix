# Rütbe ayrıcalıkları: mevcut durum matrisi (Faz 0, 29 Kasım 2026)

Sahiplerin "SimilarClub — Master Rank & Privilege System v1.0" şartnamesinin Faz 0'ı: bugün uygulamada ve sunucuda ne
var, ne eksik, neye bağlı. Kod incelenerek çıkarıldı (uygulama, sunucu, finans paneli). Merkezi motor (Faz 1):
[`RUTBE_MOTORU.md`](RUTBE_MOTORU.md).

## Korunan rütbe yapısı

| Teknik ad | Kademe | 30 gün | 7 gün | 90 gün | Simge |
| --- | --- | --- | --- | --- | --- |
| R1 | Şövalye | 15.000 jeton | 3.800 | 42.800 | `asil-1-sovalye` |
| R2 | Vikont | 60.000 | 15.400 | 171.000 | `asil-2-vikont` |
| R3 | Kont | 150.000 | 38.500 | 428.000 | `asil-3-kont` |
| R4 | Markiz | 400.000 | 103.000 | 1.140.000 | `asil-4-markiz` |
| R5 | Dük | 1.000.000 | 256.000 | 2.850.000 | `asil-5-duk` |

Fiyat, süre ve adlar Seviyeler › Rütbe'den değişir (bunlar başlangıç değerleri). Kurallar: jetonla alınır; aynı kademe
yeniden alınınca süre uzar (en çok 365 gün ileri); üst kademe hemen başlar, alttaki arkada bekler; yüksek rütbe varken
düşüğü alınmaz; rütbe VIP seviyesi vermez. Hiçbiri değişmedi.

## Durum anahtarı

**Tamam**: çalışıyor. **Kısmen**: bir kısmı var. **Görsel**: yalnız görünüyor, kural yok. **Sunucu var**: sunucu hazır,
ekran yok. **Ekran var**: ekran var, sunucu yok. **Yok**: hiç yok. **Harici**: dış servise bağlı.

## Şartnamenin 25 ayrıcalığı

| # | Ayrıcalık | Kademe | Bugün | Durum | Eksik / bağımlılık | Faz |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Rütbe rozeti | R1+ | Giriş bandında ve kişi kartının giriş kutusunda kademe simgesi. Profil, koltuk, oda mesajı, DM, aile, sıralama ve listelerde yok. Gizleme seçeneği yok. | Görsel / kısmen | Rozeti 10 yere eklemek, gizleme. Görseller var. | 2 |
| 2 | Özel profil çerçevesi | R1+ | Rütbeye özel çerçeve yok. Rütbe ekranında "Profil çerçevesi" açık görünüyor ama rütbeli kişiye bir şey çizilmiyor (halka VIP seviyesinden). Mağaza çerçevesi tak/çıkar çalışıyor. | Yok (ekranda yanlış "açık") | 5 kademe çerçeve dosyası (PNG/WebP/SVGA). | 2 |
| 3 | Giriş animasyonu | R1+ | Rütbeli girince giriş bandı çıkıyor (simge ve ad). Tam ekran video yalnız giriş efekti ürünü takılıysa. Bekleme yalnız telefonda (15 sn). Oda sahibi kısıtlayamıyor. "Rütbeli misafirimiz…" metni yok. | Kısmen | Sunucu kontrolü, 60 sn bekleme, oda sahibi sınırı, kademe animasyonları. | 3 |
| 4 | Kullanıcı adı stili | R1+ | Yok. Anlar'da yalnız örnek renkler var. Altın yazı bileşeni hazır. | Yok | Stil kataloğu, seçim, okunabilirlik, yönetici taklidi yasağı. | 2 |
| 5 | Rütbeliler sekmesi | R1+ | Oda kullanıcı listesinde Balkon / Mikrofonda / Tümü sekmeleri var, rütbe sekmesi yok. Gereken veri sunucudan geliyor. | Sunucu var | Sekme, sıralama, görünme tercihi. | 2 |
| 6 | Özel profil kartı | R1+ | Kişi kartı VIP seviyesine göre süsleniyor. Rütbe süsü ve rozeti yok. | Kısmen (VIP için) | Kademe kart tasarımları. | 2 |
| 7 | Mikrofon efekti | R1+ | Mağaza mikrofon efekti ve ses dalgası çalışıyor, konuşmaya göre büyüyor. Rütbeye özel efekt yok. | Kısmen | 5 efekt dosyası. | 3 |
| 8 | Hareketli emojiler (3/6/10/15/tümü) | R1+ | Emoji paketleri VIP'e göre. Rütbe sınırı yok, 20 rütbe emojisinin dosyası yok. Gönderimde sahiplik ve oran kontrolü yok (telefondan telefona). | Yok | 20 animasyon dosyası; sunucuda gönderim kontrolü. | 3 |
| 9 | Rütbeye özel hediyeler | R1–R5 | Hediye kapısı yalnız VIP seviyesi. 10 rütbe hediyesi yok. Panelde hediye yapılıyor ama rütbe alanı yok. | Yok | 10 hediye görseli ve fiyatı (sahiplerin kararı). | 3 |
| 10 | Mesaj balonu | R2+ | Balon yalnız oda sohbetinde. DM ve aile sohbetinde yok. Rütbe balonu yok. | Kısmen | DM ve aile sohbetine taşımak; kademe balonları. | 4 |
| 11 | Hareketli profil fotoğrafı | R2+ | Yok. Yükleme yalnız resim, telefon JPEG'e çeviriyor. | Yok | Sunucuda güvenli çözümleme, moderasyon, küçük resim. | 4 |
| 12 | Sohbet teması | R2+ | Yok. DM ve aile renkleri sabit. | Yok | Tema bileşenleri; aile teması aile yetkisi ister. | 4 |
| 13 | Profil arka planı | R2+ | Yok (kapak kişinin kendi fotoğrafı). | Yok | Arka plan dosyaları. | 4 |
| 14 | Ziyaretçi geçmişi (3/7/15/30 gün) | R2+ | Sistem var: 7 gün saklanıyor, yalnız Abonelik görüyor. Rütbeye verilemiyor. Sessiz ziyaret çalışıyor. | Sunucu var, rütbe bağlantısı yok | 30 gün için saklama süresini uzatmak; rütbe kotası. | 4 |
| 15 | Profil animasyonu | R3+ | Yok. | Yok | Animasyon dosyaları. | 4 |
| 16 | Dinamik oda kapağı (1/3/5 oda) | R3+ | Kapak yalnız sabit resim (2 MB). Hareketli kapak, atama ve kota yok. | Yok | Hareketli kapak yükleme ve doğrulama, moderasyon, atama. | 5 |
| 17 | Oda karşılama mesajı | R3+ | Odanın duyurusu yalnız giren kişinin kendi ekranında görünüyor. Herkese sistem mesajı yok. | Kısmen | Sistem mesajı, değişken, tekrar sınırı, moderasyon. | 5 |
| 18 | Oda mesaj çevirisi (50/150/500) | R3+ | Yok. Oda sohbeti sunucudan geçmiyor, çeviri sunucu üzerinden istenmeli. | Harici | Çeviri sağlayıcısı (maliyet, gizlilik). | 5 |
| 19 | Aile mesaj çevirisi (50/150/500) | R3+ | Yok. Aile sohbeti sunucuda. | Harici + Aile | Çeviri sağlayıcısı; Aile sistemi. | 5 |
| 20 | Özel oda arka planı (1/3 oda) | R4+ | Oda arka planı sistemi var (ücretsiz, ücretli, kendi resmi). Rütbe bağlantısı ve atama kotası yok. | Sunucu var, rütbe bağlantısı yok | Rütbe kotası; ek ücret kararı (varsayılan kapalı). | 5 |
| 21 | Oda giriş müziği | R4+ | Yok (yalnız giriş videosunun kendi sesi). | Yok | Lisanslı ses dosyaları. | 5 |
| 22 | Gelişmiş Aile arması | R4+ | Ailede arma yok (yalnız etiket ve emoji). | Yok | Aile sistemi (ayrı oturum planlıyor). | 5 |
| 23 | Kişiselleştirilmiş giriş efekti | R5 | Yönetimin giriş videosunda isim plakası var. Kullanıcı seçimi ve onay akışı yok. | Kısmen | Şablon seçimi, onay kuyruğu (Etkinlikler'deki kalıp kullanılabilir). | 5 |
| 24 | Özel Rütbe hediye kataloğu | R5 | Yok. | Yok | Hediye görselleri ve fiyatları. | 3 |
| 25 | Rütbe ayrıcalık ayarları | R1+ | Ekran yok. Faz 1 ile sunucuda tercihler hazır. | Sunucu var (Faz 1) | "Rütbe Ayrıcalıklarım" ekranı. | 2 |

## Satın alma, süre ve yönetim

| Konu | Bugün | Durum |
| --- | --- | --- |
| Satın alma | Jetonla 7 / 30 / 90 gün, gösterilen fiyatla, işlem kimliğiyle bir kez. | Tamam |
| Yenileme | Aynı kademeyi yeniden almak süreyi uzatır (aynı fiyat). Ayrı yenileme fiyatı yok. | Tamam |
| Yükseltme | Üst kademe hemen başlar, alttaki arkada bekler. Kalan değer mahsup edilmez. | Tamam (politika bu) |
| Süre dolumu | Sunucuda anında. **Uygulama kendi rütbesini sunucudan okumuyor** (aşağıda 1. bulgu). | Kısmen |
| Bildirim (7 gün, 3 gün, 24 saat) | Yok. | Yok (Faz 6) |
| Yönetim | Seviyeler › Rütbe (ad, fiyat, süre, paketler, bugünkü haklar). Ekonomi'den rütbe verme ve geri alma. | Kısmen |
| Ayrıcalık matrisi, askıya alma, kişi sayfası | Faz 1 ile geldi. | Faz 1 |

## Rütbe ekranındaki 32 hak ve şartnamedeki karşılığı

Bugün çalışan ve korunanlar: **Rütbe nişanı** (rozet), **Giriş efekti** (önceki adları Giriş ekranı, Giriş karşılaması), **Oda kilitleme**,
**Seviyeleri gizle**, **Sessiz ziyaret**, **Çevrimiçi gizlilik**, **Bulunduğum odayı gizle**, **Duyurularda adımı
gizle**, **Profilime iz bırakılmasın**, **Profilimi gizle**. Son yedisi şartnamede yok ama çalışıyor; kalıyorlar.
**Profil çerçevesi** ekranda açık görünüyor ama rütbeye özel çerçeve yok (2. satır).

"Yakında" olup şartnamede karşılığı olanlar: Sohbet balonu → 10; Özel hediyeler → 9; Özel emoji paketleri → 8;
Hareketli oda kapağı → 16; Renkli kullanıcı adı → 4; Profil kartı çerçevesi → 6; VIP listesi → 5 (Rütbeliler
sekmesi); Özel arka plan → 20; Metin çevirisi → 18; Rütbe etiketi → 1.

"Yakında" olup şartnamede karşılığı olmayanlar (sahiplerin kararı):

| Hak | Not | Önerim |
| --- | --- | --- |
| Jeton hediye et | Kişiden kişiye jeton aktarımı yok; para ve hukuk sorusu. | Kaldır |
| Dolu odaya girme | Şartname §38: rütbe oda kapasitesini aşmaz. | Kaldır |
| Yayın engelleme | Şartname §38: izinsiz susturma yok. | Kaldır |
| Gizli oda girişi | Bugün yalnız örnekte; sunucuda odadakiler herkese görünür. Moderasyonu zorlaştırır. | Kaldır |
| Binekler | Giriş efektiyle aynı şey (sahipler, 23 Aralık 2026). | Yerinde artık **Giriş efekti** var |
| Odada rütbe koltuğu | Patron koltuğu gibi bir koltuk. | Sonra karar |
| Oda kartı, Oda kenarlığı | Oda kartı tasarımı; dinamik kapakla birleşebilir. | Dinamik kapağa kat |
| Ülke dolaşımı, Sıralamada gizemli kimlik, Aile gizliliği | Gizlilik hakları gibi yapılabilir. | Sonra karar |

## Koddan bağımsız bulgular

1. **Uygulama kendi rütbesini sunucudan okumuyor.** Rütbe telefonda yalnız satın alma anında yazılıyor
   (`store.tsx` `nobleTier`, `nobleDays`). Süre bitince telefonda kalkmıyor, gün geri saymıyor, yönetimin verdiği rütbe
   ve yeni telefonda rütbe görünmüyor. Sunucunun kontrolleri doğru (bitince haklar kapanıyor); yanlış olan ekran. Faz
   2'nin ilk işi.
2. **Hediye gönderiminde VIP kontrolü işlem kimliğinden önce** (`gifts.mjs`). VIP seviyesi düşen biri, gerçekleşmiş bir
   hediyesini tekrar denediğinde "tekrar" yanıtı yerine 403 alıyor. Para kuralı tekrar denemenin yanıtını ister.
3. **Yüklemelerde dosyanın içi doğrulanmıyor** (`media.mjs` `verifyUpload`): yalnız deponun söylediği tür ve boyut.
   Hareketli kapak ve hareketli profil fotoğrafından önce düzeltilmeli.
4. Seviyeler › Rütbe'deki **Rozet, Profil çerçevesi ve Giriş efekti** hakları hiçbir yerde kontrol edilmiyor;
   panelden kademelerini değiştirmek bugün bir şey değiştirmiyor.
5. "Hafif efektler" açıkken odadaki giriş videosu yine indiriliyor (küçük).

## Eksik bağımlılıklar (aktif gösterilmeyecek)

- Medya: 5 kademe çerçevesi, 5 mikrofon efekti, kademe giriş animasyonları, 20 rütbe emojisi, 10 rütbe hediyesi ve
  R5 kataloğu, profil kartı, arka plan ve animasyon tasarımları, mesaj balonları.
- Lisanslı giriş müzikleri.
- Çeviri sağlayıcısı (maliyet, gizlilik, limitler).
- Aile sistemi: arma, aile yetkileri, aile sohbet teması.
- Gerçek cihaz testi: SVGA/MP4 sesi Android ve iOS'ta.
