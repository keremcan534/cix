# Kadın yüz doğrulaması — tasarım

Tarih: 30 Kasım 2026. Sahiplerin isteği ve kararları bu konuşmadan; kod haritası `docs/YUZ_DOGRULAMA.md` ve
`server/api/verify.mjs` üzerine.

## Amaç ve neden

Sahiplerin sözleriyle üç amaç, başka amaç yok:

1. **"Kadın" seçen gerçekten kadın olsun.** Erkekler kadın gibi girip başkalarını dolandırmasın. Kadın hesaplar
   para kazanıyor (ajans yayıncılığı, para çekme, Hemen Tanış'ta ücretsiz taraf, otomatik mesajlar). Sahte kadın
   hesap, erkek kullanıcıyı dolandırmanın yolu.
2. **1 yüz 1 hesap.** Aynı kişi kendi yüzüyle ikinci hesabı doğrulatamasın.
3. **Profil fotoğrafı = selfie.** Eşleşirse profilde güven rozeti. Bu bugün var (mavi rozet), korunur.

Kimlik kartı ya da pasaport **istenmiyor**.

## Hedefler

- Profilde "Kadın" yalnız yüz doğrulamasından geçmiş hesapta görünür. Kadına özel her şey de ancak o zaman açılır.
- Tek selfie, üç kontrol: canlılık + profil fotoğrafıyla eşleşme, önceki doğrulanmış yüzlerde arama, cinsiyet tahmini.
- Yapay zekâ "kadın" diyemezse (erkek dedi ya da yüz bulunamadı) kayıt yönetici incelemesine düşer; karar
  sahiplerin ekibinde.
- Kayıt serbest kalır; kimse kayıtta selfie'ye zorlanmaz.

## Hedef olmayanlar

- Kimlik/pasaport doğrulaması (kod kalır, uygulamada gösterilmez, sunucuda kapalı kalır).
- 18 yaş güvencesi (e-Devlet yaş belirteci ayrı iş).
- Erkeklere zorunlu doğrulama. Erkek de isterse rozet için doğrular (amaç 3); cinsiyet tahmini yalnız "Kadın"
  hesaplarda çalışır.
- Ücretli Didit hesabı, kredi, avukat metni: sahiplerin işi, bu işin dışında.

## Anti-hedefler (çalışsa bile başarısızlık sayılır)

- Gerçek bir kadının, yapay zekâ yanlış dedi diye kalıcı olarak dışarıda kalması (tahmin tek başına reddetmez).
- Eski APK'ların bozulması ya da bugünkü kadın yayıncıların bir gecede gelirini kaybetmesi.
- Yüz verisinin bizde saklanması (yüz Didit'te kalır; bizde yalnız sonuç).

## Yaklaşımlar

| | Ne olur | Artı | Eksi |
| --- | --- | --- | --- |
| **A (seçildi)** | "Kadın" seçen, doğrulayana kadar başkalarına cinsiyetsiz görünür; kadına özel şeyler kapalı | Kayıtta kayıp yok, sahte kadın görünemez, ücret yalnız doğrulayana | Çok yerde "kadın mı" sorusunu tek yerden geçirmek gerekir |
| B | Kadın seçen, selfie bitmeden uygulamaya giremez | En sıkı | Kayıtta kadın kaybı, yarıda bırakana da ücret |
| C | Yalnız "doğrulanmış kadın" rozeti, isteğe bağlı | Ucuz, kolay | Rozetsiz sahte "Kadın" profiller sürer; 1. amacı karşılamaz |

Sahipler A'yı seçti (30 Kasım 2026).

## Tasarım

### Kavram: "doğrulanmış kadın"

- Yeni sütun `users.woman_verified_at timestamptz` (yeni migrasyon). Dolu = doğrulanmış kadın.
- **Etkin cinsiyet** (tek yardımcı fonksiyon/SQL parçası, sunucuda her yerde bu kullanılır):
  - `gender = 'Erkek'` → Erkek.
  - `gender = 'Kadın'` ve (kural kapalı **ya da** `woman_verified_at` dolu **ya da** hesap geçiş süresinde) → Kadın.
  - aksi halde → NULL (cinsiyet seçilmemiş gibi).
- Kişinin kendi görünümünde (`/api/me`) seçtiği cinsiyet ve yeni alan `womanVerified` (bool) ile
  `womanVerifyDue` (geçiş süresinin bittiği tarih ya da null) gelir; böylece uygulama "Doğrula" çağrısı gösterir.
- Başkalarına giden her görünümde (`core.mjs` public view ve `agency-chat`, `economy`, `families`, `family-chat`,
  `moments`'taki CASE'ler) `gender` etkin cinsiyettir. Eski APK NULL'u zaten "gizli" gibi gösterir.
- Kadına bağlı her kural etkin cinsiyete geçer: `streamer-rule.mjs` (yayıncılık, para çekme, cihaz kuralı),
  ajans uygunluğu ve listeleri, ajans komisyonu, `auto-chat.mjs`, Hemen Tanış eşleşmesi ve ücret tarafı,
  `messages.mjs` selam sınırı, `GET /api/discover`, `family-streamer.mjs`. Tam liste kod haritasında
  (bu belgenin sonunda "Dokunulacak yerler").
- Sıradaki etkin olmayan kadın, Hemen Tanış'ta "cinsiyet gerekli" uyarısının yerine "Önce kadın doğrulamasını yap"
  görür (yeni uygulamada doğrulama ekranını açar).

### Açma ve geçiş süresi (Canlı ayarlar › Kimlik doğrulama)

- `woman_verify_required` (0/1, varsayılan **0**): 0 iken hiçbir şey değişmez (bugünkü davranış).
- `woman_verify_grace_days` (varsayılan **30**): kural 1'e çekildiği an kaydedilir (`woman_verify_since`, ayar
  değişikliğinin zamanı). O andan önce açılmış "Kadın" hesaplar `since + grace` tarihine kadar etkin kadın sayılır;
  sonrasında doğrulamayan cinsiyetsiz görünür. Yeni hesaplarda süre yok.
- Geçiş süresinde uygulama, doğrulamamış kadına bir kez bildirim ve Ben sekmesinde şerit gösterir
  ("X tarihine kadar yüzünü doğrula, yoksa profilinde kadın görünmez").
- Sahiplerin karar: kural Didit canlı hesabı ve kredisi hazır olunca açılır.

### Akış (tek selfie)

1. Ben › **Kimlik Doğrulamam** artık tek kart gösterir: **Yüz doğrulaması**. Kimlik kartı kartı gizlenir
   (sunucu `id` için `on:false` döner; yeni uygulama kapalı türü hiç çizmez).
2. Rıza metni yeni sürüm (`face-2026-12-…`): canlı selfie, profil fotoğrafıyla karşılaştırma, önceki doğrulanmış
   yüzlerde arama, "Kadın" hesaplarda yapay zekâyla cinsiyet tahmini, şüphede yönetici incelemesi, Didit'e aktarım,
   saklama süresi, geri alma. "İsteğe bağlı, yalnız rozet" cümlesi kalkar: kadınlar için "profilde kadın görünmek
   için gerekir" olur. Avukat okuyacak.
3. Didit oturumu bugünkü gibi açılır: Biometric Authentication iş akışı (`DIDIT_FACE_WORKFLOW`), `portrait_image`
   = profil fotoğrafı, `vendor_data` = hesaba sabit işaret.
4. Karar gelince (webhook ya da yenile) sunucu sırayla bakar:
   - **Canlılık/eşleşme:** Didit Declined → reddedildi (bugünkü gibi). Didit In Review → inceleme.
   - **Aynı yüz:** `DUPLICATED_FACE` (ya da eşleşen oturum başka hesaba ait) → **reddedildi**, sebep
     `duplicate_face`; kayıt yönetim listesinde "aynı yüz" etiketi ve öbür hesabın 12 haneli ID'siyle görünür, ekip
     isterse onaylayabilir (ikizler). `POSSIBLE_DUPLICATED_FACE` → inceleme. Bugün yüz türünde hiç kural çalışmıyor;
     bu eklenir.
   - **Cinsiyet (yalnız hesap "Kadın" ise):** sunucu Didit kararındaki canlı selfie görüntüsünü alır ve Didit'in
     tek başına yaş tahmini API'sine (`POST /v3/age-estimation/`, 0,10 USD) gönderir. `entities[].gender`
     "female" → geçer. "male", yüz yok ya da hata → **inceleme**, sebep `gender_unsure`. Tahmin hiçbir zaman tek
     başına reddetmez. Görüntü bizde saklanmaz, yalnız bellekte aktarılır; `save_api_request=false`.
5. Hepsi geçerse onaylandı: mavi rozet (bugünkü `verified_avatar`) ve hesap Kadın ise `woman_verified_at`.
6. İnceleme: yönetici panelde kişinin profil fotoğrafını ve Didit'in selfie'sini (Didit konsoluna bağlantı) görür,
   "Kadın — onayla" ya da "Reddet" der. Onay `woman_verified_at`'i de doldurur. Denetim kaydı yazılır.

### Kurallar

- Fotoğraf değişince **rozet düşer** (bugünkü gibi). **Kadın doğrulaması düşmez**: kişiye bağlıdır, fotoğrafa değil.
- Rıza geri alınınca: kayıt ve Didit kopyası silinir, rozet ve `woman_verified_at` kalkar (kural açıksa profilde
  kadın görünmez olur). Didit'teki yüz izi de silinir, böylece aynı yüz sonra başka hesapta doğrulanabilir; bu kabul
  edilir (rızasını geri alan kişi o hesapta doğrulanmamış olur).
- Hesap silinince aynısı.
- Günde 10 deneme (25 Aralık 2026'ya kadar 3), aylık bütçe (100 USD) bugünkü gibi. Kadın hesabın denemesi 0,25 USD sayılır (0,15 + 0,10).
- Yönetici `reset` ve `decide` rotaları `woman_verified_at`'i de yönetir.

### Eski APK'lar

- Başkalarının cinsiyeti NULL gelebilir: eski uygulama zaten "gizli" gibi davranır.
- Eski uygulamanın doğrulama ekranı iki kartı sabit çizer; kimlik kartında "Doğrulama şu an kapalı" yazar. Kabul
  edilebilir; yeni APK'da kalkar.
- Eski uygulama "doğrulanmamış kadın" durumunu bilmez: kadına özel bir işlemde sunucunun Türkçe ret cümlesini
  görür ("Önce Ben › Kimlik Doğrulamam'dan yüzünü doğrula").

### Panel (önce birleşir)

- Doğrulama listesinde yeni sebepler: `gender_unsure` ("Cinsiyet tahmini: erkek / yüz yok"), `duplicate_face`
  (öbür hesabın ID'si). Karar düğmesi kadın hesapta "Kadın olarak onayla".
- Canlı ayarlar'da iki yeni satır (zorunluluk, geçiş günü) kendiliğinden gelir.
- Kullanıcı detayında "Kadın doğrulaması: evet/hayır, tarih".

### Sahiplerin kurulum işi

- Didit konsolu › Biometric iş akışı › Liveness: "Duplicated face" eylemi **Review**. (Kesin reddi biz veririz.)
- Canlı Didit hesabı ve kredi; kural ancak ondan sonra 1 yapılır.
- Gizlilik politikası ve rıza metni avukata.

### Sahiplerin kararları (30 Kasım 2026, "öneriler tamam")

- **Süre bitince doğrulamamış ajans yayıncısı:** sözleşmesi bozulmaz, ajans üyeliğine dokunulmaz. Doğrulayana kadar
  para çekemez (`cashOutOf` etkin cinsiyetle `gender_needed` yerine yeni sebep `woman_verify_needed`, Türkçe cümle
  doğrulama ekranına yönlendirir) ve yeni ajansların yayıncı listesinde/uygunluğunda görünmez. Doğrulayınca her şey
  kendiliğinden açılır. Süre bitmeden açılmış para çekme talepleri normal işlenir; başlamış ücretli mesaj ve
  görüşmeler başladığı gibi kapanır (`family-streamer.mjs` örneği). Süre bitiminde iş/zamanlayıcı gerekmez: her
  şey etkin cinsiyetten okunur.
- **Ekip "kadın değil" derse:** ret ekranında "Cinsiyeti Erkek yap" seçeneği (denetim kaydıyla). Ayrıca hesaba kalıcı
  işaret (`users.woman_verify_staff_only` ya da `identity_checks` üzerinden): o hesabın sonraki denemeleri otomatik
  geçmez, her zaman incelemeye düşer. İşareti yalnız ekip kaldırabilir.

### Benim kararlarım (sahipler düzeltebilir)

- **Açma tek bir tarihle:** iki ayar (anahtar + geçiş günü) yerine tek ayar `woman_verify_from` (gün, boş = kapalı),
  `family_owner_streamer_ends` gibi. O güne kadar her şey bugünkü gibi; uygulama doğrulamamış kadına tarihi
  gösterir. O günden (İstanbul 00.00) sonra yalnız doğrulanmış kadın etkin kadındır. En erken 30 gün sonrası
  seçilebilir (geçiş süresi böylece korunur).
- **Cinsiyet tahmini profil fotoğrafından:** selfie Didit'te kalır; tahmine, selfie'yle eşleştiği doğrulanmış profil
  fotoğrafı gönderilir (bizde zaten var, Didit'in imzalı görüntü adresine bağımlılık yok).
- **Bütçe kadınları durdurmaz:** tarih ayarlıyken "Kadın" hesabın yüz doğrulaması aylık bütçeye takılmaz (bütçe
  rozet doğrulamalarını sınırlar); harcanan yine sayılır ve gösterilir.

- **Kontrol elinde olmayan kadın süre bitince düşmez:** açık ya da incelemedeki bir yüz doğrulaması olan kadın,
  sonuç çıkana kadar etkin kadın sayılır. Günlük 10 deneme sınırı süreyi uzatmaz.
- **Bütçe uyarısı:** kural açılmadan önce sahiplere "aylık bütçeyi kadın sayısı × 0,25 USD kadar yükseltin" uyarısı
  (Canlı ayarlar yardım metni ve bu belge). Bugün 100 USD ≈ 400 kadın.
- **Önceden doğrulanmış olanlar:** kimlik doğrulaması onaylı ve belgedeki cinsiyeti K olan kadın hesaplar
  migrasyonda doğrulanmış kadın sayılır. Yalnız mavi rozeti olan kadın (cinsiyet tahmini ve aynı yüz araması
  yapılmamış) yeniden doğrular; rozet geçerliyken de kadın doğrulaması açılabilir.
- **Sonradan "Kadın" seçen:** cinsiyet bir kez seçildiği için bu, cinsiyeti boş hesaplar içindir; doğrulayana kadar
  etkin kadın değildir (geçiş süresi yok).

## Kurucunun kararına bırakılanlar

- Etkin cinsiyetin SQL'de nasıl paylaşılacağı (fonksiyon, görünüm ya da JS yardımcı + SQL parçası); performans:
  sıcak yollar (oda, keşfet) ekstra sorgu eklememeli.
- Didit kararında canlı selfie görüntüsünün tam alan adı (`liveness_checks[].reference_image` olması bekleniyor);
  yoksa yedek: profil fotoğrafını (zaten selfie'yle eşleşmiş) tahmine göndermek. Hangisi kullanıldıysa belgeye yazılır.
- `duplicated_session_id`'den hesaba ulaşma: `identity_checks.session_id` üzerinden.
- Testler: kural kapalıyken hiçbir şey değişmez; geçiş süresi; her kadın kuralının etkin cinsiyetle çalışması;
  cinsiyet tahmini sahte Didit sunucusuyla (male/female/yüz yok/hata); aynı yüz reddi; eski APK cevap biçimi.

## Dokunulacak yerler (kod haritası, 30 Kasım)

- Cinsiyet gösterimi: `core.mjs:95-127`, `agency-chat.mjs:56,75,92`, `economy.mjs:333,364`, `families.mjs:169,181`,
  `family-chat.mjs:48,127`, `moments.mjs:71,133`.
- Kadın kuralları: `streamer-rule.mjs:42,73,84,112-139`, `agency-ops.mjs:97,108`, `agency.mjs:750,775`,
  `agency-lib.mjs:564-566`, `agency-admin.mjs:166`, `auto-chat.mjs:59,182,206,298,311,535`,
  `one-on-one.mjs:383-450,627-634`, `messages.mjs:287`, `social.mjs:542-556`, `family-streamer.mjs:42,98`.
- Doğrulama: `verify.mjs` (start, refresh, readDecision'ın yüz türü, admin rotaları), `verify-rules.mjs`
  (rıza metni, sebepler, fiyat), migrasyon `136_identity_checks.sql` yanında yeni migrasyon, `live-registry.mjs:545+`.
- Uygulama: `app/src/app/kimlik-dogrulama.tsx`, `lib/verify-core.ts`, `lib/live/verify.ts`, `(tabs)/profil.tsx`
  (şerit, "Yayıncı ol"), `lib/me-view.ts`, `giris/profil.tsx` (Kadın seçince bilgi cümlesi).
- Belgeler: `docs/YUZ_DOGRULAMA.md`, `docs/SUNUCU.md`, `DURUM_LISTESI.md`.
