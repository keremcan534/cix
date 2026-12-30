# Denetim: yayından ve reklamdan önce eksikler ve riskler

Tarih: 15 Kasım 2026. Bütün depo, canlı sunucunun açık uçları (`/api/health`, `/api/config`), yayın belgeleri
([`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md), [`DURUM_LISTESI.md`](DURUM_LISTESI.md), [`SUNUCU.md`](SUNUCU.md)) ve otomatik
kurulum incelendi. Her maddede kimin işi olduğu yazılı: **siz** (karar, hesap, hukuk, para) ya da **Claude** (kod).
Her iş bittiğinde buradan düşülür; yeni bir risk görülünce buraya eklenir.

**Kısaca:** Kod tarafı sağlam ve testli (sunucu 796, uygulama 1187, panel 45 otomatik test). Yayını ve reklamı
tehlikeye atanlar başka yerde: şans oyunlarının hukuki durumu, tek sunucu, hata takibi olmaması ve kırık kodun
birleşmeden önce yakalanmaması. (Sunucu 17 Aralık 2026'da büyütüldü, test modu kapandı: Kritik 2 ve 3.)

---

## 🔴 Kritik: reklam ve yayından önce mutlaka

### 1. Şans oyunları ve nakde dönüş (siz + avukat)
- **Uygulamanın kendi oyunları ve şans hediyeleri silindi (30 Kasım 2026, sahiplerin kararı):** 28 Kasım 2026'da APK'dan
  çıkan bütün yerleşik oyunlar, şans hediyesi, oda çantası ve oyun anahtarları sunucudan, uygulamadan ve veritabanından
  da silindi ([`SUNUCU.md`](SUNUCU.md) › `183_oyun_temizlik`). Bekleyen paralar (açık çantalar, süren turların bahsi)
  sahiplerine "Eski işlem: iade" olarak döndü, eski oyun bakiyesi sıfırlandı. Böylece şans hediyesinin kazancından nakde
  giden yol ve eski oyunların kodu tamamen kalktı. Kalan şans özellikleri aşağıda: **Oda roketi** ve **jetonla oynanan
  API oyunları**.
- **Oyun masası (2 Aralık 2026):** Okey, Pişti ve Batak geri geldi, ama **ücretsiz**: jeton, elmas, ödül yok
  ([`MASA_OYUNLARI.md`](MASA_OYUNLARI.md)). Şans ve para sorusuna girmez; ödül eklenirse girer. Kalan iş: mağaza beyanı,
  telefonda deneme ve yük testi.
- **Oda roketi** (17 Kasım, `room-rocket.mjs`, [`ODA_ROKETI.md`](ODA_ROKETI.md)): odadaki hediyelerle dolan roketin ödülleri
  25 Kasım 2026'dan beri katkı sırasıyla verilir (çekiliş değil). Jeton ödülü sahibin kararıyla **normal jeton** (cüzdanda
  "Oda roketi ödülü"): hediyeyle elmasa, elmas da nakde dönebilir. **Kapalı gelir**, panelden açılır; açmadan önce avukat
  görüşüne katın. Riski azaltmak için ödül yalnız süreli mağaza eşyası yapılabilir.
- **API oyunları** ([`API_OYUNLARI.md`](API_OYUNLARI.md)): başka şirketlerin oyunları bağlanabilir; bugün hiçbiri yok.
  Kazanç yalnız oyun jetonu (nakde dönmez), ama **satın alınan jetonla oynanan bir şans oyunu hukuki soruyu yine
  genişletir**; mağaza beyanında yer almalı. Avukat görüşünden önce şans oyunu herkese açılmamalı. Oyunlar yalnız kendi
  sağlayıcı ve oyun durumlarıyla ve kendi en düşük seviyeleriyle açılır; Acil durumdaki eski **Oyunlar** anahtarı kalktı.
- **Kişinin kendi koyduğu günlük harcama limiti 26 Kasım 2026'da sahiplerin isteğiyle kapatıldı** (`spend-limit.mjs`
  `SPEND_LIMITS`, Ayarlar'daki seçenek kalktı): şans oyunlarına ve hediyelere harcanan jetonun hiçbir günlük sınırı yok.
  Mağazalar ve sorumlu harcama kuralları açısından avukat görüşüne katın; `SPEND_LIMITS=1` ile geri açılır (eski limitler saklı).
- **Mağaza riski:** incelemede Oda roketi ve API oyunları beyan edilmeli. İncelemeden sonra API ile yeni bir şans oyunu
  açmak, inceleme sırasında kapatıp sonra açmakla aynı sayılır: Apple'da "gizli özellik" (2.3.1), Google Play'de aldatıcı
  davranış, geliştirici hesabını kapattırabilir. Oyunun sağlayıcının sitesinden (WebView) gelmesi bunu değiştirmez.
  **Filtre kelimeleri (28 Kasım 2026, sahiplerin isteği):** yeni APK'nın kodunda, yorumlarında, ekran yazılarında, görsel
  adlarında ve sunucudan okuduğu cevaplarda kumar ya da eski oyunları çağrıştıran söz bırakılmadı; iki test bunu her
  seferinde denetler. Bu, beyanın yerini tutmaz: ileride jetonla oynanan bir oyun açılırsa mağazaya yine beyan edilmeli.
  Depoların geçmişinde eski oyunların kodu ve belgeleri durur; depolar herkese açık olduğu sürece okunabilir: depoları
  gizli yapmak önerilir.
  **Zorunlu sürüm (yapıldı, 23 Aralık 2026):** panelden kaydedilir (Sistem › Acil durum ve sürüm); en az 20 telefonun
  kullanmadığı sürüm seçilemez. Canlıda 1.2.8 ([`SUNUCU.md`](SUNUCU.md) › Herkesi güncellemeye zorlamak).
- **Öneri:** İlk sürümde Oda roketi kapalı kalsın ve jetonla oynanan şans oyunu bağlanmasın. Kararı bir avukat görüşüyle
  siz verin.

### 2. Sunucu kapasitesi (siz: bir tık ve bir karar · Claude: yük testi yapıldı)
- Canlı sunucu **4 çekirdek / 24 GB** (17 Aralık 2026'dan beri; Oracle'ın ücretsiz üst sınırı). Ses odaları (LiveKit), veritabanı, API ve panel aynı makinede.
- **Yük testi yapıldı** ([`YUK_TESTI.md`](YUK_TESTI.md)), eski 1 çekirdekli makinede; yenisinde tekrarlanmadı:
  - O makine, 200 kişilik bir dolu oda ve birkaç yüz aktif kullanıcıyla doluyor. İki dolu oda sesi bozuyor.
  - Çekirdek dolunca bütün odalar ve uygulama birlikte bozulur.
  - Koddaki iki darboğaz giderildi: sıralama ve odadaki kişi sayısı.
- **Oda kişi sınırı (siz: karar):**
  - Odanın seviyesine göre kişi sınırı 5000'e kadar çıkıyor. Tek makine bunu taşımaz.
  - Öneri: ses sunucusu ayrılana kadar geçici bir üst sınır koymak, 4 çekirdekte 500 kişi. Panelden değiştirilebilir
    olur.
- **Büyüyünce:** Ses sunucusu (LiveKit) ayrı makineye ya da LiveKit Cloud'a, veritabanı ayrı makineye.

### 3. Canlı sunucunun test modu (bitti)
- Canlıda cihazla giriş ve test jetonu kapalı; Google, telefon (SMS) ve şifreyle giriş açık (23 Aralık 2026'da bakıldı).
  Veritabanı 4 Aralık 2026'da temizlendi. E-posta ve Apple ile giriş kapalı.

### 4. Hata ve çökme takibi yok (siz: hesap · Claude: bağlantı)
- Sentry kodu hazır ama Android derlemesinde DSN yok ([`CIZIM_HATASI.md`](CIZIM_HATASI.md) › Sentry). Çökmeler, 28 Aralık
  2026'dan sonraki sürümde ekranı boş bırakan çizim hataları da, Play Console'da görünür; Sentry'nin ayrıntısı yok.
- **Yapılacak:** Sentry'de Android projesi açılır, DSN GitHub değişkeni olur, Claude `play.yml`'e bağlar.

### 5. Kırık kod birleşmeden önce yakalanmıyordu (Claude, bu PR'da yapıldı · siz: bir ayar)
- Uygulama testleri PR'da hiç çalışmıyordu, yalnız birleştikten sonra çalışıyordu. Tip denetimi ve lint hiç
  çalışmıyordu. PR'lar çoğu zaman açıldıktan birkaç dakika sonra birleşiyor; testler bitmeden birleşen kod canlıya
  gidebilir.
- **Yapıldı:** `.github/workflows/app-check.yml`, her PR'da uygulamanın tip denetimini, lint'ini ve testlerini çalıştırıyor.
- **Sizden:** GitHub → Settings → Branches → varsayılan dal için kural: "Require status checks to pass" ile
  **App checks / check** ve **Server / test** işaretli olsun. Testler kırmızıyken birleştirme düğmesi açılmaz.

### 6. Test (staging) sunucusu yok (siz: onay · Claude: kurulum)
- Birleşen her PR doğrudan tek ve canlı sunucuya kuruluyor. Gerçek kullanıcılar gelince yeni özellik önce ayrı bir test
  sunucusunda denenmeli.
- Oracle'ın ücretsiz Ampere sınırı toplam 4 çekirdek / 24 GB. Canlı sunucu 4 çekirdeğin hepsini alırsa (Kritik 2), test
  sunucusu küçük ve ücretli bir makine olur.

### 7. Hesaplar ve yasal metinler (siz)
- [`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md) §1:
  - Alan adı.
  - Şirket adına Google Play, Apple ve Expo hesapları.
  - Jeton paketlerinin mağaza ürünleri.
  - Avukatın sıfırdan yazacağı gizlilik politikası (KVKK), kullanım koşulları ve topluluk kuralları.
  - Uygulama adı için marka taraması.
- Bunlar olmadan mağazaya çıkılamaz.
- iPhone: Apple ile giriş kodu hazır (5 Aralık 2026), ama hesap silinince Apple'daki iznin geri alınması (Apple 5.1.1(v),
  "revoke tokens") yok; Apple hesabı ve Sign in with Apple anahtarı (`.p8`) gelince eklenmeli, App Store'a göndermeden
  önce ([`SUNUCU.md`](SUNUCU.md) "Apple ile giriş").
- Ayrıca `app/eas.json` mağaza profili (`production`) hâlâ geçici sunucu adresine bakıyor; alan adı gelince değişecek.

### 8. Yedeklerin sunucu dışı kopyası doğrulanmalı (Claude kontrol eder · siz: hesap)
- Gecelik yedek alınıyor, ama sunucu dışına kopya (`BACKUP_RCLONE_REMOTE`, R2) ve "yedek gelmedi" alarmı
  (`BACKUP_PING_URL`, healthchecks.io) canlıda açık mı bilinmiyor. Makine giderse kullanıcıların jeton ve elmas kaydı da
  gider.
- Bir kez kontrol edilir, aylık geri yükleme denemesi (`restore.sh --check`) takvime konur.

### 9. Türkiye'de e-Devlet yaş doğrulaması zorunlu (siz + avukat · Claude: kılavuz çıkınca)
- 7578 sayılı Kanun (5651 ek m.4) ve 10 Ekim 2026 tarihli Yönetmelik (RG 33396), **1 Kasım 2026'dan beri yürürlükte**.
- Kapsam: Türkiye'den erişilen her sosyal ağ sağlayıcı. Hesap açılışında e-Devlet "yaş doğrulama belirteci" zorunlu,
  **yetişkinler dahil**. Var olan hesaplar için son gün **31 Mart 2027**. Platforma yalnız 15/18 yaş eşiği bilgisi
  gelir. Bugün uygulamada yaş, kişinin beyan ettiği doğum tarihi.
- Yaptırım: önce bildirim ve süre; sonra küresel cironun %3'üne kadar ceza, Türk vergi mükelleflerine reklam yasağı, bant
  daraltma.
- Belirtecin teknik kılavuzu (m.12) henüz yayımlanmamış görünüyor. Yüz doğrulaması bunun yerini tutmaz.
- **Siz:** Similar Club'ın kapsamda olup olmadığını avukata sorun. Kılavuz çıkınca Claude bağlar: kayıtta belirteç ve
  var olan hesaplar için hatırlatma.
- Bilgi hukuk bürolarının özetlerinden alındı; Resmî Gazete metni okunmadı ([`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md) › Hukuk).

---

## 🟠 Önemli: ilk haftalarda

0. **Para çekme kuralı cinsiyet beyanına dayanıyor (siz: Didit hesabı ve bir ayar):** Erkek hesaplar 18 Kasım'dan beri para çekemiyor ([`YAYINCI_KURALLARI.md`](YAYINCI_KURALLARI.md)). Cinsiyet hesap sahibinin kendi seçimi: kendini kadın seçen erkek hesap kuralı aşar. **26 Kasım 2026:** kimlik doğrulaması yapıldı ([`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md)): kimlikteki cinsiyet hesaptakinden farklıysa para çekme açılmaz, yönetim karar verir. Açık kapanması için Didit hesabı, yeni APK, Zorunlu sürüm ve Canlı ayarlar › Kimlik doğrulama › "Para çekmede kimlik şartı" 1. **29 Kasım 2026:** en az 10 üyeli ailenin liderinin cinsiyetten bağımsız çekim hakkı sahiplerin kararıyla kalkıyor: Canlı ayarlar › Aile › "Aile liderliğinin yayıncılık hakkı: bitiş günü" kaydedilince (en erken 30 gün sonrası) etkilenenlere haber gider, gün gelince hak biter; kazanılmış elmaslar ve o güne kadar açılmış talepler kalır ([`YAYINCI_KURALLARI.md`](YAYINCI_KURALLARI.md)). Gün kaydedilene kadar açık sürer (siz: bir ayar).
1. **Reklam ölçümü yok (siz + Claude):** Uygulamada analitik ya da yükleme kaynağı ölçümü yok. Reklam ekibi hangi
   reklamın kullanıcı ve ödeme getirdiğini göremez. Firebase Analytics ve Google Ads dönüşümü, ya da AppsFlyer / Adjust
   gibi bir ölçüm hizmeti kurulmalı. **27 Aralık 2026:** TikTok için kurulum ve üyelik ölçümü yazıldı, anahtar girilene
   kadar kapalı ([`REKLAM_OLCUMU.md`](REKLAM_OLCUMU.md)); öbür reklam ağları ve ödeme ölçümü hâlâ yok. **30 Aralık 2026:** yeni üyenin
   yükleme kaynağı ve harcaması kendi kaydımızla ölçülür ([`YUKLEME_KAYNAGI.md`](YUKLEME_KAYNAGI.md)); yeni sürüm ve
   gizlilik metni bekliyor, TikTok'un işaret gönderdiği doğrulanmadı.
2. **Görsel moderasyon (siz: hizmet seçimi · Claude: bağlantı):** Anlar'daki ve mesajlardaki fotoğraflar otomatik
   denetlenmiyor (yazı filtreleniyor). 18+ sosyal uygulamada çıplaklık ya da şiddet içeren tek bir görsel mağazadan
   kaldırılmaya yol açabilir. Google Vision SafeSearch, AWS Rekognition ya da Sightengine eklenmeli.
3. **Push bildirimleri (siz: Firebase dosyaları):** Uygulama kapalıyken arama çalmıyor, mesaj bildirimi gitmiyor.
   Kullanıcıyı geri getirmenin ana yolu bu. Kod tarafındaki engel 19 Kasım 2026'da kalktı: Firebase'in reddettiği `from`
   alanı artık `sender` olarak gidiyor. Kalan iş `GOOGLE_SERVICES_JSON` ve `FCM_SERVICE_ACCOUNT` dosyaları ile yeni APK.
4. **Uzaktan güncelleme yok (siz: Expo hesabı):** Her düzeltme yeni APK demek. EAS Update kodu hazır.
5. **Telefonda denenmemiş özellikler:** [`DURUM_LISTESI.md`](DURUM_LISTESI.md)'de "Telefonda denenmeli" yazan 11
   madde var (gerçek ses, gürültü engelleme, mikrofon eşzamanı…). Yayından önce gerçek telefonlarla bir deneme turu
   yapılmalı. Claude her madde için adım adım deneme listesi çıkarır.
6. **Finans paneli güvenliği (siz):** Panel para çekme ve ajans ödemelerini onaylıyor. Her panel kullanıcısında iki
   adımlı doğrulama açık olmalı; panel adresi yalnız ekibe verilmeli.
7. **Panel (siz: iki PR'ı sırayla birleştirmek):** Hediyeler, Emojiler ve Yönetim'in kalanı (Yaptırımlar, Ajans
   personeli, Mağaza eşyaları, Jeton Noktası, Moderatör rolü) panel deposunda
   [PR #7](https://github.com/keremcan534/similarclup-finance-control/pull/7)'de, uygulama tarafı #152'de. Önce panelinki,
   sonra #152 birleştirilir. Kurulum uygulamadaki Yönetim'i siteye kendisi çevirir
   ([`YONETIM_SITESI.md`](YONETIM_SITESI.md)).

---

## 🟢 Sonra: büyüme

- **Uçtan uca testler:** Uygulamayı baştan sona kullanan testler (kayıt, jeton, hediye, oda, para çekme), her gece.
- **Gece kontrolü:**
  - Testler ve sunucu sağlığı.
  - Jeton/elmas defterinin denk geldiği (`coins.test.mjs`'teki eşitliğin canlıda da denenmesi).
  - Son birleşenlerin kod incelemesi.
  - Sabah rapor.
- **Medya dağıtımı:** Fotoğraf ve videolar bugün API sunucusundan geçiyor. Kullanıcı artınca Cloudflare (CDN) önüne alınmalı.
- **Yatay büyüme:** Birden fazla API sunucusu, ayrı veritabanı, LiveKit kümesi.
- **Kimlik numarası sınırı:** Kişi ID'lerinin bugünkü biçiminde yaklaşık 1.010.000 hesaplık yer var. 900 bin hesaba
  yaklaşmadan biçim, iletişim filtresinin kullanıcı ID'si kuralıyla birlikte genişletilmeli
  ([`KIMLIK_NUMARASI.md`](KIMLIK_NUMARASI.md)).

---

## Bu turda yapılanlar

- `CLAUDE.md`: Claude'un her oturumda okuduğu proje rehberi. Mimari, asla atlanmayacak kurallar (para, eski APK'lar,
  veri, panel, mağaza ve hukuk) ve her işte uygulanacak kontrol listesi.
- `.github/workflows/app-check.yml`: her PR'da uygulamanın tip denetimi, lint'i ve testleri (Kritik 5).
- Bu rapor.
- Yük testi ve sonuçları: [`YUK_TESTI.md`](YUK_TESTI.md). Testi tekrar çalıştırmak için araçlar
  `server/infra/loadtest/` klasöründe.
- Sıralama artık 30 saniyelik önbellekten okunuyor. Odadaki kişi sayısını soran istekler ses sunucusunda tek bir okumayı
  paylaşıyor.
- Para denetimi ([`PARA_DENETIMI.md`](PARA_DENETIMI.md)):
  - Her testin sonunda ve canlıda saatte bir çalışıyor; tutarsızlıkta `money_mismatch` alarmı veriyor.
  - Aynı anda rastgele işlem testi eklendi.
  - Kapatılan açıklar: ücretli aramanın bedavaya getirilmesi ve iade sonrası jetonun Bağ isteğinden ya da oda
    çantasından geri dönmesi (çanta 30 Kasım 2026'da kaldırıldı).
  - Düzeltilen hatalar: iade ile hediyenin kilitlenmesi ve asistan payının kilidi.
  - Finans paneline giden olaylar tamamlandı.
  - Para çekme (Aralık 2026): kur ödemeye başlarken sabitleniyor, aynı IBAN iki hesaptan aynı anda alınamıyor, panelde
    kartlar ve sayfalama var. **Personelin iş akışı değişti:** iki kişili onay açık (varsayılan); talebi ödemeye alan
    kişi "Ödendi"ye basamaz, başka bir yetkili basar. Yetki genişlemedi. Tek kişilik ekipte Süper yönetici Canlı
    ayarlar › Para çekme sınırları'ndan kapatabilir.

## Ödeme güvenliği (12 Aralık 2026)

Ayrıntı: [`PARA_DENETIMI.md`](PARA_DENETIMI.md) › Ödeme güvenliği. Yapılanlar:
- Kuruş hesabı tam sayıyla: eski hesap binlerce tutarda kullanıcı aleyhine 1 kuruş ya da 1 cent eksik çıkarıyordu.
- Kritik finans ayarlarında çift onay; Şanslı hediyede ortalama geri ödeme en çok %95 (önceden sınırsızdı: yoktan para
  üreten tablo kaydedilebiliyordu).
- Günlük, hesap bazlı ve platform geneli ödeme limitleri; olağan dışı çekim ve bozdurma otomatik incelemeye alınıyor.
- Ödemeden önce kişinin kayıtlarının bağımsız doğrulaması; tutarsızlıkta bütün ödemeleri durduran acil durdurma.
- Zincirli, değiştirilemez finans kaydı; komisyon ve ödeme tutarları için mutabakat kuralları; geçmiş denetimi.

**Sizden karar (öneriyle):**
- **Karar verildi (12 Aralık 2026, sahipler):** para yüklemede sınır yok; kontrol para çekmede. Jeton satın alma, web
  mağazası, Jeton Noktası'ndan jeton alma ve yönetim yüklemesi sınırsız kalır. Sınırlar, inceleme ve acil durdurma
  yalnız paranın çıktığı yerlerde: para çekme, Jeton Noktası'na bozdurma, ajans ödemesi. Varsayılan eşikler böyle
  kalır: kişi başı günde 5.000.000 elmas, platform günde 25.000 USD, 300 USD ve üstü taleplerde inceleme (7 günden yeni
  hesap, 5 kat ani kazanç, %95 tek kaynak), saatte 5.000.000 elmas.
- Yeni yayıncı ilk haftasında 300 USD ve üstünü Jeton Noktası'na anında bozduramaz, Para Çek ile talep açar. Öneri: kalsın;
  istemezseniz Canlı ayarlar › İnceleme: yeni hesap (gün) = 0.
- Ajansın ilk 300 USD ve üstü ödemesi incelemeye düşüyor. Panel bunu onaylayacak sayfayı alana kadar bu ödemeler
  `POST /api/admin/agency/payouts/release` ile açılabiliyor; panel güncellemesi gerekiyor.

## Sıradaki iş (önerilen sıra)

1. **Oda kişi üst sınırı** (sizin kararınızla) ve makine büyüyünce ses sunucusuna koruma sınırı (Kritik 2).
   **Para denetiminden kalanlar** ([`PARA_DENETIMI.md`](PARA_DENETIMI.md) "Kalanlar"): ekranda görülen fiyat
   kontrolü olmayan yerler (karar sizin, yeni APK), hesap geçmişinde sayfalama, panele abonelik satışları.
2. **Açılış listesi:** Yayın günü adım adım (Kritik 3); test sunucusu kurulumu (Kritik 6).
3. **Uçtan uca testler ve gece kontrolü** (Sonra).
4. Sizden gelecek hesaplar geldikçe: Sentry, analitik, push, görsel moderasyon bağlantıları.

## Hata ve hız taraması (5 Aralık 2026)

Sunucunun ve uygulamanın 18 bölümü tek tek okundu: 128 aday bulgu çıktı. Her biri önce bir testle kanıtlandı (test eski
kodda düştü, yenide geçti), sonra düzeltildi, sonra ayrı bir gözden geçirmeden geçti. 124'ü düzeltildi, 3'ü başka
düzeltmelerin içinde çözüldü, 1'i gerçek çıkmadı.

- **Sunucu hızı:** Sık sorgular artık bir kez hazırlanıyor; yük testinde veritabanının işlemci süresi %64 azaldı.
  Çok yoğun hesaplarda yavaşlayan 62 sorgu ayrıca ölçülüp işaretlendi. Ban kontrolü, oda listesi, susturma listesi,
  Anlar › Önerilen, profil, aile, ilişki ve etkinlik sayımları büyüyen tabloları baştan okumuyor. Ayrıntı ve
  sayılar: [`YUK_TESTI.md`](YUK_TESTI.md).
- **Para ve haklar:**
  - Cömertlik puanı şişirilebiliyordu: bağ isteği gönderip geri çekerek dakikalar içinde Lv.10'a, yani oda açma
    şartına çıkılıyordu. Geri dönen jeton artık puandan düşüyor; bu yolla seviye alanların seviyesi düşer.
  - Hemen Tanış'ta kuyruktan çıkan kişi, telefonunun hiç göstermediği bir eşleşmenin dakikalarını ödüyordu.
  - Panelin sildiği eşyayı tam o anda alan kişi iade alamıyordu.
  - Eski uygulama, süresi değişen oda arka planını eski süreye göre gösterilen fiyatla alıyordu.
  - Yanlış yükleme geri alınırken bekleyen isteklerdeki jeton atlanıyordu.
  - Yeni uygulama ücretli mesaj ve aramada gösterdiği ücreti gönderiyor; ücret değiştiyse jeton düşmüyor.
- **Yetki ve kötüye kullanım:**
  - Özel odaya tek çağrıyla üye olunup şifre aşılabiliyordu.
  - Yönetici, sahibin koyduğu yasağı kaldırabiliyordu.
  - Yönetici kotası yalnız uygulamada sayılıyordu; artık sunucuda da sayılıyor.
  - Şikâyetlere sınır geldi.
  - API oyunlarında jetonla oynamayı açmak artık iki kez onay istiyor.
- **Hatalar:** Asistan teklifini reddetmek 500 veriyordu. Alt ajans kapanmıyordu. Kimlik ekranı sunucuyu durmadan
  okuyordu. Çift dokunuşlar ve aynı anda gelen istekler artık hata vermiyor ya da işi iki kez yapmıyor. Gün ve saat
  hesapları (görev sayacı, cüzdan, 18 yaş) Türkiye saatine göre.
- **Uygulama akıcılığı:** Oda ekranı, müzik, PK saati, sohbetler, sekmeler ve küçük fotoğraflar daha az çiziyor ve
  daha az okuyor (yeni APK; aşağıdaki 5 Aralık bölümleri).
- **Eski APK'lar:** Hiçbir cevabın biçimi değişmedi. Yeni davranışlar yeni APK'nın gönderdiği yeni alanlarla geliyor.
  Eski APK'lar ücretli mesaj ve aramada o anki ücreti ödemeye devam ediyor.

**Sizin kararlarınız (önerilerimle):**
1. Ücretli mesaj ve aramada eski APK'lar o anki ücreti ödemeye devam etsin mi, yoksa güncellemeye mi zorlansın?
   Öneri: böyle kalsın.
2. "Selam", etkinlik ve oda paylaşımı, cevapsız arama satırından geri arama ücreti göstermeden alıyor. Öneri: bu yerler
   de ücreti bir kez sorsun (ayrı iş).
3. Cömertlik:
   - Bekleyen istekteki ve cevap bekleyen ücretli mesajdaki jeton, dönene kadar sayılıyor. Öneri: şimdilik böyle
     kalsın (bugünkü ayarlarla sıfırdan Lv.10'a varılamıyor).
   - Açıkla seviye atlayanların ödülleri ve açtıkları odalar geri alınmıyor. Öneri: kalsın, şüpheli hesaba personel
     baksın.
4. Hemen Tanış'ta böyle kapanan görünmeyen eşleşme, günlük ücretsiz hakkı yine düşüyor. Öneri: hak geri verilsin
   (ayrı iş).
5. "Verilerimin kopyası" düğmesi uygulamada yok (25 Kasım'da kaldırıldı); KVKK için yeterli mi? Öneri: düğme geri
   konsun, sunucu tarafı artık uzun geçmişte de güvenli.
6. Ajans asistanı: reddeden kişiye aynı hafta yeniden teklif gitmiyor, bir kişiye haftada en çok 3 teklif gidiyor.
   İsterseniz sınırlar değişir.
7. API oyunları: jetonsuza çevirirken 24 saatten eski bitmemiş turlar beklenmiyor. İsterseniz süre değişir.

**Sonraki iş:**
- Büyük veride 161 sorgu hangi planla olursa olsun yavaş; çoğu yönetim raporu, veri kopyası ya da dakikalık iş.
  Kullanıcı büyüdükçe sırayla ele alınmalı ([`YUK_TESTI.md`](YUK_TESTI.md) › Saklanan planlar).
- Uygulama değişiklikleri gerçek ve ucuz bir telefonda denenmeli.

## Akıcılık (25 Kasım 2026, sahipler "çoğu yerde kasma var" dedi)

Kod taraması yapıldı (telefonda ölçülmedi). Yapılanlar:
- Arkada kalan ekranlar ve görünmeyen sekmeler dondurulmak istendi (`freezeOnBlur`). **Bu hiç çalışmadı:** Expo Router'ın
  bu sürümü (SDK 58) ayarı yok sayıyor. 3 Aralık 2026'da kendi yöntemimizle yapıldı (aşağıda).
- İnternetten gelen fotoğraflar çizildiği boyda açılıyor (`resizeMethod="resize"`): 800 piksellik oda kapağı 84 dp
  kutuda, 640 piksellik yüz 44 dp halkada tam boy açılıyordu.
- Odalar listesi 6 saniyede bir okunuyor; artık değişmeyen oda satırı yeniden çizilmiyor, hiç değişmeyen liste ekranı
  uyandırmıyor.
- Odada müzik çalarken bütün oda her saniye yeniden çiziliyordu; saniyeyi artık yalnız müzik çubuğu sayıyor. Müzik
  penceresi açıkken bu sürüyordu (pencere saniyeyi zaten kendi sayarken); 5 Aralık 2026'da o da kalktı.

26 Kasım 2026'daki ikinci tur (oyun ekranları ve kazanç gösterileri) eski oyunlar içindi; oyunlar 28 Kasım 2026'da
APK'dan çıktı, 30 Kasım 2026'da sunucudan silindi.

Kalanlar (sonraki iş, daha büyük): ortak durumun (`store.tsx`, 144 kullanıcı) parçalara bölünmesi; fotoğraflar için
`expo-image` ve sunucudan küçük boy.

### 3 Aralık 2026: ölçülerek yapılan tur (yeni APK)

Bu kez Android'de (bilgisayardaki sanal telefonda) ölçüldü. Bulunanlar ve yapılanlar:

- **Süsler ekranı hiç rahat bırakmıyordu.** Her çerçeve, hale, kalp ve parıltı kendi döngüsünü çalıştırıyordu; ekran boş
  dururken bile saniyede 60 kez yeniden çiziliyordu. Artık hepsi tek saatte, saniyede 30 adım (`lib/beat.ts`).
  Görünmeyen yerdekiler durur (`lib/motion-scope.tsx`): başka sekme, arkada kalan ekran, küçültülmüş oda, tam ekran pencere.
- **Arkadaki ekranlar her hediyede çiziliyordu.** Odadayken arkada duran Odalar listesi, oda kadar yük getiriyordu. Arkada
  kalan ekran artık uygulamanın son durumunu bekler, öne gelince yetişir (`store.tsx` `HoldApp`). Arama, Hemen Tanış ve oda
  sayfası bundan ayrı: onlar arkada da çalışır.
- **Sayı yazmak pahalıydı.** Telefonda bir fiyatı "1.999" diye yazdırmak yaklaşık 1 ms sürüyordu; bir hediye kutusunda
  onlarcası var. Türkçe sayı ve harf yazımı artık uygulamanın içinde (`lib/fast-tr.ts`; sonuç birebir aynı, testi var).
  Küsuratlı sayılar (ajans ekranlarının elmas, USD ve yüzde yazımı) bu yoldan geçmiyordu: Yayıncılar listesi satır başına
  üç tane yazdığı için 200 yayıncılı ajansta her dokunuşta hesapça 0,6 saniye kadar takılabiliyordu (telefonda
  ölçülmedi). Onlar da artık uygulamanın içinde yazılıyor (`fast-tr-core.ts` `decimalTr`, 5 Aralık 2026).
- **Ses dalgaları:** çizim kitaplığındaki bir hata yüzünden her dalga hiç durmadan çiziliyordu (`fx/step-path.native.ts`).
  Beş klasik dalga artık hafif resimlerle; çok kişi konuşunca dalgaların adımı seyrekleşir.
- **Koltuklar, hediye kutusu, hediye gösterileri, profil fotoğrafı:** yalnız kendi değeri değişince çizilir.
- **Hareketli çerçeve:** aynı anda en çok 6 tanesi oynar, kalanlar yavaşça nefes alır. Biri koltuktan kalkınca sıradaki oynar.

Ölçüm (aynı sanal telefon, ilk sürüm → son sürüm; işlemci yükü, %100 = bir çekirdek):

| Durum | Önce | Sonra |
| --- | --- | --- |
| Hediye kombosuna hızlı basmak: uygulamanın beyni (JS) | 73 | 28 |
| Aynı anda: toplam | 198 | 107 |
| Çerçeveli, dalgalı, konuşan oda + hediye patlaması + giriş efekti | 210 | 103 |
| Beş kişi dalgayla konuşuyor | 124 | 53 |
| Odalar ekranı, hiç dokunmadan | 60 | 29 |

Gerçek telefonda ve sahiplerin kendi hediye videolarıyla ölçülmedi.

### 4 Aralık 2026: ikinci ölçülü tur (yeni APK)

Aynı sanal telefonda, eski ve yeni sürüm art arda ölçüldü (8 saniye, tek koşu: yön gösterir, kesin sayı değildir):

| Yer | Takılan kare, önce → sonra | İşlemci, önce → sonra |
| --- | --- | --- |
| Ana sayfa kayarken | 43 → 1 | %46 → %33 |
| Oda listesi kayarken | 51 → 6 | %69 → %61 |
| Oda dururken | 10 → 4 | %55 → %48 |

- **Oda parçalara bölündü.** Hediye, efekt, kombo, sohbet ve koltuk emojisi yalnız kendi parçasını çizer (`lib/cell.ts`,
  `components/room/room-air.tsx`). Kombo sırasında bütün oda 62 yerine 15 kez çizilir.
- **Liste satırları tek resim olarak kayar** (`StillRow`). Yüz ve oda kapağı fotoğrafları küçük yerde 320 piksel iner
  (`?w=320`, SUNUCU.md "Küçük fotoğraf").
- **Hareketli Rütbe çerçeveleri tek resimden oynar:** altı çerçevede işlemci %41–64'ten %24–26'ya indi.
- **Hediye videosu** en çok 720 piksel genişlikte boyanır (video zaten 540). Biterken kod çözücüyü kapatma işi ana iş
  parçacığından çıktı.
- **Uygulama 25 MB küçüldü:** 550 resim PNG'den WebP'ye çevrildi (kalite 90). Yeni resim eklerken de WebP kullanın.
- **Açılış:** ilk kare 0,8 saniye, kod yükü 0,65 saniye; ekranları geç yüklemek denendi, kazandırmadı, konmadı.

Kalan: gerçek ve ucuz bir telefonda deneme. Test APK'sı iki işlemci türünü birlikte taşır; Play yalnız telefona gerekeni
indirir.

### 5 Aralık 2026: sohbetler yazarken ve beklerken (yeni APK)

Kod taramasında bulundu, testle gösterildi (telefonda ölçülmedi). Sunucuda değişiklik yok.

- **Mesajlar:** ücretli mesajın ödülü beklerken (5 dakika) açık sohbetteki bütün baloncuklar saniyede bir baştan
  çiziliyordu; yazarken her harfte de. Artık geri sayımı yalnız ödülün satırı sayar, baloncuk yalnız kendisi değişince
  çizilir (`chat-thread.tsx` `DmRow`). Yazma kutusu hâlâ sohbet ekranının parçası: ekran harf başına çizilir ama
  baloncuklara dokunmaz.
- **Aile sohbeti:** her harfte ve 4 saniyelik her okumada yüklü bütün satırlar (en çok 100) baştan çiziliyor, her satırın
  saati telefonun yavaş Türkçe saat yazımıyla (Intl, satır başına yaklaşık 1 ms) hesaplanıyordu. Artık saat elle yazılır
  (sonuç aynı, testi var), yeni bir şey getirmeyen okuma hiçbir şeyi çizmez, satır yalnız kendisi değişince çizilir.

### 5 Aralık 2026: ekranların gereksiz sunucu okumaları (yeni APK)

Kod taramasında bulundu, testle gösterildi (telefonda ölçülmedi). Sunucuda değişiklik yok; eski APK'lar güncellenene
kadar eskisi gibi okur.

- **Kimlik Doğrulamam açıkken sunucuyu durmadan okuyordu** (26 Kasım'dan, #227'den beri). Her cevap bütün uygulamayı
  yeniden çizdiriyor, her çizim yeni bir okuma başlatıyordu: testte ekran çeyrek saniyede 200'den fazla okuma yaptı.
  Yarım kalan bir kontrol varken ya da Didit'in sayfasından dönünce her turda Didit'e de soruluyordu (sunucunun sınırı
  kişi başı dakikada 20). Artık açılışta bir kez okur; Didit'e yalnız gerektiğinde, her tür için bir kez sorar. Rozet
  uygulamaya yalnız değişince yazılır.
- **Sıralama, oda listesini bütün panolarda 6 saniyede bir okuyordu;** listeyi yalnız Odalar panosu gösteriyor. Artık
  yalnız orada okur (oda listesi sunucunun en sık okunan yollarından, [`YUK_TESTI.md`](YUK_TESTI.md)).
- **Birinin profilinden gönderilen her hediyede iki ağır toplam yeniden okunuyordu:** kişinin aldığı bütün hediyelerin
  toplamı ve Vitrin. Çok hediye almış bir yayıncıda (yerel deneme: 1,2 milyon hediyenin 300 bini onun) her biri
  0,2–0,4 saniye sürüyor; kombo bunu hediye başına yapıyordu. Artık ilk hediyeden hemen sonra, ardından en çok 5 saniyede
  bir okunur. Bütün oda listesi profil açılırken bir kez okunur (her hediyede değil); Vitrin sekmesi kapanırken okunmaz.

Kalan (sunucu, sonraki iş): bu iki toplam için önbellek ya da özet tablo (göç gerekir, hediye gönderme yoluna dokunur);
profil her yeniden okunduğunda ziyaretçi kaydı da yeniden yazılıyor (`visit=1`).

### 5 Aralık 2026: oda ekranı (kod taraması, telefonda ölçülmedi)

- **Her hediye bütün odayı çiziyordu** (başkasınınki de). Hediye kaydı ve kimin ne gönderdiği artık odanın hücrelerinde
  (`lib/cell.ts`): üst çubuktaki ilk üç yalnız sıra değişince, oda kartı ve Katkı sıralaması yalnız açıkken çizilir. Üst
  çubuğun ilk üçü ve Oda roketi sunucudan okunduğunda, değişen bir şey yoksa oda çizilmez. Üst çubuk listenin kendi
  kopyasını tutar: açık Katkı sıralamasının okuması çubuktaki sırayı değiştiremez (yoksa çubukta, sessiz bir odada
  dakikalarca, artık doğru olmayan bir sıra kalabiliyordu).
- **Sohbet satırları:** biri girip çıkınca ya da birinin görünüşü okununca bütün satırlar yeniden çiziliyordu; artık
  yalnız değişen satır. "@" geçmeyen satır odadaki adlara hiç bakmaz (200 kişilik odada 60 satırın ad işi 13 ms'den
  0,1 ms'ye indi, bilgisayarda). Oda başka bir şey için çizilince sohbetin üç listesi çizilmez.
- **Küçültülmüş oda giriş biriktiriyordu:** dönünce eski girişler ve Ejderha videosu oynuyor, hediye efektlerini
  bekletiyordu; odadan çıktıktan sonra bile birinin giriş müziği çalabiliyordu. Artık yalnız oda ekrandayken
  gösterilir; benim girişim de (odaya girdikten sonraki ilk saniyede küçültülürse sonraya kalmaz).
- **Kişi kartı › Yönet › Mikrofonu kilitle** kart açıldığındaki koltuğu kilitliyordu; kişi bu arada başka mikrofona
  geçtiyse yanlış (belki başkasının) koltuğu. Artık kişinin o an oturduğu mikrofon kilitlenir; mikrofonda değilse söylenir.
- Kişi kartındaki giriş kutusunun hareketleri her çizimde yeniden kuruluyordu (37 animasyon); artık bir kez.

Eski APK'lar etkilenmez (yalnız uygulama değişti; sunucu ve cevaplar aynı).

### 5 Aralık 2026: anket, açık sohbet, arka plan okumaları ve Gelir (yeni APK)

Kod taramasında bulundu, testle gösterildi (telefonda ölçülmedi). Eski APK'lar güncellenene kadar eskisi gibi çalışır.

- **Odada anket açıkken bütün oda her saniye yeniden çiziliyordu** (müzikteki eski hatanın aynısı), odadaki her
  telefonda, anket bitene kadar. Saniyeyi artık yalnız anket kartı sayıyor.
- **Açık bir sohbet, hiçbir şey değişmese de 3 saniyede bir sunucudan okunuyor ve telefona yazılıyordu.** Sohbeti açık
  300 kişi saniyede ~100 okuma demekti. Artık yeni mesaj, okundu, hediye, ödül ya da takip anlık hattan gelince hemen,
  bunun dışında 30 saniyede bir okunur (hat koptuysa eskisi gibi 3 saniyede bir). Telefondaki kayıt yalnız bir şey
  değişince yazılır; sunucu yavaşken aynı sohbet için okumalar birikip sonra birden gitmez.
  Bunun için sunucu, bildirim göndermediği mesajları da (mesaj bildirimi kapalıysa ya da "Yalnızca samimi kişilerden
  bildirim al" açıkken yakını olmayan biri yazdıysa) yeni uygulamanın anlık hattına söylüyor. **Telefona bildirim
  düşmez**, bildirim kuralı (aşağıda, 18 Kasım kararı) aynı. Yan etkisi: açık uygulamada Mesajlar listesi bu mesajları
  da hemen gösterir; önce bir dakikaya kadar gecikebiliyordu. Bedeli: hattan gelen her mesaj bakiyeyi ve Mesajlar
  listesini de okutur (iki okuma); yabancılardan çok mesaj alan bir yayıncıda bu, mesaj başına iki okuma olurdu. Bu
  yüzden mesaj yağarken bu ikisi en çok 5 saniyede bir okunur: ilk mesaj hemen, sonuncusu kaçmaz, açık sohbet kendi
  mesajını yine hemen okur. Dakikada 30 mesaj alan biri bunları dakikada 12 kez kadar okur (önce yabancıların
  mesajlarında dakikada bir, yakınlarınkinde her mesajda okunuyordu). Yük testiyle ölçülmedi.
- **Kazanç, Rütbe, takipçi listesi ve oda davetleri mesaj sayısıyla daha sık okunuyordu.** "4 turda bir" okunuyorlardı ve
  anlık hattan gelen her olay bir tur başlattığı için sık mesajlaşan biri bunları ~12 saniyede bir okuyordu (takipçi
  listesi 500 kişiye kadar). Artık saate bağlı: ~4 dakikada bir (hat koptuysa 2), seviye düşüşleri 16 dakikada bir; her
  birinin kendi olayı (takip, davet, elmas) onu yine hemen okutur. Takip yağdığında takipçi listesi en çok 10 saniyede
  bir okunur. Boştaki telefon eskisinden fazla okumaz.
- **Gelir, Yayıncı merkezi ve Coins Bank arka planda ve başka ekranın arkasındayken 30 saniyede bir okumaya devam
  ediyordu.** Artık yalnız ekran öndeyken ve uygulama açıkken okur; aynı cevap ekranı yeniden çizdirmez; elmas değişince
  kazanç iki kez okunmaz.
### 16 Aralık 2026: Play Console ANR ve bellek kilitlenmeleri (yeni AAB gerekir)

Play'de kullanıcının fark ettiği ANR oranı %1,28 (eşik %0,47; Android 16'da %2,34). Son 28 günün 15 kümesi tek tek okundu:

- **Belge seçici ANR'si (en büyük, 1027–1029'da hâlâ var):** üç örneğin üçü de oda müziği "Telefondan ekle"de çoklu
  seçim. Seçici seçilen her şarkıyı uygulamanın önbelleğine ana iş parçacığında kopyalıyordu; büyük ya da buluttaki
  bir dosyada ekran donup Android "yanıt vermiyor" diyordu. Artık seçici kopyalamıyor; her dosya önce tür/boyut
  denetiminden geçiyor, sonra arka planda tek tek kopyalanıp yükleniyor ve kopya siliniyor.
- **Bellek yetersizliği (expo fetch ResponseSink, okio.Segment):** yükleme (müzik, profil/aile/oda fotoğrafı, ses
  kaydı) dosyanın tamamını belleğe okuyup gönderiyordu; Expo'nun fetch'i gövdeyi iki kez tutuyor (20 MB şarkı ≈ 40 MB+).
  Telefonda artık dosya diskten akıtılarak yükleniyor (`lib/file-upload.native.ts`); belleğe okuma yalnız webde.
- **Fabric/animasyon OOM ve ANR'leri (importKeys, StyleAnimatedNode, MountItemDispatcher, ReadableMapBuffer):** her
  biri tek olay, farklı ekran; yığınlar yalnız belleğin dolduğu anı gösteriyor, tek bir sebebe bağlanamadı.
  Çoğu 1025–1026'da (largeHeap'ten önce). Yeni sürümde tekrar ederse cihaz ve ekranla birlikte bakılacak.
  17 Aralık ölçümü bunlara uyan bir sebep buldu: dolu odada biriken yerel kopyalar (aşağıda).
- **ForegroundServiceDidNotStartInTime:** yalnız 1025'te; #428'den (1029) sonra görünmüyor.
- **SIGABRT (Huawei P20 lite, Android 9, 1027):** sembolsüz yerel çöküş, tek kişi; iz yetersiz.

### 17 Aralık 2026: bellek ölçüldü (Play: toplam bellek P50 424 MB, P90 647 MB; yeni AAB gerekir)

Ölçüm bilgisayardaki sanal telefonda (Pixel 6, 4 GB, x86_64), sürüm derlemesiyle, yerel sunucuya karşı yapıldı. Sayılar
Play'in "toplam bellek" dediği değer (uygulamanın kendi belleği + takas), MB. Gerçek sesli oda için yerelde LiveKit 1.9.1
(üretimdeki sürüm) ve 28 bot: 8'i mikrofonda konuşuyor (gerçek ses), sohbet ~3,5 sn'de, emoji ~7 sn'de, ücretli hediye
~6 sn'de bir (her dördüncüsü pahalı), 20 sn'de bir biri çıkıp giriyor. Nereye gittiği yerel bellek izlemesiyle (hangi
kütüphane, hangi çağrı) ve Java yığın dökümüyle bulundu; tahmin yok.

- **Odada büyüyen, React Native'in çizdiklerinin yerel kopyaları.** React Native ekrana çizdiği her kutunun bir kopyasını
  yerel bellekte tutar; odada bir şey değiştikçe (sohbet satırı, hediye, konuşma halkası, giren çıkan) yeni kopyalar
  yapılır, eskiler ancak JS motoru (Hermes) tam toplama yaptığında silinir. Motor yalnız kendi yığınını görür:
  - **Sesli odada** sesin kendi JS işi yığını doldurduğu için Hermes 30–60 sn'de bir kendisi topluyor (12 dakikada 18
    kez). Yine de kopyalar hızlı birikiyor: 9. dakikada tek bir tam toplama 41 MB kopya geri verdi. Bellek ~4. dakikadan
    sonra 350–390 bandında kalıyor; büyümeye devam etmiyor, ama girişteki 230'a da dönmüyor.
  - **Sesi olmayan ama çizimi yoğun odada** (demo oda) Hermes hiç toplamıyor: 12 dakikada 234 → 454 MB, artmaya devam
    ediyordu; tek bir tam toplama React Native'in yerel kısmını 60,6 → 27,3 MB'a indirdi.
  Play'deki Fabric/animasyon bellek çöküşleri de React Native'in bu katmanında.
  **Yapılan:** uygulama öndeyken dakikada bir, JS boşken, o dakika JS çalıştıysa ve Hermes o dakika kendisi tam
  toplama yapmadıysa bir tam toplama; arka plana geçerken bir kez (`lib/native-gc.ts`, `lib/native-gc-core.ts`). Sesli
  odada hiç devreye girmedi (12 dakikada 0); demo odada 9 kez, her biri JS'i 23–59 ms tuttu (yavaş telefonda daha uzun;
  o an bir dokunuş ya da sohbet satırı kısa gecikebilir; hediye ve efekt oynarken artık yapılmıyor: aşağıda "Hediye
  efektleri ve dakikalık toplama"). İlk denenen hâli (her dakika, Hermes
  toplasa da) sesli odada belleği düşürmeden JS'i 30–150 ms tutuyordu; bu yüzden "Hermes kendisi topladıysa atla"
  kuralı eklendi.
- **Odalar listesinde uygulamanın kendi kapakları tam boy açılıyordu.** Kapağı olmayan odalar uygulamadaki deniz
  manzaralarını gösteriyor (900×1600, açılınca her biri 5,5 MB). İnternetten gelen fotoğraflar zaten kutu boyunda
  açılıyordu, bunlar değil: listede yedisi 38 MB tutuyordu. Artık onlar da kutu boyunda (`components/photo.tsx`).
- **Odadan çıkınca bellek telefona tam dönmüyor (açık).** Dolu sesli odadan çıktıktan 30 sn sonra canlı yerel bellek
  161 MB'a iniyor, Android'in saydığı ise 288 MB'ta kalıyor (izleme açıkken ölçüldü): boşalan sayfalar bellek ayırıcıda
  bekliyor. Odadan çıkışta onları geri vermek yerel (Kotlin/C++) bir değişiklik ister; ayrı iş.
- **Sesli odanın asıl çaresi (açık):** odanın saniyede kaç kez yeniden çizildiğini azaltmak (konuşma halkaları, sohbet
  satırları, hediye şeridi); kopyaları azaltan tek şey bu. Dakikalık toplama sesli odada bandı aşağı çekmiyor.

| Akış (canlı derleme, yerel sunucu) | Önce | Sonra |
| --- | ---: | ---: |
| Açılış, ana sayfa (40 sn) | 206 | 195 |
| Odalar listesi | 224 | 207 |
| Odalar listesi, kaydırdıktan sonra | 226 | 207 |
| Oda (sessiz, 30 sn) | 220 | 219 |
| 5 kez odadan çık-gir, sonuncusundan sonra | 243 | 234 |
| Mesajlar listesi | 243 | 230 |
| DM sohbeti (40 mesaj) | 247 | 239 |
| Profil | 250 | 240 |
| Aile sohbeti (99+ mesaj) | 272 | 278 |
| Ana sayfaya dönüş, 1 dk sonra | 268 | 258 |

| Dolu sesli oda (LiveKit, 28 bot) | Önce | Sonra |
| --- | ---: | ---: |
| Giriş | 232 | 225 |
| 3. dakika | 349 | 351 |
| 6. dakika | 349 | 391 |
| 9. dakika | 364 | 363 |
| 12. dakika | 388 | 485 |
| 4.–12. dakika arası en düşük / en yüksek | 349 / 388 | 347 / 485 |
| 3 kez çıkıp girdikten sonra, çıkış +30 sn | 330 | 333 |

| Dolu demo oda (sessiz, çizim yoğun) | Önce | Sonra |
| --- | ---: | ---: |
| Giriş | 234 | 200 |
| 6. dakika | 326 | 265 |
| 12. dakika | **454** | **326** |

Odalar listesinde fotoğrafların tuttuğu bellek 57 → 41 MB. Sesli odada okumalar dakikadan dakikaya ±40 MB oynuyor
(toplamadan hemen önce mi sonra mı okunduğuna göre); iki sürüm aynı bantta, bu PR sesli odayı düşürmüyor. Aynı sessiz
akış iki kez koşunca ±10 MB oynuyor (aile sohbetindeki +6 bu kadar). Odaya defalarca girip çıkınca her girişte bellek
eklenmiyor (sesli odada 3 tur, sessiz odada 16 tur): odaya bağlı bir sızıntı bulunmadı; arkada kalan ekranlar, animasyon
düğümleri ve sohbet listeleri de büyümüyor (sohbet ve hediye listeleri zaten sınırlı). Ses bağlantısının kendisi (WebRTC)
8 konuşanla ~3,5 MB.

**Ölçülemeyenler:** hediye videolarının ve Lottie/Skia efektlerinin oynayıp oynamadığı bu ölçümde görülemedi (oda
penceresi ekran görüntüsüne kapalı); sonradan ayrıca ölçüldü: aşağıda "Hediye efektleri ve dakikalık toplama". Emülatörün grafik
sürücüsü 13–50 MB fazladan tutuyor (telefonda yok). Kalan büyük resimler (rütbe çerçevelerinin kare sayfaları
5 × 9,8 MB, açılış resmi 7,9 MB) yalnız göründüklerinde yükleniyor; ölçümde öne çıkmadılar.

Eski APK'lar etkilenmez (sunucuda değişiklik yok). Değişiklik yalnız JS: yeni AAB ile gider.

### 17 Aralık 2026: Hediye efektleri ve dakikalık toplama (sahipler: "hediyeler çıkmazsa büyük sıkıntı olur")

Yukarıdaki dakikalık toplama birleşmeden önce, hediyelerin gerçekten oynadığı üç sürümde aynı koşulda denendi: **taban**
(toplama yok), **dal** (dakikalık toplama) ve **zorla** (dal + her efektin 600. ms'sinde bir tam toplama: en kötü an).
Yalnız yerel ölçüm APK'sında oda ekranının ekran koruması kapatıldı (commit edilmedi); kanıt ekran görüntüleri, uygulamaya
eklenen geçici ölçüm satırları (efekt başladı/bitti, video hazır/bitti, toplama ve JS duraklaması) ve `dumpsys gfxinfo`.
Sesli oda: yerel LiveKit + 28 bot, 4 tur; her turda 8 sn'de bir sırayla video hediye, çıkartma, büyük hediye gösterisi,
tam ekran Hareketli, VIP girişi (2'si ejderha videosu), küçük Hareketli, emoji. Demo oda: odanın kendi demo botları, 4 tur.

| Sesli oda, tür (adet) | Taban | Dal | Zorla toplama | Düzeltilmiş dal* |
| --- | --- | --- | --- | --- |
| Hediye videosu (8) | 8 oynadı, 4,6–9,2 sn | 8 oynadı, 4,5–9,1 sn | 8 oynadı; çoğu 150–900 ms uzadı, ilk Roket 1,8. sn'de ekranda yoktu | 8 oynadı, 3,9–8,6 sn |
| Büyük hediye gösterisi (8) | 8, 4,6–5,7 sn | 8, 4,6–5,7 sn | 8, 4,7–5,7 sn (fark yok) | 8, 4,6–5,6 sn |
| Tam ekran Hareketli (4) | 4, 2,7–3,2 sn | 4, 2,6–3,2 sn | 4, 2,6–3,2 sn | 4, 2,6–3,3 sn |
| Giriş efekti (4; 2 ejderha videosu) | 4, 3,2–5,4 sn | 4, 3,2–5,7 sn | 4, 3,3–5,5 sn | 4, 3,2–5,3 sn |
| Küçük Hareketli, penguen çıkartma, emoji, hediye şeridi, sohbet satırı | görüntülerde hepsi var | hepsi var | hepsi var | hepsi var |
| Efektin ortasında toplama | 0 | 2 toplamadan 1'i, VIP gösterisinin ve uçan hediyenin ortasında: JS 135 ms durdu | 24/24, JS 57–676 ms durdu | 0 |

\* İkinci turda eklendi (aşağıdaki tablo): iki koşunun toplamı, sanal telefon yazılımla çiziyordu.

| Demo oda | Taban | Dal | Zorla | Düzeltilmiş dal |
| --- | --- | --- | --- | --- |
| Hediye (pop) | 31/31, 2,5–3,9 sn | 31/31, 2,5–2,8 sn | 30/30, 2,5–3,0 sn | 33/33, 2,5–2,8 sn |
| Giriş efekti | 10/10 | 10/10 | 4/4 | 8/8 |
| Toplama | 0 | 5 (24–70 ms), biri bir hediyenin son anında | 57, hepsi bir hediyenin ortasında (30–202 ms) | 3 (24–68 ms), hiçbiri bir efekt sürerken değil |
| JS'in 50 ms'yi aşan kareleri | 311 | 247 | 1780 | 114 |

**Sonuç:** toplama hiçbir hediyeyi kesmedi; her tür üç sürümde de sonuna kadar oynadı. Ama JS'i tuttuğu için
videoları uzattı, bir kez de videonun ekrana gelişini geciktirdi; gerçek dal da sesli odada bir kez büyük bir hediyenin
ortasına denk geldi. **Yapılan:** toplama, bir hediye videosu, büyük hediye gösterisi, pop, uçan hediye, giriş efekti ya
da Hareketli ekrandayken bekliyor ve 2 saniyede bir yeniden deneniyor (`lib/fx-busy.ts`, `lib/native-gc-core.ts`);
arka plana geçişteki toplama değişmedi, kendi mikrofon efektim toplamayı bekletmiyor. Koltuk üstündeki emoji ve
çıkartmalar bekletmiyor (sık ve küçük; hepsi beklerse yoğun odada toplama hiç yapılamaz).

**Sınırlar:** ölçüm 2 GB'lık küçük bir sanal telefonda, bilgisayarda başka bir sanal telefon da çalışırken yapıldı; kare
süreleri (ortanca ~60–90 ms) her sürümde kötü ve sürümleri ayırmıyor, bu yüzden tabloda süreler ve JS duraklamaları var.
Lottie çıkartması bu sanal telefonun grafik sürücüsünü her sürümde (taban dahil) düşürüyor; turlarda çizim sayfalı
penguen çıkartmalar kullanıldı, Lottie en sonda tek başına oynadı (başladı, ardından sanal telefon kapandı). 4 GB'lık
sanal telefondaki önceki denemede Lottie çıkartma tabanda ekranda görüldü. Ayrıca görülen, daldan bağımsız: yoğun odada
sohbet kendiliğinden en alta gitmeyi bırakıp "↓ N yeni" düğmesi gösterebiliyor (tabanda da var).

**İkinci tur (17 Aralık): düzeltilmiş dal sesli odada; PK, Oda roketi, combo.** Düzeltme hediye parçalarına dokunduğu
için (video, gösteri, giriş, Hareketli, uçan hediye) düzeltilmiş dal sesli odada da ölçüldü, taban yanında aynı koşulda
yeniden ölçüldü. Bu turda sanal telefon ekran kartı yerine yazılımla çiziyordu: ekran kartıyla PK sırasında kapandı.
Her koşu yeni açılmış bir sanal telefonda. Aynı 4 tur, ardından aynı odada botlar sohbet ederken:
- Oda roketi kalkışı: yalnız bu makinenin veritabanında açıldı, sonraki seviye 1.000 jeton uzaktaydı, bir hediye kaldırdı.
- Telefonun kendi combo tekerleği: hediye panelinden Tatlı Ayıcık gönderildi, tekerleğe 3 kez dokunuldu.
- Takım PK: 4'e 4, PK sürerken takımlara video, gösteri ve pop hediyesi ile emoji; sonra bitişi öne çekildi.

| Sesli oda, aynı koşul | Taban | Düzeltilmiş dal (2 koşu) |
| --- | --- | --- |
| Hediye videosu (8) | 8 oynadı, 4,0–9,3 sn | 8 + 8 oynadı, 3,9–8,6 sn |
| Büyük hediye gösterisi (8) | 8, 4,6–5,6 sn | 8 + 8, 4,6–5,6 sn |
| Tam ekran Hareketli (4) | 4, 2,6–3,3 sn | 4 + 4, 2,6–3,3 sn |
| Giriş efekti (4; 2 ejderha videosu) | 4, 3,2–5,3 sn | 4 + 4, 3,2–5,3 sn |
| Küçük Hareketli, penguen çıkartma, emoji, hediye şeridi | görüntülerde hepsi var | hepsi var |
| Oda roketi: kalkış gösterisi, oda duyurusu, ödül duyurusu | oynadı, 6,2 sn | oynadı, 6,2 sn |
| Combo sayacı (Tatlı Ayıcık videosu ile) | x1 → x4, video oynadı | x1 → x4, video oynadı |
| Takım PK: geri sayım, takım alanı, puanlar; PK sürerken video, gösteri, pop, emoji | hepsi göründü | hepsi göründü (1. koşu) |
| PK sonuç ekranı ve Taç Kazandıranlar (4 GB, ekran kartı) | göründü | göründü, aynı |
| Lottie çıkartma (4 GB, `-gpu host`; 4 farklı çıkartma) | 4/4 koltuğun üstünde göründü | 4/4 göründü, aynı |
| JS'in 50 ms'yi aşan kareleri (4 turda) | 514 | 390 ve 392 |
| Efektin ortasında toplama | yok (tabanda toplama yok) | 0 |

Düzeltilmiş dalda bu turlarda dakikalık toplama hiç çalışmadı: Hermes her dakika kendisi topladı (9 kez), bu durumda
toplayıcı zaten atlıyor. Sanal telefon PK sırasında her iki sürümde de kapandı (sanal telefonun kendisi, uygulama değil):
- tabanda sonuç ekranı açılırken;
- düzeltilmiş dalın 1. koşusunda sonuç ekranı açılırken;
- düzeltilmiş dalın 2. koşusunda takım alanı açılırken;
- düzeltilmiş dalın ekran kartıyla yapılan ilk denemesinde, PK sürerken bir gösteride.

PK ve Lottie, ekran kartıyla çizen 4 GB'lık sanal telefonda iki sürümde ayrıca denendi:
- **PK:** iki sürümde de baştan sona göründü. PK sürerken Roket videosu, Masal Kalesi gösterisi ve pop aynı sürelerle
  oynadı (video 5,5 sn, gösteri 5,2 sn, pop 2,5–3,2 sn). Ardından PK Sonuçları (Mavi Takım, 99,99k'ya 9,77k) ve Taç
  Kazandıranlar ekranları geldi. JS'in 50 ms'yi aşan kareleri PK boyunca: tabanda 36, dalda 34.
- **Lottie çıkartma:** sanal telefon ekran kartını doğrudan kullanınca (`-gpu host`) iki sürümde de çöktürmeden oynadı.
  Gülmekten öldüm, Vuruldum, Alkış ve Alev alev sırayla dört koltuğun üstünde 0,9, 2 ve 3,5. saniyede görüldü,
  bilgisayarda başka sanal telefon yokken. Bu ayarı kardeş ölçüm buldu. Yazılım çizimi ve `-gpu auto` ise Lottie
  başlar başlamaz sanal telefonu iki sürümde de (taban dahil) kapatıyor; bu sanal telefonun sınırı, uygulamanın değil.

Dal Lottie ve PK kodlarına dokunmuyor. Değişen dosyalar: toplayıcı, efekt sayacı, video, giriş, Hareketli, oda efektleri
ve kapak boyutu. Lottie çıkartma toplamayı bekletmiyor; animasyon telefonun kendi tarafında oynuyor, JS'teki kısa bir
duraklama onu durdurmaz.

### 19 Aralık 2026: Play'deki çökme ve donmaların kök sebebi (sunucu + yeni AAB)

Play: çökme %1,20, ANR %0,97 (ANR eşiği %0,47). Son 28 günün 33 kümesinin hepsi tek tek okundu. Aylık 261 etkin cihaz
var: bir iki kişi bile oranı oynatır. Sorun eski telefonlar değil; çökenler arasında POCO X7 Pro ve Xiaomi 13T Pro da var.
1.2.4 ve 1.2.5'teki kayıtların hepsi iki sebebe çıkıyor:

- **Oda sesi çökmesi (en büyük: 7 kişi, 11 çökme; 17 Aralık'ta başladı, 1.2.2–1.2.5'in hepsinde).** 17 Aralık 14:06'da
  ses sunucusu odaya girişi hızlandırmak için yükseltildi (LiveKit v1.9.11). Uygulamanın LiveKit istemcisi bununla "tek
  bağlantı" moduna (`/rtc/v1`) geçti. Bu modda Android'in WebRTC kütüphanesi, bir ses kalkarken tanımadığı bir yayını
  silmeye çalışıp bütün uygulamayı kapatıyor. Çöken satır kütüphanenin içinden okundu: `peer_connection.cc:440`,
  "unexpected stream". LiveKit'te bilinen hata: libwebrtc#291 (17 Aralık'ta düzeltildi, henüz sürümü yok),
  client-sdk-react-native#512. Aynı modun ikinci zararı: sonradan konuşan bazı kişilerin sesi hiç gelmiyor, hata da
  vermiyor (client-sdk-js#2194).
  **Yapılan:** Caddy `/rtc/v1`'i kapatıyor (404). Telefonlardaki bütün sürümler bunu "eski sunucu" sayıp iki bağlantılı
  girişe kendisi dönüyor (gerçek istemciyle denendi); düzeltme uygulama güncellemesi beklemez. Yeni uygulama
  doğrudan iki bağlantı ister (`lib/voice-connection.ts`).
  **Bedeli:** odaya girince sesler, 17 Aralık öncesindeki gibi, yüklü sürümlerde ~1,1 sn, yeni sürümde ~0,8 sn daha geç gelir.
  **Yayın anı:** Caddy yeni ayarı alırken o sırada odada olanların bağlantısı kopar. Tek bağlantıyla girmiş olanlar
  kendiliğinden dönemez: yarım dakika sonra "Oda bağlantısı kurulamadı" görürler, yeniden denemek ya da odaya tekrar
  girmek yeter. Bir kez olur; sakin bir saatte yayınlamak iyi olur.
  **Ne zaman geri açılır:** `@livekit/react-native-webrtc` #291'i içeren bir WebRTC ile çıkınca ve o sürüm herkeste olunca.
- **Arka planda biriken ekran değişiklikleri (dönüşteki ANR'ler ve bellek çöküşleri).** React Native, uygulama ekrandan
  çıkınca değişiklikleri uygulamayı bırakır ama oda açıkken JS çalışmaya devam eder: her sohbet satırı, hediye ve koltuk
  değişikliği sınırsız kuyruklarda bekler. Dönüşte hepsi tek seferde çalışır; ekran 5 saniyeden uzun donunca Android
  "yanıt vermiyor" der ("No focused window": `drainPreallocateViewsQueue`, `dispatchMountItems`, `NativeAnimatedModule`),
  ya da bellek daha önce biter (`folly::dynamic::destroy`, `operator new`, `ReadableNativeMap`). 16 Aralık'ta "tek bir
  sebebe bağlanamadı" denen Fabric/animasyon kümeleri bunlar; 17 Aralık ölçümü yalnız uygulama öndeyken yapılmıştı.
  **Yapılan:** (1) arka plandayken bekleyen değişiklikler saniyede bir, birkaç karede uygulanır
  (`modules/similar-room-service` `BackgroundFrames`); ekran açıkken hiçbir şeyi durdurmaz. (2) Oda sohbeti arka planda
  çizilmez (`lib/cell.ts` `stillWhileAway`): satırlar yine kaydedilir, dönüşte hepsi birden görünür; en alttaki okuyan en
  yeni mesajda kalır (`lib/chat-feed.ts` `cameAtOnce`). Yalnız (1) denendiğinde donma gitti ama işlemci %16 yerine %85 oldu;
  (2) bunu bugünkünün de altına indirdi.
  **Ölçüm:** iki sanal telefon (Pixel 6, Android 16, 4 GB, x86_64), sürüm derlemesi, demo oda, sohbet 10 kat
  hızlandırılmış (3 satır/sn), 8 dakika arka planda, aynı anda. Geçici ölçüm derlemesi commit edilmedi.

  | Arka planda 8 dakika | Önce (1. / 2. koşu) | Sonra |
  | --- | ---: | ---: |
  | Dönüşte ekranın tek seferde donması | **9,2 sn / 8,1 sn** | yarım saniyeyi aşan yok |
  | Uygulanmayı bekleyen değişiklik | 1.276 / 1.354 | 6 |
  | Toplam bellek, odadayken → 8. dakika | 339 → 553 / 259 → 487 MB | 367 → 310 MB |
  | İşlemci, arka planda 30 sn (bir çekirdek) | %16 | %6 |

  Sınır: demo odada gerçek ses ve sunucu yok, sohbet hızlandırılmış; süreler gerçek telefonda farklı olur, birikmenin
  kendisi aynı koddan gelir.
- **Açılamayan mikrofon (Huawei P20 lite, Android 9: 1 kişi, 4 çökme, 1.2.2).** İz yalnız WebRTC'nin "ölümcül hata"
  işlevini gösteriyor; buna uyan bilinen sebep libwebrtc#343: başka uygulama mikrofonu tutarken kayıt başlayamaz, ikinci
  deneme uygulamayı kapatır. Bu sürümün kodunda da aynı hata var. **Yapılan:** `MicStartGuard` işareti geri alır
  (sanal telefonda, sürüm derlemesinde denendi: korumasız ikinci deneme hata fırlatıyor, korumayla fırlatmıyor). Bu
  kişinin çöküşünün bundan olduğu kesin değil, muhtemel.
- **Ayrı iş (#527 ile yapıldı): adla aranan üç mikrofon özelliği yayında çalışmıyordu.** Ham mikrofonda telefonun gürültü
  temizlemesini kapatma, DJ'de mikser girişi seçme, başka uygulama kayıt yaparken mikrofonu bırakma:
  `WebRTCModuleOptions.audioDeviceModule` alanının adı yayın derlemesinde değişiyor, arama sessizce boş dönüyor (14 Aralık
  APK'sının içinden doğrulandı). Çökmeyle ilgisi yok; ilk kez gerçekten çalışacakları için ayrıca denenmeli.
- **Honor Pad X8b (1 kişi, 8 çökme, 1.2.1): açıklanamadı.** Çöken yer Android'in kendi çizim kütüphanesi (`libhwui`),
  bizim kodumuzdan iz yok, başka cihazda görülmedi. Kişi hâlâ 1.2.1'de. Yeni sürümde tekrar ederse bakılacak.
- **Önceden düzeltilmiş olanlar:** belge seçici ve yükleme belleği (16 Aralık, 1.2.5), ForegroundServiceDidNotStartInTime
  (14 Aralık, 1.2.3). 1.2.5'te hiçbiri yok.

**Oran ne zaman düşer:** Play 28 günlük ortalama gösterir; eski sürümlerin kayıtları o pencereden çıkana kadar sayar.
Ses çökmesi sunucu yayınıyla herkeste durur; donma düzeltmesi yalnız yeni sürümü alanlarda.

### 19 Aralık 2026: yayında sessizce çalışmayan mikrofon özellikleri (yeni APK / AAB gerekir)

Yayın derlemesi (R8) korunmayan her sınıfın ve alanın adını değiştirir. Dört yerel özellik ses motoruna adıyla ulaşıyordu
(`com.oney.WebRTCModule.WebRTCModuleOptions`, alan `audioDeviceModule`) ve bu adı koruyan kural yoktu: arama boş dönüyor,
günlüğe bir satır yazılıyor, özellik hiçbir şey yapmıyordu. Deneme derlemesinde görünmez. **Yapılan:** sınıf adıyla korunur
(`plugins/with-android-release-build.js`); adıyla aranan ama korunmayan bir sınıf artık testi kırar
(`tests/release-names.test.ts`; `app/modules` içindeki öteki aramaların hepsi zaten korunuyordu).

| Özellik | Yayında önce | Şimdi |
| --- | --- | --- |
| Başka uygulama kayıt yaparken (ör. WhatsApp sesli mesajı) odanın mikrofonu ona bırakılır | Çalışmıyordu: o uygulamanın kaydı sessizdi | O uygulama sesi alır; bitince yaklaşık 1 saniyede oda mikrofonu geri gelir |
| DJ modunda seçilen giriş | Hiç seçilmiyordu | Ses seçilen girişten gelir, kapanınca telefonun mikrofonu döner |
| Ham mikrofonda telefonun gürültü engelleyicisi | Adıyla arama çalışmıyordu, ama WebRTC mikrofonu yeniden açarken kendisi kapatıyordu | Aynı sonuç; mikrofon açıkken hemen kapanır |
| Açılamayan mikrofon koruması (`MicStartGuard`, Android 9 ve öncesi) | Bağlanmıyordu | Bağlanır |

İlk kez gerçekten çalışacakları için denendiler; yalnız adı korumak üç yeni hata getirecekti, üçü de düzeltildi:
- **DJ girişi geri verilmiyordu.** WebRTC'nin `setPreferredInputDevice` işlevi boş değerde hata veriyor: DJ modundan sonra
  her oda mikserin girişinden kaydederdi. Giriş artık kaydedicinin kendisinden geri verilir (`DjInput`).
- **Mikrofonu kapatıp açmak öteki uygulamayı yine susturuyordu.** Odanın balonundan kapat-aç yapılınca WebRTC, mikrofon
  bırakılmışken de kayda başlıyor. Açılan mikrofon artık o uygulama bitene kadar bekler (`lib/livekit-engine.ts`).
- **Android 10'dan eski telefonlar.** LiveKit orada telefonun engelleyicisini kullanmaz; Ham mikrofondan sonra açık kalıp her
  odada ikinci bir temizleme yapardı. Artık dokunulmaz (koddan görüldü, eski telefonda denenmedi).

**Ölçüm:** sanal telefon (Pixel 6, Android 16, x86_64), küçültülmüş yayın derlemesi; önce, yalnız kural ve son hâl ayrı ayrı.
Uygulamanın gerçek ses motoru çalıştı, yalnız ses sunucusu yerine telefonun içinde bir karşı taraf vardı. Kim kaydediyor,
susturuldu mu, hangi giriş ve efekt: Android'in kendi kayıtlarından okundu. Normal odada yankı engelleme ve gürültü azaltma hep
açık; Ham mikrofonda ve DJ'de kapalı, çıkınca yeniden açık. Art arda iki sesli mesaj, kayıttayken kapatılan uygulama, öne gelip
geri çıkma ve kayıt sürerken odadan çıkma da denendi.

**Gerçek telefonda denenmeli:** USB ses kartı ya da mikser (sanal telefonda başka bir girişle denendi), üreticinin kendi gürültü
engelleyicisi, WhatsApp'ın kendisi. **Bilinmeli:** arka planda sürekli mikrofon dinleyen bir uygulama varsa (ör. arama
kaydedici), Similar Club arka plandayken açık mikrofon ona bırakılır; kişi uygulamaya dönünce hemen geri gelir.

### 22 Aralık 2026: çökme ve donma "geri geldi" (yeni AAB gerekir)

Play (22 Aralık, 28 günlük): çökme %1,31 (eşik %1,09), ANR %0,91 (eşik %0,47). Son 7 günün listesinde
(22 Aralık 11:00'de yenilendi) 1.2.8'in tek kaydı var, 1.2.7'nin hiç yok; kalan hepsi 1.2.6 ve daha eski sürümlerde.

- **Oda sesi çökmesi durdu:** 19 Aralık akşamı sunucuda kapatıldıktan sonra yeni kaydı yok. Günlük çökme oranı 18
  Aralık'ta ~%2,6, 20 Aralık'ta ~%1,0.
- **20 Aralık'taki 3 donma eski sürümlerde** (1.2.4 ve 1.2.5). Ana akış, ekran değişikliklerini uygularken ya da hemen
  sonrasında: 1.2.7'de düzeltilen birikmeye uyuyor, kesin değil.
- **Son 24 saat, ~700 oturum:** ANR %0,27 (eşiğin altında). 1.2.7'de ~200 oturumda 0, 1.2.8'de ~200 oturumda 1.
- **1.2.8'deki donma (Redmi Note 11 Pro, Android 13, 1 kişi): sebebi belli, düzeltilmedi.** Android'in çizim akışı ekran
  kartı sürücüsünde (Mali) bir efekt derliyordu (`cmpbe_v2_compile_multiple_shaders`, `FillRRectOp`); uygulamadan çıkılırken
  ana akış onu bekledi (`HardwareRenderer.setStopped`) ve 5 saniye doldu. İzde ses iş parçacıkları ile derlenen efektleri
  diske yazan iki iş yeni açılmış: büyük olasılıkla odaya yeni girilmişti ve efektler ilk kez derleniyordu. Android
  derlenmiş efektleri her uygulama güncellemesinde siler; yani her yeni sürümden sonra ilk girişte yeniden derlenirler.
  **Ölçüm** (sanal telefon, bilgisayarın ekran kartı): odaya ilk girişte 16 derleme, 0,28 sn; 7'si tek karede. Zayıf telefonda
  kaç saniye sürdüğü burada ölçülemez. **Neden dokunulmadı:** tek kayıt; çare oda ekranını parça parça çizdirmek, bu da
  herkesin gördüğü ekranı değiştirir ve işe yaradığı bu bilgisayarda gösterilemez. İkinci bir kayıt gelirse ilk iş bu.
- **Yazı kutusu çökmesi (1.2.4, Redmi Note 9, Android 12: 1 kişi). Her sürümde duruyordu, düzeltildi.** Parmak yazı
  kutusunun üstündeyken klavyede Shift açılırsa Android, hiç kaydetmediği bir yerden seçim yapmaya çalışıp hata veriyor
  (`ArrowKeyMovementMethod.onTouchEvent`, "setSpan (-1 ... -1) starts before 0") ve uygulama kapanıyor. **Yapılan:**
  `modules/similar-text-input`, React Native'in yazı kutusunun aynısı; dokunuş bu hatayı verirse imleç yerinde kalır,
  uygulama kapanmaz. **Deneme:** sanal telefon (Android 16), küçültülmüş yayın derlemesi: aynı dokunuş React Native'in
  kutusunda Play'deki hatanın aynısını veriyor, bizimkinde vermiyor; oda sohbetinin kutusu bizimki ve yazı yazılıyor.
- **Zorlama denemesi (demo oda, sanal telefonun işlemcisi başka işlerle doldurulmuş, rastgele dokunuşlar):** 8 tur, ~23.000
  dokunuş: uygulama hiç kapanmadı, hiç "yanıt vermiyor" olmadı (bir tur, sanal telefonun kendi ana ekranı donduğu için
  yarıda kesildi). En uzun takılma ~3 sn (2 kez). Bu ikisi ölçüm turlarında tekrarlamadı; ölçülen 1–1,5 sn'lik
  takılmaların çoğunda ana akış telefonun çizim akışını bekliyordu, bizim kodda tek bir suçlu çıkmadı. İşlemci boşken 3
  arka plan dönüşünde takılma kaydı yok.
  Sınır: demo odada gerçek ses ve sunucu yok.

**Oran neden hâlâ yüksek:** düzeltmeler yalnız 1.2.7 ve sonrasında, son 24 saatteki ~700 oturumun ~300'ü daha eski
sürümde ve onları güncellemeye zorlayan bir şey yok (`minVersion` boş). **Karar sizin:** Canlı ayarlar › Zorunlu sürüm
`1.2.7` yapılırsa eski sürümler "Güncelleme gerekli" penceresiyle açılır; Play'de 1.2.8 herkese açık. Bedeli: o kişiler
güncellemeden giremez. **Karar verildi:** 23 Aralık 2026 02:35'ten beri canlıda `1.2.8` (yalnız Android).

### 24 Aralık 2026: arka planda boşuna çalışanlar (hız ve pil; yeni AAB / IPA gerekir)

Oda ya da arama açıkken telefon uygulamanın saatlerini arka planda da çalıştırır (ses sürsün diye,
`modules/similar-room-service`). Oda yokken Android bu saatleri zaten durdurur; aşağıdakiler artık oda açıkken de durur.
Ses, müzik, mikrofon ve oyun masalarının koduna dokunulmadı, görünen hiçbir şey değişmedi.

- **Süslerin saati (`lib/beat`):** arka planda saniyede 42 adım atıyordu, artık hiç atmıyor; dönünce ilk anda sürer
  (`lib/while-shown`).
- **Süreli okumalar:** açık bırakılan aile ve ajans sohbeti arka planda 4 saniyede bir (saatte ~900 kez), sohbetteki oda
  hapı 45, oda sahibi merkezi 20, Oyun merkezi'nin kazananlar satırı 60 saniyede bir okuyordu. Artık arka planda okumaz,
  dönünce bir kez okur (`lib/live/while-active`).
- **Odadaki etkinlik başlığı:** etkinliğe 24 saat kala her saniye yeniden çiziliyordu; yazısı dakikada bir değişiyor,
  artık yalnız yazı değişince çizilir.
- **Jeton Yükle'nin ışığı:** hız yoklaması başka ekranın arkasındayken de her karede uyanıyordu, artık ekranla birlikte durur.

**Ölçüm** (sanal telefon, yerel sunucu, 28 kişilik hareketli oda, uygulama arka planda, sırayla 60'ar saniye):

| Saniyede uyanma | Önce | Sonra |
|---|---|---|
| Uygulama kodunun iş parçacığı (JS) | 35 ve 44 | 29 ve 17 |
| Animasyonları ekrana ileten iş parçacığı | 26 ve 24 | ölçülemeyecek kadar az |

İşlemci yüzdesi bilgisayarın o anki yüküne göre oynadığı için karşılaştırmaya alınmadı; gerçek telefonda pil ölçülmedi.

**Hareketli çerçeveler (ayrı PR; görünüm aynı kalmalı, telefonda bakılmalı).** Uygulamanın kendi çerçevelerinin resmi 85 ms'de
bir değişiyor, ama telefon onlar için her ekran yenilemesinde (saniyede 60 ya da 120) çalışıyor, arkalarındaki ışık da ayrı
adımlarla ekranı bir daha çizdiriyordu. Artık hepsi yavaş saatte birlikte adım atar (`lib/beat` `SLOW_STEP_MS`): her resim
sırayla ve bir kez gösterilir. Sakin oda ekranda, 7 hareketli çerçeve, eski ve yeni sırayla ikişer kez 45'er saniye:

| | Önce | Sonra |
|---|---|---|
| Ekranın çizilmesi (toplam kare) | 1569 ve 1515 | 1028 ve 1025 |
| Çizim iş parçacığının uyanması (saniyede) | 62 ve 54 | 40 ve 38 |

Bilinmeli: adımları artık JS atar; uygulama çok yoğunken (ör. büyük hediye) çerçevenin ışığı diğer süsler gibi bir an bekleyebilir.

**Çerçevenin bir an yana kayması (24 Aralık 2026, iPhone videosu).** Bu değişiklikten önceki saat ekranla birlikte aktığı
için bazen iki resmin tam arasında yakalanıyor, çerçeve bir an yarım resim yana kayıp yüzün üstüne biniyordu (9,5 saniyede iki
kez). Yavaş saat bunu çok seyrekleştirdi; geç kalan ya da ilk adım yine sınıra düşebiliyordu. Artık saat her adımda resmin
tam ortasına oturur (`lib/beat` `middleOf`), sınır hiç çizilmez. Ekibin yüklediği çerçeveler (hareketli WebP) bundan etkilenmiyordu.

**Temiz çıkanlar:** Ana Sayfa, Anlar, Mesajlar ve Ben boşta dururken ekranı hiç yeniden çizmiyor.
**Dokunulmayan:** oda açıkken React Native'in saat düzeni ana akışı saniyede ~60 kez uyandırır; bunu değiştirmek arka plan
sesini ayakta tutan parçaya dokunur. Müzik çubuğunun saniye sayacı ve masa okumaları da olduğu gibi kaldı.

### 24 Aralık 2026: uygulamanın kodu baştan okundu (hata ve cila; yeni AAB / IPA gerekir)

Sunucuya dokunulmadı; fiyat, oran ve kural değişmedi. Bulunanlar koddan doğrulanıp düzeltildi, gerçek telefonda
denenmedi. Ekranlar demo sürümde (tarayıcı) açılıp bakıldı.

**Para ve oturum**
- **Cevabı kaybolan ödeme:** parası çekilen ama sunucunun cevabı gelmeyen jeton ve VIP alımı, bağlantı ya da uygulama geri
  gelince kendiliğinden yeniden sorulur. Önceden uygulamanın yeniden açılması gerekiyordu.
- **Yarım kalan cevap:** sunucunun sözü yolda kesilirse "olmadı" sayılmaz; aynı işlem aynı numarayla yeniden sorulur, iki
  kez ödenmez. Fotoğraf ve ses mesajı da böyle.
- **Çok kişiye hediye yarıda kalırsa** kimlere gitmediği adıyla yazılır; önceden kalanı bilmeyen kişi herkese yeniden
  gönderip iki kez ödeyebiliyordu.
- **Oturum bitince** uygulama "giriş yapılmış" görünüp hiçbir şey çalışmıyordu; artık yeniden giriş ister. Yavaş ağda
  "Çıkış yap", arada yeniden giren kişinin oturumunu kapatmaz.
- **Rütbe:** kutlama yalnız sunucu "oldu" dedikten sonra çıkar. Çıkartma paketi ve mikrofon efekti almadan önce sorulur.
- **Para Çek:** işlemdeki ödeme "Ödeme işlemde" yazar, iptal düğmesi o anda görünmez.

**Oda, arama, mesaj**
- Bağlantı yokken basılan **Kapat** aramayı bu telefonda hemen bitirir ve sunucuya ulaşana kadar yeniden söyler (dakika
  işlemeye devam etmesin). Arama kopup yeniden bağlanınca kapalı mikrofon ve kamera kapalı kalır.
- Uygulama arka plandayken gelen mesaj "okundu" sayılmaz. Bildirime dokununca kapalı uygulama doğru yeri açar.
- Anket, soru ve oda ayarı sunucuda reddedilirse yazılan silinmez. Yavaş kipte gönderilemeyen satır bekletmez.
- Binlerce şarkısı olan telefonda müzik listesi açılırken donma kalktı; uzun hediye serisi hediye kaydını doldurmaz.
- iPhone'da bir pencere kapanırken açılan ikinci pencerenin hiç görünmemesi kalan yerlerde de giderildi.

**Aile, ajans, ilişki, etkinlik, masa**
- Yüklenemeyen liste "boş" görünmez, "Tekrar dene" çıkar (aile, ajans, ilişki, Coins Bank, Çarşı ve fiyatlar).
- Ailede Android geri tuşu bir adım geri gider; yazılan mesaj kaybolmaz; eski geçmiş "Daha fazla" ile okunur.
- Okey taşı her okumada yeniden uçmaz; masa sesleri arka planda çalmaz. Oyunlar ekranı arkada kalınca animasyonu durur.

**Kalan (bilerek dokunulmadı):** aile sohbetinin oda içi ses kuralı (sizin kararınız); sunucudaki "…’e kadar
susturuldun" ekinin yanlış gelebilmesi; iPhone'da açık pencerenin altında kalan gelen arama kartı (telefonda denenmeli).

### 26 Aralık 2026: donma geri gelmedi, ama 1.2.9'da yeni bir çökme var (yeni AAB gerekir)

Play (25 Aralık 11:00 verisi). **Donma (ANR):** 28 günlük %0,72 (sınır %0,47) ama düşüyor (22 Aralık'ta %0,91); 21
Aralık'tan beri yeni donma yok, 1.2.9'da ~300 oturumda 0. Yenisi gelmezse oran 31 Aralık dolayında sınırın altına iner.
**Çökme:** 1.2.9'da ~300 oturumda ~5 (%1,52); 1.2.8'de ~400 oturumda 0.

- **Çökme ne:** okunan 4 kaydın 3'ü aynı: uygulama içindeki web penceresinin çizim akışı, Mali ekran kartı sürücüsünde
  yok edilmiş bir kilide takılıyor (`eglCreateSyncImpl`, "called on a destroyed mutex") ve uygulama kapanıyor. realme
  note 50, realme C63, vivo V70 FE.
- **Nereden geliyor:** panel kayıtlarında note 50 ve V70 FE, çöktükleri sıralarda **yüz doğrulaması yapan** telefonlar; o
  saatlerde oyun oynayanların hiçbirinde bu modeller yok. Üçüncüsünde yalnız marka ve Android sürümü tutuyor, model
  tutmuyor. 1.2.9, sayfanın dönüş adresinin pencereyi kendiliğinden kapattığı ilk Android sürümü
  (`components/verify-web`): kapanış kameranın açık olduğu ana denk geldi.
- **Ölçüm** (sanal telefon, küçültülmüş yayın derlemesi, kamerası ve çizimi açık bir deneme sayfası): eski pencere yok
  edildikten 0,40–1,24 sn **sonra** kamera kapanıyordu (8/8).
- **Yapılan:** Android'de pencere kapanırken önce sayfa boşaltılır, kamera ve çizim durur, pencere sonra gider
  (`lib/verify-browser` `WindowPhase`). Kamera artık pencereden 0,38–0,50 sn **önce** kapanıyor (10/10); geri tuşu, X ve
  sayfa yüklenirken kapatma da denendi. İlk denenen 0,25 sn'lik bekleme yetmemişti (8'de 5 yine geç), bekleme 0,7 sn.
  Görünen tek fark: kapanırken bir saniyeden kısa bir yükleme simgesi. iPhone'da değişiklik yok.
- **Kesin olmayan:** çökme sanal telefonda üretilemez (Mali sürücüsü yok). Sıra düzeldi; çökmenin bittiği ancak yeni sürüm
  yayına çıkınca Play'den anlaşılır. Bitmezse sıradaki adım, sayfayı Mali telefonlarda Chrome'un penceresinde açmak.
- **Açık kalan:** dördüncü kayıt (Xiaomi 11T, Android 12) yalnız ekran kartı sürücüsünde, web penceresi izi yok ve o saatte
  doğrulama da yok: başka bir çökme, tek kayıt, dokunulmadı.

### 30 Aralık 2026: pil ve bellek (yeni AAB / IPA gerekir)

Kod, "telefon uygulamaya bakılmazken ne yapıyor" ve "kapanan şey gerçekten kapanıyor mu" diye baştan okundu. Görünüm ve
efektler aynı. Sunucuda değişiklik yok.

| Ne | Önce | Şimdi |
|---|---|---|
| Oda açıkken cebe atılan telefonda internet gidince | Oda sessizken de telefonu saatlerce uyanık tutuyordu; 5 denemeden sonra da kendiliğinden bir daha denemiyordu | 30 saniyede bir yeniden dener; 10 dakika bağlantı gelmezse sesi bırakır, telefon uyuyabilir; uygulamaya dönünce kendiliğinden bağlanır (`lib/room-session` `AWAY_REST_MS`) |
| Sesli mesajlar (sohbet, aile, profil) | Ekrana gelen her sesli mesaj, dinlenmese de kendi oynatıcısını açıyor, dosyasını indiriyor ve saniyede 2 kez uyanıyordu | Oynatıcı ancak basınca açılır; dinlenip bitenlerden yalnız sonuncusu açık kalır (`lib/clip-player`) |
| Masa oyunu sesleri | Bir kez oynanınca bütün sesler uygulama kapanana kadar açık kalıyordu | Son sesten 1 dakika sonra kapanır; oyuna dönünce yeniden açılır (`lib/table-sound`) |
| Odada geçen dakika | Arka planda her dakika kaydediliyor, her kayıt bütün ekranı yeniden hesaplatıyordu | Arka planda biriktirilir, 15 dakikada bir ve dönünce yazılır; dakika kaybolmaz (`lib/room-minutes`) |
| Konuşma halkaları | Arka planda da çiziliyordu | Dönünce o an konuşanlar görünür |
| Oda müziğinin süresi, oda ve görüşme saatleri | Arka planda ve kapalı panelde de sayıyordu; görüşmede her saniye bütün ekran çiziliyordu | Yalnız görünürken sayar; görüşmede yalnız saatin yazısı çizilir |
| Ajans ve aile sohbeti | Üstüne başka ekran açılınca da 4 saniyede bir okuyordu | Yalnız öndeyken okur, dönünce kaldığı yerden tamamlar |
| Yükleme işaretleri, Çarşı'nın ses dalgası örnekleri, Anlar'ın alt işareti | Görünmezken de oynuyordu | Yalnız görünürken oynar |
| Dans Pisti | Tam ekran oyunun (Okey, Pişti, Batak) altında oynamaya devam ediyordu | Oyun kapanana kadar bekler; oda içindeki Ludo ve Fiske'nin yanında eskisi gibi oynar |
| Bağlanırken kapatılan görüşme | Kamera ya da mikrofon görüşme bittikten sonra açılabiliyordu; bir saat de açık kalabiliyordu | Hiçbiri açılmaz (`lib/call-media`, `lib/webrtc-globals`) |
| Dil değişince yeniden başlayan uygulama, yarım kalan telefon sesi kaydı | Odanın hizmeti ya da kayıt açık kalabiliyordu | İkisi de kapanır (`modules/similar-room-service`, `modules/similar-phone-sound`) |

**Ölçüm** (sanal telefon, küçültülmüş yayın derlemesi, yerel sunucu; içinde 30 sesli mesaj olan bir sohbet, hiçbirine
basılmadan; eski ve yeni sırayla):

| | Önce | Şimdi |
|---|---|---|
| Sohbet açılınca ses dosyası isteği | 60 | 0 |
| Uygulamanın iş parçacığı sayısı (oynatıcılarınki) | 232–235 (91) | 71–72 (0) |
| Sohbet ekranda dururken işlemci (2 koşu) | saniyede 66 ve 216 ms | 31 ve 33 ms |
| Sohbet açık, uygulama arka planda: işlemci | saniyede 27–33 ms | 2–3 ms |
| Aynı anda uyanma | saniyede 50–64 | 5–6 |

Yeni sürümde basılan mesaj çaldı, ikincisine basınca birincisi durdu ve yeri korundu. Sohbete 25 kez girip çıkınca bellek
271 MB'a kadar çıktı; toplama yapılınca başlangıca döndü (223 → 215 MB): birikme yok.

**Ölçülemeyen:** bu bilgisayarda ses sunucusu yok; gerçek sesli odadaki değişiklikler (bağlantısız kalan oda, konuşma
halkaları, dakikalar, Dans Pisti) testlerle doğrulandı, ölçülmedi. Anlar'ın alt işareti emülatörde iki sürümde de ekranı
çizdirmedi: orada ölçülebilir kazanç yok. Gerçek telefonda pil ölçülmedi, yüzde verilmiyor.

**Dokunulmayan:** uygulama ekrandayken ilk dokunuştan sonra React Native ana akışı her karede (saniyede ~60 kez) uyandırır;
kendi düzeni, arka planda durur. Bilinen küçükler: gürültü engelleme modeli telefon yavaş bulunsa da yüklü kalıyor
(`similar-denoise`), yüz maskesinin algılayıcısı görüşmeden sonra kapanmıyor (`similar-beauty`), resim belleği telefon
"bellek azaldı" deyince boşalmıyor (`similar-image-cache`), uzun aile üyesi ve yorum listeleri tümüyle çiziliyor.

## Bağlar, Güncelleme 7 (19 Kasım 2026, sahiplerin kararları)

Ayrıntı: [`BAGLAR.md`](BAGLAR.md). Bağ hediyesi bağı olana normal hediye olarak tekrar gider, puan hediyesiz gecelerde düşer, 30 gün hediyesiz bağ biter, Aile ve Kanka bağları pratikte sınırsız (1000), her bağ değişikliği SimilarClub Sistem'e yazılır.

- **Eski APK'lara duyuru (siz: bir metin):** eski APK'nın Bağlar kuralları yazısı uygulamanın içinde ve hâlâ "Puan düşmez" diyor; sunucu ise artık puan düşürüyor ve bağı bitirebiliyor. Bir duyuru (Canlı ayarlar › Duyuru ya da Similar Ekibi) önerilir: "Bağ puanları artık hediyesiz gecelerde düşüyor; 30 gün hediye gitmeyen bağ kendiliğinden bitiyor. Bağ hediyesini tekrar göndermek için uygulamayı güncelleyin." Kurulu bağların sayacı güncellemenin yapıldığı gün başlar: ilk bitiş en erken 30 gün sonra.
- **Taciz kanalı (moderasyon):** sınırsız bağ, çok kişiye istek atmayı kolaylaştırır. Sınırlayanlar: her istek jetonu bekletir, aynı anda en çok 10 bekleyen istek, dakikada 10 istek, engel. Şikâyet gelirse Canlı ayarlar › Bağlar'dan sınır düşürülür.
- **Para:** bağ hediyesinin tekrarı her hediye gibi `gifts/send`'den gider (fiyat ekrandaki, istek kimliği, kilit sırası aynı). Yazılırken, aynı anda bağ bitirme ve hediye testinde eski bir kilitlenme bulundu ve düzeltildi: bağı bitirme hesap kilitlerini almadan bağ satırını yazıyordu, hediye ise hesapları kilitleyip bağ satırını bekliyordu (Kasım dersiyle aynı: `ended_by` hesap satırını denetler). Artık bitirme de önce iki hesabı, sonra bağı kilitler. Para karıştırma testine bağ hediyesi ve bitirme eklendi.
- **Bağ Yüzüğü (Çift) panelden gizlenemez:** rafta değil (katalogda `bag-cift` yok), tekrarı yalnız profildeki düğmeden ve uygulamanın fiyatıyla gider. Gizlemek ya da fiyatını değiştirmek gerekirse önce rafa eklenmeli (iki tarafta derlenmiş katalog değişikliği, yeni APK).
- **Yük:** gece işi her etkin bağ satırına günde bir kez yazar (500'erli, hesap kilidi yok); oda listesi `among` artık kesilmeden, kişi başına endeksle okur; profil 50'şer sayfalanır. Bağ sayısı yüz binleri geçerse gece işinin süresi `bond drop:` kaydından izlenmeli. Yük testi bu sürümle tekrarlanmadı.

## Özel albüm: onaysız ücretli fotoğraf, mağaza riski (24 Kasım 2026, sahiplerin kararı)

Ajanstaki onaylı yayıncılar profillerine jetonla açılan bir "özel albüm" koyabiliyor ([`OZEL_ALBUM.md`](OZEL_ALBUM.md)).
Fotoğraflar **onaylanmadan hemen** görünür (sizin kararınız); sorunlu olan şikâyetle ve panelden kaldırılır.

- **Mağaza riski:** 18+ bir uygulamada kullanıcıların para karşılığı açılan fotoğraf satması, Google Play'in **cinsel
  içerik** ve **kullanıcı içeriği** politikalarında ve App Store 1.1 / 3.1'de en çok bakılan şeylerden. Bir incelemeci
  ya da şikâyet "ücretli müstehcen içerik" görürse uygulama kaldırılabilir.
- **İlk istenecekler:** yüklemeden önce onay (panelde bir onay sırası) ya da otomatik içerik taraması. Gerekirse
  Claude ekler; altyapı hazır (fotoğraflar sunucuda tek tabloda, kaldırma ve denetim kaydı var).
- **Para:** jeton hediye gibi yayıncıya elmas olarak geçer, ajans komisyonu hediye gibi işler; para denetimi ve
  finans paneli bunu görür. Fiyat Canlı ayarlar › Özel albüm (0: kapalı).

## Muzip hediyeler ve profil izleri: taciz ve mağaza riski (19–20 Kasım 2026, sahiplerin kararı)

Muzip rafında iz bırakan hediyeler var: 💩 Kaka Şakası ve 🩴 Terlik Geldi!. Alıcının profil fotoğrafına herkesin
göreceği bir "pislik" ya da "kırık cam" bırakırlar. İz süresi dolunca ya da başkası temizleyen hediyeyi (💧 Temizlik
Suyu, Cam Tamiri) gönderince gider ([`PROFIL_IZLERI.md`](PROFIL_IZLERI.md)).

- **Ücretsiz kaldırma yok: sizin kararınız (20 Kasım 2026).** Kişi kendi izini kendisi kaldıramaz. Şartnamenin güvenlik
  kuralı (§7C: "profil sahibi istemediği izi ücretsiz, hemen kaldırabilir") bilerek uygulanmadı.
  - **Mağaza riski:** Herkese görünen aşağılayıcı bir işaret birini küçük düşürmek için kullanılabilir. Google Play
    **Zorbalık ve taciz** politikası ve App Store 1.1 buna bakar, en çok kadın yayıncılara karşı.
  - Kişinin izi kaldırmasının tek hızlı yolu başkasının para harcaması. Bu, "utancını parayla temizlet" diye
    manipülatif bir ödeme düzeni gibi görülebilir.
  - Mağaza incelemesi ya da bir şikâyet bunu sorarsa ilk istenecek şey tek dokunuşla ücretsiz kaldırmadır. Gerekirse
    Claude ekler (kod hazır değil, bilerek yapılmadı).
  - Karar sizin; riski burada yazılı.
- **Azaltanlar (yapıldı):**
  - "Kimler profilime iz bırakabilir" **varsayılanı "Yalnız takip ettiklerim"**: kişinin takip etmediği biri iz
    bırakamaz. Ayarı hiç seçmemiş herkes ve eski APK kullananlar da bu kuraldadır.
  - "Kimse" seçeneği ve "Profilime iz bırakılmasın" anahtarı yeni izi engeller. Reddedilen gönderimde jeton düşmez.
  - İz kendiliğinden gider (pilotlarda 24 saat).
  - Engelleme hem yeni izi önler hem o kişinin bıraktığı izi hemen kaldırır (bugünkü gibi kaldı). Fiilen tek ücretsiz
    kaldırma yolu bu. **Engel yarışı (kapandı, incelemede bulundu):** engellemeden hemen önce yola çıkmış bir iz hediyesi
    engelden sonra işlenip izi 24 saat bırakabiliyordu. Artık engel iki kişinin kilidi altında yeniden okunur: yoldaki
    hediye ya reddedilir ya da engel izi hemen ardından kaldırır (test 20 turda 0; düzeltmesiz aynı test iz bırakıyor).
  - **Ucuz temizleme yok (kapandı, sahiplerin ikinci kararı, 20 Kasım 2026):** iz varken başka türden bir iz hediyesi
    izi değiştirmez, düz hediye olarak gider; aynı tür izi hiç kısaltmaz. Önceden 500 jetonluk başka tür bir hediye
    24 saatlik izin yerine geçebiliyor, 777 jetonluk 5 dakikalık aynı tür hediye onu 5 dakikaya indirebiliyordu.
  - Yönetim izi kaldırır (`POST /api/admin/marks/clear`, denetim kaydıyla).
  - Bir tür panelden anında kapatılır. Canlı ayarlar › Profil izleri › süre 0 bütün özelliği kapatır.
  - İz hediyesi Global olamaz: bütün ülkeye duyurulmaz.
  - Hiçbir ekranda "temizlemek için harca" yok.
- **Değişen (sizin kararınız):** "Profilime iz bırakılmasın" artık **profildeki izi kaldırmaz**, yalnız yenisini
  engeller.
- **Değişen (müşterinin isteği, 20 Kasım 2026): iz yüzü kapatabilir.** Panelden yüklenen iz resmi artık bütün
  fotoğrafı, yüzü de kaplayabilir (buz gibi). Önceden fotoğrafın görünmesi şarttı (en az %30 saydam, yüzün en çok
  %20'si dolu). Taciz riski büyür: birinin yüzü iz süresince (24 saate kadar) tamamen kapanabilir ve kişi bunu
  ücretsiz kaldıramaz. Azaltanlar aynı: varsayılan "Yalnız takip ettiklerim", engelleme izi hemen kaldırır, yönetim
  kaldırır. Mağaza incelemesi sorarsa ilk istenecek yine tek dokunuşla ücretsiz kaldırma.
- **Sıklık sınırı yok (sizin kararınız):** Aynı kişi aynı kişiye art arda iz bırakabilir. Taciz şikâyeti gelirse ilk
  bakılacak önlem bu. Panelde "bu kişinin bıraktığı izler" görünümü ve şikâyette "profil izi" sebebi de yok, sonraki
  iş.
- **İçerik derecesi:** Mağaza formunda "kaba mizah" işaretlenmesi gerekebilir ([`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md)).
  Doğrulanmadı.
- **Açık kalanlar:**
  - Panelde İz türleri, iz kaldırma ve hediye formundaki dakika alanı panel deposunun dalında hazır, birleşmedi.
  - Eski APK'larda Gizlilik'te "Kimler iz bırakabilir" yok; varsayılan onlar için de geçerli.
  - Odadaki görünüm paketinde kimin izin verildiği kişiye göre değil. Eski APK, "Yalnız takip ettiklerim" diyen birine
    hediyeyi bazen soluk göstermeden dener; sunucu jeton düşmeden reddeder.
  - **G7 APK'nın (preview-191/192) içindeki üç eski cümle** artık doğru değil ve sunucu değiştiremez: Gizlilik
    anahtarının açıklaması ("profilindeki iz de hemen gider"), kendi izinin notu ("İstemezsen Ayarlar › Gizlilik'ten
    kapatabilirsin": kapatmak olan izi kaldırmaz) ve hediye panelinin reddi ("profiline iz bırakılmasını kapattı",
    "Yalnız takip ettiklerim" yüzünden reddedilenlere de). Para ve kurallar doğru çalışır, yalnız yazılar yanlış. G7 iz
    varken başka türün hediyesinin düz gittiğini de söylemez. **Çaresi (siz):** 1.1.0 dağıtılınca Canlı ayarlar ›
    Zorunlu sürüm `1.1.0` (23 Aralık 2026'da `1.2.8` yapıldı). Ayrıntı [`PROFIL_IZLERI.md`](PROFIL_IZLERI.md) › "Hangi uygulama ne görür".

## Mesaj bildirimi varsayılanı (18 Kasım 2026, sahip kararı)

Mesajlar'daki "Yalnızca samimi kişilerden bildirim al" seçeneği herkeste açık başlar. Bu yüzden karşılıklı takipleşmeyen ve aralarında kalp seviyesi olmayan birinin mesajı telefona bildirim düşürmez. Yayıncılar, ilk kez yazıp ücret ödeyen kişinin mesajını uygulamayı açınca görür; yayıncı geliri düşerse ilk bakılacak yer burasıdır. Eski APK bu seçeneği göstermediği için eski APK kullanan kişi kapatamaz. Varsayılan `server/api/privacy.mjs` ve `migrations/095_contact_prefs.sql` içindedir.

## Otomatik mesaj ve 5 dakika kuralı (18 Kasım 2026)

Şartname V2.0 uygulandı ([`OTOMATIK_MESAJ.md`](OTOMATIK_MESAJ.md)). Sahiplerin kararları: cevapsız kalan ücretli mesajın jetonu erkeğe iade edilir; erkek adına ücretsiz sohbet başlangıcı varsayılan açık, kapatılabilir.

- **Eski APK'daki yayıncı (siz: bir ayar):** 5 dakika kuralı sunucuda, herkese birden başlar. Eski APK geri sayımı göstermez; o yayıncı cevap vermeyi bilmeden kazanç kaçırabilir. Yeni APK dağıtılınca Canlı ayarlar › Zorunlu sürüm yükseltilmeli. O zamana kadar istenirse Canlı ayarlar › Otomatik mesaj › "Mesaj cevap süresi" 0 yapılır: eski hâl (yayıncı hemen kazanır, iade yok).
- **Erkek ajans sahipleri (siz: karar):** yayıncı kuralı onları da yayıncı sayıyor; ücretli mesajdan kazanmaya devam ederler (aynı 5 dakika kuralıyla). Şartname "erkek kullanıcılar mesaj kazancından elmas kazanamaz" diyor. Otomatik mesaj, hazır cevap ve şablonlar yalnız kadın yayıncılarda. Erkek ajans sahiplerinin mesaj kazancı kapatılsın mı, karar sizin.
- **Aile liderleri (karar verildi, 29 Kasım 2026):** sahipler aile planının 1. kararında aile liderliğinin yayıncılık saymamasını onayladı: 30 gün önceden duyuru, kazanılmış bakiyelere dokunulmaz. Canlı ayarlar › Aile › "Aile liderliğinin yayıncılık hakkı: bitiş günü" ile açılır ([`YAYINCI_KURALLARI.md`](YAYINCI_KURALLARI.md) › "Aile liderliğinin yayıncılık hakkının bitişi"). **Sizin yapacağınız:** günü seçip kaydetmek (en erken 30 gün sonrası). Kaydedilene kadar bugünkü kural sürer.
- **Sistemin başlattığı mesaja ödül (siz: karar, şartnamenin "canlıya almadan önce" maddesi):** bugün güvenli kural uygulanıyor: erkek adına gönderilen ücretsiz başlangıç hiç elmas üretmez; erkeğin sonraki gerçek (ücretli) mesajı normal kurala girer. Ayrı bir promosyon ödülü ve bütçesi yapılmadı.
- **Kişi adına mesaj (mağaza):** ücretsiz başlangıç karşı tarafta "Otomatik sohbet başlangıcı", gönderende "Senin adına gönderilen…" diye yazıyor ve uygulama anlatmadan gitmiyor. Google Play incelemesinde sorulursa bu açıklama gösterilebilir.
- **Panel sayfası (Claude, sonra):** Canlı ayarlar kendiliğinden görünüyor. Rapor (yayıncı ve ajans performansı, hazır cevap kullanımı, şüpheli ikililer, bildirim kayıtları) için sunucu uçları `PANEL_ROUTES`'ta hazır; panel deposunda sayfası ve `APP_ROUTES` izni yapılmadı.
- **Yük (5 Aralık 2026'da ölçüldü):** eşleştirme dakikada bir, en çok 100 yayıncı ve 500 aday erkekle çalışır; ücretli mesaj başına bir satır daha yazılır. Günde 55.000 kişilik bir denemede aday erkek araması her dakika veritabanının ~3 saniyesini alıyordu, artık ~0,2 saniye; ücretsiz başlangıç için kadınlar okuması ~0,5 saniye ([`YUK_TESTI.md`](YUK_TESTI.md) › Otomatik mesaj eşleştirmesi). Kullanıcı artınca `server/infra/loadtest/auto-chat-load.mjs` ile tekrar ölçülmeli.


## Global hediye (19 Kasım 2026, Güncelleme 7 madde 12)

Yöneticinin "Global" işaretlediği pahalı hediye (en az 300.000 jeton) gönderilince gönderenin ülkesindeki bütün odalarda
adlarıyla duyurulur ([`HEDIYE_YONETIMI.md`](HEDIYE_YONETIMI.md) › Global hediye).

- **Moderasyon (siz: bilin):** gönderenin ve alıcının adı bütün platformda görünür; alıcı buna onay vermedi. Biri bunu
  birini herkesin önünde rahatsız etmek için kullanabilir (alıcının adı herkese gider). Önlemler: adlar zaten iletişim
  filtresinden geçmiş; yeni uygulamada herkes Gizlilik › "Adım genel duyurularda görünmesin" ile kendi adını
  gizleyebilir (gönderen de alıcı da, ayrı ayrı); engelleşen kişiler birbirinin duyurusunu görmez. Kötüye kullanılırsa
  hediyenin işareti panelden kaldırılır.
  - **Eski APK kullananlar adlarını gizleyemez** (düğme onlarda yok), alıcı da. Karar sizin: öneri, alıcının adını,
    uygulaması bu düğmeyi bilen bir sürüme geçene kadar varsayılan olarak gizlemek ya da global hediyeyi herkes yeni
    sürüme geçene kadar işaretlememek.
  - Kasım 2026 incelemesinde düzeltildi: yalnız **odada** gönderilen global hediye duyurulur (birebir sohbet, profil,
    aile sohbeti ve Anlar'dan gönderilen duyurulmaz); özel ya da şifreli odanın, dinlenen odanın, "Bulunduğum odayı
    göster"i kapalı ya da adını gizlemiş birinin odası duyuruda adlandırılmaz.
- **Yük:** her duyuru açık her hatta bir kısa yazı (ucuz); 10 saniyede en çok bir duyuru. Hediyenin videosu başka
  odalarda **oynamaz ve indirilmez** (1 çekirdekli sunucu, CDN yok: binlerce telefon aynı videoyu çekmesin).
- **Tek süreç (sonra):** duyuru sırası ve canlı hatlar tek API sürecinin belleğinde. Birden fazla API sürecine
  geçilirken ortak kanal (Postgres LISTEN/NOTIFY ya da Redis) ve tek sıra kurulmalı; yoksa her süreç yalnız kendi
  hatlarına duyurur ve aralık süreç başına sayılır.
- **Eski APK'lar:** duyuruyu görmez; gönderildiği odada normal hediye görür.
- **Panel (Claude, sonra):** Hediyeler formundaki "Global" kutusu panel deposunda yapılmadı; sunucu ucu hazır
  (`global` alanı, `globalMinPrice`).

## Kimlik ve yüz doğrulaması (26 Kasım 2026, sahiplerin kararı)

Para çekenlere kimlik + canlı selfie, herkese isteğe bağlı mavi rozet; sağlayıcı Didit
([`YUZ_DOGRULAMA.md`](YUZ_DOGRULAMA.md)).

- **Biyometrik veri (siz + avukat):** yüz eşleştirme KVKK'da özel nitelikli, UK GDPR'da özel kategori veri.
  - Uygulamada ayrı aydınlatma ve açık rıza ekranı var (metin taslak, avukat onaylamalı).
  - Rıza vermeyene yüz taramasız yol: yönetimin elle doğrulaması.
  - Yayından önce: Didit ile DPA, UK için DPIA, KVKK standart sözleşmesi (5 iş günü içinde bildirim), VERBİS ve Türkiye
    temsilcisi, gizlilik politikasında Didit.
- **Saklama:** bizde görüntü ve yüz şablonu yok; Didit'teki kopya 30 günde silinir. Rıza geri alınınca ya da hesap
  silinince hemen silinir. Rıza geri alınınca dolandırıcılığa karşı kimlik izinin tutulup tutulmayacağı avukatın
  sorusu.
- **Eski APK'lar:** doğrulama yapamaz. "Para çekmede kimlik şartı" yeni APK dağıtılıp Zorunlu sürüm yükseltilmeden
  açılırsa eski uygulamadaki yayıncılar para çekemez.
- **Çocuk güvenliği:** kimliğe göre 18 yaş altı çıkarsa doğrulama incelemeye düşer ve alarm verir (`verify_minor`).
  Hesap kapatılmalı; otomatik kapatma yok, yönetim karar verir.
- **Para:** şart üç yerde: Para Çek, Jeton Noktası'na bozdurma, ajans ödemesi. Hesap sahibinin adı kimlikteki adla
  karşılaştırılır, sonuç finans personeline gösterilir; reddetmez.
- **Maliyet:** liste fiyatı kimlik 0,33 USD, rozet 0,15 USD. Aylık bütçe Canlı ayarlardan (varsayılan 100 USD); dolunca o
  ay yeni doğrulama açılmaz. Kişi başına günde tür başına 3 deneme.
- **Panel sayfası yok (sizin kararınız):** görüntülere Didit Business Console'dan bakılır. Bizim kurallarımızın
  incelemeye düşürdüğü kayıtlar (18 yaş altı, cinsiyet uyuşmazlığı, aynı kimlik) ve yüz taramasız elle doğrulama
  arayüzsüz kalır; istenince Claude yönetim uçlarıyla kapatır. Bekleyen 18 yaş altı kaydı alarm verir.
- **Telefonda denenmeli:** Didit sayfasının Android tarayıcıda kamerayı açması ve `similarclub://kimlik-dogrulama` ile
  uygulamaya dönüş.

## Web mağazası (8 Aralık 2026, sahiplerin isteği)

Uygulamadan bağımsız web jeton mağazası ([`WEB_MAGAZA.md`](WEB_MAGAZA.md)); kodda hazır ve testli, **gerçek para kapalı**.
Onay bekleyenlerin tam listesi: [`WEB_MAGAZA_YAYIN.md`](WEB_MAGAZA_YAYIN.md) › Onay bekleyenler.

- **Ödeme kuruluşu ve hukuk (siz + avukat):** kuruluşun dijital ürün satışını yazılı onaylaması, mesafeli satış ve
  cayma metinleri, şirket bilgileri, ETBİS, e-Arşiv fatura, KDV. Sayfalarda "taslak" uyarısı yok (sahiplerin kararı, 9 Aralık 2026); metinler avukat onayından geçmedi.
- **Google Play ve App Store:** uygulamadan web mağazasına bağlantı yok, panelden de açılamaz (`app/tests/web-store-link.test.ts`).
  Uygulamada "web'de daha ucuz" gibi bir söz de geçmemeli: iki mağaza da uygulama dışı ödemeye yönlendirmeyi yasaklıyor.
- **Para:** web jetonu ters ibrazla (chargeback) aylar sonra geri istenebilir; bu jetonla gelen elmas `LOCK_DAYS_WEB`
  gün çekilemez, harcanmış jeton incelemeye düşer. Süreyi siz seçin (önerimiz: kuruluşun ters ibraz süresi).
- **Fiyat:** web 1.000 jeton = 200 TL, Jeton Noktası toptanı 220 TL. Web bayilerden ucuzsa bayiler zarar eder.
- **Test sunucusu:** jeton orada bedava; gerçek ödeme alan sağlayıcı test sunucusunda hiç seçilemez. Gerçek satış,
  test modundan çıkmış sunucuda (madde 3) başlar.
- **Ad karışıklığı:** uygulamadaki "Coins Bank" ekranı Jeton Noktası'dır; web mağazası panelde "Coins Bank (web mağaza)".
- **Test edilmeyenler:** gerçek kuruluş, yük testi, bağımsız güvenlik testi ([`WEB_MAGAZA_GUVENLIK.md`](WEB_MAGAZA_GUVENLIK.md)).
