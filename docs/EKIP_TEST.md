# Ekip cihazı ve Ekip test hesabı

Sahipler (22 Aralık 2026): "yöneticiler olarak bir cihazda bir hesaptan muaf olmamız gereken durumlar yaşıyoruz mesela
bende coins bank hesabı var hiç bir odaya girmiyorum test ederken zorlanıyorum. mesela yayıncı hesaplarında yaptığımız
değişiklerin nasıl olduğunu görmekte zorlanıyoruz."

İkisini de yalnız **Süper yönetici** yönetir (panelde ve sunucuda ayrı ayrı denetlenir), ikisinde de **gerekçe zorunlu**.
Yeri: panel › Kullanıcılar › kişinin kartı › **Hesap ve güvenlik**. İşaretli telefonların ve test hesaplarının hepsi panel ›
Kullanıcılar › **Ekip ve test** sayfasında listelenir (yalnız okur; satırdaki **Kartı aç** kişinin kartına götürür). Uygulamada
yeni bir ekran yok; yayındaki sürüm yeter.

Kod: `server/api/crew.mjs` (panelin uçları, roller), `server/api/crew-rule.mjs` (iki tarafı ayıran kural ve cümleler),
göç `315_crew`. Canlı ayarlar › "Test hesapları" (`test_ids`) başka bir şeydir ve değişmedi: kapalı gelen özellikleri
seçili hesaplara açar, para duvarı kurmaz.

## Nasıl kullanılır

1. Test telefonuna uygulamayı kur, bir hesapla gir (yeni ya da eski).
2. Panelde o kişinin kartını aç › Hesap ve güvenlik › Telefonları › **Ekip cihazı yap** (gerekçe yaz).
3. Uygulamada çıkış yap, başka bir e-posta ya da Google hesabıyla yeni hesap aç. Bu telefonda toplam **5** hesap durabilir.
4. Yeni hesabın kartında **Test hesabı yap** de, rolünü seç: normal üye, yayıncı, ajans sahibi, VIP.
5. Uygulamayı kapatıp aç: hesap seçtiğin rolle gelir. Rolü istediğin zaman **Rolü değiştir** ile değiştir.

Hesaplar arasında geçiş yine çıkış yapıp öteki hesapla girerek olur.

## Ekip cihazı

- Telefon başına bir hesap kuralı (`ONE_ACCOUNT_PER_DEVICE`) o telefonda **5 canlı hesap** olur. Altıncıda uygulama şunu
  gösterir: "Bu Ekip cihazında zaten 5 hesap var. Yeni hesap açmak için önce birini sil." Biri silinince (7 günlük beklemesinde de, `HESAP_SILME.md`) yeri açılır. Aynı anda
  gelen iki kayıt da 5'i aşamaz. Başka herkes için kural aynıdır.
- **Değişmeyenler:** hesap ve cihaz yasağı, emülatör engeli, Tek cihaz (hesap başka telefonda açılınca buradaki oturum
  kapanır). Yasaklı telefon Ekip cihazı yapılamaz.
- İşaret **sunucudaki telefon kaydına** (`device_registry`) bağlıdır; telefon kendini Ekip cihazı ilan edemez, gönderdiği
  hiçbir bilgi bunu açmaz.
- **Uygulama silinip yeniden kurulursa** işaret kalır: sunucu telefonu Android'de `ANDROID_ID`, iPhone'da anahtar zincirindeki
  kimlikle tanır, ikisi de silip kurmayla değişmez. **Fabrika ayarına dönen** telefon ve uygulamanın **başka imzayla**
  kurulmuş hâli (mağaza sürümü yerine elle kurulan APK) yeni telefon sayılır: yeniden işaretlenir. Eski kaydı ayrıca kaldır.
- **Çıkarınca** o telefonda açılmış hesaplar silinmez, girmeye devam eder; yalnız yeni hesap açılamaz.

## Ekip test hesabı

**Kim olabilir:** ilk kez bir Ekip cihazında açılmış, gerçek ödemesi (Google, Apple, web mağazası, Coins Bank), para çekme
kaydı, gerçek ajans bağı, gerçek kişiyle hediye ya da jeton alışverişi, bağı ve ailesi olmayan üye hesabı. Coins Bank, yönetici ve
moderatör hesabı olamaz. Uymayan hesapta panel nedenini yazar.

**Roller:**

| Rol | Hesaba ne olur | Rol değişince |
|---|---|---|
| Normal üye | Bir şey | |
| Yayıncı | Yüz doğrulaması istenmeden doğrulanmış yayıncı sayılır; yayıncı ekranları hemen açılır | Cinsiyeti ve doğrulaması eski hâline döner, test ajansından çıkar |
| Ajans sahibi | "Test Ajansı <ID>" adıyla onaylı ajansı olur | Ajans askıya alınır; role dönülünce aynı ajans açılır |
| VIP | En üst VIP seviyesi; ay sonu değerlendirmesi düşürmez | VIP puanı eski hâline döner |

Gerçek üyelerin yayıncı ve yüz doğrulama kuralı aynıdır.

### Para duvarı

Test hesapları bir tarafta, herkes öteki tarafta. İki taraf arasında jeton ve elmas değeri **geçmez**; test hesapları
kendi aralarında hediyeleşir, o elmaslar çekilemez.

- **Dışarı çıkış kapalı:** para çekme, elmas bozdurma (Jeton Noktası), ajans ödemesi (dışarı, Jeton Noktası'na, kendi hesabına).
  Uygulamada: "Test hesabından para çıkmaz: çekim, elmas bozdurma ve ajans ödemesi kapalı. …" (403 `crew_account`).
- **İçeri giriş kapalı:** gerçek satın alma (Google, Apple, web mağazası, VIP aboneliği), Jeton Noktası satışı ve yönetim yüklemesi,
  davet kodu ve davet ödülü.
- **Karşı tarafla kapalı:** hediye, Şanslı, çanta, mağaza hediyesi, bağ isteği, özel albüm, ücretli mesaj, arama ve fotoğraf
  (403 `crew_wall`). Ücretsiz mesaj ve arama serbesttir. Hemen Tanış yalnız aynı taraftan eşleştirir.
- **Ajans ve aile:** test ajansının kodunu gerçek kişi bulamaz ve katılamaz, test ajansı gerçek kişiyi davet edemez, test
  yayıncısı gerçek ajansa giremez. Aileler de aynıdır.
- **Yarışma:** test ailesiyle gerçek aile Aile Mücadelesi'ne, test odasıyla gerçek oda odalar arası PK'ya giremez: bir tarafın
  test hediyesi öteki tarafın ödülünü belirlerdi.
- **Coins Bank:** test hesabı Coins Bank yapılamaz. Yapılabilseydi stok yüklenir, satışı finans paneline gelir yazılırdı.
- **Çevir** (kendi elmasını jetona çevirme) açıktır: değer duvarın içinde kalır.

Kural iki katlıdır. Kod anlaşılır cümleyle reddeder; veritabanı da (göç 315 tetikleyicileri, `CW001` karşı taraf, `CW002` para
çıkışı) hangi yol yazarsa yazsın kabul etmez. Yarın eklenecek yeni bir hediye türü de deftere yazarken buna takılır.

### Gerçek sayılara karışmaz

| Yer | Dosya |
|---|---|
| Cömertlik, Yankı, ajans, oda puanı, oda katkısı, ilişki ve aile sıralamaları; popüler Anlar; kazanç haberleri | `gifts.mjs`, `room-rank.mjs`, `room-contrib.mjs`, `relationship-ranks.mjs`, `family-compete.mjs`, `moments.mjs`, `win-news.mjs`, `global-gifts.mjs` |
| Keşfet, oda, aile listesi ve Anlar akışı (test hesapları birbirini görür) | `social.mjs`, `rooms.mjs`, `families.mjs`, `moments.mjs` |
| Yayıncı bonusu, ajans komisyonu, ajans seviyesi ve ağacı, maaş listesi, ajans raporları | `host-bonus.mjs`, `agency-lib.mjs`, `agency-levels.mjs`, `agency-perf.mjs`, `agency-admin.mjs` |
| Finans paneline giden kayıtlar | `finance-sync.mjs` (satır okunur, gönderilmez; sıra bozulmaz) |
| Özet kullanıcı sayıları, şu an canlı (çevrimiçi, odalar, ses, aramalar), ücretsiz jeton, Şanslı ve oyun raporları, ani artış uyarıları | `user-summary.mjs`, `server-load.mjs`, `free-coins.mjs`, `lucky-report.mjs`, `lucky.mjs`, `game-providers.mjs`, `finance-guard.mjs`, `alerts.mjs` |
| Mağaza satışları, hediye gönderim sayıları, ücretli mesaj, aile, bağ, ilişki, etkinlik ve roket raporları; ailenin haftalık yeri; oda sahibinin hediye özeti | `economy.mjs`, `custom-gifts.mjs`, `auto-chat.mjs`, `family-admin.mjs`, `family-more.mjs`, `bond-admin.mjs`, `relationships.mjs`, `events.mjs`, `room-rocket.mjs`, `room-owner.mjs` |
| Davet ödülü | `referrals.mjs` |

Test hesabı gerçek bir odada başka bir test hesabına hediye atarsa hediye görünür, ama odanın puanı, Patron koltuğu, roketi,
dansı ve PK skoru oynamaz. Para denetimi (`money-check.mjs`) ve zincirli finans kaydı test hesaplarını da tutar: bunlar
bütün defterin doğruluğunu ölçer.

### Test bitince

**Testi bitir** rolü geri alır; **duvar kalır.** Hesabın jetonu ve elması çekilemez, gerçek kişiye geçemez, sıralamalara
girmez. Neden: test sırasında gelen elmaslar gerçek para karşılığı değildir. Etiketle birlikte duvar da kalksaydı elmas
çekilebilir olurdu, eski test hediyeleri de sıralama ve seviyelere geri dönerdi. Bakiyeyi sıfırlamak ikinci sorunu çözmez,
ayrıca bir yolu unutmak yeter; duvarın hiç kalkmaması unutulacak bir şey bırakmaz. Gerçek hesap isteyen kişi bu hesabı siler,
yenisini açar. Aynı hesap sonra yeniden test hesabı yapılabilir.

## Kayıt

`crew_devices` (telefon, gerekçe, kim, ne zaman, ne zaman kalktı) ve `crew_accounts` (rol, gerekçe, kim, ne zaman; satır silinmez).
Her işlem kişinin yaptırım kaydına da yazılır (`sanction_audit_logs`: `crew_device_on`, `crew_device_off`, `crew_account`,
`crew_role`, `crew_end`; paneldeki kişiyle).

## Bilinen sınırlar

- Yörünge'de test hesabı, o an süren turun oyuncu tablosunda gerçek oyunculara görünür. Ödül kişi başına hesaplandığı için
  kimsenin kazancını değiştirmez; oyun raporlarına girmez.
- Rüzgâr Gülü'nde ([`RUZGAR.md`](RUZGAR.md)) test hesaplarının JACKPOT'u gerçek oyuncularınkinden ayrıdır; ödülü yalnız başka
  bir test hesabına gönderebilir.
- Sunucu yükü grafiği (makinenin kendi ölçümü), duyuru ve giriş ekranı görüntülenme sayıları herkesi sayar.
- Hesap test hesabı olmadan önce aldığı görev ya da hoş geldin jetonu finans paneline gitmişti; test sırasında harcaması gitmez.
  Paneldeki "dolaşımdaki jeton" o kadar yüksek kalır; gelir ve gider değişmez.
- **Test jetonu yok.** Panelden test hesabına jeton yükleme yolu bilerek eklenmedi (konuşulmadı). Yönetim yüklemesi Coins Bank
  stokundan satış olarak yazıldığı için duvar onu da durdurur. Hoş geldin jetonu telefonda yalnız ilk hesaba verilir; geriye
  görev ve giriş ödülleri kalır.
- Oda açmak Cömertlik seviyesi ister; test hesabına panelden oda açma izni verilir (kişiye özel izin).
- Test ajansının komisyonu 0 görünür: gelirleri hesaba katılmaz.
- Test hesabıyla gerçek satın alma reddedilir. Google teslim edilmeyen alımı 3 gün içinde kendi iade eder, Apple etmez:
  iPhone'da test hesabıyla satın alma deneme.
