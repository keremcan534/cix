# Rütbe şartnamesi: son rapor (Faz 7)

"SimilarClub — Master Rank & Privilege System v1.0" şartnamesinin uygulanması. Faz 0 (durum matrisi,
[`RUTBE_DURUM_MATRISI.md`](RUTBE_DURUM_MATRISI.md)) ile başladı; motor ve fazların ayrıntısı
[`RUTBE_MOTORU.md`](RUTBE_MOTORU.md), sizin kararınız gereken konular [`RUTBE_FAZ_PLANI.md`](RUTBE_FAZ_PLANI.md).
Hiçbir fiyat, paket, süre ya da yükseltme kuralı değişmedi; para hareketi olan yeni bir şey yok.

## Taslak PR'lar ve birleştirme sırası

Her PR bir öncekinin üstünde; sırayla birleştirin. **Önce panel**, sonra uygulama.

| Sıra | Depo | PR | İçerik |
| --- | --- | --- | --- |
| 1 | Panel | similarclup-finance-control#37 | Rütbe ayrıcalıkları sayfası: matris, sürümler, kişinin rütbesi, askıya alma |
| 2 | Panel | similarclup-finance-control#40 | Hediyeler: Rütbe rafı ve en düşük rütbe |
| 3 | Panel | similarclup-finance-control#43 | Kişinin rütbesi: oda karşılama mesajını kaldırma |
| 4 | Uygulama | cix#244 | Faz 0: durum matrisi |
| 5 | Uygulama | cix#246 | Faz 1: merkezi ayrıcalık motoru |
| 6 | Uygulama | cix#251 | Faz 2: kimlik ve prestij (rozet, ad stili, Rütbeliler, kart, Rütbe Ayrıcalıklarım) |
| 7 | Uygulama | cix#253 | Faz 3 (ilk kısım): giriş animasyonu kuralları |
| 8 | Uygulama | cix#256 | Faz 3 (ikinci kısım): Rütbe Hediyeleri |
| 9 | Uygulama | cix#257 | Faz 4: mesaj balonu, sohbet teması, profil bandı ve ışığı, ziyaretçi geçmişi |
| 10 | Uygulama | cix#258 | Faz 5: oda karşılama mesajı |
| 11 | Uygulama | bu PR (Faz 6) | Faz 6: süre bildirimleri ve alım önizlemesi; bu rapor (Faz 7) |

## 25 ayrıcalığın durumu

✓ var · ◐ kısmen · — yok. "Panel": Rütbe ayrıcalıkları matrisinde aç/kapa, kademe, kota ve ayarları (25'inin hepsi).
"Kontrol": hakkı sunucu denetliyor (telefon değil).

| # | Ayrıcalık | Kademe | Sunucu | Uygulama | Panel | Kontrol | Test | Durum |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Rütbe rozeti | R1+ | ✓ | ✓ profil, kart, koltuk, oda sohbeti, oda listesi, mesajlar, sıralama; gizlenebilir | ✓ | ✓ | ✓ | **Var** (aile listeleri Aile sistemiyle) |
| 2 | Özel profil çerçevesi | R1+ | — | — | ✓ | — | — | **Yakında**: 5 çerçeve dosyası |
| 3 | Rütbe giriş animasyonu | R1+ | ✓ | ✓ bant ve "⚔️ Kont Ada aramıza katıldı", dakikada bir, oda sahibi sınırı | ✓ | ✓ | ✓ | **Kısmen**: kademe animasyonları (medya) |
| 4 | Kullanıcı adı stili | R1+ | ✓ | ✓ 7 stil, kademeye göre | ✓ | ✓ | ✓ | **Var** |
| 5 | Rütbeliler listesi | R1+ | ✓ | ✓ oda kullanıcı listesinde sekme | ✓ | ✓ | ✓ | **Var** |
| 6 | Özel profil kartı | R1+ | ✓ | ✓ kademe tasarımı | ✓ | ✓ | ✓ | **Var** |
| 7 | Mikrofon efekti | R1+ | — | — | ✓ | — | — | **Yakında**: 5 efekt dosyası |
| 8 | Hareketli emojiler | R1+ | — | — | ✓ | — | — | **Yakında**: 20 emoji dosyası; gönderim telefondan telefona, sunucu denetimi için tasarım kararı |
| 9 | Rütbeye özel hediyeler | R1–R5 | ✓ | ✓ Rütbe rafı, kilit | ✓ hediye formu | ✓ | ✓ | **Altyapı var**: raf boşken Yakında; 10 hediyenin görseli ve fiyatı sizden |
| 10 | Mesaj balonu | R2+ | ✓ | ✓ Mesajlar'da kademe balonu | ✓ | ✓ | ✓ | **Kısmen**: aile sohbeti Aile sistemiyle |
| 11 | Hareketli profil fotoğrafı | R2+ | — | — | ✓ | — | — | **Yakında**: sunucuda dosya içi doğrulama ve moderasyon |
| 12 | Sohbet teması | R2+ | ✓ | ✓ kendi Mesajlar ekranında ton | ✓ | ✓ | ✓ | **Var** |
| 13 | Profil arka planı | R2+ | ✓ | ✓ kademe bandı (kodla çizilir) | ✓ | ✓ | ✓ | **Kısmen**: kademe görselleri gelirse onlarla |
| 14 | Ziyaretçi geçmişi | R2+ (3/7/15/30 gün) | ✓ | ✓ adıyla + eskiler bulanık | ✓ | ✓ | ✓ | **Kısmen**: ziyaretler 7 gün saklanıyor (15/30 gün kararı) |
| 15 | Profil animasyonu | R3+ | ✓ | ✓ kademe simgesi ışıltısı; "Animasyonları azalt"ta durur | ✓ | ✓ | ✓ | **Kısmen**: animasyon dosyaları gelirse onlarla |
| 16 | Dinamik oda kapağı | R3+ (1/3/5 oda) | — | — | ✓ | — | — | **Yakında**: hareketli kapak yükleme, doğrulama, moderasyon |
| 17 | Oda karşılama mesajı | R3+ | ✓ | ✓ yazma, önizleme, aç/kapa; girene sistem satırı | ✓ + moderasyon | ✓ | ✓ | **Var** |
| 18 | Oda mesaj çevirisi | R3+ (50/150/500) | ◐ kota motoru hazır | — | ✓ | ✓ | ✓ kota | **Sağlayıcı bekliyor** |
| 19 | Aile mesaj çevirisi | R3+ | ◐ | — | ✓ | — | — | **Sağlayıcı ve Aile sistemi bekliyor** |
| 20 | Özel oda arka planı | R4 1, R5 3 oda | — | — | ✓ (ek ücret 0) | — | — | **Yakında**: kendi resmini koymak bugün ücretli ürün; rütbeye ücretsiz vermek sizin kararınız |
| 21 | Oda giriş müziği | R4+ | — | — | ✓ | — | — | **Yakında**: lisanslı sesler |
| 22 | Gelişmiş Aile arması | R4+ | — | — | ✓ | — | — | **Aile sistemi bekliyor** |
| 23 | Kişiselleştirilmiş giriş efekti | R5 | — | — | ✓ | — | — | **Yakında**: şablonlar ve onay kuyruğu |
| 24 | Özel Rütbe hediye kataloğu | R5 | ✓ | ✓ | ✓ | ✓ | ✓ | **Altyapı var**: Dük hediyeleri eklenince açılır |
| 25 | Rütbe ayrıcalık ayarları | R1+ | ✓ | ✓ Rütbe Ayrıcalıklarım | ✓ | ✓ | ✓ | **Var** |

Bunlara ek: satın alma, yenileme, yükseltme ve süre bitimi bugünkü gibi; askıya alma (panel) ve **süre bildirimleri**
(7 gün, 3 gün, 24 saat kala, bitince, yenilenince, yükseltilince) ve **alım önizlemesi** (Faz 6).

## Veritabanı

| Migration | Ne |
| --- | --- |
| `150_rank_privileges.sql` | Matris sürümleri, kişi tercihleri, günlük kota ve kullanım kayıtları, askılar |
| `152_rank_choices.sql` | Kişinin seçimleri (kullanıcı adı stili). İlişki sisteminin `152_relationship_xp.sql`'iyle aynı numara; adları farklı, ikisi de uygulanır |
| `156_rank_gifts.sql` | Hediyede `min_rank` ve Rütbe rafı |
| `157_rank_room_welcome.sql` | Oda karşılama mesajları ve gösterim kayıtları |
| Panel `014_app_ranks_permission.sql` | `app.ranks` yetkisi (süper yönetici, finans yöneticisi) |

Hepsi yeni tablo ya da sütun; eski veriye dokunmaz. Kişiye ait olanlar "Verilerimin kopyası"nda; hesap silinince
karşılama mesajları silinir.

## Uygulama sunucusunda yeni uçlar ve alanlar

- `GET /api/ranks/privilege-matrix`, `/api/ranks/me`, `/me/privileges`, `/me/usage`, `GET`/`PATCH /me/preferences`
- Yönetim: `/api/admin/ranks/privileges` (+ `save`, `reset`, `versions`), `/user`, `/suspend`, `/unsuspend`,
  `/welcome/remove`
- Oda karşılama: `GET`/`POST /api/rooms/welcome`, `/remove`, `/take`
- Eklenen alanlar: görünümde `rank` (kademe, rozet, stil, liste, kart, giriş, balon, tema, profil bandı ve ışığı);
  `GET /api/economy` `rankSuspended`; `GET /api/me/visitors` `days`; katalogda hediye `minRank` ve raf `rank`;
  oda kuralı `entryEffects`; SimilarClub Sistem kategorisi `rank`.

## Eski APK'lar

Hiçbir yanıt eski telefonu bozacak şekilde değişmedi; yalnız alan ve uç eklendi. Eski APK rozet, stil, balon ve
karşılama mesajını göstermez; rozetini gizleyen ya da askıdaki kişinin rütbesi onlarda da görünmez; Rütbe rafındaki
hediyeleri listelemez; süre bildirimlerini Similar Ekibi kartı olarak görür; ziyaretçi geçmişini görür.

## Testler

- **Sunucu:** her fazın tamamı koşuldu (Faz 3b: 1216, Faz 4 + 5: 1226 test). Bu bilgisayarda aynı veritabanında başka
  oturumların testleri de koştuğu için bazı dosyalar takıldı ya da "çok fazla bağlantı" hatası aldı; o dosyalar tek başına
  koşunca geçti. Kalanlar bu bilgisayarda bilinen sorunlar: resim aracı yok (3 resim testi), doğum tarihi saat dilimi,
  roket zamanlaması, CRLF. GitHub'daki testler (CI) bunları kendisi doğrular. Faz 6: süre bildirimleri 4/4, para, mağaza,
  ekonomi, VIP, seviye ve Sistem bildirimleri testleri ayrıca koşuldu.
- Yeni test dosyaları: `rank-privilege-rules`, `rank-privileges`, `rank-gifts`, `rank-room-welcome`,
  `rank-lifecycle` (sunucu); `rank`, `room-welcome`, `rank-offer` (uygulama); `rank-matrix` (panel).
- **Uygulama:** 1500/1500, `tsc` ve lint temiz. **Panel:** 83/83, `tsc` temiz.

## Sizden beklenen dosyalar

- 5 kademe çerçevesi (PNG/WebP/SVGA), 5 mikrofon efekti, 20 hareketli emoji, kademe giriş animasyonları (SVGA/MP4).
- 10 Rütbe hediyesinin görseli/videosu ve **jeton fiyatı**; Dük kataloğu.
- İsteğe bağlı: kademe profil arka planı ve profil animasyonu dosyaları (şimdilik kodla çiziliyor).
- Oda giriş müziği için lisanslı kısa sesler.

## Gerçek telefonda denenmesi gerekenler

Bu bilgisayarda sesli oda (LiveKit) ve telefon yok; şunlar Android ve iOS'ta denenmeli:
oda girişinde rütbe bandı ve "aramıza katıldı" satırı, oda sahibinin Hafif/Kapalı ayarı, karşılama mesajı satırı;
Mesajlar'da kademe balonu (açık ve koyu tema) ve kendi ekranındaki ton; profilde kademe bandı ve ışıltı
("Animasyonları azalt" açıkken durmalı); Rütbe rafı ve kilitli hediye; süre bildiriminin telefona gelmesi;
ziyaretçi listesinde adlı ve bulanık satırlar; SVGA/MP4 giriş efektlerinin sesi.

## Kararınız gereken konular (önerimle)

[`RUTBE_FAZ_PLANI.md`](RUTBE_FAZ_PLANI.md) "Sahiplerin kararı gereken konular": ekranda kalan şartname dışı "Yakında"
hakları (öneri: 4'ünü kaldıralım), "Profil çerçevesi"ni Yakında yapmak, yükseltme fiyatı (öneri: bugünkü gibi),
yenileme fiyatı (öneri: aynı), rütbe hediyelerinin görsel ve fiyatı, çeviri sağlayıcısı ve bütçesi, oda arka planı ek
ücreti (öneri: kapalı), ziyaretçi geçmişi 30 gün saklama (öneri: 30 güne çıkalım, gizlilik metnine yazalım), askıda
sürenin işlemesi (öneri: böyle kalsın), medya, ziyaretçileri Rütbe'nin de görmesi (öneri: şartnamedeki gibi açık).
Yeni ikisi:

12. **Özel oda arka planı rütbeye ücretsiz mi?** Bugün odaya kendi resmini koymak süreli, ücretli bir ürün. Şartname
    R4'e 1, R5'e 3 odada veriyor. Önerim: rütbeye ücretsiz verelim ama yükleme moderasyonu gelene kadar açmayalım.
13. **Rütbe emojileri.** Emojiler telefondan telefona gidiyor, sunucu gönderimi göremiyor; şartname sunucu denetimi
    istiyor. Önerim: rütbe emojileri sunucudan geçen oda mesajı olarak gönderilsin (ayrı bir iş).

## Bulunan eski hatalar

- Uygulama kendi rütbesini sunucudan okumuyordu (Faz 2'de düzeltildi).
- Hediye gönderiminde VIP kontrolü ödeme kimliğinden önceydi: tekrar deneme 403 alıyordu (ayrı PR cix#248).
- Ziyaret bildiriminde VIP puanı okunmuyordu (Faz 4'te düzeltildi).
- Yüklemede dosyanın içi doğrulanmıyor (`media.mjs verifyUpload`): hareketli profil fotoğrafı ve dinamik kapaktan önce
  düzeltilmeli.
