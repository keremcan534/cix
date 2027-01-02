# Yayına hazırlık: durum ve eksikler

Bu belge mağazaya (Google Play, App Store) ve web'e çıkış için gereken her şeyin tek listesidir. Güncel risk ve öncelik
özeti (reklam öncesi kritik maddeler, kimin işi olduğu): [`DENETIM.md`](DENETIM.md). Ayrıntılı denetim notları PR #35'te; sunucu `docs/SUNUCU.md`'de. Her satırın sahibi yazılı: **siz** (hesap, para, hukuk veya ürün kararı) ya da **biz** (mühendislik).

Durum: ✅ hazır · 🟡 kısmen · ⏳ yapılacak · ⛔ sizden bir şey bekliyor

---

## 1. Sizden gerekenler

Bunlar olmadan ilgili mühendislik işi bitemez. Sıra, yayına etkisine göre.

| # | Ne | Neden gerekli | Durum |
|---|---|---|---|
| 1 | **Şans ve para kararları:** Oda roketi, jetonla oynanan API oyunları, Jeton Noktası, para çekme ve ajans/davet komisyonları ilk sürümde olacak mı? | Satın alınan jetonla şansa ya da sıralamaya bağlı ödül ve nakde dönen kazanç; mağazalar bunu gerçek paralı kumar sayabilir, Türkiye'de lisans gerekir. Önerimiz: ilk sürümde kapalı. Hukuk görüşü alınmalı. **30 Kasım 2026, sahiplerin kararı:** uygulamanın kendi oyunları ve şans hediyeleri sunucudan, uygulamadan ve veritabanından silindi (28 Kasım 2026'da APK'dan çıkmışlardı; [`SUNUCU.md`](SUNUCU.md) › `183_oyun_temizlik`). Kalan şans özellikleri: **Oda roketi** (kapalı gelir; ödül katkı sırasıyla, jeton ödülü hediyeyle elmasa dönebilir: [`ODA_ROKETI.md`](ODA_ROKETI.md)) ve sağlayıcıdan bağlanacak **jetonla oynanan API oyunları** (kazanç yalnız oyun jetonu; [`API_OYUNLARI.md`](API_OYUNLARI.md)). Satın alınan jetonla oynanan şans oyunu bağlanırsa aynı hukuk sorusu geçerli. | ⛔ |
| 2 | **Alan adı** | Sunucu adresi, web sürümü, paylaşım bağlantıları, destek e-postası, gizlilik politikası adresi. Şu an geçici `sslip.io` adresi kullanılıyor. | ⛔ |
| 3 | **Apple Developer** (şirket adına) ve **Google Play Console** (şirket adına) hesapları | Mağazaya yükleme, uygulama içi satın alma, Apple ile giriş. Bireysel Play hesaplarında üretime çıkmadan önce kapalı test şartı olabilir; şirket hesabı önerilir. **1 Aralık 2026:** Google Play Console hesabı var; Apple bekliyor. | 🟡 |
| 4 | **Expo hesabı** (EAS) | Mağaza derlemesi, gerçek imza, telefonda gerçek ses için development build, push bildirimleri, uzaktan güncelleme. Ücretsiz planla başlanabilir. | ⛔ |
| 5 | **SMS sağlayıcısı** hesabı ve API anahtarı (Netgsm veya Twilio; sunucu ikisini de tanıyor) | Telefonla giriş. Sunucudaki kod gönderme ve doğrulama hazır; anahtar `.env`'e girince gerçek SMS gider. Uygulama hâlâ demo girişte her 6 haneli kodu kabul ediyor (bağlantı adımına kadar). | ⛔ |
| 6 | **Dosya depolama** (Cloudflare R2 önerilir: ücretsiz 10 GB, çıkış trafiği ücretsiz) | Profil fotoğrafı, anlar, yedeklerin sunucu dışına kopyası. Sunucudaki yükleme adresi ve yedek kopyalama hazır; anahtar bekliyor. | ⛔ |
| 7 | **Yasal metinler:** gizlilik politikası (UK GDPR), kullanım koşulları (EULA), selfie için açık rıza | Mağazalar zorunlu tutuyor. **26 Kasım 2026:** 14 belgelik taslak paket geldi (`docs/yasal/`); 12'si sitede (`/yasal`, `/tr/…`, `/en/…`) ve uygulamada (Ayarlar › Yasal bilgiler: Kullanım Koşulları, Gizlilik Politikası, Diğer yasal metinler) bağlı. Boş alanları var; 9 Aralık 2026'dan beri kaynak metinlerde ve web mağazasında da taslak ibaresi yok; sahipler yayınlamaya karar verdi; 27 Kasım 2026'dan beri sayfalarda taslak notu ve yürürlük tarihi görünmüyor, yalnız "Sürüm 1.0". Destek adresi her yerde `support@similarclub.online` (27 Kasım 2026). Avukat onayı, boş alanların doldurulması ve metinle uygulama arasındaki farklar (`docs/yasal/README.md`) hâlâ açık. Kayıtta onay kutusu hâlâ yok. Selfie (kimlik ve yüz doğrulaması) için ayrı aydınlatma ve açık rıza Ben › Kimlik Doğrulamam'da (26 Kasım 2026; metin taslak, avukat onaylamalı: [`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md)). | ⛔ |
| 8 | **Jeton paketleri ve fiyat basamakları** (mağaza ürünleri) | Uygulama içi satın almada her paket bir mağaza ürünü olur; fiyatı mağaza basamaklarından seçilir. | ⛔ |
| 9 | **GitHub'a sunucu anahtarı:** Settings → Secrets → `DEPLOY_SSH_KEY` = `~/.ssh/oracle.key` içeriği | Sunucu kodu ana dala girince otomatik kurulsun diye. Eklenmezse sunucuyu elle güncellemek gerekir (`docs/SUNUCU.md`). | ⛔ |
| 10 | **Rastgele görüntülü eşleşme** kapsamı | Apple "rastgele görüntülü sohbet" uygulamalarına ek moderasyon şartı koyuyor. | ⛔ |
| 11 | **Yasal metinler sıfırdan:** Kullanım koşulları, gizlilik/KVKK ve topluluk kuralları avukatla sıfırdan yazılacak; rakip metinlerinden uyarlama yapılmayacak | Başka uygulamaların metinleri hem telif hem uyum riski taşır; metin bizim veri akışımızı ve kurallarımızı anlatmalı. | ⛔ |
| 12 | **Ad ve mevzuat taraması:** Uygulama adı için TÜRKPATENT/EUIPO taraması; jetonlu şans oyunları (API oyunları, Oda roketi) mevzuat incelemesi | Ad, mağaza kaydından ve bundle ID'den önce kesinleşmeli. Şans oyunları madde 1'deki kararla birlikte değerlendirilir. | ⛔ |
| 13 | **Görsel kaynakları:** arka plan fotoğraflarının kaynağı ve lisansı | Kaynağı bilinmeyen görsel yayına çıkmaz. Liste: [`docs/VARLIK_KAYNAKLARI.md`](VARLIK_KAYNAKLARI.md). | ⛔ |
| 14 | **Sunucuyu büyütmek:** Oracle'da makineyi 4 OCPU / 24 GB yapmak | Yük testinde bugünkü tek çekirdek, bir dolu oda ve birkaç yüz aktif kullanıcıyla doldu ([`YUK_TESTI.md`](YUK_TESTI.md)). Ücretsiz sınırın içinde, birkaç dakika sürer. | ⛔ |
| 15 | **Oda kişi üst sınırı kararı** | Odanın seviyesine göre kişi sınırı 5000'e kadar çıkıyor, tek makine bunu taşımaz. Önerimiz: ses sunucusu ayrılana kadar geçici olarak en çok 500 kişi. | ⛔ |
| 16 | **Odada müzik telifi:** odanın çalma listesi ve DJ modu (mikserden canlı) kamuya açık yayındır | Türkiye'de MESAM/MSG (eser) ve MÜYAP/MÜYORBİR (kayıt) lisansı gerekir; mağazalar da telifli müzik yayınını sorar. Uygulama kullanıcıya "yalnızca yayın hakkın olan müziği çal" der, bu yetmez. Önerimiz: yayından önce lisans ya da avukat görüşü; olmazsa Canlı ayarlar `dj_live_kbps` 0 ile DJ modu kapatılır. [`DJ_MODU.md`](DJ_MODU.md). Dans Pisti'nin altı şarkısı bizim (sıfırdan üretildi), lisans istemez; panelden eklenecek her şarkının yayın hakkı şirkette olmalı, ünlü şarkılar konmaz. [`DANS_PISTI.md`](DANS_PISTI.md) | ⛔ |
| 17 | **e-Devlet yaş doğrulaması (yeni yasa):** 7578 sayılı Kanun (5651 ek m.4) ve 10 Ekim 2026 tarihli Yönetmelik (RG 33396), yürürlük 1 Kasım 2026 | Türkiye'den erişilen sosyal ağlarda hesap açılışında e-Devlet "yaş doğrulama belirteci" zorunlu, yetişkinler dahil; var olan hesaplar için son gün 31 Mart 2027. Yapılmazsa ciro cezası, reklam yasağı, bant daraltma. Similar Club'ın kapsamda olup olmadığını avukat teyit etmeli; teknik kılavuz yayımlanınca Claude bağlar. Yüz doğrulaması bunun yerini tutmaz ([`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md) › Hukuk). | ⛔ |
| 18 | **Didit hesabı (kimlik ve yüz doğrulaması):** şirket adına hesap, DPA, iki iş akışı, webhook, GitHub sır ve değişkenleri | Para çekmede kimlik şartı ve mavi rozet bunsuz kapalı. Adımlar [`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md) › Kurulum. Biyometrik veri: DPIA ve KVKK standart sözleşmesi avukatla. | ⛔ |
| 19 | **Web mağazası (uygulama dışında jeton satışı):** ödeme kuruluşunun onayı ve sözleşmesi, avukat onayı (mesafeli satış, cayma, iade), şirket bilgileri, ETBİS, e-Arşiv fatura, KDV, fiyat kararı | Mağaza kodda hazır ve testli, kapalı; gerçek para bu onaylar gelmeden açılmaz. Tam liste ve açılış sırası: [`WEB_MAGAZA_YAYIN.md`](WEB_MAGAZA_YAYIN.md). Uygulamadan mağazaya bağlantı yok (Google Play ve App Store yasaklıyor). | ⛔ |
| 20 | **Google Play: Telefon sesi beyanı** (telefonda çalanı odaya verme; beyan yalnız Android) | Bu özelliğin olduğu ilk AAB yüklenirken Play Console › Uygulama içeriği › Ön plan hizmeti izinleri › *Media projection* doldurulur, kısa video eklenir; doldurulmadan sürüm gönderilemez. App Store'a gönderilen ilk iPhone sürümünde de inceleme notu yazılır. Hazır yazılar: [`TELEFON_SESI.md`](TELEFON_SESI.md). | ⛔ |
| 21 | **Google Play: oda kamerası beyanı** (arka planda açık kalan kamera; yalnız Android) | Bu özelliğin olduğu ilk AAB yüklenirken Play Console › Uygulama içeriği › Ön plan hizmeti izinleri › *Camera* doldurulur, kısa video eklenir; doldurulmadan sürüm gönderilemez. Hazır yazı: [`KAMERA_ARKA_PLAN.md`](KAMERA_ARKA_PLAN.md). | ⛔ |

---

## 2. Mühendislik durumu

| Alan | Durum | Not |
|---|---|---|
| Sunucu altyapısı (LiveKit sesli odalar, Postgres, API, HTTPS, gecelik yedek) | 🟡 | Frankfurt, tek makine, aylık 0 TL. Kapasite yetmiyor: 1 çekirdek bir dolu oda ve birkaç yüz aktif kullanıcıyla doluyor ([`YUK_TESTI.md`](YUK_TESTI.md)), 1. bölüm madde 14 |
| Cüzdan ve işlem kaydı (sunucuda, çift işlem korumalı) | ✅ | |
| Profil, takip, engelleme, şikâyet, hesap silme (sunucu) | ✅ | Testli; mali kayıtlar saklanır, kişisel veriler silinir |
| Mesajlaşma (sunucu, kalıcı) | ✅ | Yeni mesajda push gönderiyor; dakikada 30 mesaj sınırı |
| Odalar, oda yöneticileri, atma, kara liste, şifreli oda (sunucu) | ✅ | Ses token'ı yasakları uyguluyor |
| Moderasyon (şikâyet kuyruğu, askıya alma) — sunucu uçları | ✅ | Yetkili web paneli ⏳ |
| Otomatik test ve sunucu kurulumu (GitHub) | ✅ | Kurulum, madde 9'daki anahtar eklenince çalışır |
| Uygulamada demo kısayollarını kapatan mağaza bayrağı (`EXPO_PUBLIC_DEMO=0`) | ✅ | |
| Giriş koruması, Türkçe izin metinleri, sürüm numaraları | ✅ | |
| **Uygulamanın sunucuya bağlanması** (profil, takip, mesaj, oda listesi, şikâyet, engelleme, hesap silme, cüzdan ve hediye) | 🟡 | Test APK'sında (canlı mod, `EXPO_PUBLIC_API_URL` dolu) bağlı: kayıt, profil, takip, mesaj, oda listesi ve oda açma, cüzdan (ücretsiz test jetonu, elmas → jeton), odada hediye. Hâlâ telefonda kalanlar: kozmetik/VIP alımı, görev ödülleri, oyun kazançları, para çekme, şifreli oda, fotoğraf yükleme. Keşfet/arama/son odalar ekranlarından açılan demo odalarında botlar çalışmaya devam ediyor. |
| Hediye kataloğu, fiyatlar, VIP sınırları ve sıralamalar sunucuda | ✅ | Bedeli sunucu hesaplıyor; uygulamadaki fiyatlarla eşitliği testle korunuyor |
| Odadaki dinleyici sayısı (LiveKit'ten) ve oda listesinin doluluğa göre sıralanması | ✅ | LiveKit sunucuya kimin girip çıktığını bildiriyor |
| Oda içi durum (kim hangi koltukta, mikrofon) sunucuda | 🟡 | Canlı modda LiveKit üzerinden: herkes kendi koltuğunu bildiriyor, konuşanlar halkayla görünüyor, sohbet ve hediye animasyonu odadakilere gidiyor. Sunucuda saklanmıyor; iki telefon aynı koltuğa aynı anda oturursa çakışabilir. Sahibi çıkınca oda sunucuda kapanmıyor (tekrar açınca aynı oda, kara listesi ve yöneticileriyle kullanılıyor); içinde kimse yokken başkalarının oda listesinde görünmüyor |
| Telefonla giriş (SMS kodu, 5 yanlış denemede kilit, oturum listesi ve kapatma) | 🟡 | Sunucu hazır ve testli; madde 5'teki anahtar bekliyor. İnceleme hesabı için sabit numara ve kod ayarı var |
| Apple ile giriş, Google ile giriş | 🟡 | Google: Android'de çalışıyor; iPhone kodu hazır (iOS istemcisi madde 3'ten sonra). Apple ile giriş (iPhone): sunucu ve uygulama kodu hazır ve testli, iPhone'da denenmedi; Apple Developer hesabı ve ayarlar bekliyor (madde 3, [`SUNUCU.md`](SUNUCU.md) "Apple ile giriş"). Mağazaya göndermeden önce: hesap silinince Apple izninin geri alınması (Apple 5.1.1(v)) eklenmeli |
| Uygulama içi satın alma + sunucuda makbuz doğrulama | 🟡 | Google Play ve App Store doğrulaması sunucuda yazılı, ilk alım hediyesi ve çift kullanım koruması testli; madde 3 ve 8 bekliyor |
| Fotoğraf ve video yükleme | 🟡 | Sunucu, telefona doğrudan depolamaya yükleme adresi veriyor (5 MB fotoğraf, 50 MB video); madde 6 bekliyor |
| Push bildirimleri (mesaj, yeni takipçi) | 🟡 | Sunucu gönderiyor, geçersiz cihazları siliyor; madde 4 bekliyor |
| İstek sınırları, istek kaydı, sağlık kontrolü, sorunsuz yeniden başlatma | ✅ | Mobil operatörlerde aynı IP'yi paylaşanlar için IP sınırı geniş tutuldu |
| Kurulumdan sonra sürüm kontrolü | ✅ | Kurulum işi, yeni sürüm canlıda cevap verene kadar bekliyor |
| Telefonda gerçek ses (LiveKit React Native, arka planda ses) | 🟡 | Kod hazır (APK'da LiveKit var); gerçek telefonda henüz denenmedi. Arka planda ses madde 4 |
| Mağaza derlemesi (EAS, gerçek imza, AAB, otomatik sürüm) | 🟡 | Android: imzalı AAB GitHub'da elle başlatılan derlemeyle (`.github/workflows/play.yml`, aşağıda "Google Play kapalı test"); yükleme anahtarı sahiplerden bekleniyor. iOS: madde 3 ve 4 |
| Yetkili (moderatör) web paneli | ⏳ | Sunucu uçları hazır |
| Gecelik yedeğin sunucu dışına kopyası (rclone, 60 gün) | 🟡 | Betik hazır; madde 6 bekliyor |
| Yedekten geri yükleme ve aylık deneme (`restore.sh --check`) | ✅ | |
| İzleme ve alarm | 🟡 | GitHub her 15 dakikada API, veritabanı ve LiveKit'i yokluyor; düşerse ya da sunucu alarm verirse (disk, 5xx, finans aktarımı, olağandışı iade / elmas / test jetonu) e-posta. Uygulama ve sunucu hataları için Sentry kodu hazır ama **Sentry hesabı ve DSN henüz yok**, yani şimdilik kapalı; yedek alarmı (healthchecks.io) da hesap bekliyor. Özellik kapatma, zorunlu güncelleme ve duyuru `.env`'den (`docs/SUNUCU.md` → Hata izleme ve acil durum). Uzaktan güncelleme (EAS Update) kodu hazır; Expo hesabı, `eas init` ve EAS ile yeni bir derleme bekliyor. Gerçek telefonda ve EAS derlemesinde henüz denenmedi |
| Finans paneli (Finance Control) sunucuda, para hareketleri otomatik aktarılıyor | 🟡 | `https://panel.<adres>`; API işlem kaydını panele gönderiyor (satış, hediye, harcama, iade, Jeton Noktası, çevirme), panel kapalıyken kaybolmuyor, testli ve gerçek panelle denendi. Kurulum madde 9'daki anahtarla gelir; sonra panelde ödeme kanalları ve anahtar bir kez tanımlanır (`docs/SUNUCU.md` → Finans paneli) |
| Yeni sunucuyu tek komutla kurma (`server/infra/setup.sh`) | ✅ | Alan adı gelince taşınma için |
| Test (staging) ortamı | ⏳ | |
| Yasal metin sayfaları ve kayıtta onay kutusu | ⛔ | Madde 7 |
| Uygulamanın kendi oyunları ve şans hediyeleri | ✅ | 28 Kasım 2026: APK'dan çıkarıldı; 30 Kasım 2026: sunucudan ve veritabanından silindi |
| Oyun masası (Okey, Pişti, Batak, Ludo, Fiske; ücretsiz) | 🟡 | 2 Aralık 2026: yazıldı, testleri geçti. Mağaza formunda beyan edilir (aşağıda "Oyunların beyanı"); telefonda ve yük altında denenmeli ([`MASA_OYUNLARI.md`](MASA_OYUNLARI.md)) |
| Jeton Noktası | ⛔ | Madde 1; karara göre kapatılır |
| API oyunları (sağlayıcı) | 🟡 | Altyapı hazır, kapalı; sağlayıcı ve hukuk kararı bekliyor ([`API_OYUNLARI.md`](API_OYUNLARI.md)) |
| Ajans ağı: üst ve alt ajans, performansa bağlı komisyon, transfer, ödeme onayı, merkez paneli | 🟡 | Sunucu ve ekranlar hazır, testli (`docs/AJANS_HIYERARSI.md`). Komisyonun nakde dönmesi madde 1'deki hukuk kararına bağlı. Canlı sunucuya madde 9'daki anahtarla kurulur; o zamana kadar ekranlar "Örnek veri" etiketiyle açılır |

---

## 3. Mağaza hazırlığı

| | Durum |
|---|---|
| Yaş derecesi anketleri (IARC, Apple): 18+, kullanıcı içeriği, varsa simüle şans oyunu; Muzip hediyelerin profil izi (💩, kırık cam) için "kaba mizah" sorusu ve kullanıcının kullanıcıyı küçük düşürebildiği etkileşim ([`PROFIL_IZLERI.md`](PROFIL_IZLERI.md), ücretsiz kaldırma yok: [`DENETIM.md`](DENETIM.md)) | ⏳ |
| Veri güvenliği formu (Play) ve gizlilik etiketleri (Apple): telefon, e-posta adresi (giriş; Brevo, Resend ve WhatsApp açılırsa Meta veri işleyen olarak gizlilik politikasında), ad, doğum tarihi, şehir, fotoğraf/selfie, kimlik belgesi bilgileri ve yüz doğrulaması (ad, cinsiyet, 18 yaş eşiği, ülke; görüntüler Didit'te, veri işleyen olarak: [`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md)), ses, mesajlar, satın almalar (mağaza ürünleri dahil; giyilen çerçeve, efekt ve özel numarayı başkaları görür) | ⏳ |
| Uygulama içi hesap silme | ✅ sunucu · ⏳ uygulama bağlantısı |
| Web'den hesap silme bağlantısı (Play şartı) | ⏳ alan adıyla |
| İncelemeci hesabı, inceleme notları, ekran görüntüleri | ⏳ |
| **Oyunların beyanı:** 28 Kasım 2026'dan beri mağaza sürümünde uygulamanın kendi oyunları ve şans hediyeleri yok (kodu da yok; 30 Kasım 2026'dan beri sunucuda da yok). **2 Aralık 2026:** odada **ücretsiz masa oyunları** var (Okey, Pişti, Batak, 22 Aralık 2026'dan beri Ludo ve Fiske: jeton, elmas, ödül ve bahis yok); inceleme notuna ve yaş anketine "ücretsiz kart, taş ve tahta oyunları, ödül yok" diye yazılır. Ödül ya da jeton eklenirse beyan ve hukuk sorusu değişir. Kalanlar inceleme notlarında yazılır: Oda roketi (kapalı gelir) ve **API oyunları** (Oyunlar bölümü; sağlayıcının oyunu WebView'de açılır). İncelemeden sonra API ile yeni bir şans oyunu açmak, inceleme sırasında kapatıp sonra açmakla aynı sayılır (Apple 2.3.1 gizli özellik, Google Play aldatıcı davranış), hesap kapatmaya kadar gider: jetonla oynanan bir oyun açılmadan önce mağaza beyanı ve yaş anketi güncellenir, gerekirse yeni sürümle incelemeye gönderilir. Ücretsiz (jetonsuz) oyunlar için de inceleme notunda "oyunlar sağlayıcıdan gelir" yazılması önerilir. | ⏳ |
| TestFlight ve Play kapalı test | ⏳ Play: aşağıdaki adımlar · Apple: madde 3 |

### Google Play kapalı test

GitHub'daki önizleme APK'sı Play'e yüklenemez (hata ayıklama anahtarıyla imzalı, kendini GitHub'dan günceller). Play için
ayrı bir derleme var: **Actions › Google Play AAB › Run workflow**. Bu derleme mağaza sürümüdür: demo kısayolları yok
(`EXPO_PUBLIC_DEMO=0`), kendini güncelleme yok ve "başka uygulama kurma" izni (`REQUEST_INSTALL_PACKAGES`) yok; Play,
kendini Play dışından güncelleyen uygulamayı reddeder. Derleme dosyayı kendi yükleme anahtarımızla imzalar, imzayı ve izni
kontrol eder ve `.aab` dosyasını o çalıştırmanın **Artifacts** bölümüne koyar (30 gün; yalnız depoya giriş yapmış
kişiler indirebilir, herkese açık sürüm olmaz). Sürüm kodu 1000 + çalıştırma numarası, her seferinde büyür.

**Bir kez (sahipler):**

1. **Yükleme anahtarını üretin** (Java'nın `keytool` aracıyla; Java ya da Android Studio kurulu bir bilgisayarda).
   Komut şifreyi kendisi sorar; şifreyi kimseye yazmayın:
   `keytool -genkeypair -v -storetype PKCS12 -keystore similar-club-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`
2. **Yedekleyin:** `similar-club-upload.jks` dosyasını ve şifresini parola yöneticisine koyun. Bu yalnız *yükleme*
   anahtarıdır (uygulamanın asıl imzasını Play App Signing ile Google tutar); kaybolursa Play Console'dan yenisi
   istenebilir ama günler sürer.
3. **GitHub'a ekleyin:** Settings › Secrets and variables › Actions › New repository secret:
   - `PLAY_UPLOAD_KEYSTORE`: dosyanın base64 hâli. Windows'ta panoya almak için PowerShell'de:
     `[Convert]::ToBase64String([IO.File]::ReadAllBytes("similar-club-upload.jks")) | Set-Clipboard`, sonra yapıştırın.
   - `PLAY_UPLOAD_KEYSTORE_PASSWORD`: şifre (anahtarın şifresi aynıdır).
4. **Play Console'da uygulamayı oluşturun:** paket adı `com.similarclub.app` (ilk yüklemeden sonra değişmez), Play App
   Signing'i kabul edin.

**Her sürümde:** Actions › Google Play AAB › Run workflow → bitince çalıştırmanın Artifacts bölümünden zip'i indirin,
içindeki `.aab`'yi Play Console › Test › Kapalı test › (parça) › Yeni sürüm oluştur'a yükleyin, sürüm notunu yazın,
incelemeye gönderin.

**İlk kapalı test sürümünden önce Play Console'un istedikleri** (bölüm 3'teki maddelerle aynı): mağaza sayfası (kısa ve
uzun açıklama, 512×512 ikon, 1024×500 öne çıkan görsel, en az 2 telefon ekran görüntüsü), gizlilik politikası adresi,
**Uygulama içeriği** formları (uygulamaya erişim: incelemeci için giriş talimatı; reklam; içerik derecelendirmesi: 18+;
hedef kitle: yalnız yetişkin; veri güvenliği; finansal özellikler), testçilerin e-posta listesi. Kişisel (bireysel)
geliştirici hesabında üretime çıkmak için en az 12 testçinin 14 gün kesintisiz kapalı testte olması gerekir.

Kapalı test sürümü bugünkü test sunucusuna (`sslip.io`, `TEST_MODE`: bu telefondaki hesapla giriş ve ücretsiz test jetonu) bağlanır;
üretimden önce alan adı ve gerçek giriş gerekir (bölüm 1, madde 2 ve 5).

### Google Play ile jeton satın alma

Uygulama hazır (`app/src/lib/live/billing.ts`, expo-iap): cüzdan Play'deki paketleri Play'in yerel fiyatıyla gösterir, ödemeden sonra makbuzu sunucuya gönderir; jetonu yalnız sunucu yükler (`POST /api/wallet/purchase`). Cevap gelmezse makbuz telefonda saklanır, sonraki açılışta veya cüzdana girişte yeniden doğrulanır; sunucu her makbuzu bir kez yükler. Açmak için:

1. **Play Console › Para kazanma › Uygulama içi ürünler**: her paket için *tek seferlik (tüketilebilir)* ürün oluştur, kimlikleri tam olarak şunlar olsun: `coins_1000`, `coins_5000`, `coins_10000`, `coins_20000`, `coins_50000`, `coins_100000`, `coins_200000`, `coins_500000`, `coins_1000000` (`server/api/catalog.mjs` PACKS). Fiyatları ver, ürünleri **etkin** yap. Play'de olmayan paket cüzdanda görünmez.
2. Uygulama, ürünlerin görünmesi için Play'e en az bir kez (iç test kanalı yeterli) **imzalı** olarak yüklenmiş olmalı. GitHub'daki önizleme APK'sı hata ayıklama anahtarıyla imzalı; Play ödemesi onunla açılmaz, Play'den kurulan sürümle denenir.
3. **Google Cloud**: Play Android Developer API'yi aç, bir hizmet hesabı oluştur, JSON anahtarını indir. **Play Console › Kullanıcılar ve izinler**'de bu hesaba uygulama için *finansal verileri görüntüleme* ve *siparişleri yönetme* izni ver.
4. GitHub › Settings › Secrets and variables › Actions › Secrets: `GOOGLE_SERVICE_ACCOUNT` = JSON dosyasının tamamı (bildirimlerin Firebase hizmet hesabı Play izni verilmişse o da olur). Sonraki sunucu kurulumu onu `.env`'e `GOOGLE_SERVICE_ACCOUNT_B64` olarak yazar (`server.yml`, Firebase anahtarı gibi; `-` siler). Elle de olur: `.env`'e tek satır `GOOGLE_SERVICE_ACCOUNT=...`, sonra `docker compose up -d api`. Paket adı farklıysa `GOOGLE_PLAY_PACKAGE`. Bu olmadan uygulama paketleri göstermez ("çok yakında açılıyor").
5. **Lisans testçileri** (Play Console › Ayarlar › Lisans testi): test edecek Google hesaplarını ekle; bu hesaplar ödeme alınmadan test kartıyla satın alır. Bekleyen ödemeyi de ("yavaş test kartı") buradan denersin.
6. Yayında `.env`'de `ALLOW_TEST_TOPUP=0`: ücretsiz test paketleri cüzdandan kalkar, sunucu da reddeder.

---

## Açılış

Yayına başlarken test döneminin hesapları ve para kayıtları silinir, yönetimin ayarları kalır (sahiplerin kararı, 4 Aralık
2026). GitHub › Actions › **Veritabanını sıfırla** › Run workflow, kutuya `SIFIRLA` yazılır. Sırası:

1. Sunucu test modundan çıkarılır (`TEST_MODE = 0`, sonra Server kurulumu); mağaza test satın alması kapalı olmalı.
2. Panel çalışıyorsa önce denetlenir: etkin ya da onay bekleyen bir komisyon kuralı uygulamanın açtığı (sözleşmesiz) bir
   ajansa, BD'ye ya da yayıncıya sabit ödeme yapıyorsa iş hiçbir şey silmeden durur; kural panelde emekliye ayrılır ya da
   o tarafa sözleşme eklenir, iş yeniden çalıştırılır.
3. İş tam yedek alır ve yedeği boş bir veritabanına yükleyip sayar; alınamazsa hiçbir şey silinmez.
4. **Uygulama:** hesaplar, odalar, jeton, elmas ve para kayıtları silinir (`server/api/reset-data.mjs`).
5. **Finans paneli** (API daha kapalıyken): test döneminde uygulamadan gelen kayıtlar (jeton/elmas hareketleri, satın
   almalar, komisyonlar, hakedişler) önce panelin kendi yedeğine alınır, sonra silinir. Uygulamanın ajans/BD/yayıncıları
   silinmez, aynı numarayla pasif kalır; numaralar yeniden verilmez. Panel kullanıcıları, roller, kurallar, kurlar,
   ayarlar, elle girilen gider ve maliyetler ve denetim kaydı kalır. Panel çalışmıyorsa bu adım uyarıyla atlanır.
6. API açılır, para denetimi temiz olmalı. Sonra yönetici olmak için Google ile girip **Yetki ver** işi çalıştırılır.

Panel adımı hata verirse uygulama sıfırlanmış, panel olduğu gibi kalmış olur; iş yeniden çalıştırılmaz (uygulamayı
yeniden siler), sunucuda yalnız panel adımı çalıştırılır (komut iş kaydında yazar).

---

## Yol haritası

1. **Kararlar ve hesaplar** (siz): madde 1–13.
2. **Uygulamayı sunucuya bağlamak** (biz, hemen başlanabilir; sunucu tarafı ve uygulamadaki istemci fonksiyonları hazır): giriş, profil, takip, engelleme, şikâyet, mesajlar, oda listesi, hesap silme, cüzdan ve hediyeler.
3. **Hesaplar gelince** (biz): anahtarları `.env`'e girmek (SMS, depolama, mağaza doğrulama), Apple/Google ile giriş, telefonda gerçek ses, EAS ile mağaza derlemesi.
4. **Yetkili paneli, staging** (biz).
5. **Mağaza hazırlığı**: formlar, kapalı test, inceleme.
