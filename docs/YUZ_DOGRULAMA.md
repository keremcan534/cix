# Kimlik ve yüz doğrulaması

Sahiplerin isteği (26 Kasım 2026): "yüz doğrulamaya ihtiyacımız var". Kod: `server/api/verify.mjs`,
`server/api/verify-rules.mjs`, uygulamada `app/src/app/kimlik-dogrulama.tsx` (Ben › Kimlik Doğrulamam).

## Kadın yüz doğrulaması (30 Kasım 2026)

Sahiplerin üç amacı: **"Kadın" seçen gerçekten kadın olsun** (erkekler kadın gibi girip dolandırmasın), **1 yüz 1 hesap**,
**profil fotoğrafı = selfie** (güven rozeti). Kimlik kartı ya da pasaport istenmiyor. Tasarım:
[`superpowers/specs/2026-11-30-kadin-yuz-dogrulama-design.md`](superpowers/specs/2026-11-30-kadin-yuz-dogrulama-design.md).

- **Tek selfie, üç kontrol** (Ben › Kimlik Doğrulamam › Yüz doğrulaması): Didit canlı selfie'yi profil fotoğrafıyla
  karşılaştırır ve önceki doğrulanmış yüzlerde arar. Hesap "Kadın" ise sunucu, selfie'yle eşleşen profil fotoğrafını
  Didit'in yaş tahmini aracına gönderir (cinsiyet de söyler, 0,10 USD).
- **Sonuç:** aynı yüz başka hesapta → otomatik ret (yönetim öbür hesabın numarasını görür, ikizler için onaylayabilir);
  "aynı yüz olabilir" → inceleme; yapay zekâ kadın demezse (erkek, yüz yok, hata) → inceleme; ekibin daha önce
  reddettiği hesap → her zaman inceleme. Tahmin tek başına kimseyi reddetmez.
- **Kadın doğrulaması kişiye bağlıdır:** fotoğraf değişince mavi rozet düşer, kadın doğrulaması kalır. Rıza geri alınınca,
  yönetim sıfırlayınca ya da hesap silinince kalkar.
- **Açılış:** Canlı ayarlar › Kimlik doğrulama › **Kadın doğrulaması: başlangıç günü** (boş = kapalı, en erken 30 gün
  sonrası). O güne kadar hiçbir şey değişmez; ayarlanınca doğrulamamış kadınlara SimilarClub Sistem bildirimi gider ve
  Ben sekmesinde şerit çıkar. O günden sonra doğrulamamış "Kadın" hesap başkalarına **cinsiyetsiz** görünür; yayıncılık,
  yeni ajans, para çekme, Hemen Tanış ve kadınlara özel kurallar doğrulayana kadar kapalı (`woman_verify_needed`).
  Ajans sözleşmesi bozulmaz; o güne kadar açılmış çekim talepleri olduğu gibi işlenir. İncelemede bekleyen kadın,
  karar çıkana kadar kadın sayılır.
- **Yayıncının kazancı (24 Aralık 2026):** ayrı bir gün, **Doğrulamasız yayıncının kazancı: başlangıç günü**
  (`woman_earn_from`). O gün girilince ajansa katılma ve yayıncılık doğrulamasız da sürer, gün gelince kazancı
  yazılmaz: [`YAYINCI_KURALLARI.md`](YAYINCI_KURALLARI.md).
- **Ekip hesabı "Erkek" olarak onaylarsa** hesap kadın doğrulanmış sayılmaz: kararın cinsiyeti
  `identity_checks.decided_gender` sütununda durur. Migrasyon 321, böyle onaylanmış "Erkek" hesaplarda yanlış duran
  `woman_verified_at` işaretini temizler.
- **Yönetim:** panel › Kullanıcılar ve güvenlik › **Doğrulamalar** (yetki `app.verify`, Operasyon yöneticisi): Onayla,
  Reddet, **Reddet ve cinsiyeti Erkek yap**, Sıfırla. Ret, hesabın sonraki denemelerini hep ekibe düşürür.
- **Bütçe:** gün ayarlıyken kadınların yüz doğrulaması aylık bütçeye takılmaz (yine sayılır). Kadın başına yaklaşık
  0,25 USD; Didit kredisini kadın sayısına göre yükleyin.
- **Önceden doğrulanmış:** kimlik doğrulaması onaylı ve belgesinde K yazan kadınlar doğrulanmış sayılır (migrasyon 182).
- **Sizin işiniz:** Didit konsolu › Biometric iş akışı › Liveness › "Duplicated face" eylemini **Review** yapın (kesin
  reddi sunucu verir); canlı Didit hesabı ve kredi; yeni rıza metnini (`face-2026-12-01`) avukata okutun; sonra günü
  ayarlayın.

## Kısaca

İki ayrı doğrulama var, ikisini de bizim adımıza **Didit** yapıyor:

| | Kimlik doğrulaması | Gerçek kişi rozeti |
| --- | --- | --- |
| Ne yapılır | Kimlik kartı ya da pasaport fotoğrafı + kısa canlı selfie; yüz kimlikteki fotoğrafla karşılaştırılır | Kısa canlı selfie; yüz profil fotoğrafıyla karşılaştırılır |
| Kimden | Para çekenler: kadın yayıncılar, ajans sahipleri, 10+ üyeli aile sahipleri | İsteyen herkes |
| Ne sağlar | 18 yaş, kimlikteki cinsiyet ve ad, aynı kimliğin başka hesapta olmaması | Profilde mavi rozet (fotoğraf değişince düşer) |
| Zorunlu mu | Canlı ayarlar › Kimlik doğrulama › "Para çekmede kimlik şartı" **1** olunca (varsayılan 0) | Hayır |
| Fiyat (liste) | 0,33 USD | 0,15 USD |

**18+ yaş güvencesi için asıl yol bu değil:** Türkiye'de 1 Kasım 2026'dan beri sosyal ağlara **e-Devlet yaş doğrulama
belirteci** zorunlu (aşağıda "Hukuk"). Yüz doğrulaması onun yerini tutmaz. Belirtecin teknik kılavuzu yayımlanınca ayrıca
bağlanacak.

## Sahiplerin kararları (26 Kasım 2026)

- Para çekenlere zorunlu kimlik + canlı selfie (şart Canlı ayarlardan açılır).
- Mavi rozet isteğe bağlı, otomatik (sağlayıcı).
- Sağlayıcı: Didit. Aylık bütçe başlangıçta 100 USD (Canlı ayarlar › Kimlik doğrulama › "Aylık doğrulama bütçesi").
- Herkese kayıtta yüz taraması yok.

## Kişi ne görür

1. Ben › **Kimlik Doğrulamam** iki kart açar: Kimlik doğrulaması ve Gerçek kişi rozeti.
2. **Doğrula** dokunuşu önce aydınlatma metnini ve açık rıza kutusunu gösterir. Kutu boş başlar; işaretlenmeden devam
   edilmez. Metin sunucudan gelir ve sürümlüdür. Metin değişmişse sunucu eski onayı kabul etmez, kişi yenisini görür.
3. **Devam et**, Didit'in sayfasını telefonun tarayıcısında açar. Kişi kimliğini ve yüzünü çeker. Sayfa bitince
   uygulamaya döner (`similarclub://kimlik-dogrulama`); uygulama sonucu sunucudan sorar.
4. Sonuç kartta yazar: onaylandı, inceleniyor, tamamlanamadı (tekrar dene) ya da yarım kaldı.
5. **Rızamı geri al ve sil:** o türün bütün kayıtları silinir, sağlayıcıdaki kopya da hemen silinir. Rozet kalkar;
   şart açıksa para çekmek için yeniden doğrulamak gerekir.

Para çekme şartı açıkken doğrulanmamış biri Para Çek'te ve Gelir'de "Para çekmek için önce kimliğini doğrula" cümlesini
görür; yeni uygulamada cümle doğrulama ekranını açar.

## Ne saklanır, ne silinir

- **Bizde (tablo `identity_checks`):** yalnız sonuç. Hangi rıza metniyle, ne zaman, hangi IP'den açıldığı; durum.
  - Kimlik için ayrıca: kimlikteki ad soyad, cinsiyet, 18 yaşından büyük olup olmadığı, kimliği veren ülke.
  - Kimlik numarasının kendisi tutulmaz; ondan üretilen geri çevrilemez bir iz (HMAC) tutulur. Aynı kimlik ikinci bir
    hesapta kullanılırsa bu iz yakalar.
  - Rozet için: eşleşen profil fotoğrafının adresi.
  - **Fotoğraf, selfie, yüz şablonu ya da doğum tarihi tutulmaz.**
- **Didit'te:** görüntüler ve kimlik bilgisi. Karardan **30 gün sonra** sunucu Didit'teki kopyayı siler (itiraz için
  süre). Yarım kalan oturum 48 saatte kapanır; yerine yenisi açılınca eskisi hemen silinir.
- **Rıza geri alınınca:** kayıtlar hemen, Didit'teki kopya hemen. Didit'e o an ulaşılamazsa kişinin bilgileri yine
  hemen silinir; geriye yalnız Didit oturum numarası kalır, kopyanın silinmesi otomatik olarak tekrar denenir.
- **Hesap silinince:** kimlik bilgileri aynı anda boşaltılır; Didit'teki kopya ve satırlar birkaç saniye içinde
  silinir.
- **Yedekler:** gecelik veritabanı yedeğinde yalnız sonuç satırları var (görüntü yok). Silinen bir kayıt eski yedeklerde
  yedeklerin kendi saklama süresi boyunca kalır; bu gizlilik politikasında yazmalı.
- **Veri kopyası (Verilerimi indir):** kişinin kendi kayıtları, kimlikte okunan bilgilerle birlikte (`identityChecks`).
- Didit'e bizim kişi numaramız gitmez; hesaptan üretilen sabit bir işaret gider (`u-…`).

## İncelemeye düşenler ve yönetim

Didit onaylasa bile şu durumlarda sonuç "İncelemede" olur, para çekme açılmaz:

| Sebep | Ne demek |
| --- | --- |
| `under_18` | Kimliğe göre 18 yaşından küçük. **Alarm verir** (`verify_minor`): 18+ uygulamada hesap kapatılmalı. |
| `sex_mismatch` | Kimlikteki cinsiyet hesaptakiyle uyuşmuyor (kendini kadın seçen erkek hesap açığı). |
| `no_sex`, `no_age`, `no_name` | Kimlikte bu bilgi okunamadı. |
| `duplicate_document` | Aynı kimlik başka bir hesapta kullanılmış. |
| `duplicate_face` | Didit aynı yüzü başka bir doğrulamada görmüş. |
| `provider_review` | Didit'in kendi incelemesinde. |

Yönetim uçları (finans panelinden çağrılabilir, `PANEL_ROUTES`):

- `GET /api/admin/verify?status=review` — bekleyenler, kimlikte okunanlar, sebepler. Görüntülere Didit Business
  Console'dan, oturum numarasıyla bakılır.
- `GET /api/admin/verify/unverified` — doğrulanmamış yayıncılar ve yazılmayan kazançları (panelde ikinci sekme).
- `POST /api/admin/verify/decide` — onay ya da ret.
- `POST /api/admin/verify/reset` — yeniden doğrulat; örneğin çalıntı fotoğraf şikâyetinde rozeti kaldırmak için.
- `POST /api/admin/verify/manual` — **yüz taramasız yol**. KVKK, rıza vermeyene ceza olmadan başka bir yol istiyor:
  personel kimliğe kendisi bakar (görüntülü görüşme, ofis) ve not yazar.

Her işlem `audit_events`'e önce/sonra haliyle yazılır. Yönetimin kararını Didit'ten sonra gelen bir güncelleme
değiştirmez.

**Panel sayfası yok (sahiplerin kararı, 26 Kasım 2026: "finans paneline gerek yok"):** görüntülere ve Didit'in kendi
incelemesine Didit Business Console'dan bakılır; orada verilen karar webhook'la buraya gelir. Bizim kurallarımızın
incelemeye düşürdüğü kayıtları (18 yaş altı, cinsiyet uyuşmazlığı, aynı kimlik, aynı yüz) Didit'ten karara bağlamak
mümkün değil: bunlar yönetim uçlarıyla kapanır. Elle doğrulama da öyle. Arayüz olmadığı için bu işleri istenince Claude
uçları çağırarak yapar. Çekim talebindeki ad uyuşması (`holderMatchesId`, `idName`) da panelde görünmez.

## Para çekme şartı

- Canlı ayarlar › Kimlik doğrulama › "Para çekmede kimlik şartı" **1**. Şart üç yere birden gelir: Para Çek, Jeton
  Noktası'na elmas bozdurma ve ajans ödemesi (ajans sahibinin kimliği).
- Didit anahtarları yoksa şart uygulanmaz (kimse doğrulayamazken herkesin parası kilitlenmesin).
- **Açmadan önce:** yeni APK dağıtılmalı ve Canlı ayarlar › Zorunlu sürüm yükseltilmeli. Eski uygulamada doğrulama
  ekranı yok; şart açılınca eski uygulamadaki yayıncılar para çekemez, yalnız "uygulamanı güncelle" cümlesini görür.
- Her çekim talebinde hesap sahibinin adı kimlikteki adla karşılaştırılır. Sonuç finans personeline gösterilir
  (`holderMatchesId`, `idName`); talep yine de alınır, ödemeyi personel onaylar.

## Kurulum (siz)

1. **Didit hesabı:** [business.didit.me](https://business.didit.me), şirket adına (SIMILARCLUB LTD).
   - **Veri işleme sözleşmesini (DPA)** isteyin ve imzalayın.
   - İşleme bölgesi **AB (İrlanda)**.
   - Saklama süresi en kısa: **1 ay**. Sunucu zaten 30 günde siliyor.
   - Yüz şablonu saklama (face retention) **kapalı** kalsın.
2. **İki iş akışı (Console › Workflows):**
   - **KYC Workflow:** kimlik + canlılık + yüz eşleşmesi; çift hesap (duplicate) kontrolü açık.
   - **Biometric Authentication Workflow:** canlılık + verilen fotoğrafla yüz eşleşmesi.
   - İkisinin kimliği (UUID) GitHub **değişkeni** olur: `DIDIT_KYC_WORKFLOW`, `DIDIT_FACE_WORKFLOW`.
3. **Webhook (Console › API & Webhooks):**
   - Adres `https://130-61-230-94.sslip.io/api/verify/webhook`. Alan adı gelince `https://<alan>/api/verify/webhook`.
   - Olay: `status.updated`.
   - Gösterilen gizli anahtar (secret) GitHub **sırrı** `DIDIT_WEBHOOK_SECRET` olur.
4. **API anahtarı:** GitHub **sırrı** `DIDIT_API_KEY`.
   - Ayrıca uzun, rastgele bir `VERIFY_HASH_KEY` sırrı: aynı kimliğin iki hesapta kullanılmasını yakalayan izin
     anahtarı. **Bir kez konur, sonra değiştirilmez.** Değişirse eski kayıtlarla karşılaştırma yapılamaz.
5. **Önce deneme:** Didit'in sandbox uygulamasının anahtarlarıyla test sunucusunda denenir (ücretsiz, günde 500
   oturum). Sonra canlı anahtarlar.
6. Actions › **Server** › Run workflow. Anahtarlar `.env`'e yazılır.

## Eski APK'lar

- Kendi profillerinde `verified` gelirse mavi rozeti gösterirler. Başkalarının rozetini göstermezler: o alanı yalnız
  yeni uygulama okur.
- Doğrulama yapamazlar. Şart açılırsa para çekemezler, sunucunun cümlesini görürler.
- Ben › Kimlik Doğrulamam eski uygulamada hâlâ eski yazıyı gösterir ("selfie doğrulaması yap"); sunucu değiştiremez.

## Hukuk (avukata gidecek)

- **Yüz eşleştirme biyometrik veridir:** KVKK m.6'da özel nitelikli, UK GDPR m.9'da özel kategori.
  - Dayanak açık rıza. Rıza ekranı kayıttaki genel onaydan ayrı.
  - Rıza vermeyene ceza olmadan alternatif yol var: elle doğrulama.
- **Metinler taslak:** rıza ve aydınlatma metni `server/api/verify-rules.mjs` `CONSENT`. Avukat onaylamalı; değişen
  metin yeni sürüm numarası alır.
- **Gerekenler:**
  - UK için veri koruma etki değerlendirmesi (DPIA).
  - Didit ile DPA.
  - Türkiye'den AB'ye aktarım için KVKK **standart sözleşmesi**: imzadan sonra 5 iş günü içinde Kurul'a bildirilir.
  - VERBİS kaydı ve Türkiye temsilcisi (yasal taslakta boş).
  - Gizlilik politikasında Didit'in veri işleyen olarak adı.
- **e-Devlet yaş doğrulaması:** 7578 sayılı Kanun, 5651 ek m.4. Yönetmelik 10 Ekim 2026, RG 33396; yürürlük 1 Kasım
  2026.
  - Hesap açılışında e-Devlet belirteci zorunlu, yetişkinler dahil.
  - Var olan hesaplar için son gün 31 Mart 2027.
  - Platforma yalnız 15/18 yaş eşiği bilgisi gelir.
  - Teknik kılavuz henüz yayımlanmamış görünüyor.
  - Yaptırımlar: ciro cezası, reklam yasağı, bant daraltma.
  - Similar Club'ın "sosyal ağ sağlayıcı" sayılıp sayılmadığını avukat teyit etmeli.
  - Bu bilgi hukuk bürolarının özetlerinden alındı, Resmî Gazete metni okunmadı.
- **Rıza geri alınınca silme:** sonuç da silinir. Dolandırıcılığa karşı aynı kimlik izinin bir süre tutulması gerekip
  gerekmediği avukatın sorusu.
- **Mağaza:**
  - Google Play Veri güvenliği formunda kimlik belgesi bilgisi, fotoğraf/selfie ve Didit'le paylaşım beyan edilir.
  - Toplamadan önce uygulama içinde belirgin açıklama gerekir: rıza ekranı bu işi görür.

## Kalanlar

- **Sahiplerin kararı bekleniyor (27 Kasım 2026, "bu pahalı, ücretsiz lazım"):**
  - **1. yol (öneri):** Didit yalnız aylık ücretsiz krediyle (10 USD, iş e-postasıyla açılan hesapta). Ayda yaklaşık 30
    kimlik ya da 65 rozet eder. Canlı ayarlar › Kimlik doğrulama › Aylık bütçe 10 yapılır; kredi bitince o ay yeni
    doğrulama açılmaz.
  - **2. yol:** tamamen ücretsiz, ekibin baktığı doğrulama. Kişi kimlik fotoğrafı ve kimlikle selfie (rozet için pozlu
    selfie) yükler, yönetici bakar. Uygulamada yöneticilere bir inceleme ekranı gerekir. Kimlik fotoğraflarını biz
    saklarız (30 gün).
  - Didit anahtarları GitHub'a henüz girilmedi; doğrulama kapalı.
- e-Devlet yaş belirteci: kılavuz çıkınca.
- Hemen Tanış (yabancıyla görüntülü) için rozet şartı ya da öne çıkarma: sahiplerin kararı.
- Telefonda denenmeli: Didit sayfasının Android tarayıcıda kamerayı açması ve uygulamaya dönüş.

## Cinsiyet doğrulaması (13 Aralık 2026)

Sahipler: "Profil fotoğrafı ile eşleştirmeyi şu an istemiyoruz. Yayıncı olacak kişinin cinsiyetini doğrulamak
istiyoruz; aynı yüzün tekrar yayıncı olmaması için de kullanıyoruz." Fotoğraf eşleştirmesi (mavi rozet) silinmedi,
ileride "doğrulanmış profil" için kalıyor; hangisinin çalışacağını sunucudaki tek bir ayar seçer.

- **Açmak için (sizin işiniz):** Didit konsolunda yalnız **Liveness** içeren yeni bir iş akışı açın (Face Match
  yok). Liveness › **Duplicated face** eylemini **Decline**, **Possible duplicated face** eylemini **Review** yapın
  (aynı yüz kontrolü). İş akışının kimliği GitHub **değişkeni** `DIDIT_LIVENESS_WORKFLOW` olur; sunucuya
  yükleme onu `.env`'e yazar. Bu değişken yokken her şey eskisi gibi (fotoğraf eşleştirmesi) çalışır.
- **Kuruldu (14 Ara 2026):** iş akışı "SimilarClub Liveness". Duplicated face › Decline, olası aynı yüz › Review.
  Eski bir sahte deneme ile aynı yüz, birden çok yüz ve sahte kamera görüntüsü (frame injection) › Review (ekibe
  düşer; varsayılan Approve'du).
- **Nasıl çalışır:** Kişi canlı selfie çeker. Aynı yüz başka hesapta doğrulanmışsa reddedilir (ekip panelden yine
  onaylayabilir), belki aynıysa ekibe düşer. Sonra selfiedeki cinsiyet yapay zekâyla okunur (0,10 USD) ve hesaptaki
  cinsiyetle karşılaştırılır: tutarsa onay; tutmazsa ya da emin değilse ekibe düşer.
- **Kadın simgesi:** Kadın hesabın simgesi yalnız doğrulanınca görünür (Canlı ayarlar › Kimlik doğrulama › kadın
  doğrulama başlangıç günü; 11 Ocak 2027 yazılı, sahipler 24 Aralık'ta 18 Ocak 2027'ye alınmasını istedi). Erkek hesapların simgesi doğrulamadan bağımsız, eskisi gibi.
- Mavi rozet bu modda verilmez; eskiden verilmiş rozetler kalır.
- **Ben › Kimlik Doğrulamam'daki kırmızı nokta** (sahipler, 23 Aralık 2026): cinsiyet doğrulaması yapılana kadar yanar,
  yapınca söner (`verifyDot`). Kişi kendi `genderVerified` cevabını cinsiyetini gizlese de alır; başkası gizli cinsiyette
  yine "hayır" görür.
- **Profildeki Doğrulama kartı (14 Ara 2026):** Cinsiyeti doğrulanmış kişinin profilinde "Kadın hesabı doğrulandı" ya
  da "Erkek hesabı doğrulandı" yazar (sunucu `genderVerified`, yalnız evet/hayır). Doğrulanmamışta "Bu kullanıcı henüz
  doğrulanmadı." kalır. Eski APK'lar alanı okumaz; onlarda kart yalnız mavi rozete bakar ve rozetsiz doğrulanmış kişiye
  "henüz doğrulanmadı" demeye devam eder (güncelleyince düzelir).

## Android'de başlamayan doğrulamalar (17 Aralık 2026)

Sahip: "Yüz doğrulamalarındaki problemler Android'de devam ediyor." Canlı veritabanından (salt okunur, son 7 gün,
yalnız sayılar) bakıldı:

- **Retler 14 Aralık'ta bitti.** 11–13 Aralık'ta Android denemelerinin yarısı Didit'te reddediliyordu (fotoğraf
  eşleştirmesi); canlı selfie iş akışına geçince ret neredeyse sıfır (14–16 Aralık: 110 denemede 3).
- **Asıl sorun "hiç başlamadı".** 14 Aralık'tan beri Android'de 104 kişinin 73'ü (%70) doğrulandı; takılan 27 kişinin
  hepsinde Didit oturumu açılmış ama kişi sayfada hiç başlayamamış (Didit: "Not Started").
- **Markaya göre:** takılma Samsung'da %17, Xiaomi/Redmi/Poco'da %27, Oppo, Tecno, Huawei, Casper, Omix gibi
  markalarda %62. Bu telefonlarda varsayılan tarayıcı çoğunlukla üreticinin kendi tarayıcısı; Didit sayfası onun
  içinde açılıp kamera adımına geçemiyor olmalı (kesin sebebi Didit konsolundaki oturum ayrıntısı söyler).
- **iPhone:** 13 Aralık'tan beri hiçbir iPhone denemesi başlamadı; sebep 15 Aralık'ta 1.2.4'te düzeltildi, iPhone'da
  henüz 1.2.4 kullanan yok.

Sahip (aynı gün): "Kamera hiç açılmıyor, yerine İngilizce bir yazı çıkıyor."

Düzeltme (uygulama): Android'de sayfa artık tarayıcıda değil, uygulamanın kendi penceresinde açılır (Didit'in
uygulamalar için önerdiği WebView: kamera isteği verilir, video sayfa içinde oynar, sayfaya sade bir mobil Chrome
olduğu söylenir). Oturum açılmadan önce uygulama kamera iznini ister; izin yoksa Türkçe "Kamera izni gerekli" uyarısı
ve "Ayarları aç" düğmesi çıkar, oturum hiç açılmaz. Pencerenin başlığı, yükleniyor ve hata yazıları Türkçe; sayfa
yüklenmezse "Tekrar dene" ya da "Tarayıcıda aç" (o zaman yüklüyse önce Chrome, sonra Samsung Internet, Edge, Firefox,
Brave). Didit sayfasının dili sunucudan Türkçe (`language: 'tr'`). Yarım kalan doğrulamanın altında Android'de kamera
iznini nereden açacağı yazar. iPhone eskisi gibi (1.2.4 düzeltmesi). Sunucu her denemede platformu, uygulama sürümünü ve tarayıcıyı
(`client`) kaydeder; böylece bir dahaki sefere tahmin yürütmeden bakılır. Eski APK'lar eskisi gibi açar, `client`
göndermez.

## iPhone'da kamera hiç sorulmuyordu (22 Aralık 2026)

Sahip: "iOS'ta hâlâ kamera açılmıyor, kullanıcıdan kamera için izin bile istemiyor." iPhone'un Ayarlar'ında Similar
Club'ın izinlerinde "Kamera" satırı yoktu: iPhone bu satırı ancak uygulama kamerayı ilk kez isteyince ekler, doğrulama
ise Safari'nin penceresinde açılıyor ve uygulama kamerayı hiç istemiyordu.

Düzeltme (uygulama): iPhone da Android gibi. "Devam et" önce iPhone'un kamera sorusunu çıkarır; izin yoksa "Kamera izni
gerekli" ve "Ayarları aç" gelir, oturum açılmaz. Sayfa uygulamanın kendi penceresinde açılır ve kendini telefonun
Safari'si olarak tanıtır. Dönüş adresi artık iki telefonda da pencereyi kapatır (önce telefona gidiyor, pencere açık
kalabiliyordu). Yeni iPhone derlemesi gerekir; **iPhone'da denenmeden çözüldü sayılmaz.** Bu yol da takılırsa sıradaki
adım Didit'in kendi iPhone paketi (`@didit-protocol/sdk-react-native`).


## Doğrulama bitince bazı telefonlarda uygulama kapanıyordu (26 Aralık 2026)

1.2.9'dan beri sayfanın dönüş adresi Android'de pencereyi kendiliğinden kapatıyor; kamera o anda hâlâ açık olduğundan
bazı Mali ekran kartlı telefonlarda (realme note 50, vivo V70 FE) uygulama çöküyordu. Doğrulama kaydı sunucuda
tamamlanıyordu. Artık pencere önce sayfayı boşaltır, kamera kapanınca gider. Kanıt ve ölçüm: `docs/DENETIM.md`, "26 Aralık
2026". Yeni Android sürümü gerekir.

## "Doğrulama zaten açılıyor" döngüsü (22 Aralık 2026)

Doğrulamayı yarıda bırakan kişi, deneme 48 saat sonra kapanınca yeniden başlatamıyordu: her "Devam et"te "Doğrulama
zaten açılıyor, birkaç saniye bekle." çıkıyordu. Didit, bitmemiş oturumu olan kişiye yeni oturum açmaz, aynısını geri
verir; oturum bizde kapanmış eski denemede kayıtlı olduğundan sunucu yeni denemeyi reddediyordu. Artık oturum yeni
denemeye geçer (`verify.mjs`, `POST /api/verify/start`). Karara bağlanmış bir denemenin oturumu geçmez. Yalnız
sunucu; eski uygulamalarda da düzelir.
