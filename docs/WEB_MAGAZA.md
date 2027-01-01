# Web mağazası (SimilarClub Coins Bank)

Sahiplerin isteği (8 Aralık 2026): uygulamadan bağımsız, telefonda (WhatsApp'ın içindeki tarayıcı dahil) açılan, güvenli
bir web jeton mağazası. Kişi SimilarClub hesabıyla girer, paketi seçer, ödemeyi **ödeme kuruluşunun kendi sayfasında**
yapar; jeton yalnız kuruluşun sunucusu ödemeyi doğruladıktan sonra hesaba yüklenir.

> **Ad karışmasın:** uygulamadaki eski "Coins Bank" ekranı (`app/src/app/coins-bank.tsx`, [`COINS_BANK.md`](COINS_BANK.md))
> **Jeton Noktası**dır (bayi hesapları). Bu belge ondan ayrı olan **web mağazasını** anlatır. Panelde sayfanın adı
> "Coins Bank (web mağaza)".

**Bugünkü durum:** her şey yapıldı ve test edildi, ama **gerçek para kapalı**. Sunucuda yalnız bir **test ödeme
sağlayıcısı** (mock) var; o da yalnız test sunucusunda çalışır ve verdiği jeton test jetonudur (para çekmeye dönemez).
Gerçek ödeme için bir ödeme kuruluşunun onayı, sözleşmesi ve sahiplerin kararı gerekiyor:
[`WEB_MAGAZA_YAYIN.md`](WEB_MAGAZA_YAYIN.md) › Onay bekleyenler.

İlgili belgeler:

| Belge | Ne |
| --- | --- |
| [`ODEME_SAGLAYICI_REHBERI.md`](ODEME_SAGLAYICI_REHBERI.md) | Gerçek ödeme kuruluşunu bağlama rehberi (iyzico, PayTR, Param, Stripe…) |
| [`WEB_MAGAZA_GUVENLIK.md`](WEB_MAGAZA_GUVENLIK.md) | Güvenlik test raporu: ne denendi, sonuç |
| [`WEB_MAGAZA_YAYIN.md`](WEB_MAGAZA_YAYIN.md) | Canlıya alma rehberi ve onay bekleyen her şey |
| [`SUNUCU.md`](SUNUCU.md) | Uç noktaların tablosu (Web mağazası bölümü), alarm kodları, göç 235 |

---

## Satın alma akışı

1. Kişi `https://<alan>/store` adresini açar (ya da WhatsApp'ta paylaşılan bir paket bağlantısını:
   `/store/package/2500`). Sayfa giriş olmadan da paketleri gösterir.
2. **Giriş:** kişi uygulamadaki 8 haneli ID'sini yazar. Sunucu **uygulamanın içine** (Mesajlar › Similar Ekibi, bildirimle) 6 haneli
   bir kod gönderir; kişi kodu web sayfasına yazar. Kod 10 dakika geçerli, 5 yanlış denemede biter; bir hesaba saatte en
   çok 5, bir bağlantıdan 20 kod. Böylece başkasının ID'sini bilen biri o hesaba giremez: kod yalnız hesabın sahibinin
   telefonuna gelir. Parola yoktur, web'de saklanan bir şifre yoktur.
3. **Hesap doğrulama:** sayfa kişinin adını (gizlenmiş: `A** Y*****`), ID'sini ve fotoğrafını gösterir; kişi doğru hesap
   olduğunu görür. Sipariş, sayfanın gösterdiği ID'yi de gönderir; arada oturum değişmişse sipariş açılmaz.
4. **Paket seçimi ve özet:** jeton, hediye jeton, fiyat, ödeme kuruluşu. (Fiyatın yanında "KDV dahil" yazıp yazmayacağını
   mali müşaviriniz söylemeli; şu an sayfada KDV sözü yok.)
5. **Onaylar:** mesafeli satış sözleşmesi + ön bilgilendirme, ve "jetonlar hemen yüklenir; yüklendikten sonra cayma
   hakkı kalkar" onayı. İkisi işaretlenmeden ödeme düğmesi çalışmaz; onaylanan sözleşme sürümü siparişe yazılır.
6. **Ödeme:** kişi ödeme kuruluşunun sayfasına gider. **Kart bilgisi bizim sunucumuza hiç gelmez.**
7. **Doğrulama:** kuruluş sunucumuza imzalı bir bildirim (webhook) gönderir; sunucu ayrıca kuruluşa ödemeyi sorar.
   Tarayıcının "başarılı" sayfasına dönmesi **tek başına hiçbir şey yüklemez**.
8. **Yükleme:** tutar ve para birimi siparişle aynıysa jeton **bir kez** yüklenir; uygulamada kişiye bildirim gelir.
9. **Makbuz ve geçmiş:** sipariş numarası (`SC-XXXX-XXXX`), makbuz sayfası, geçmiş siparişler.

Bildirim hiç gelmezse sunucu dakikada bir açık siparişleri kuruluşa sorar (mutabakat); kişinin sayfası da beklerken
sorar. Bir ödeme süresi (30 dakika) içinde tamamlanmazsa sipariş kapanır.

### Kim alamaz

- Hesabı silinmiş ya da kısıtlanmış (ban) kişi.
- **18 yaşından küçük** (profildeki doğum tarihi); doğum tarihi olmayan da alamaz (ayarla değişir).
- Profil ülkesi ya da kartın ülkesi izinli ülkelerden değilse (varsayılan yalnız `TR`): sipariş riskli sayılır, ödeme
  bekletilir.
- **Kimlik doğrulaması (KYC):** 30 günde toplam **10.000 TL** üstü alım için uygulamada onaylı kimlik doğrulaması
  (Ben › Kimlik Doğrulamam, [`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md)) gerekir. Eşik panelden değişir; 0 kapalı demektir.

---

## Paketler

Fiyatı **sunucu belirler**. Sayfa gösterdiği fiyatı ve jetonu gönderir; arada değişmişse sipariş açılmaz (409
`price_changed`), kişi yeni fiyatı görür.

| Paket | Fiyat | Başlangıçta |
| --- | --- | --- |
| 500 jeton | 100 TL | satışta |
| 1.000 jeton | 200 TL | satışta |
| 2.500 jeton | 500 TL | satışta |
| 5.000 jeton | 1.000 TL | satışta |
| 10.000 jeton | 2.000 TL | satışta |
| 15.000 / 25.000 / 50.000 / 75.000 / 100.000 / 250.000 / 500.000 jeton | 3.000 – 100.000 TL | **kapalı**: ödeme kuruluşunun limit onayından sonra |

"Satışta" demek, mağaza açıldığında görünür demek; mağazanın kendisi kapalı başlar. Paketler panelden düzenlenir
(Para › Jeton satışı › Coins Bank › Paketler): jeton, ek jeton, fiyat, rozet ("Popüler", "En avantajlı", "Yeni"),
sıra, başlık. Paketi satışa açmak ya da ucuzlatmak yalnız Süper yönetici yapabilir ve onay ister. Tek sipariş
limitinin üstündeki paket satışa açılamaz. Fiyatı değişen paketin açık siparişleri eski fiyatıyla biter. Paket
silinmez, kaldırılır (bağlantısı "paket yok" der).

Jetonun 1.000'i bugün 220 TL'den toptan satılıyor (Jeton Noktası); web fiyatı 1.000 jeton = 200 TL. **Bu sizin
kararınız**, paneldeki paket fiyatından değişir.

### Daha fazla satın al (17 Aralık 2026)

Sahiplerin kararı: paketler 100.000 jetona kadar; üstü için kişi istediği miktarı yazar.

- Ana sayfada paketlerin altında **Daha fazla satın al** kartı (aşağıda, Hediye jetonu sayfalarda); sayfası
  `/store/custom` (ya da `/magaza/custom`). Kişi **jeton** ya da **TL** yazar, diğeri hemen hesaplanır; ödemeden önce
  jeton, hediye jeton, yüklenecek toplam ve ödenecek tutar görünür.
- Oran: **1.000 jeton = 253,00 TL** (Google Play ile aynı, jeton başı 0,253 TL). Fiyat kuruşa yukarı, TL yazılınca
  jeton aşağı yuvarlanır: kimse ödediğinden fazla jeton almaz, ödenecek tutar yazılandan birkaç kuruş az olabilir.
- En az **100.001 jeton**, en çok tek sipariş limitinin (`limits.orderMaxKurus`) aldığı kadar. Tek sipariş limiti
  100.001 jetonun fiyatından (25.300,26 TL) düşükse kart hiç görünmez.
- **100.000 jetonun üstündeki her alıma hediye jeton**, yüzdesi panelden (varsayılan %5; sahiplerin 17 Aralık kararı
  %7), aşağı yuvarlanır: %7'de 150.000 jeton → +10.500. Hediye, paketlerin hediye jetonu gibi yüklenir; iade ve ters
  ibrazda jetonla birlikte geri alınır.
- Fiyatı ve hediyeyi **sunucu hesaplar**; sayfa gösterdiğini gönderir, farklıysa 409 `price_changed` (yeni teklifle),
  sınır dışıysa 409 `custom_unavailable`. Limitler, risk puanı, ilk alım kuralı, KYC paketlerdeki gibi işler; 30 günde
  10.000 TL üstü alım (varsayılan) onaylı kimlik ister, yani her "Daha fazla satın al" siparişi kimlik doğrulaması ister.
- Sipariş bir paket siparişi gibi kaydedilir: paket kodu `custom`, `package_id` boş (göç 283); satın alma kaydı `web_custom`.
  "custom" kodu paketlere verilemez.
- Ayarlar panelde (Coins Bank › Ayarlar › Daha fazla satın al): açık/kapalı, 1.000 jeton fiyatı, en az jeton, hediye
  eşiği, hediye yüzdesi. Açmak, ucuzlatmak, eşiği ya da en az jetonu düşürmek, hediyeyi artırmak **riskli değişiklik**:
  Süper yönetici ve onay ister. Varsayılanı açık; görünmesi için tek sipariş limitinin yükseltilmesi gerekir.

### Hediye jetonu sayfalarda (17 Aralık 2026)

Sahiplerin kararı: kartla satılan her pakette **%5 hediye jeton** (paketin panelde yazan ek jetonu, jeton × 0,05),
fiyatlar Google Play ile aynı (1.000 jeton = 253 TL). Sayfalar hediyeyi ve yüzdesini **paketten ve ayardan okur**,
kodda sayı yok: panelde değişince sayfa da değişir.

- **Ana sayfa:** paketlerin üstünde bant, "Kartla alımlarda %5 hediye jeton". Yüzde, satıştaki bütün paketlerin
  hediyesi aynı yüzdeyse yazılır (`packsGiftPct`); farklıysa yüzdesiz "Kartla alımlarda hediye jeton", hiçbirinde
  yoksa bant yok. Oran satırı ("1.000 jeton = 253,00 TL") hediye olsa da görünür.
- **Her paket:** asıl jeton, altın şerit "+50 hediye", altında "Toplam 1.050 jeton", fiyat. Telefonda (560 px altı)
  fiyat yazıların altına iner; yazılar satırın bütün genişliğini kullanır.
- **Paket sayfası:** "+50 hediye jeton", "Hesabına toplam 1.050 jeton yüklenir."; özette Paket, Hediye jeton (%5),
  Hesabına yüklenecek, Ödenecek.
- **Daha fazla satın al kartı:** panelin yüzdesiyle "%7 hediye" şeridi ve "Kaç jeton istiyorsun?" kutusu; yazdıkça
  ödenecek TL, hediye ve toplam jeton hesaplanır (`store.js`, sunucunun yuvarlamasıyla). "Devam et"
  `…/custom?coins=150000` açar (betiksiz de): sayı doldurulmuş ve hesaplanmış gelir, sipariş yine sunucuda fiyatlanır.
  Sınır dışı sayı yazılınca kutunun altında neden yazar ve form gitmez.
- **Sipariş, makbuz, Siparişlerim:** Paket (özel miktarda "Jeton"), Hediye jeton (%5) +50 jeton, Toplam jeton. Yüzde,
  hediye jetonun temiz bir yüzdesiyse yazılır (`giftPctOf`, bir ondalık), değilse yalnız "Hediye jeton".
- Uygulamadan gelen bağlantı (`/magaza/app`) ana sayfaya açılır, aynı görünüm.
- Uygulamada da aynı ad: yükleme bildirimi "Hediye: +50 hediye jeton.", cüzdan hareketi "Jeton satın alma (+50 hediye
  jeton)" (eskiden "ek jeton"; eski hareketler olduğu gibi kalır). Panelin paket alanının adı "ek jeton" kalır.

---

## Para kuralları (neden güvenli)

- **Fiyat sunucuda.** Tarayıcının gönderdiği tutar hiçbir zaman kullanılmaz; yalnız "gösterdiğim buydu" kontrolü için.
- **Yalnız kuruluşun sözü.** Jeton, imzalı bildirim + kuruluşa sorulan cevapla yüklenir. Başarı sayfası, sahte bildirim,
  imzasız ya da 5 dakikadan eski (tekrar oynatılan) bildirim hiçbir şey yüklemez ve kayda geçer.
- **Bir kez.** Aynı bildirim 100 kez de gelse, aynı anda da gelse jeton bir kez yüklenir: sipariş satırı kilitlenir,
  bildirim kimliği bir kez işlenir, satın alma kaydı (`purchases`, `UNIQUE (platform, transaction_id)`) ve kayıt
  defteri referansı (`web:<sipariş>`) ikinci yüklemeyi veritabanında da engeller.
- **Tutar ve para birimi eşleşmeli.** Farklı tutar ödenmişse jeton yüklenmez, ödeme **bekletilir** ve incelemeye düşer.
- **Bekletme.** Risk puanı yüksek, kart ülkesi izinsiz, acil durdurma açıkken gelen, hesabı silinmiş/kısıtlanmış, limit
  aşan ödeme: para gelmiştir ama jeton yüklenmez; personel karar verir (iki kişiyle yükle ya da iade et).
- **Yarıda kalan işlem hiçbir şey bırakmaz.** Yükleme tek bir veritabanı işlemidir; arada hata olursa hiçbir satır
  yazılmaz, kuruluşun tekrar gönderdiği bildirim baştan, bir kez işler (geri alma testi).
- **Değiştirilemez defter.** Her jeton hareketi kayıt defterine eklenir, silinmez; para denetimi
  ([`PARA_DENETIMI.md`](PARA_DENETIMI.md), `webstore` kuralı) her saat web siparişleriyle defteri, satın alma
  kayıtlarını ve jeton partilerini karşılaştırır.
- **Web jetonu normal mağaza jetonudur.** Hediye edilince elmasa döner; elmas **7 gün kilitli** kalır (kart ters
  ibrazı haftalar sonra gelebilir; `LOCK_DAYS_WEB` ile uzatılabilir, kısaltılamaz).
- **İade ve ters ibraz (chargeback).** Jetonlar Google Play iadesi gibi geri alınır: harcanmamış jeton nerede olursa,
  hâlâ kilitli hediye elması, ajans komisyonu. Geri alınamayan (harcanmış jeton, kilidi açılmış elmas) **incelemeye**
  düşer; personel iki kişiyle bakiyeden geri alabilir. Ters ibraz geçmişi olan hesap yeni sipariş açamaz (risk +100).
  İade kaydedilir kaydedilmez açık uygulamalar bakiyeyi yeniden okur (canlı hat `wallet`, `live-line.mjs lineWallet`;
  önce ~1 dk'lık yoklamayı bekliyordu) ve jetonu alınan her hesaba bir kez SimilarClub Sistem bildirimi gider
  ("İade: 1.000 jeton hesabından geri alındı", kategori `refund`, kasa sesi yok: `refund-notice.mjs`). Google Play
  iadesi, yönetici iadesi, yükleme/üretim geri alma ve davet ödülü geri alma da aynı hat olayını gönderir.
- **Test parası gerçek paraya karışmaz.** Test sağlayıcısının jetonu `test` kanalındadır; test sunucusunda gerçek
  ödeme, gerçek sunucuda test sağlayıcısı çalışmaz.

### Limitler (varsayılan, panelden değişir)

| Limit | Varsayılan |
| --- | --- |
| Tek sipariş | 2.000 TL |
| Kişi başı günlük (24 saat) | 5.000 TL |
| Kişi başı aylık (30 gün) | 20.000 TL |
| Yeni hesap (ilk 7 gün) günlük | 1.000 TL |
| Kişi başı saatte sipariş | 5 |
| Aynı anda ödenmemiş sipariş | 3 |
| Bir bağlantıdan saatte sipariş | 20 |
| Günde başarısız ödeme | 5 |
| Mağazanın günlük toplamı | sınırsız (0) |
| Kimlik doğrulaması şartı | 30 günde 10.000 TL üstü |

Limit yükseltmek, risk puanını gevşetmek, yeni ülke eklemek, yaş ya da doğum tarihi şartını gevşetmek, kimlik şartını
kapatmak, iki kişi kuralını kapatmak ve mağazayı açmak **yalnız Süper yönetici** yapabilir ve ikinci bir onay ister.

### Risk puanı

| Ne | Puan |
| --- | --- |
| Daha önce ters ibraz | +100 her biri (sipariş açılmaz) |
| Daha önce web iadesi | +20 her biri (en çok 60) |
| Hesap 1 günden yeni / 7 günden yeni | +30 / +15 |
| Son 24 saatte 2 / 3+ başarısız ödeme | +15 / +30 |
| Aynı bağlantıdan 24 saatte 2 / 3+ başka hesap | +10 / +25 |
| İlk alım ve günlük limitin yarısı kadar | +15 |
| Doğrulanmış telefon, e-posta, Google ya da Apple yok | +10 |
| Profil ülkesi izinli değil | +40 |

50 puanda ödenen sipariş **bekletilir**, 80 puanda sipariş **hiç açılmaz** (panelden değişir).

---

## Yönetim (Finans paneli › Para › Jeton satışı › Coins Bank (web mağaza))

| Sekme | Ne |
| --- | --- |
| Özet | Bugün, 7 ve 30 gün: satış, net, iade, ters ibraz (gerçek ve test ayrı); bekleyen, bekletilen, onay bekleyen, açık inceleme, reddedilen bildirim, riskli sipariş; mağazanın durumu; **Acil durdur** |
| Siparişler | Üstte **Uygulama** ve **Site** satışlarının ayrı toplamı (bugün, 7 gün, 30 gün, hepsi; gerçek para, iadeler düşülmüş); her siparişte nereden verildiği (Uygulama · Android, Uygulama · iPhone, Site); durum, para (gerçek/test), nereden ve arama (sipariş no, kişinin ID'si, ödeme no) süzgeci; kişiye göre toplamlar; bir siparişin bütün geçmişi: sağlayıcı bildirimleri, personel işlemleri, kayıt defteri; **CSV raporu** (en çok 1 yıl, kimlik doğrulaması ister) |
| Onay bekleyenler | İade, ters ibraz, bekletilen ödemeyi yükleme, harcanmış jetonu geri alma. **Biri ister, başka biri onaylar**; kendi isteğini onaylayamaz, kendi hesabının siparişinde işlem yapamaz |
| İncelemeler | Geri alınamayan jeton ya da elmas, tutar farkı; personelin notuyla kapanır |
| Paketler | Ekle, düzenle, kaldır |
| Ayarlar | Ödeme sağlayıcısı, limitler, risk, yaş, ülkeler, ödeme süresi, iki kişi kuralı, şirket bilgileri, ödeme ve banka notları (TR/EN), sözleşme sürümü, avukat onayı, WhatsApp; **ayar geçmişi** |
| Bağlantılar | Her paketin WhatsApp'ta paylaşılacak bağlantısı (kopyala, WhatsApp metni) |
| Kayıtlar | Sağlayıcı bildirimleri (imzası tutmayanlar dahil) ve denetim kaydı |

**Yetkiler** (panelin Roller ekranında):

| Yetki | Ne | Hazır kimde |
| --- | --- | --- |
| `app.store` | Her şeyi görmek, acil durdurmayı açmak | Süper yönetici, finans yöneticisi |
| `app.store_manage` | Paket, fiyat, limit, şirket, yasal metin | Yalnız Süper yönetici |
| `app.store_money` | İade, ters ibraz, yükleme, geri alma | Yalnız Süper yönetici |

**İki kişi kuralı için `app.store_money` iki ayrı kişide olmalı.** Bugün yalnız Süper yöneticide; bir kişiye daha
verilmezse para işlemleri onay bekler.

**Kimliğimi doğrula:** her değişiklikte (ve CSV'de) uygulama, son **10 dakika** içinde parola ve kodla kimlik
doğrulanmış olmasını ister. Panel girişi de sayılır; sonrası için sayfa parolayı ve kodu yeniden sorar.

**Acil durdurma:** görme yetkisi olan herkes açabilir; mağaza hemen sipariş almaz, bu arada gelen ödemeler
yüklenmez, bekletilir. Yalnız Süper yönetici kaldırabilir. Sunucuda tamamen kapatmak için `.env`'e `STORE_DISABLED=1`.

Her değişiklik, gerekçesiyle uygulamanın denetim kaydına (`audit_events`, `store.*`) ve panelin kendi kaydına yazılır.

---

## WhatsApp

- Her paketin kendi bağlantısı var: `https://<alan>/store/package/<kod>`. WhatsApp'ta paylaşılınca paketin resmi,
  jetonu ve fiyatı önizlemede görünür (Open Graph, 1200×630 resim).
- Sayfa WhatsApp'ın içindeki tarayıcıda çalışır (375 ve 320 piksel genişlikte test edildi), çerez ve yönlendirme
  sorunsuz.
- Ayarlar › WhatsApp: paket sayfalarında "WhatsApp'ta paylaş" düğmesi ve işletme numarası.
- **WhatsApp kataloğu** ve ticari yönlendirme Meta'nın Ticaret Politikası onayından sonra açılır (ayarı var, kapalı).

## Google Play ve App Store

Web mağazası kendi kanalından (WhatsApp, site, sosyal medya) duyurulur. Uygulama içinde "web'den daha ucuz al" gibi bir
söz olmamalı. APK'da web mağazasının adresi, yolu ya da çerezi geçmez (`app/tests/web-store-link.test.ts`); App Store ve
TestFlight derlemesinde kartla ödeme de bağlantı da hiçbir zaman yok (kendi imzaladığımız iPhone sürümü aşağıda).

### Uygulamadan kartla alma (Android, Türkiye, varsayılan kapalı)

Sahiplerin isteği (30 Aralık 2026): Jeton Yükle'de iki sekme, **Google Play** ve **Kredi kartı**; kartla ödeme
**uygulamanın içinde** biter, kimse tarayıcıya gönderilmez. Google Play Türkiye için **Billing choice** programını
**31 Aralık 2026**'da açıyor (Google Türkiye blogu, 20 Kasım 2026; Play Console Yardım "Changes to Google Play's billing
policy", tarih satırı "December 31, 2026 | KR, TR, ZA"). Düz bir bağlantı **yasak**: Google'ın billing choice API'leri
(bilgi ekranı, ebeveyn denetimi, işlem raporu) zorunlu. Uygulama bunları kullanır:

1. **Anahtar:** Finans paneli › Para › Jeton satışı › Coins Bank (web mağaza) › Ayarlar › **Uygulamada kredi kartı**
   (`appLinks`, riskli değişiklik, varsayılan kapalı). Kapalıyken uygulama hiçbir şey göstermez; mağaza kapalıysa da.
2. **Görünür mü?** `GET /api/wallet/card-store?inApp=1` → `{ on, packages, custom, legal }`. Paket, fiyat ve hediye
   sayıları mağazanın kendi ayarından gelir. `inApp=1` göndermeyen eski sürümler `{ on: false }` alır: bağlantıyla dışarı
   çıkan eski düğme görünmez. Uygulama ayrıca Google Play'e sorar (`isBillingProgramAvailableAndroid('billing-choice')`,
   `getBillingChoiceInfoAndroid`): kişi için program açık, uygulama içi ödeme izinli ve ekran "developer-rendered" değilse
   sekme görünmez, ekran yalnız Google Play ile çalışır. App Store ve TestFlight sürümünde hiç görünmez.
   Dokuzdan çok paket varsa son üçü "Diğer 3 paketi göster"in altında bekler (`lib/coin-shop-look.ts` `shelved`).
   **Popüler** şeridi (iki sekmede de aynı) elle yazılmaz: `pack-popular.mjs` gerçek satışları saatte bir sayar (son 30 gün;
   Google Play, App Store, kart ve Coins Bank'ın tam o miktardaki satışları birlikte) ve en çok **kişinin** aldığı iki
   miktarı `popular: true` ile işaretler (en az 3 kişi; iade, geri alma ve deneme alımları sayılmaz).
3. **"Kartla öde"ye basınca:** Google Play'den bir **dış işlem jetonu** alınır
   (`createBillingProgramReportingDetailsAndroid`, `in-app`), Google'ın **bilgi ekranı** gösterilir
   (`showBillingProgramInformationDialogAndroid`; ebeveyn denetimi de burada). Kişi devam ederse
   `POST /api/wallet/card-store/order` siparişi verir (gösterilen fiyatla; fiyat değiştiyse 409 `price_changed`) ve
   `{ no, checkoutUrl, returnPath }` döner. Sipariş dış işlem jetonunu `ext_token` ile taşır; sınırlar ve risk
   denetimi web mağazasınınkiyle aynıdır (`createOrder`).
4. **Ödeme penceresi:** ödeme sayfası uygulamanın kendi penceresinde açılır (`components/card-pay-window`, yalnız https).
   Sayfa `returnPath`'e dönünce pencere kapanır; uygulama `GET /api/wallet/card-store/order?no=` ile sonucu sorar.
   Jetonu her zaman sunucu, ödeme kuruluşunun bildirimiyle yükler; pencerenin kapanması ödeme sayılmaz. Yarım kalan aynı
   sipariş yeniden açılır, ikinci sipariş verilmez. Eski `/link` yolu (tek kullanımlık giriş bileti) sunucuda durur,
   yeni uygulama kullanmaz.
5. **Raporlama:** jeton yüklenince ve iade/geri çekmede sunucu Google Play Developer API'ye bildirir
   (`externalTransactions`, iade `:refund`; `server/api/web-store-google.mjs`). Google **24 saat** içinde rapor istiyor:
   hata olursa uzlaştırma turu yeniden dener; panelde `google: { on, reported, waiting, failing }` sayıları görünür.
   Tutar KDV'siz ve vergi ayrı (`priceMicros` / `taxMicros`, TRY, `regionCode: TR`).

**Kendi imzaladığımız iPhone sürümü** (sahiplerin isteği, 31 Aralık 2026): `similarclub.online/iphone`'dan kurulan sürümün
arkasında mağaza yok, App Store ödemesi orada çalışmıyor (31 Aralık 2026'ya kadar iPhone'dan tek satış olmadı). Bu sürümde
Jeton Yükle, panelin **Uygulamada kredi kartı** düğmesi açıkken doğrudan kartla açılır; sekme satırı yoktur. Düğme kapanınca
eski App Store ekranına döner. Google'a sorulmaz, jeton istenmez, sipariş `ext_token` taşımaz ve Google'a bildirilmez; paketler,
hediyeler, sınırlar, risk ve ülke kuralları aynıdır. Uygulama siparişi `platform: 'ios', build: 'direct'` ile verir. Ayrımı
derleme yapar: yalnız `.github/workflows/ios.yml` `EXPO_PUBLIC_IOS_DIRECT=1` koyar. `testflight.yml`'a **konmaz**: Apple
reddeder (`app/tests/card-store.test.ts` bunu denetler). `/link` yolu iPhone'a kapalıdır.

**Sahiplerin yapacakları (31 Aralık'tan sonra):** Play Console › Hesabı yönet › Play uygulama ayarları › Para kazanma
ayarları › **Billing choice** kaydı ve şartların kabulü; ekran türü **developer-rendered**, ödeme yeri **uygulama içi**; sipariş
yönetimi adresi olarak mağazanın adresi (`https://similarclub.online/magaza`). Kayıt Google'da onaylanınca paneldeki **Uygulamada kredi kartı** açılır. Google'ın
ücreti: kartla yapılan satıştan program oranında hizmet bedeli (yılda ilk 1 milyon $ için %10); Google Play ile
alınan paketler eskisi gibi. Kaynaklar: support.google.com/googleplay/android-developer/answer/16954621, /17161090,
/17161464; developer.android.com billing choice sayfaları.

## Yasal sayfalar

`/store/legal/kosullar`, `on-bilgilendirme`, `mesafeli-satis`, `iade`, `gizlilik`, `iletisim`. Metinler
`server/api/web-store-legal.mjs`'te, TR ve EN. Şirket bilgileri (unvan, adres, vergi, MERSİS, KEP, ETBİS, e-posta,
telefon) panelden girilir; boşsa sayfada "—" görünür. Sayfalarda "taslak" uyarısı yok (sahiplerin kararı, 9 Aralık 2026); avukat onayı
panelde yalnız kayıt olarak işaretlenir (Ayarlar › Avukat onayladı). Metin değişince sözleşme sürümü yeni tarihe alınır; kişiler yeni sürümü onaylar.

Jeton alımı, şans oyunlarından, ödül dönüşümlerinden ve yayıncı ödemelerinden **ayrıdır**: web mağazası yalnız jeton
satar; nakit çıkışı, çekiliş ya da şans ürünü yoktur. Web'den alınan jeton uygulamadaki her jeton gibidir.

---

## Teknik

### Adres

Mağazanın adresi **`https://similarclub.online/magaza`** (sahiplerin kararı, 16 Aralık 2026: `sslip.io` güven
vermiyor, alt alan adı istenmedi, site GoDaddy'de kalıyor). Mağaza bu sunucuda kalır; sitenin `/magaza` klasöründeki
küçük bir PHP vekili (`website/magaza/index.php` ve `.htaccess`, web sitesi dalında) aradaki köprüdür:

1. **GoDaddy (cPanel):** `public_html/magaza/` içinde `index.php` ve `.htaccess`. `.htaccess` her `/magaza/…`
   isteğini `index.php`'ye verir (kökteki `.htaccess`'e dokunmaz); o da isteği olduğu gibi sunucuya,
   `https://api.similarclub.online/magaza/…` adresine iletir (cURL; yalnız GET, HEAD, POST; gövde en çok 64 KB; yalnız
   gereken başlıklar ve `sc_*` çerezleri).
   Cevabın durum kodu, `Set-Cookie`, `Location` ve güvenlik başlıkları aynen döner. Tarayıcı için her şey
   `similarclub.online`'dadır: oturum çerezi birinci taraf (iPhone Safari'de de), CSP `'self'` ve kaynak kontrolü çalışır.
2. **Sunucu** (`web-store.mjs`, Adres bölümü): mağaza hem `/store` hem `/magaza` altında açılır; sayfanın bağlantıları
   açıldığı köke göre. Düğmelerin çağrıları `/magaza/api/X` → `/api/store/X` (sağlayıcı bildirimleri hariç: onlar
   doğrudan gelir). Oturum ve dil çerezi `/magaza`'da `Path=/magaza`; kaynak kontrolü `similarclub.online`'ı da kabul eder.
3. **Caddy:** `/magaza`, `/magaza/*` API'ye gider (`/magaza/api/*` 1 MB, sayfalar 64 KB). Alıcının adresi: vekil
   `X-Forwarded-For` gönderir; Caddy bunu yalnız GoDaddy sunucusundan kabul eder (`trusted_proxies`, `.env`
   `STORE_PROXY_IP`, varsayılan cPanel'deki paylaşımlı adres `92.205.168.240`; Caddy'nin bütün adlarında geçerli:
   `api.similarclub.online` ve sslip.io), başkası adres uyduramaz. Vekilden gelen
   istek güvenilmeyen bir adresten gelirse API bunu saatte bir günlüğe yazar (`store proxy: requests come from
   <adres> …`): o adres `.env` `STORE_PROXY_IP`'ye yazılır ve `docker compose up -d caddy`. Yazılmazsa bütün alıcılar
   tek adres görünür: adres başına kod ve sipariş sınırları herkes için birlikte dolar.
4. **`.env`:** `STORE_PUBLIC_URL=https://similarclub.online/magaza`. Ödemeden dönüş (Stripe `success_url` /
   `cancel_url`), paket bağlantıları, WhatsApp önizlemesi, yasal metinlerdeki adres ve paneldeki bağlantılar bunu
   kullanır. Stripe bildirimi (`/api/store/webhook/stripe`) sunucunun kendi adresinde kalır.
5. **Eski adres:** `https://<DOMAIN>/store/…` (ve `https://api.similarclub.online/store/…`) sayfaları `/magaza`'ya
   **302** ile gider, yolu ve sorgusuyla
   (`storeMovedTo`; tarayıcı hatırlamaz, `STORE_PUBLIC_URL` silinince eski adres hemen döner). Gitmeyenler: dosyalar
   (`/store/assets`, `/store/og`), sipariş ve makbuz sayfaları ve `/api/store/*`: eski adreste başlamış ödemenin dönüşü
   orada, girişli kalır.

Sıra: önce sunucu (bu kod ve Caddy), sonra GoDaddy'ye `magaza/` klasörü (kimse bağlantı vermediği için zararsız), sonra
`.env` `STORE_PUBLIC_URL` ve API'nin yeniden başlatılması, en son sitenin "Jeton al" düğmeleri.

Çerez adrese bağlıdır: eski adreste giriş yapmış kişi `/magaza`'da bir kez daha kodla girer. Kalan açık: GoDaddy'nin
paylaşımlı sunucusundaki başka siteler de aynı adresten istek atıp `X-Forwarded-For` uydurabilir; bunun etkisi adres
başına sınırlar ve risk puanıyla sınırlıdır (giriş kodu, oturum ya da para değil).

### Dosyalar

| Dosya | Ne |
| --- | --- |
| `server/api/web-store.mjs` | Para çekirdeği: sipariş, ödeme, yükleme, iade, ters ibraz, personel işlemleri, mutabakat |
| `server/api/web-store-rules.mjs` | Saf kurallar: ayarlar ve sınırları, riskli değişiklik, paket, risk puanı, sipariş no |
| `server/api/web-store-routes.mjs` | Alıcı uçları: giriş, katalog, sipariş, makbuz, bildirimler |
| `server/api/web-store-admin.mjs` | Personel uçları (`/api/admin/store/*`) |
| `server/api/web-store-pages.mjs` | Sayfalar (sunucuda üretilir), Open Graph, güvenlik başlıkları |
| `server/api/web-store-legal.mjs` | Yasal metinler |
| `server/api/web-store-app.mjs` | Uygulamadan kartla alma: seçenek açık mı, tek kullanımlık giriş bileti, `<kök>/app` |
| `server/api/web-store-google.mjs` | Google Play'e dış işlem raporu ve iadesi (billing choice) |
| `server/api/topup-notice.mjs` | Her jeton yüklemesinde Similar Ekibi bildirimi (kasa sesiyle) |
| `server/api/payments/provider.mjs` | `PaymentProvider` arayüzü |
| `server/api/payments/index.mjs` | Sağlayıcı listesi ve hangisinin ödeme alabileceği |
| `server/api/payments/mock.mjs` | Test sağlayıcısı (`MockPaymentProvider`) |
| `server/api/store-web/` | CSS, sayfa betiği, yazı tipleri (OFL), jeton ve paket resimleri, önizleme resimleri |
| `server/api/tools/store-og.mjs` | Önizleme resimlerini yeniden üretir |
| `server/api/migrations/235_web_store.sql` | Tablolar; geri dönüş: `migrations/down/235_web_store.down.sql` |
| `server/api/migrations/285_store_app_links.sql` | Uygulama giriş biletleri, siparişin `ext_token` ve rapor sütunları |

### Veritabanı (göç 235)

| Tablo | Ne |
| --- | --- |
| `store_packages` | Paketler; fiyat ya da jeton değişince `rev` artar, silinmez (`retired_at`) |
| `store_settings`, `store_settings_log` | Ayarlar (tek satır, sürümlü) ve her değişikliğin önce/sonrası |
| `store_orders` | Siparişler: kişi, paket, fiyat, sağlayıcı, ödeme no, durum, risk, onaylanan sözleşme, IP, cihaz; `channel` (göç 355): nereden verildiği, `android`, `iphone` (kendi imzaladığımız sürüm) ya da `web`. Siparişi alan yol yazar, istekten okunmaz |
| `store_order_events` | Bir siparişin her durum değişikliği (kim, neden) |
| `store_webhook_events` | Gelen her bildirim; `UNIQUE (provider, event_id)` |
| `store_login_codes` | Giriş kodlarının özeti (kod saklanmaz), 2 gün |
| `store_reviews` | İnceleme kayıtları |
| `store_actions` | Personel para işlemleri (isteyen, onaylayan, sonuç) |
| `store_mock_payments` | Yalnız test sağlayıcısının "kendi" kayıtları |

Ayrıca: `purchases.platform` ve `coin_lots.channel` için `web`; oturumlarda `store` kapsamı (yalnız mağaza uçlarını
açar, uygulamanın hiçbir ucunda geçmez; kişi uygulamada Cihazlarım'da "Web mağazası" olarak görüp kapatabilir).

Sipariş durumları: `created` → `pending` → `credited` | `held` | `failed` | `expired` → (`refunded` | `chargeback`).

**Hesap silinince ve veri kopyası:** kişinin siparişleri veri kopyasında (`my-data.mjs`, `store_orders`); hesap
silinince siparişler muhasebe ve yasal saklama için kalır (süreyi avukat söylemeli). Personel tabloları
`my-data-tables.mjs`'te nedenleriyle.

**Geri dönüş göçü** (`down/235_web_store.down.sql`): gerçek bir web satışı varken çalışmayı reddeder; yoksa tabloları
kaldırır, test web alımlarını `test` yapar. Gerçek satıştan sonra geri dönüş, kayıtları silmek demektir; yapılmaz.

### Ayarlar (`.env`)

| Değişken | Ne |
| --- | --- |
| `STORE_PUBLIC_URL` | Mağazanın adresi (`https://similarclub.online/magaza`: `https://`, ad ve en çok bir yol parçası); yoksa sunucunun kendi adresi + `/store`. Yolu olunca mağaza o yolda da açılır ve `/store` sayfaları oraya gider (yukarıda **Adres**) |
| `STORE_PROXY_IP` | Caddy'nin: alıcı adresini (`X-Forwarded-For`) kabul ettiği vekil, GoDaddy sunucusu (varsayılan `92.205.168.240`; yukarıda **Adres**) |
| `STORE_PROVIDERS_APPROVED` | Gerçek para alabilecek sağlayıcılar (ör. `iyzico`): **sahiplerin kararı**, panel açamaz |
| `STORE_DISABLED=1` | Mağazayı sunucuda tamamen kapatır |
| `STORE_MOCK=0` | Test sunucusunda bile test sağlayıcısını kaldırır |
| `STORE_MOCK_SECRET` | Test sağlayıcısının bildirim imzası (yayın betiği bir kez üretir) |
| `LOCK_DAYS_WEB` | Web jetonuyla gelen elmasın kilidi (gün; mağaza kilidinden kısa olamaz) |
| `STORE_RECONCILE_MS` | Mutabakatın sıklığı (varsayılan 60 sn; 0 kapalı) |
| `STORE_CODES_PER_HOUR`, `STORE_CODES_PER_IP_HOUR` | Giriş kodu sınırları (5, 20) |
| `STORE_STEP_UP_MIN` | Personelin kimlik doğrulamasının geçerlilik süresi (10 dk) |

Alarm kodları (`/api/health`): `store_webhook_rejected`, `store_webhook_failing`, `store_held`, `store_mismatch`,
`store_chargeback`, `store_stuck` ([`SUNUCU.md`](SUNUCU.md) › Alarm kodları).

### Testler

| Dosya | Ne |
| --- | --- |
| `server/api/test/web-store.test.mjs` | Giriş, sipariş, ödeme, 100 kez gelen bildirim, imza ve tekrar, eşzamanlı sipariş, tutar farkı, iade, ters ibraz, acil durdurma, mutabakat, yetkisiz değişiklik, KYC |
| `server/api/test/web-store-rules.test.mjs` | Saf kurallar |
| `server/api/test/web-store-custom.test.mjs` | Daha fazla satın al: yuvarlama, sınırlar, hediye, sunucu fiyatı, iade, sayfa, panel ayarı |
| `server/api/test/web-store-gift.test.mjs` | Hediye jetonu sayfalarda: bant, şerit ve toplam, paket sayfası, panelden değişiklik, sipariş ve makbuz, Daha fazla satın al kartı ve `?coins=` |
| `server/api/test/web-store-pages.test.mjs` | Sayfa güvenliği (CSP, satır içi betik yok, kaçış), dil, önizleme, giriş yönlendirmesi |
| `server/api/test/web-store-prod.test.mjs` | Gerçek para sunucusu gibi: test sağlayıcısı yok, panel yetkileri, kimlik doğrulama süresi |
| `server/api/test/web-store-rollback.test.mjs` | Yarıda kalan yükleme, para denetiminin bozuk kaydı yakalaması, geri dönüş göçü |
| `server/api/test/web-store-e2e.test.mjs` | Gerçek tarayıcıyla (Playwright) telefonda baştan sona alım; Playwright yoksa atlanır |
| `server/api/test/money-fuzz.test.mjs` | Rastgele eşzamanlı para isteklerine web siparişi, bildirim ve iade de karıştı |
| `app/tests/web-store-link.test.ts` | APK'da web mağazasına bağlantı yok |

Ayrıntılı sonuçlar: [`WEB_MAGAZA_GUVENLIK.md`](WEB_MAGAZA_GUVENLIK.md).
