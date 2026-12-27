# Çarşı ve Çantam

Sahibin isteği (17 Kasım): Çarşı (mağaza) sattığımız her şeyin olduğu yer. Çarşı'dan alınan her şey kişinin kendi
çantasına, **Çantam**'a gider. Çantam'a ayrıca etkinliklerden ve uygulamadaki başka işlerden kazanılan çerçeve, giriş
efekti, sohbet balonu, ses dalgası gibi eşyalar da gelir.

Sahibin kararları:

- **Binek kalktı** (23 Aralık 2026: "binek ve giriş efekti aynı şey, iki farklı isme gerek yok"): tek ad **Giriş efekti**.
  Profilde, Çarşı'da, Çantam'da ve panelde binek yok; Rütbe haklarında yerinde Giriş efekti var. Sunucu eski üç bineği (hepsi satış dışı, kimsede
  yok) yalnız eski sürümler için katalogda tutar: eski uygulama listede bulamadığı ürünü satışta gösterir.
- **Çantam'ın yeri:** Profil › Çantam, ayrı bir ekran.
- **Kırmızı nokta** (sahipler, 23 Aralık 2026): Ben › Çantam'daki nokta yalnız Çantam'a son bakıştan sonra yeni bir eşya
  ya da hediye geldiyse yanar, Çantam açılınca söner (`lib/bag-seen`; görülenler hesap hesap telefonda durur, ilk okuma
  görülmüş sayılır). Ben öne gelince çanta en çok dakikada bir okunur.
- **Çantam'a ne gelir:** Çarşı'dan alınanlar, yetkili hediyesi, etkinlik ödülü, görev ödülü, seviye ve VIP ödülü.

Yapılış sırası: 1) Çantam, Çarşı ve ortak ödül yolu, 2) seviye ve VIP ödülleri, 3) etkinlik ödülleri, 4) görev
ödülleri (hepsi yapıldı).

## Uygulamada

- **Çarşı** (önceki adı Mağaza): sekmeler Çerçeveler, Giriş efektleri, Sohbet balonları, Ses dalgaları…
- **Çerçeve önizlemesi** (Güncelleme 7, `app/src/components/frame-preview.tsx`): Çerçeveler sekmesinde kartın
  "Önizle" düğmesi ya da çerçevenin resmi bir sayfa açar; çerçeve kişinin kendi fotoğrafıyla üç şekilde görünür:
  - **büyük**: hareketli çerçeve oynar ("Hareketi azalt" ve "Düşük veri modu" açıkken durur, odadaki gibi);
  - **odada mikrofonda**: odanın kendi ölçüleriyle (bu telefonda on mikrofonlu dolu bir odanın koltuğu, koltuğun
    hücresi; `lib/frame-preview`, `lib/seat-cell`), adı koyu kapsülde, yanında boş koltuklar. Geniş bir çerçeve
    koltukta küçülür; burada da öyle görünür, yani başkalarının mikrofonda göreceği budur;
  - **profilde**: profil başlığındaki boyda.

  Uygulamanın çerçeveleri, panelden eklenenler (`frameArtOf`), çizimle yapılanlar ve renk halkaları odadaki aynı yoldan
  (`FramedAvatar`) çizilir; VIP rozeti de görünür. Altındaki düğme Çarşı'nınki: fiyat (onay sorulur, gösterilen fiyat
  gider), Kullan / Çıkar ya da VIP kilidi. Önizleme hiçbir şey satın almaz, takmaz, sunucuya bir şey göndermez. Eski
  APK'lar kartın küçük resmini gösterir.
- **Çantam** (Profil › Çantam): sekmeler **Hediyeler**, **Çerçeveler**, **Giriş efektleri**,
  **Sohbet balonları**, **Ses dalgaları**. Her eşyada:
  - ne kadar kaldığı: "Kalıcı", "12 gün kaldı", "Bugün bitiyor";
  - nereden geldiği: "Çarşı", "Yetkili hediyesi", "Seviye ödülü · VIP 5", "Etkinlik ödülü · (etkinliğin adı)",
    "Görev ödülü";
  - **Kullan** / **Çıkar**: Çarşı'dakiyle aynı yere takılır.

  Hediyeler sekmesi görev ve ödüllerden gelen ücretsiz hediyelerdir; bir odada hediye panelindeki çanta simgesinden
  (3B çanta, üstünde kaç çeşit hediye olduğu yazar) gönderilir. Eski APK'larda bu raf hâlâ "Çantam" yazısıyla görünür. Boş sekmede "Çarşı'ya git" düğmesi çıkar.
- Çantam sunucudan okunur: girişte ve Çantam her açıldığında. Önceden uygulama sahip olunan eşyaları yalnız kendi
  telefonunda tutuyordu; başka telefonda alınan ya da yetkilinin verdiği eşya görünmüyordu. Artık sunucudaki her eşya
  telefonun listesine de eklenir; Çarşı ve odalar onları tanır.
- **Süresi biten eşya** (20 Aralık 2026): telefondaki sahiplik listesi sunucununkiyle aynı olur; süresi biten, geri alınan
  ya da rolü biten eşya listeden düşer, Çarşı'da yeniden fiyatıyla satılır ve yeni süresi alındığı an başlar. Takılıysa
  çıkar. Liste girişte, Çarşı ve Çantam her açıldığında, bir eşyanın süresi uygulama açıkken bittiğinde (`lib/live/bag`
  `watchEnds`) ve sunucu "sende yok" dediğinde okunur. Cevabı bekleyen satın alma ve eski özel ID'ler düşmez. Önceden
  telefon yalnız ekliyordu: biten eşya Çarşı'da "Kullan" kalıyor, yeniden alınamıyordu. **1.2.7 (1039) ve öncesi böyle
  kalır**; sunucu liste göndererek bunu düzeltemez (o sürümler hiç silmez), yeni sürüm gerekir.
- Ödül eşyası kendiliğinden takılmaz: Çantam'a gelir, kişi "Kullan" der.

## Sunucuda: tek ödül yolu

Bütün kaynaklar aynı yoldan verir (`economy.mjs` `grantReward`):

- Ücretsizdir (fiyat 0); `entitlements` satırı olarak yazılır, kaynağı (`source`: `event`, `task`, `level`) ve
  nereden geldiğinin kısa adıyla (`origin`, en çok 60 harf: "VIP 5", etkinliğin adı).
- Her ödülün bir kimliği var (`ref`); aynı ödül bir kişiye iki kez verilmez (aynı anda iki istek gelse de).
- Süreli eşya kişide zaten varsa süresi uzar (gün eklenir; bugünden en fazla 365 gün ileri). Süresiz eşya zaten
  varsa yeniden verilmez.
- Verilebilen eşyalar: çerçeve, giriş efekti, sohbet balonu, ses dalgası (ileride mikrofon efekti ve çıkartma
  paketi de olabilir). Jeton, elmas ya da para ödül olarak bu yoldan verilmez.
- `GET /api/economy` her eşyanın kaynağını (`source`) ve varsa `origin`'ini gönderir. Eski APK bu alanları görmez.

## Seviye ve VIP ödülleri

Panelde **Seviye ve VIP › Seviye ve görev ödülleri** (yetki: `app.levels`, Seviyeler ve VIP ile aynı).

VIP 1–10'un hazır ödülleri (her seviyenin çerçevesi, balonu ve giriş efekti) sunucu tarafından bir kez eklendi: [`VIP_SETI.md`](VIP_SETI.md).

- Bir ödül: seviye sistemi (VIP, Cömertlik ya da Yankı), seviye, eşya ve isteğe bağlı gün (boş: eşyanın Çarşı'daki
  süresi; Çarşı'da süresiz olan eşyaya gün verilmez). Bir seviyeye birden çok eşya konabilir.
- **Ne zaman verilir:** kişinin çantası okununca (uygulamayı açınca, Çantam'ı açınca). O seviyede ya da üstünde olan
  herkes alır; **ödül eklendiğinde seviyeyi çoktan geçmiş olanlar da** bir sonraki açışta alır. Örneğin "VIP 1 →
  çerçeve" eklenirse VIP'i olan herkes alır.
- Her kişi bir ödülü **bir kez** alır. Seviyesi düşüp yeniden çıkan ikinci kez almaz; seviye düşünce ödül geri
  alınmaz. Eşyayı zaten süresiz olarak elinde tutan kişiye yeniden verilmez (panelde "verilen" sayısına girmez).
- **VIP seviyesi düşünce** (sahipler, 16 Aralık 2026): eşya Çantam'da kalır, ama VIP seviyesi yetmeyen eşya (mağazanın
  VIP eşyası, VIP seti) takılıysa çıkarılır, "VIP N gerekli" diye kilitli görünür ve takılamaz; başkaları da görmez.
  Seviye geri gelince yeniden takılır. Abonelik VIP 1 sayılır. Ayrıntı: [`SUNUCU.md`](SUNUCU.md) › VIP düşüşü.
  Kural eşya nereden gelirse gelsin aynı (sahipler, 16 Aralık 2026): Mağaza hediyesi, yetkili, etkinlik ile gelen VIP
  eşyası da satın alınan gibi seviyesi yetmeyince takılamaz. Hediye etmek yine serbest (alıcının VIP olması gerekmez),
  yalnız takmak seviye ister.
- **Kaldırma:** kaldırılan ödülü bundan sonra kimse almaz; verilmiş olanlar çantalarda kalır. Gerekirse tek tek
  **Hediye ve mağaza › Mağaza eşyaları (kişiye)** sayfasından geri alınır.
- Panel her ödülün kaç kişiye verildiğini gösterir. Ekleme ve kaldırma uygulamanın denetim kaydına yazılır
  (`level_reward.create`, `level_reward.delete`; panelde `app.level-rewards`).
- **Mağaza eşyaları (kişiye)** sayfası artık her eşyanın nereden geldiğini de yazar (satın aldı, yönetim verdi,
  seviye ödülü · VIP 5, etkinlik ödülü, görev ödülü).

## Etkinlik ödülleri

Panelde **Duyuru ve etkinlik › Etkinlikler** › etkinliğin satırında **Ödül** (yetki: `app.events`). Etkinlik sürerken
odaya giren herkes, etkinlik bitince eşyayı Çantam'ında bulur ("Etkinlik ödülü · etkinliğin adı"), bir kez. Oda sahibi
ödül bağlayamaz. Ayrıntı: [`ETKINLIK_MERKEZI.md`](ETKINLIK_MERKEZI.md) › Katılım ödülü.

## Görev ödülleri

Panelde **Seviye ve VIP › Seviye ve görev ödülleri** › **Görev** sekmesi (yetki: `app.levels`).

- Sunucuda sayılan tek görev bugün günlük **"1 görüntülü arama yap"** (diğer görevler telefonda sayılıyor; onlar
  sunucuya taşınınca bu listeye eklenir).
- Görevi tamamlayıp ödülünü alan, jeton ödülü ve çanta hediyesiyle birlikte eşyayı da Çantam'ında bulur ("Görev
  ödülü · Günlük görüntülü arama"). Görevler ekranında görevin satırında eşyanın adı görünür.
- Günlük görev her gün verir: süreli eşyanın günü her seferinde eklenir. **1 gün önerilir**: görevi her gün yapan
  eşyayı hep kullanır, bırakınca biter. Süresiz eşya bir kez verilir.
- Aynı gün ikinci kez alınmaz. Kaldırılan ödül bundan sonra verilmez; verilmiş olanlar kalır.

## Ajans rol hediyeleri

Panelde **Seviye ve VIP › Seviye ve görev ödülleri** › **Ajans rolleri** sekmesi (yetki: `app.levels`; sunucuda
`role-gifts.mjs`, göç `253_role_gifts.sql`). Sahipler 13 Aralık 2026'da istedi.

- Üç rol var: **Ajans sahibi** (onaylı ya da askıdaki ajansın sahibi), **Ajans ekibi** (ajansın Ekip sekmesindekiler),
  **Ajans asistanı** (asistanlığı kabul etmiş olanlar; bekleyen teklif saymaz).
- Bir role eşya bağlanınca o roldeki herkesin Çantam'ına **süresiz ve ücretsiz** düşer (mağazada süreli olsa da);
  role sonradan gelen de birkaç saniye içinde kendiliğinden alır. Bildirim gelir: "Ajans sahibi olduğun için … hediye
  edildi!". Çantam'da "Yetkili hediyesi · Ajans sahibi" yazar (her APK bu kaynağı tanır; güncelleme gerekmez).
- Aynı eşya iki kez verilmez: iki rolü aynı eşyayı veren kişi bir tane alır; eşyaya başka yoldan süresiz sahip olan
  (yetkili hediyesi gibi) almaz, rolü bitince de onunki alınmaz.
- **Rol bitince** (ajans kapanır ya da reddedilir, sahibi değişir, ekipten çıkarılır, asistanlık biter) o rolün verdiği
  eşya çantadan çıkar ve takılıysa çıkarılır (odadaysa oradakiler de hemen görür); kişinin başka bir rolü aynı eşyayı veriyorsa kalır. Ajans askıya alınınca
  eşya kalır. Role yeniden gelen yeniden alır.
- Kural kaldırılınca o rolde olanların çantasından da çıkar.
- Nasıl çalışır: rol tablolarındaki her değişiklik (hangi yoldan olursa olsun) veritabanı tetikleyicisiyle kişiyi
  `role_gift_queue`'ya koyar; sunucu 5 saniyede bir sıradakilerin çantasını rolleriyle eşitler (`ROLE_GIFT_SWEEP_MS`).
- İlk kurallar göçle geldi: AjansSahibi1 ve AjansSahibi2 ajans sahiplerine, Asistan ekip ve asistanlara (yalnız bu
  üç eşya canlıdaki adlarıyla varsa). Göç o an roldeki herkesi sıraya koyar; sunucu açılınca dağıtılır.

## Mağaza hediyesi

Mağazadaki bir eşyayı başkası için almak (`POST /api/shop/gift`, Aralık 2026). Eşya alıcının Çantam'ına gider.

- **Uygulamada:** Mağaza'da hediye edilebilen her kartın sol üst köşesinde küçük bir 🎁 var (sağ üstte "Kullanılıyor"
  durur, kartın boyu ve fiyat düğmesi değişmez). 🎁 bir alt pencere açar: **Son sohbetler** (en yeni sohbet önce),
  **Odadakiler** (bir odadayken), **ID ile** (8 ya da 12 haneli uygulama ID'si; kişi gösterilir, sonra seçilir); süre
  paketleri (7g / 15g / 30g…), isteğe bağlı kısa not (en çok 60 harf), "🎁 Hediye et · <fiyat>" ve bir onay.
  Profilde (sağ üstteki 🎁) ve odadaki kişi kartında (Profil'in yanındaki **Mağaza**) "Mağazadan hediye et" kısayolu
  mağazayı o kişi seçili açar (`/magaza?hediye=<kişi>`).
- **Alıcı:** reddedemez. Bildirim ve push gelir ("🎁 <gönderen> sana hediye gönderdi", Çantam'a götürür); DM
  gizliliği gönderene izin veriyorsa sohbete kart düşer: "Deniz sana 30 günlük Parıltı hediye etti 🎁", not altında,
  "Çantamda gör". Çantam'da kaynağı "Hediye · <gönderenin adı>". Eşya kendiliğinden takılmaz. Zaten süreli sahipse
  süresi uzar; kalıcı sahipse gönderilmez (`409 owned`, jeton düşmez).
- **Para:** gönderenin jetonu (önce ödül jetonu, kendi alımında olduğu gibi) düşer; defterde karşı taraf yok.
  **Alıcıya hiçbir şekilde kazanç yazılmaz**: elmas, Yankı, ajans ya da yayıncı geliri, ilişki (İDP) puanı yok
  (sahiplerin kararı: "çantasına hediye gidecek, kullanacak"). Gönderenin Cömertlik puanı normal mağaza harcaması gibi
  sayılır. Eşya silinir ya da mağaza alımı iade edilirse kullanılmayan kısmın jetonu **gönderene** döner, eşya alıcıdan
  geri alınır.
- **Hangi eşyalar:** çerçeve, giriş efekti, sohbet balonu, ses dalgası. Hediye edilmez: Rütbe (VIP ayrıcalığı),
  özel ID, koltuk rengi, çıkartma paketi, ücretsiz eşya, satışta olmayan eşya (seviye ödülleri, Kademe eşyaları, doğum
  günü eşyaları: hepsi yalnız verilir, satın alınmaz) ve panelde **Hediye edilebilir** kapalı olan eşya.
- **Kilitler:** VIP mağaza kilidi (`minVip`) **gönderene** bakar: o VIP seviyesindeki kişi hediye edebilir, alıcının
  VIP'i aranmaz ve alıcı takabilir. Mağaza eşyalarında başka kilit alanı yok.
- **Kurallar:** kendine, engellediği ya da onu engelleyen kişiye, silinmiş hesaba gönderilemez. Not iletişim
  filtresinden geçer; DM'den susturulan kişi not yazamaz.
- **Panel:** Mağaza'da eşya başına "Hediye edilebilir" anahtarı (varsayılan açık), satış raporu Kendine / Hediye
  ayrı (`GET /api/admin/shop/sales`), kişinin kaydında gönderdiği ve aldığı mağaza hediyeleri.
- **Eski APK:** hediye gönderemez. Aldığı hediyeyi Çantam'ı olan eski sürüm "Çarşı" kaynağıyla gösterir; sohbette kart
  yerine metni görür. Yeni katalog alanı `noGift` eski uygulamada okunmaz.
- **Veri:** `entitlements.source = 'gift'`, `giver` (ödeyen), `note`; istek kimliği `gift:<gönderen>:<ref>`. Kişinin
  veri kopyasında aldıklarının notu ve gönderdikleri (`shopGiftsGiven`, alıcısız). Göç: `260_shop_gifts.sql`.

## Eski APK'lar

- VIP düşüşü: eski APK Çantam'da kilidi göstermez; "Kullan"a basınca sunucu reddeder (eşya takılmaz, telefonda takılı
  görünebilir ama başkaları görmez). Düşen kişinin eşyasını eski APK'lı kişiler de görmez (görünüş sunucudan gelir).

- Eski uygulamada Çantam ekranı yok; Mağaza'sında Binek sekmesi durur, "Mağaza" adıyla.
- Görev ödülü eski APK'da da verilir (görevin ödülünü aldığında); eski APK eşyayı göstermez.
- Eski uygulama çantayı sunucudan okumaz, bu yüzden seviye ödüllerini güncelleyince alır. Etkinlik ödülü eski APK'da
  da verilir (etkinlik bitince sunucu verir); eski APK onu göstermez, güncelleyince Çantam'da görünür. Yetkilinin verdiği eşyayı
  da (önceden olduğu gibi) "sahip" göstermez; yeni APK gösterir.

## Veri

- `level_rewards` (ödüller; silinen satır geçmiş için kalır, `deleted_at`) ve `level_reward_claims` (kim hangi
  ödülü aldı ya da alamadı). İkisi de kişinin veri kopyasına girmez; verilen eşya zaten `entitlements` ile girer
  (`my-data.mjs`, kaynağı ve `origin`'iyle).
- Etkinlik ödülü `events` satırında (`reward_sku`, `reward_days`, kim bağladı, kaç kişiye verildi); verilen eşya
  `entitlements`'ta `event:<etkinlik>` kimliğiyle.
- `task_rewards` (görev ödülleri; silinen satır kalır). Verilen eşya `entitlements`'ta `task:<günün kimliği>:<ödül>`
  kimliğiyle.
- `role_gifts` (ajans rol hediyeleri; silinen satır kalır) ve `role_gift_queue` (çantası eşitlenecek kişiler, saniyeler
  içinde boşalır). Verilen eşya `entitlements`'ta `source = 'role'`, `role:<eşya>:<kaçıncı>` kimliğiyle; geri alınan
  `revoked_why = 'rol bitti'`.
- Göç: `085_bag_rewards.sql`, `086_event_rewards.sql`, `087_task_rewards.sql`, `253_role_gifts.sql`.
