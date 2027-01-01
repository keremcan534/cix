# Yaptırım sistemi: susturma, hesap banı, cihaz banı

Sunucu: `server/api/sanctions.mjs`, tablo yapısı: `migrations/014_sanctions.sql`. Uygulama: `app/src/lib/sanctions.ts`,
`app/src/components/sanction-screen.tsx`, yönetim: `app/src/components/admin/sanction-*.tsx`.

## Türler ve nerede uygulanır

| Tür | Kod | Etkisi | Nerede durdurulur |
| --- | --- | --- | --- |
| Oda içi yazılı susturma | `mute_room_text` | O odada sohbete yazamaz | Ses jetonunda veri izni yok (live.mjs); bağlıysa izin hemen düşer |
| Oda içi mikrofon susturma | `mute_room_voice` | O odada konuşamaz | Ses jetonunda yayın izni yok; LiveKit mikrofonu kapatır |
| Genel yazılı susturma | `mute_global_text` | Tüm odalarda yazamaz; istenirse DM de | live.mjs, messages.mjs |
| Genel sesli susturma | `mute_global_voice` | Tüm odalarda konuşamaz; istenirse aramalar da | live.mjs |
| Tüm iletişim susturması | `mute_all` | Yazı, ses, DM, arama | Hepsi |
| Hesap banı | `account_ban` | Her istek reddedilir, oturumlar kapanır. Süreli banda odası dinlenir: yöneticileri, üyeleri, kara listesi ve ayarları kalır, ban sürerken kimse açamaz, ban bitince ya da kaldırılınca sahibi açar. Ömür boyu banda odası kalıcı kapanır | core.mjs `auth()`, auth.mjs giriş |
| Cihaz banı | `device_ban` | O cihazdan hiçbir hesapla giriş / kayıt olmaz | core.mjs, auth.mjs `deviceGate` |

Her yaptırım ayrı bir satırdır; birini kaldırmak diğerini kaldırmaz. Süreler sunucu saatiyle (Postgres `now()`)
hesaplanır; telefonun saatini değiştirmek hiçbir şeyi kısaltmaz. Uygulamadaki geri sayım sunucunun gönderdiği
`serverNow` üzerinden tekdüze saatle işler, sıfıra gelince yalnızca sunucuya yeniden sorar.

Süresi biten susturmada kişinin odadaki açık bağlantısı mikrofonunu ve sohbetini kimse bir şey yapmadan geri alır:
sunucu dakikada bir süresi yeni bitenleri tarar (`sanctions.mjs` `sweep`). Sunucu yeniden başlarken (her kurulumda)
biten susturmalar da yakalanır: yeni sürecin ilk taraması son 15 dakikaya bakar. Veritabanı ya da LiveKit o an hata
verirse (LiveKit açık oda listesini veremezse de: odaya girişi kaçırılmış kişi ancak o listeyle bulunur) o kişi bir
sonraki taramada yeniden denenir (test `test/sanction-edges.test.mjs`).

Reddetme cevapları: ban için `403 {code: account_banned|device_banned, sanction, serverNow, appealSession?}`,
susturma için `403 {code: 'muted', sanction, serverNow}`.

## Yetkiler

- **Oda yöneticisi:** kendi odasında sohbet / mikrofon susturması, en çok 7 gün. Oda sahibini, platform
  personelini ve başka bir oda yöneticisini susturamaz.
- **Oda sahibi:** kendi odasında daha uzun (uygulamada 30 gün seçeneği, sunucu 10 yıla kadar kabul eder) ya da
  "ben kaldırana kadar". Odadaki her susturmayı kaldırabilir; platformun verdiklerini kaldıramaz.
- **Ajans yöneticisi:** yalnızca kendi yayıncılarının yaptırımlarını görür (`GET /api/agency/member-sanctions`).
- **Platform moderatörü** (`users.role = moderator`): genel susturma, 90 güne kadar hesap banı, 30 güne kadar
  cihaz banı, süreli yaptırım kaldırma, itiraz inceleme. Yönetim panelinde yalnızca Yaptırımlar sekmesini görür.
- **Süper yönetici** (`admin`): hepsi; ömür boyu ban, kademeler, yetki verme, itiraz kararları.
- Ek yetkiler `admin_permissions` tablosuyla kişiye özel verilebilir (panel: Yaptırımlar → Yetkiler).

## Kanıt zorunlu (Güncelleme 8, 21 Kasım 2026)

- Panelden ya da uygulamanın Yönetim ekranından verilen her yaptırıma **kanıt** eklenir: ekran görüntüsü bağlantısı, bağlantı, mesaj metni ya da not. Bir şikâyetten verilen yaptırımda şikâyetin kendisi kanıt sayılır.
- Ekran görüntüsü panelde **Göz at** ile dosya olarak seçilir (PNG, JPEG ya da WebP, en çok 8 MB). Dosya uygulamanın deposuna `evidence` türüyle yüklenir, kanıt dosyanın adresini tutar. Kanıtı veren hesap silinse de dosya silinmez. Panelde kanıt sayısının yanındaki **Gör** düğmesi kanıtları açar; ekran görüntüsü resim olarak görünür.
- **Operasyon yöneticisi** ve **Süper yönetici** (uygulamada yönetici hesabı) kanıtsız da verebilir; yaptırım hemen başlar, kimsenin onayını beklemez (sahipler, 23 Aralık 2026; önceden Operasyon yöneticisininki Süper yöneticiyi beklerdi). Kayıtlarda "Kanıtsız" görünür.
- Daha alt bir rol kanıt eklemeden verirse yaptırım **başlamaz**, "Onay bekleyenler"e "Kanıtsız" olarak düşer. Süre onaylandığı an başlar.
- **Bekleyen yaptırımı yalnız Operasyon yöneticisi ya da Süper yönetici onaylar ya da reddeder** (kanıtsız ya da ağır, fark etmez). Alt roller ne kendi önerilerini ne birbirlerininkini onaylar; `sanction.approve` role bağlıdır (`permsOf`), kişiye tek tek verilemez.
- İki yetkili bekleyen bir yaptırıma aynı anda karar verirse (biri onaylar öbürü reddeder, ya da Onayla'ya iki kez basılır) yalnız ilk karar geçer, kayda ve kişiye yalnız o işler. İkincisine `409` "Bu yaptırım artık onay beklemiyor: başka bir yetkili az önce karar verdi ya da kaldırdı. Listeyi yenile." döner, hiçbir şey değişmez. Önceden ikinci karar birinciyi sessizce eziyordu: reddedilmiş ban onaylanıp kişinin oturumları kapanabiliyordu (test `test/sanction-edges.test.mjs`).
- **Rol sırası** (sahipler, 17 Ara 2026; `sanctions.mjs` `STAFF_RANK`, tek yer): Süper yönetici > Operasyon yöneticisi > Moderatör. Uygulamanın kendi yöneticisi Süper yönetici, uygulama moderatörü Moderatör sayılır; panelde sonradan açılan roller Moderatör seviyesindedir. Oda yetkilileri ve otomatik sistem sıraya girmez, kendi kurallarıyla kalır.
  - Operasyon yöneticisi ve üstü yaptırımı onaysız uygular (ömür boyu ve cihaz banı, onay isteyen kademe, kanıtsız olan dahil). Daha alt rollerin ağır ya da kanıtsız yaptırımı onaya düşer.
  - Kimse kendinden üst rolün verdiği yaptırımı kaldıramaz, kısaltamaz; bekleyen önerisini onaylayamaz, reddedemez; itirazına karar veremez (yalnız Ek inceleme). Eşit ya da üst rol yapabilir. Panel bunu `higher` alanından görür, düğmeleri kapalı gösterir.
  - Panel kullanıcısının rolü yaptırımla birlikte `created_panel_role`'e yazılır (migration 294). Eski satırlara rol, verildikleri isteğin denetim kaydından yazıldı; bulunamayan eski panel satırı Operasyon yöneticisininki sayılır (test `test/sanction-rank.test.mjs`).
- Kanıtsız olmak yetkiyi genişletmez: kişinin rolünün veremediği yaptırımı kanıtsız da öneremez.
- Odadaki yetkililerin oda içi susturmaları ve otomatik susturmalar bu kuralın dışında.
- Teknik: `sanctions.mjs` (`DIRECT_RANK`, `permsOf`; `needs_super` = alt rolün kanıtsız verdiği), `109_sanction_proof.sql` (ekran görüntüsü kanıt türü de), test `test/panel.test.mjs`, `test/sanction-rank.test.mjs`.

## Kayıtlar (23 Aralık 2026)

Panelde **Yaptırımlar › Kayıtlar**, yalnız Süper yöneticide: hangi yetkili, hangi rolle, kime, ne yaptı ve hangi
gerekçeyle (verdi, önerdi, onayladı, reddetti, kaldırdı, kanıt ekledi, itiraza karar verdi, kademe ya da yetki
değiştirdi, cihaz riskini değiştirdi). Yetkisi yetmeyen denemeler de görünür. Bir yetkilinin işleri tek başına
süzülür; eskiye doğru sayfalanır. `GET /api/admin/sanctions/log?before=&actor=&limit=` → `{rows, next, staff}`,
başkasına 403.

Kaynak `sanction_audit_logs`: hiçbir satırı değişmez ve silinmez (tetikleyici). 23 Aralık 2026'dan sonraki satırlar
panel rolünü de tutar (`detail.panelRole`); eskilerinde yalnız verilen yaptırımların rolü bilinir. Otomatik sistemin ve
oda yetkililerinin işleri burada görünmez.

## Otomatik susturma

İletişim filtresi (docs/SUNUCU.md, "İletişim filtresi") bir metni her reddettiğinde `contact_refusals`'a bir satır
yazılır; uygulamanın göndermeden reddettikleri de (`POST /api/contact/refusals`) aynı sayaca girer. Sunucu her
retten hemen sonra sayar (`sanctions.mjs` `contactStrike`, `core.mjs` `countRefusal`):

- Son `AUTO_MUTE_WINDOW` dakikada (varsayılan 60) `AUTO_MUTE_REFUSALS` ret (varsayılan 5) olunca sistem kişiye
  `AUTO_MUTE_MINUTES` dakikalık (varsayılan 60) genel yazılı susturma verir, DM dahil (`mute_global_text`,
  `include_dm`). Gerekçe `contact_sharing` (`migrations/018_contact_auto_mute.sql`): kişi "Otomatik: iletişim
  bilgisi paylaşma denemesi" görür; yönetim panelinde kaynak "Otomatik (iletişim filtresi)", veren "Otomatik
  sistem", iç not "1 saatte 5 kez iletişim bilgisi yazmaya çalıştı".
- **Cezaya sebep olan satırlar** (sahipler, 13 Aralık 2026; `migrations/251_refusal_text.sql`): her ret yazılmak
  istenen metnin ilk 500 karakteriyle ve oda sohbetinde odayla birlikte saklanır (satırla birlikte 180 gün; hesap
  silinince gider). Susturma oluşurken o sayımdaki retler (en çok 20) susturmanın kanıtına `message` türünde birer
  satır olarak eklenir: `İletişim filtresi · 13.12.2026 19:22:05 · Oda sohbeti · Oda <sahibin ID'si> · Sosyal
  medya`, alt satırda metin. Yönetim paneli bunları Yaptırımlar › Kanıt › Gör penceresinde gösterir (kanıtı
  görebilen yetki: `sanction.view`); kişinin kendisi görmez. Bu değişiklikten önceki retler ve metni göndermeyen
  eski uygulamaların bildirdiği oda sohbeti retleri "(metin saklanmadı …)" diye görünür. Metin sunucu çıktısına,
  iç nota ya da denetim kaydına yazılmaz.
- Bu gerekçeyi yalnızca sistem verir: yönetim panelinin gerekçe listesinde yoktur; yetkilinin elle verdiği
  yaptırım, ceza kademesi ayarı ve oda sahibinin ya da oda yöneticisinin susturması bu gerekçeyle reddedilir
  (`400`). Böylece "Otomatik: …" yazısı yalnızca gerçekten otomatik verilen susturmada görünür.
- Susturma DM'leri ve bütün odalarda sohbeti kapatır (messages.mjs, live.mjs; bağlı olduğu odada veri izni hemen
  ardından düşer, ret cevabı LiveKit'i beklemez). Mikrofon ve aramalar açık kalır.
- Yalnızca kişinin DM'ini ve oda sohbetini kapatan son susturma (bu kuralınki ya da bir yetkilinin DM dahil yazılı
  susturması) bittikten ya da kaldırıldıktan sonraki retler sayılır. Susturma sürerken yapılan retler (profil,
  anlar gibi susturmanın kapatmadığı yerlerde) yetkili için kayda geçer ama sonradan da sayılmaz: süre bitince ya
  da yetkili kaldırınca sayım sıfırdan başlar, son iki deneme yine uyarılır. Yalnızca oda sohbetini kapatan bir
  susturma (DM açık) sayımı sıfırlamaz.
- Kişinin DM'i ve oda sohbeti zaten kapalıysa (bu kuralın ya da bir moderatörün susturmasıyla) yeni susturma
  eklenmez, uyarı da gönderilmez.
- Personel (`moderator`, `admin`) susturulmaz; retleri yine sayılır.
- Aynı anda gelen retler tek susturma doğurur (kişi başına işlem kilidi). Dakikada 20'den fazla ret yazılmasa da
  her biri sayılır (zamanları sunucunun belleğinde tutulur; sunucu yeniden başlarsa yazılmayanlar unutulur).
- Kural isteği bozmaz: hata olursa yalnızca kayda geçer, 2 saniyeden uzun sürerse ret cevabı onu beklemez.
  Şikâyetle gelen otomatik yaptırımlar (`autoFromReports`) bu susturmayı "yakın zamanda verilmiş otomatik
  yaptırım" saymaz.
- `AUTO_MUTE_REFUSALS=0` kuralı kapatır. Ayarlar: `server/infra/.env.example`.

Uyarı: son iki denemede ret cevabı (`400 {code: 'contact_blocked', …}` ve `POST /api/contact/refusals`)
`strikesLeft` (2 ya da 1) ve `muteMinutes` taşır; uygulama ret notunun altına "2 deneme hakkın kaldı; sonra 1 saat
mesaj yazamazsın." ya da "Bir kez daha denersen 1 saat mesaj yazamazsın." yazar. Susturmayı başlatan ret
`muted: true, until, muteMinutes, sanction, serverNow` taşır; uygulama yazma kutusunda susturma şeridini gerekçe ve
kalan süreyle gösterir. İtiraz ve kaldırma her yaptırımdaki gibidir.

## Cihaz kimliği

Uygulama girişte üç işaret gönderir: kurulum kimliği, Android kimliği (Android), anahtar zinciri kimliği
(iOS/Android güvenli depo). Sunucu bunları **ham olarak saklamaz**, yalnızca SHA-256 özetlerini tutar
(`device_registry`). Web sürümünde yalnızca kurulum kimliği vardır, bu yüzden web'de cihaz banı tarayıcı verisini
silerek aşılabilir. Emülatörden giriş engeli ve Play Integrity (Android, açıkken; `device_verification_status`
doğrulandı/başarısız olur): docs/EMULATOR.md. App Attest (iPhone) bağlı değildir.

Fabrika ayarlarına dönen telefon bu üç işaretin hepsini değiştirir. Banlı telefonun yine de tanınması:
docs/BANLI_TELEFON.md.

Cihazın modeli de gelir: Android'de marka ve model ("samsung SM-A515F"), iPhone'da `expo-device` ile "Apple iPhone 15
Pro" (adı bilinmeyen yeni modelde "Apple iPhone16,1"). Bu sürümden önceki iPhone uygulamaları modeli göndermez; panelde
iPhone'ların modeli boş görünür, yeni sürüme geçen telefon bir sonraki girişte dolar.

## Reddedilen ikinci hesap denemeleri

Telefon başına bir hesap kuralı (`ONE_ACCOUNT_PER_DEVICE`) yeni hesabı reddedince kişi "Bu telefonda zaten bir hesap var
(ID: 10•••412). O hesapla giriş yap." görür: telefondaki hesabın ID'sinin ilk 2 ve son 3 hanesi, ortası gizli (tam ID
gönderilmez; yanıtta `maskedId` de var). Mesaj sunucudan geldiği için eski uygulamalarda da görünür.
Telefondaki hesap silinmeyi bekliyorsa mesaj silineceği günü söyler ([`HESAP_SILME.md`](HESAP_SILME.md)).

Her ret `device_signup_refusals`'a yazılır (`258_device_signup_refusals.sql`): cihaz, telefondaki hesap, denenen yöntem
(Google, Apple, e-posta, telefon), telefondaki hesabın giriş yolu, uygulama sürümü, sistem, zaman. Reddedilen işlem geri
alındıktan sonra ayrıca yazılır; aynı cihaz ve hesap için dakikada en çok bir satır. Panelde Şikâyet ve ceza ›
Yaptırımlar › Kişi sekmesinde "Son reddedilen ikinci hesap denemeleri" (son 50, saat İstanbul, "Kaydı aç") ve kişinin
kaydında "Bu telefondan yeni hesap denemeleri" kartı görünür. Kişi ID vermiyorsa denediği saatten bulunur.

## İtiraz kararı: neye dayanır

Sahipler (16 Ara 2026): "neye göre karar vereceğiz". `GET /api/admin/appeals/detail?id=` (panelde Yaptırımlar ›
İtirazlar › Karar ver) kararın dayandığı her şeyi tek yanıtta verir: kişi (8 haneli ID, hesap yaşı), yaptırım (veren
rol ve ID'si; oda, sahibinin ID'siyle), kademe (kategorinin adımları, pencere, önceki ihlal sayısı; iletişim
filtresinde otomatik kural), tetikleyen (filtrenin yakaladığı satırlar; her metin bugünkü filtreyle yeniden
denetlenir ve eşleşen kısım `match` ile döner, bugün geçiyorsa `stillRefused: false` olası yanlış pozitif demektir;
şikâyetten gelende şikâyetler ve şikâyet edenlerin ID'si; oda susturmasında oda) ve kişinin son 90 günü ile bütün
itirazları. Kişinin kendisinden başka kimsenin sunucu kimliği yanıtta yoktur. Oda sohbeti sunucuda saklanmadığından
oda susturmasının kanıtı oda, veren ve gerekçedir. Liste (`GET /api/admin/appeals`) kişiyi `userNo` ile verir.

## Saklama ve silme (UK GDPR)

- Yaptırım, itiraz, kanıt ve işlem kayıtları silinmez; kaldırılan yaptırım `lifted` durumuna geçer, kim ve neden
  kaldırdığı yazılır. Bu, itiraz ve tekrar eden ihlal kademeleri için gereklidir.
- Hukuki dayanak: UK GDPR Madde 6(1)(f) meşru menfaat (platform güvenliği ve kötüye kullanımın önlenmesi).
- Önerilen saklama süresi: süreli yaptırımlar bittikten sonra 2 yıl, ömür boyu banlar ve cihaz banları
  sürdükçe. Bu süre dolan kayıtların anonimleştirilmesi için henüz otomatik iş **yoktur**; yayından önce
  eklenmelidir.
- Kişi kendi yaptırımlarını, gerekçesini, bitişini ve itiraz durumunu uygulamada görür (Madde 15 erişim hakkı).
  İç not (`internal_note`) yalnızca personel içindir ve kişiye gönderilmez.
- Hesap silme, süren bir susturma yüzünden reddedilmez (UK GDPR silme hakkı). Kişisel bilgiler silinir; yaptırım
  kayıtları ve cihaz bağı, yaptırımın aşılmasını önlemek için kalır. Silinen hesapta süren genel susturma, aynı
  cihazda silmeden sonra açılan yeni hesaba aynı bitişle geçer (`sanctions.mjs` `carryMutes`). Cihazdaki eski
  hesaplar ve oda içi susturmalar etkilenmez.

## Bilinen sınırlar

- Oda sohbeti susturulan kişinin odadaki veri kanalı tamamen kapanır; koltuk sinyalleri ve hediye animasyonları
  da yayınlanmaz.
- Aramalar sunucuda olmadığı için arama susturması yalnızca `/api/sanctions/check?action=call` ile sorulabilir.
- Gerçek telefonda ve gerçek LiveKit ile denenmedi; yeni yerel modüller için yeni APK gerekir.
- Var olan bir yaptırıma sonradan kanıt ekleme ekranı yok (sunucu ucu var).
- Otomatik susturmanın "son iki deneme" uyarısı yalnızca ret notu gösteren yazma kutularında görünür: DM, oda ve
  grup sohbeti, anlar (paylaşım ve yorum), ajans açıklaması (Ajans paneli › Ayarlar) ve ajans ağındaki gerekçe
  kutusu. Reddi uyarı penceresiyle bildiren ekranlarda görünmez: profil ve giriş (ad, şehir, hakkında), oda adı ve
  duyurusu, oda anketi, etkinliği ve sorusu, aile adı ve duyurusu, ajans başvurusu ve katılma notu (ajans ağı),
  ajans ofisi adı ve bölgesi, ajans değiştirme gerekçesi, ajans paneli görev ve etkinlik başlıkları. Bu ekranlarda
  3. ve 4. ret uyarısız geçer; sayım ve susturma oralarda da işler.
- Ajans açıklaması kaydet düğmesi olmadığı için alandan çıkınca denetlenir; aynı metinle alana girip çıkmak yeni
  ret saymaz (`fieldRefusal`), metin değişince yeniden sayılır.
- Oda sohbeti sunucudan geçmez (LiveKit veri kanalı): oradaki ret yalnızca uygulamada yapılır ve sunucuya
  uygulamanın kendi bildirimiyle (`POST /api/contact/refusals`, Aralık 2026'dan beri metin ve oda ile, 1.2.11'den sonraki sürümlerde özel mesajın alıcısıyla) sayılır. Filtreyi ya da bildirimi atlayan
  değiştirilmiş bir uygulama oda sohbetine iletişim bilgisi yazabilir ve bu yüzden sayılmaz, susturulmaz. Susturma
  başladıktan sonra ise oda sohbeti sunucuda kapanır (LiveKit veri izni). Sunucunun kendi denetlediği yerler
  (DM, profil, oda adı ve duyurusu, ajans, Jeton Noktası notu) bu sınırın dışındadır.

## Reklam şikâyeti (16 Ara 2026)

Odada ya da özel mesajda başka bir uygulamanın reklamını yapan satıra dokunan herkes "Şikâyet et" görür. Açılan pencerede satırın kendisi (gönderenin adı, 8 haneli ID'si, metin), hızlı sebepler ("Başka uygulama reklamı" en başta) ve isteğe bağlı not vardır (uygulama: `components/line-report-sheet.tsx`).

Sunucu (`server/api/ad-reports.mjs`) şikâyet edilen satırı denetler. Satır, Canlı ayarlar › Reklam şikâyeti listesindeki bir kelimeyi taşıyorsa ya da iletişim filtresine takılıyorsa reklam sayılır.

- **Özel mesaj:** Metin sunucudaki kopyadır, bu yüzden tek şikâyet yeter ve gönderen hemen susturulur.
- **Oda sohbeti:** Sunucuda tutulmaz; metin şikâyet edenin telefonundan gelir. Bu yüzden gönderen, `AD_ROOM_WINDOW` dakika (varsayılan 10) içinde `AD_ROOM_REPORTERS` farklı kişi (varsayılan 2) şikâyet edince susturulur. Tek şikâyet panelde yalnız uyarı olarak görünür.
- **Susturma:** Yazılı susturmadır, özel mesajları da kapsar, sebebi `advertising`. Süre, reklam kuralının otomatik bir susturma kademesi varsa o kademenin süresidir, yoksa `AD_MUTE_MINUTES` (varsayılan 60). Şikâyet edilen satırlar susturmanın kanıtı olur; kişi itiraz edebilir.
- **İstisnalar:** Yetkililer susturulmaz. Zaten yazamayan biri ikinci kez susturulmaz. İki durumda da uyarı yine düşer.

Uyarının **Kime** bilgisi (`recipient`, migration 305): özel mesajda mesajın yazıldığı kişi (ad ve ID), oda satırında boştur (oda `room` alanındadır). Sütundan önceki uyarılarda kişi mesaj kaydından bulunur; mesaj artık yoksa boş kalır ve panel "Bilinmiyor" yazar.

### Rakip uygulama adı (28 Ara 2026)

Bir yazıda sektördeki başka bir uygulamanın adı geçince, şikâyet beklenmeden aynı listeye uyarı düşer (`rivalAlert`, `hit_source = 'rival'`, migration 340). Uyarı uygulamanın adını, yazıyı, yazanı, yerini, özel mesajda kime yazıldığını ve yazının gidip gitmediğini (`refused`) taşır.

- **Adlar:** Canlı ayarlar › Rakip uygulamalar (`rival_apps`, hazır liste `server/api/rival-apps.mjs`: sesli oda, canlı yayın, görüntülü sohbet ve arkadaşlık uygulamaları). Sonunda `*` olan ad gündelik bir sözcük ya da insan adıdır; yalnız "uygulama", "indir" gibi bir sözün yanında sayılır.
- **Hazır listedeki adlar** iletişim filtresinde de vardır: yazı gitmez, uyarı "Mesaj gitmedi" der. **Panelden eklenen adlarda** yazı gider, uyarı "Mesaj gitti" der. Bir adı listeden çıkarmak yalnız uyarıyı kapatır, filtre onu durdurmaya devam eder.
- **Nerede:** özel mesaj (sesli mesajın dökümü dahil), oda sohbeti, aile ve ajans yazıları, anlar ve yorumlar, profil. Oda sohbeti sunucudan geçmez: orada yalnız uygulamanın durdurduğu satır bildirilir, bu yüzden panelden eklenen adlar oda sohbetinde yakalanmaz.
- **Sıklık:** Bir kişi için aynı uygulama günde bir kez uyarı verir; bir yazıdan en çok üç uygulama uyarısı çıkar.
- **Susturma yoktur.** Uyarı kimseyi susturmaz ve oda reklamındaki iki şikâyetçiden biri sayılmaz. (Filtrenin durdurduğu yazılar, eskisi gibi iletişim kuralının kendi sayısına eklenir.) Yetkililer ve Coins Bank hesapları için uyarı düşmez.

Panel (Yaptırımlar › Reklam uyarıları, `GET /api/admin/ad-alerts`), her sayfanın üstünde kırmızı bir REKLAM şeridi gösterir. Sekme başlığı uyarı sayısıyla başlar ve menüdeki Yaptırımlar da bu sayıyı taşır. Her yönetici "Gördüm" diyene kadar bunlar kalır. Şikâyetler kuyruğu da şikâyet edilen satırı ve reklam bulgusunu gösterir.
