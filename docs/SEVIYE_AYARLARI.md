# Seviye ve VIP ayarları (tasarım)

Sahibin kararı (17 Kasım): VIP, Rütbe, Cömertlik, Yankı ve Abonelik'in bütün ayarları finans panelinden yapılır.

**Rütbe (21 Kasım, müşterinin örnek ekranlarından):**
- **Kademeler:** Şövalye, Vikont, Kont, Markiz, Dük (eskiden Çavuş, Yüzbaşı, Binbaşı, Albay, Paşa). Panelde kaydedilmiş ayarlarda eski adla duran kademe yeni adı alır (`108_noble_names.sql`); panelden ad değiştirilmişse o kalır. Eski APK'lar kendi içindeki eski adları gösterir, alım yine çalışır.
- **Paketler:** her kademe **jetonla** 7, 30 ve 90 günlük paketlerle satılır (sahibin kararı: TL ile değil). Ana süre 30 gün (eski APK'ların aldığı); yanına en fazla iki paket daha eklenir. Varsayılan fiyatlar: 7 gün haftalık payın yaklaşık %10 fazlası, 90 gün haftalık fiyata göre yaklaşık %14 indirimli (Şövalye: 3.800 / 15.000 / 42.800 jeton). Panelde **Seviye ve VIP › Rütbe › Kademeler ve paketler**'den her paketin günü ve fiyatı değişir. Uygulama indirimi en kısa paketin günlük fiyatına göre yazar.
- **Süre:** aynı kademe yeniden alınınca süresi uzar, en fazla 365 gün ileri. Yüksek kademe hemen başlar, alttaki arkada bekler; yüksek rütbe varken düşüğü alınmaz.
- **Jeton iadesi yok:** örnekteki "X jeton hediye verilir" bizde yok (sahibin kararı).
- **Haklar:** Rütbe sayfası 28 hakkın hepsini gösterir: Şövalye 10, Vikont 16, Kont 20, Markiz 25, Dük 28 hak. Yapılmamış olanlar soluk ve "Yakında" etiketli, sayılmaz ("Özel Haklar 5/28"). Bugün çalışanlar: Rütbe nişanı, profil çerçevesi, giriş ekranı, oda kilitleme, seviyeleri gizle, **sessiz ziyaret** (yeni: Kont'tan; panelde kaydedilmiş Rütbe ayarı varsa panelden açılmalı).
- **Rütbe ayrıcalık motoru (29 Kasım, şartname v1.0 Faz 1):** şartnamenin 25 ayrıcalığının kademe ve kota matrisi ayrı bir panel sayfasında (Seviye ve VIP › Rütbe ayrıcalıkları): [`RUTBE_MOTORU.md`](RUTBE_MOTORU.md). Rozet, profil çerçevesi ve giriş karşılaması burada kalır, o sayfa buradan okur. Yönetim bir kişinin rütbe ayrıcalıklarını askıya alınca buradaki Rütbe hakları (gizlilik, oda şifresi, sessiz ziyaret, seviyeleri gizle) da durur.
- **Sayfa:** kademe sekmeleri, büyük amblem, hak ızgarası, altta en ucuz paket ve **Al**; Al paket kartlarını açar (gün, fiyat, indirim, üstü çizili haftalık fiyat, günlük fiyat). "Rütbe kuralları" kuralları anlatır.

**Rütbe VIP değildir (21 Kasım):** kartlarda, profilde ve mağaza kapılarında görünen VIP seviyesi yalnız kişinin kendi VIP'idir (yüklediği jetonla, 1–10; Abonelik VIP 1 sayılır). Eskiden Rütbenin her kademesi 3 VIP sayılıyordu: Paşa (5. kademe) "VIP 15" görünüyordu, VIP sayfası ise 10'a kadar. Rütbe kendi rozeti ve kendi haklarıyla ayrı bir sistem; kararla birlikte Rütbe alanların VIP'ten gelen hakları (VIP seviyesine bağlı çerçeve, mağaza ürünleri) gider, Rütbenin kendi hakları (bu sayfadaki tabloda "Rütbe" yazanlar) kalır. Rütbe ekranları ve sistemi aşağıdaki **Rütbe (21 Kasım)** bölümündeki gibi yeniden düzenlendi. Eski APK'lar kendi hesabında eski kuralla gösterebilir; başkasının VIP'ini sunucudan aldığı için doğru görür.
- Seviye eşikleri.
- Seviye adları.
- Hangi seviyede hangi hakkın açıldığı.
- Çerçeve ve giriş efekti.
- Seviye düşmesi.
- Abonelik paketleri.

Müşterinin sorusu: *"Bu seviyelere denk gelen çerçeve, giriş efekti ve diğer tüm özellikleri tasarlayıp değiştirebileceğimiz, seviyeler arasındaki atış miktarını belirleyebileceğimiz, hangi seviyede hangi ödülün açılacağını seçebileceğimiz ekran nerede?"* Sahibin eki: *"Yükleme yapmayanlar, yayıncıların çalışmalarının yavaşlaması durması gibi durumlarda bu seviyeler geriye doğru düşecek."*

Seviyeye bağlı eşya (bir seviyeye gelenin Çantam'ına düşen çerçeve, giriş efekti, balon, dalga) ayrı sayfada: **Seviye ve VIP › Seviye ve görev ödülleri** ([`CANTA.md`](CANTA.md)).

## Bugün

Hepsi kodda sabit: eşikler hem uygulamada hem sunucuda var, testler ikisinin aynı kalmasını ister. Ad, renk, rozet ve hak listeleri yalnız APK'da. Panelde hiçbirinin ekranı yok. Seviye düşmesi yok. Ayrıntılı harita:

| Sistem | Puan | Eşik / fiyat (sunucu) | Uygulama |
|---|---|---|---|
| VIP | `users.svip_xp`: yüklenen jeton (1 jeton = 1 puan): mağaza alımı, Jeton Noktası satışı ve yönetim yüklemesi (24 Kasım 2026), Gelir › Çevir ile elmastan çevrilen jeton (29 Aralık 2026; öncekiler sayılmaz, `vip_points.source` = `exchange`); bonus, kampanya, toptan stok ve hediye gelen jeton sayılmaz; iade ve geri alınan yükleme puanını götürür. Eşikler (24 Kasım 2026): VIP1 25.000 · VIP2 62.500 · VIP3 125.000 · VIP4 200.000 · VIP5 375.000 · VIP6 750.000 · VIP7 2.000.000 · VIP8 5.000.000 · VIP9 10.500.000 · VIP10 20.000.000 (migration 123 panelde kayıtlı tabloyu da bu puanlara geçirir). **Aylık koruma (24 Kasım 2026, `vip-month.mjs`):** bkz. aşağıdaki "VIP aylık değerlendirme" | `catalog.mjs` `SVIP_XP` (10 seviye) | `data/status.ts` `SVIP_LEVELS` |
| Rütbe | Satın alınır, 30 gün | `catalog.mjs` `SHOP_ROWS` noble-1..5 (fiyat, gün) | `status.ts` `NOBLE_TIERS` |
| Cömertlik | Harcanan jeton, defterden toplanır (sütun yok); geri dönen jeton (geri çekilen bağ isteği, cevapsız mesaj, silinen eşyanın iadesi) ve geri alınan yükleme sayılmaz ([`SEVIYELER.md`](SEVIYELER.md)) | `profile-rules.mjs` `WEALTH_XP` (Lv.0–50) | `data/wealth.ts` |
| Yankı | Karşı taraftan gelen elmas, defterden toplanır | `profile-rules.mjs` `CHARM_XP` (Lv.0–50) | `data/charm.ts` |
| Abonelik | Mağaza aboneliği `vip_7d / 30d / 90d` | `catalog.mjs` `VIP_SUBS` | `status.ts` `VIP_PLANS` |

## Tasarım

### Panelde ne ayarlanır

| Sistem | Seviyeler | Haklar | Düşme |
|---|---|---|---|
| VIP | Seviye sayısı, her seviyenin puanı ve adı, çerçeve ve giriş efekti | Hangi hak hangi seviyede, açık / kapalı | Var |
| Rütbe | Kademe adı, fiyatı (jeton), süresi (gün), çerçeve ve giriş efekti | Aynı | Yok (süreyle biter) |
| Cömertlik | Her seviyenin puanı, grup adları | Aynı | Var |
| Yankı | Her seviyenin puanı, grup adları | Aynı | Var |
| Abonelik | Hangi paket görünür, etiketi ("En çok tercih edilen"), uygulamada yazan fiyat | Aynı | Yok (süreyle biter) |
| Oda (4 Aralık 2026) | Lv.1–15'in başladığı XP (Lv.1 her zaman 0); seviyede açılanlar burada değil (odaların kuralları, Canlı ayarlar) | Yok | Yok (eşik yükselince altında kalan oda düşer; panel kaydetmeden önce kaç oda olduğunu söyler) |

Abonelikte **ödenen fiyatı mağaza belirler** (Play Console / App Store Connect). Panelden değişmez. Panelde yazan fiyat yalnız uygulamada gösterilir; mağazadakiyle aynı tutulmalı.

### Haklar kataloğu

Her hakkın bir anahtarı var ve iki durumdan biri: **hazır** (uygulama ve sunucu yapıyor) ya da **henüz yapılmadı**.
- Panel hazır olanları istediği seviyeye bağlar, açar, kapatır.
- Yapılmamış olan panelde görünür ama açılamaz. Her biri bir kez kodla yapılınca hazır olur.

Hazır olanlar (bugünkü yerleriyle):

| Anahtar | Hak | Bugün | Sunucuda denetlenir mi |
|---|---|---|---|
| `badge` | Seviye / VIP / Rütbe rozeti | her sistemde | gösterim (VIP ikonu kişinin Ayarlar › VIP ayrıcalıklarım düğmesiyle kapanabilir, açık başlar) |
| `frame` | Profil çerçevesi | VIP 1, Rütbe 1 | gösterim (görünüm `vipLevel`, `noble`; VIP halkası kişinin düğmesiyle kapanabilir, açık başlar) |
| `hide_levels` | Seviyeleri gizle | VIP 1, Rütbe 1, Abonelik | evet (`profiles.mjs`) |
| `auto_messages` | Otomatik mesajları kapat (31 Aralık 2026) | Abonelik | evet (`privacy.mjs`, `auto-chat.mjs`) |
| `sub_badge` | Abone rozeti (31 Aralık 2026) | Abonelik | evet (`economy.mjs` `looksOf`: `sub`) |
| `room_password` | Oda şifresi / kilitleme | VIP 1, Rütbe 1 (ya da oda Lv.4) | evet (`rooms.mjs`) |
| `vip_store` | VIP mağaza eşyaları (kapı) | VIP 1; her eşyanın kendi VIP seviyesi de geçerli, burada seçilen en düşük sınırdır | evet (`economy.mjs`) |
| `vip_gifts` | Üyelere özel hediyeler (kapı) | VIP 1; her hediyenin kendi VIP seviyesi de geçerli (Hediyeler sayfası; uygulamanın kendi VIP hediyeleri VIP 2'den başlar), burada seçilen en düşük sınırdır | evet (`gifts.mjs`) |
| `silent_visit` | Sessiz ziyaret | VIP 7 | evet (`social.mjs`; kişi Ayarlar › VIP ayrıcalıklarım'dan kapatabilir, açık başlar) |
| `entry_greeting` | Giriş efekti | Rütbe 1 | gösterim |
| `visitors` | Profiline bakanları gör | Abonelik | evet (`social.mjs`) |
| `discover_boost` | Ana Sayfa'da öne çıkma | Yankı 1 | telefonda sıralama; kişi Ayarlar › VIP ayrıcalıklarım'dan kapatabilir (açık başlar), kapalıyken sunucu Keşfet kartına `noBoost` koyar |
| `moments_post` | Anlar'da paylaşım (kapı) | Yankı 5 | evet (`moments.mjs`) |

**Kapı** olan haklar (Anlar, VIP hediyeleri, VIP mağaza eşyaları) kapatılamaz; yalnız seviyesi değişir.

Eski `casino` hakkı (Oyun Salonu kapısı) 30 Kasım 2026'da kaldırıldı; kayıtlı seviye ayarlarından da silindi (`183_oyun_temizlik`). API oyunları yalnız her oyunun kendi en düşük seviyesine bakar ([`API_OYUNLARI.md`](API_OYUNLARI.md)).

Henüz yapılmamış olanlar (#164'te gizlendi):
- Özel giriş duyurusu.
- Renkli sohbet balonu.
- Puanla alışveriş.
- Profil kartı çerçevesi.
- Hediye serisi efekti.
- Kendi unvanını yaz.
- Dolu odaya girme.
- Mesaj çevirisi.
- Kazanç bonusu (Yankı).
- Madalya.
- Mikrofon halkası.
- Seviye hediyesi.
- Odada ve platformda seviye duyurusu.
- Arama indirimi, günlük ücretsiz eşleşme, altın isim, Hoş Geldin Kutusu (Abonelik).

Bir hakkın seviyesi değişince sunucu da onu uygular. Örnek: sessiz ziyaret VIP 5'e çekilirse VIP 5 kişinin ziyareti görünmez olur. Kapatılan hak sunucuda da kapanır.

### Seviye düşmesi

VIP, Cömertlik ve Yankı için ayrı ayrı. **Başlangıçta kapalı**: siz açana kadar kimsenin seviyesi değişmez.

| Ayar | Anlamı | Örnek |
|---|---|---|
| Açık | Kural çalışıyor mu | kapalı |
| Hareketsizlik (gün) | Bu kadar gün hareket yoksa düşer | 30 |
| Kaç seviye | Her düşüşte kaç seviye | 1 |
| Ne sıklıkla (gün) | Hareketsizlik sürerken ne sıklıkla tekrar düşer | 30 |
| Taban | Bunun altına düşmez | 0 |

"Hareket" sistemlere göre şöyle:
- **VIP:** mağazadan jeton yüklemek.
- **Cömertlik:** sayılan bir harcama.
- **Yankı:** birinden hediye ya da ücretli arama geliri almak. Yayıncı çalışmayı bırakınca Yankı'sı düşer.

Nasıl işler:
- **Her gün bir kez:** Kuralı tutan kişinin puanı, düşeceği seviyenin eşiğine indirilir. VIP'te `svip_xp`; Cömertlik ve Yankı'da defter değişmez, kişiye bir "düşüş payı" yazılır.
- **Kayıt ve haber:** Her düşüş kaydedilir (`level_drops`: kim, hangi sistem, hangi seviyeden hangisine, puan önce/sonra). Kişiye bildirim gider, örnek: "30 gündür jeton yüklemediğin için VIP seviyen 5'ten 4'e düştü. Yükleme yapınca puanın yeniden artar."
- **Geri kazanma:** Yeni hareket puanı her zamanki gibi artırır.
- **Etkilenmeyenler:** Abonelik ve Rütbe süreyle biter, düşmeye girmez.
- **Panelde önizleme:** Kural açılmadan önce "bu kuralla bugün N kişi düşer" gösterilir.
- **Çifte düşme olmaz:** Her kişi düşürülmeden hemen önce yeniden okunur; arada yükleme, harcama ya da hediye geldiyse düşmez.
- **Test sunucusu:** Yönetici hesapları orada her seviyenin en üstünde görünür; düşmeye girmez.
- **Veri ve silme:** Kişinin düşüşleri "Verilerimin kopyası"nda yer alır; hesap silinince düşüş kayıtları da silinir.

**Hukuk ve mağaza:** Parayla kazanılan VIP düşebilecekse bu açıkça yazılmalı.
- Kural açıkken VIP ve Seviye sayfaları kuralı kendi cümlesiyle gösterir.
- Kullanım Koşulları'na genel bir madde eklenir.

### Telefonlar ve eski APK'lar

- **Yeni uygulama:** `GET /api/catalog?levels=1` ile bütün ayarları alır (`levels`). `/api/me` kişinin kendi seviyelerini sunucunun hesabıyla verir; telefon artık eşikleri kendi içinde hesaplamaz. Ayar değişince katalog sürümü (`v`) artar, telefonlar yeniden okur.
- **Eski APK'lar** ayarları istemez ve kendi içindeki eşiklerle gösterir. Eşik değişirse kişinin kendi telefonunda gördüğü seviye bir süre sunucununkinden farklı olabilir. Sunucunun denetimleri (hediye kilidi, sessiz ziyaret, Anlar) herkes için yeni ayara göre çalışır.
  - Panel eşik değişirken bunu söyler.
  - Yeni APK yayıldıktan sonra Canlı ayarlar'daki "en düşük sürüm" yükseltilerek eski APK'lar güncellemeye yönlendirilir.
- **Oda seviyeleri ekranı (sahipler, 1 Ocak 2027):** Oda seviyesinin verdiği her şey panelde tek ekrandadır: Odalar ve oyunlar › Oda seviyeleri (`server/api/room-levels-admin.mjs`, uçlar `/api/admin/room-levels…`; yetki `app.settings`). Hangi özellik hangi seviyede açılır (düzen, arka plan, etkinlik teması, çerçeve, hak; `null` = Kapalı), seviyenin sayıları (XP, kişi, yetkili, içindeki Süper Yönetici, DJ, mikrofon, ücretsiz koltuk rengi) ve adı, ajans odasının mikrofonu, etkinlik ve oda açma şartı. Kural listesi ve varsayılanlar `room-level-rules.mjs`'dedir; her değerin tek yeri vardır: XP ve adlar oda seviye belgesinde, kişi sınırı, Patron koltuğu, mikrofon izni, unvan, etkinlik ve Cömertlik şartı canlı ayarlarda, ücretsiz arka planın seviyesi `room_bgs`'te. Bir kayıt hepsini tek işlemde yazar.
  - Kayıttan önce `/preview` bugünkü odalara etkisini söyler; kaybeden oda varsa kayıt `confirm` ister (409). Başka biri arada değiştirdiyse `stale` (409). Kimse mikrofondan ya da odadan atılmaz: kapanan düzeni kullanan oda onda kalır, yeniden seçemez.
  - Her kayıt `room_level_changes`'te durur (kim, ne zaman, neden, eski ve yeni değer; yalnız eklenir, göç 353); "Geri al" da yeni bir kayıttır.
  - Yeni düzenler (`fresh`) 1.2.14'ten eski uygulamada çizilemez: seviyesi şimdiden verilir ve saklanır ama zorunlu sürüm 1.2.14 olana kadar herkese kapalıdır, o gün kayıt gerekmeden kendiliğinden açılır (`room-rules.mjs layoutLevel`). Yeni özelliklerin hepsi Kapalı gelir; "Onaylanan tabloyu doldur" sahiplerin 1 Ocak tablosunu taslağa koyar, kaydetmez.
  - Seviye kutlaması: `room-celebrate.mjs`; yalnız `?roomlevel=1` ile dinleyen uygulamaya gider, şifreli, gizli ve yalnız üyeye açık oda duyurulmaz.
- **Oda eşikleri:** Odanın seviyesini (Lv.N) her zaman sunucu söyler, eski APK'da da. 5 Aralık 2026'dan sonraki APK, oda ayarlarındaki "Oda seviyesi" satırını ("Lv.N için X XP daha", çubuk) ve Oda Seviyesi ekranının kartlarını da panelin eşikleriyle (katalogdaki `levels.room.points`) çizer; bozuk ya da eksik gelirse kendi tablosuna döner. Daha eski APK'lar bu satırda ve kartlarda kendi içindeki eşikleri yazar: panelde eşik değişince "kaç XP kaldı" orada yanlış görünür (ör. Lv.2'yi 5.000'den 8.000'e çıkarınca 6.000 XP'lik Lv.1 oda dolu çubuk ve "0 XP" görür). Seviye, kilitler ve haklar etkilenmez.
- **Rütbe fiyatı ve günü (para kuralı):** Kimse gördüğünden farklı bir fiyat ya da gün için ödemez.
  - Yeni uygulama gösterdiği fiyatı ve günü gönderir; biri değiştiyse `409 price_changed` döner (yenisi gelir), jeton düşmez.
  - Eski APK kendi içindeki kademeyi gösterir. Panelde adı, fiyatı ya da günü değişmiş kademeyi almak isteyince `update_required` alır ("uygulamayı güncelle"), jeton düşmez.
  - Başarılı bir alımın tekrarı (bağlantı koptu, telefon yeniden gönderdi) fiyat sonradan değişse de aynı alım sayılır, ikinci kez ödetmez.
- **Abonelik paketleri:** Panelde gizlenen paket yeni uygulamada görünmez. Eski APK kendi içindeki üç paketi göstermeye devam eder ve mağazadan alabilir; satışı gerçekten durdurmak için paket Play Console'da da kapatılmalı. Mağazada ödenmiş bir abonelik, paket gizli olsa da açılır (para alınmış).

### Para ve hukuk kuralları

- Düşme kuralı başlangıçta kapalı. Açılınca kişiye bildirim gider ve kural sayfada yazar.
- Abonelik ve Rütbe süresi dolmadan geri alınmaz.
- Panelden yapılan her değişiklik denetim kaydına yazılır (`audit_events`, önce / sonra).
- **Eşik yükseltilirse ve düşme kuralı kapalıysa:** Bugünkü seviyesi yeni eşiğin altında kalan kişinin seviyesi düşer. Panel kaydetmeden önce kaç kişinin etkileneceğini gösterir ve onay ister.

## Adımlar

1. **Sunucu ve panel (yeni APK gerekmez):** sunucu tarafı yapıldı (17 Kasım); panel sayfası panel deposunda.
   - Ayar tabloları, haklar kataloğu.
   - Sunucu denetimlerinin ayardan okunması.
   - Düşme işi (kapalı), önizleme, denetim kaydı.
   - Panelde **Seviyeler** sayfası: VIP, Rütbe, Cömertlik, Yankı, Abonelik sekmeleri.
2. **Uygulama (yeni APK):** yapıldı (17 Kasım).
   - Telefon ayarları katalogla birlikte okur (`levels=1`), telefonda saklar; bozuk bir bölümde o bölüm için uygulamanın kendi tablosunu kullanır.
   - Şunlar ayara uyar: VIP sayfası (seviye adları, puanları, hakları), Abonelik (görünen paketler, etiket, fiyat; üstü çizili fiyat 0 ise gösterilmez), Rütbe (ad, fiyat, gün, haklar), Seviye sayfası (puanlar, grup adları, haklar), seviye rozetleri.
   - Panelde değişmiş bir Rütbe kademesi gösterilen fiyat ve günle alınır (`POST /api/shop/buy`); ret gelirse rütbe geri alınır ve sebebi yazılır.
   - Seviye düşmesi açıksa VIP ve Seviye sayfaları kuralı kendi cümlesiyle yazar; VIP kartında "kalıcı" yazmaz.
   - Yerelde gerçek sunucuyla denendi: "Er" kademesi 20.000 jeton / 15 gün yapıldı; telefon 20.000 jetonla aldı, sunucu 15 gün verdi.
   - VIP, Seviye, profil ve mağaza ekranları ayarları sunucudan okur.
   - Kişinin kendi seviyesi sunucudan gelir.
   - Düşme kuralı açıksa sayfalarda yazar.
   - Abonelikte mağazanın gerçek fiyatı gösterilir.
3. **Görseller:** Her seviyeye çerçeve ve giriş efekti panelden yüklenir (hediyelerdeki gibi: saydam PNG, video ya da SVGA). Telefonlar indirir. Yeni APK 2. adımla birlikte çıkar.
4. **Eksik haklar:** Sahibin seçtiği sırayla, her biri ayrı. Önerilen ilk dört: renkli sohbet balonu, profil kartı çerçevesi, kendi unvanını yaz, özel giriş duyurusu. Mesaj çevirisi ücretli bir çeviri servisi ister.

## Açık kararlar (varsayılanla)

| Konu | Varsayılan |
|---|---|
| Jeton Noktası'ndan alınan jeton VIP puanına sayılsın mı? | Hayır (bugünkü gibi); panelde ayar olarak eklenebilir |
| Düşüşte bildirim | Evet, uygulama içi bildirim |
| Düşme kuralı varsayılanı | Kapalı |
| Bugünkü değerler | Ayarlar bugünkü kodun değerleriyle başlar; hiçbir şey kendiliğinden değişmez |

## VIP aylık değerlendirme (24 Kasım 2026, sahipler)

Kod: `server/api/vip-month.mjs`, migration 124; uygulama `components/vip/vip-month.tsx` (VIP sekmesi: "Bu ay" kartı ve
"Seviye koruma tablosu"). Panelin VIP "seviye düşmesi" (hareketsizlik) kuralı VIP için kalktı; bu kural yerine geçti.

| VIP | Toplam puan | Aylık koruma | Sonraki seviye için |
| --- | --- | --- | --- |
| 1 | 25.000 | 25.000 | 37.500 |
| 2 | 62.500 | 37.500 | 62.500 |
| 3 | 125.000 | 62.500 | 75.000 |
| 4 | 200.000 | 75.000 | 175.000 |
| 5 | 375.000 | 175.000 | 375.000 |
| 6 | 750.000 | 375.000 | 1.250.000 |
| 7 | 2.000.000 | 1.250.000 | 3.000.000 |
| 8 | 5.000.000 | 3.000.000 | 5.500.000 |
| 9 | 10.500.000 | 5.500.000 | 9.500.000 |
| 10 | 20.000.000 | 9.500.000 | — |

- **Dönem:** takvim ayı (Türkiye). Her ayın 1'i 00:00'da önceki ay değerlendirilir (iş 5 dakikada bir bakar).
- **Puan:** 1 yüklenen jeton = 1 puan (mağaza, Jeton Noktası, yönetim yüklemesi); iade ve geri alınan yükleme düşer.
  Her puan zamanıyla yazılır (`vip_points`), ayın puanı kesin hesaplanır.
- **Karar:** ay içinde yükselen yeni seviyesinde kalır; seviyesinin aylık koruma puanını yükleyen korur; yüklemeyen ya da
  yetmeyen **bir seviye düşer**; bir sonraki ay da tutmazsa **VIP sıfırlanır** (baştan başlar). Tutan bir ay sayacı sıfırlar.
- **Her ay** seviyenin kendi puanından başlar (`users.svip_xp` = seviyenin eşiği): bir üst seviyeye geçmek için o ay
  tablodaki "sonraki seviye için" kadar yüklenir.
- **İlk VIP ayı** değerlendirilmez; puanı ve seviyesi sonraki aya taşınır, sonraki ayın sonunda birlikte değerlendirilir.
  Dağıtım günü VIP olan herkes için bu ay ilk aydır.
- **Bildirim:** her karar SimilarClub Sistem'den (`vip` kategorisi; panelden kapatılabilir). Düşüşler `level_drops`'a da yazılır.
- **Yükseltme koruma dönemi:** seviyesini koruyup yükseltemeyen üye, değerlendirmeye `vip_extend_offer_days` gün kala,
  `vip_extend_price` jetona değerlendirmeyi `vip_extend_days` gün erteler (ayda bir). Canlı ayarlar › VIP; fiyat 0 iken
  kapalı (sahipler fiyatı girecek). `GET /api/vip/month`, `POST /api/vip/extend {price, ref}` (fiyat değiştiyse 409
  `price_changed`, yeni fiyat ve gün cevapta; jeton alınmaz). Uygulama (Aralık 2026'dan sonraki) yeni fiyatı kartta
  hemen gösterir ve "Fiyat değişti" diye yeni fiyatla bir kez daha sorar; önceki uygulama sayfadan çıkıp dönene kadar
  eski fiyatı gösterir. Yönetici: `POST /api/admin/vip/month/run`.
- **VIP 0** iken (henüz VIP 1'e ulaşmamış) puan aylar boyunca birikir; VIP 1'e ulaşınca ilk ayı başlar.
- **Eski APK'lar:** "Bu ay" kartını ve tabloyu göstermez; kararlar sunucuda verilir, bildirim gider.

## Test hesapları (12 Aralık 2026)

Sahipler: "idye özel bir şey yapsak, test etmekte zorlanıyorum". Panel › Canlı ayarlar › Acil durum ve sürüm › **Test
hesapları** (`test_ids`): virgülle en çok 20 uygulama ID'si. Listedeki hesabın Cömertlik ve Yankı puanı her okumada en
üst seviyenin puanı sayılır (`test-admin.mjs` `testAccountsOf`, `wealth-points.mjs`): seviye isteyen her kilit (Şanslı
hediye, oda açma, API oyunları…) açılır, profilde de en üst seviye görünür. Jeton, VIP, rütbe, sıralamalar ve defter
değişmez; ID listeden çıkınca gerçek seviyesine döner. Test sunucusundaki "yönetici en üstte" kuralından bağımsızdır,
canlıda da çalışır.
