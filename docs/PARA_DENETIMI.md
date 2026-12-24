# Para denetimi: para doğru yazılıyor mu, kaybolur mu

Tarih: 15 Kasım 2026. Uygulamada jeton, elmas ya da oyun jetonu hareket ettiren her yer tek tek çıkarıldı. Toplam 40'tan
fazla yol var: hediye, satın alma, iade, bağ, çanta, oyun, Jeton Noktası, para çekme, ajans, davet ve diğerleri.
Bunların hepsi otomatik testlerle denendi.

## Kısaca

- **Para kaybolmuyor ve yoktan oluşmuyor.** Bütün bakiye değişiklikleri tek bir yerden geçiyor
  (`server/api/core.mjs` `move`) ve her biri değiştirilemez bir kayıt defteri satırı bırakıyor. Testlerde bunun
  dışında değişen tek bir bakiye çıkmadı.
- **Ama gerçek açıklar ve hatalar bulundu:** 2 açık kapatıldı, 3 hata düzeltildi (aşağıda). Kalan işler ve sizden
  gereken kararlar en sonda.
- **Artık sürekli denetleniyor:**
  - Her otomatik testin sonunda para denetimi çalışıyor. Sunucunun 794 testi aynı zamanda birer para testi.
  - Canlı sunucuda saatte bir çalışıyor. Bir tutarsızlık bulursa sunucunun sağlık kontrolü kırmızıya döner ve GitHub
    size e-posta atar.

## Ödeme güvenliği (12 Aralık 2026)

Amaç: yanlış bir panel ayarı, yanlış bir kur ya da bir yazılım hatası hiçbir durumda gerçek paranın çıkmasına yol
açmasın. Para uygulamadan dört yerden çıkıyor: ekibin ödediği **para çekme**, ekibin ödediği **ajans ödemesi**,
yayıncının **Jeton Noktası'na elmas bozdurması** ve ajans sahibinin **hak edişi Jeton Noktası'na aktarması**. Dördü de
artık aşağıdaki korumalardan geçiyor. Hepsi sunucuda; uygulama ya da panel atlatamaz (`server/api/finance-guard.mjs`).

**1. Kuruş hesabı (`money-math.mjs`)**
- Elmas → USD → TL ve jeton hesapları artık tam sayılarla yapılıyor; yuvarlama yalnız sonda, bir kez.
- Eski hesap binlerce tutarda 1 kuruş ya da 1 cent **eksik** çıkarıyordu (hep kullanıcının aleyhine): 10.030 elmas
  10,02 $ yazılıyordu (doğrusu 10,03 $), 10,03 $ × 49,50 kur 496,48 TL çıkıyordu (doğrusu 496,49 TL), 285 elmaslık
  ajans kazancı 0,28 $ sayılıyordu (doğrusu 0,29 $). Düzeldi; bu yüzden bazı ödemeler 1 kuruş artabilir.
- Talebin USD'si elmas değeriyle birlikte saklanıyor (`per_usd`), denetim aynı hesabı yeniden yapabiliyor.
- Kural: talep açılırken elmas USD'ye **aşağı** yuvarlanır (kullanıcının gördüğü tutar), ödemede TL kuruşa **yarım
  yukarı** yuvarlanır (havaleye yazılan tutar).

**2. Mantıksız oran kaydedilemez** (önceden de vardı, korundu): kur 30–100 TL, bir kayıtta en çok %10; elmas değeri bir
kayıtta en çok %25; jeton değeri %50; üç ondalık reddedilir; Çevir'in elmas başına 0,9 jetonu geçmesine yol açan ayarlar
birlikte reddedilir. **Yeni:** Şanslı hediyenin olasılık tablosu ortalamada fiyatın %95'inden fazlasını geri
ödeyemez (ödül jetonu ve alıcı payı birlikte). Önceden panelden "her gönderim ×2" gibi bir tablo kaydedilebiliyordu; bu
her gönderimde yoktan jeton, o jeton da hediye ve çekimle gerçek para üretirdi. Hazır paketler %75 civarında.

**3. Çift onay (kritik finans ayarları)**
- Kur, elmas değeri, jeton değeri, toptan fiyat, yayıncı bonusu, paket ve kampanya ayarlarının her değişikliği; çekim
  sınırlarının, günlük ödeme tavanının, inceleme eşiklerinin, hoş geldin ve davet jetonunun **gevşetilmesi**; iki kişili
  onayın ya da yüz doğrulaması şartının kapatılması artık **iki yönetici** ister.
- İlk kaydeden "öneri" bırakır (24 saat geçerli). Başka bir yönetici **aynı değişikliği kaydedince** ya da öneriyi
  onaylayınca uygulanır. Bugünkü panelle de çalışır: ikinci yönetici aynı değeri girip kaydeder.
- Kimse kendi önerisini onaylayamaz; panelde aynı kişiye kayıtlı uygulama hesabı da onaylayamaz. Arada ayar başka
  türlü değiştiyse öneri geçersiz olur.
- Sınırı **düşürmek** (sıkılaştırmak) tek kişiyle hemen olur: acil durumda beklenmez.
- Tek kişilik ekip için Süper yönetici kapatabilir (Canlı ayarlar › Ödeme güvenliği › Kritik finans ayarlarında çift
  onay); kapatılınca bütün yöneticilere bildirim gider ve finans kaydına yazılır.

**4. Limitler** (sahiplerin kararı, 12 Aralık 2026: para yüklemede sınır yok, kontrol para çekmede; jeton satın alma,
web mağazası, Jeton Noktası'ndan jeton alma ve yönetim yüklemesi sınırsız)
- İşlem başına ve haftalık (önceden vardı), **günlük** (yeni: bir kişi bir günde çekim ve bozdurma ile birlikte en çok
  5.000.000 elmas), **hesap bazlı** (yeni: bir hesaba daha düşük sınır, tamamen durdurma ya da her işlemini incelemeye
  alma; süreli olabilir) ve **platformun günlük ödeme tavanı** (yeni: ekibin bir günde ödemeye alabileceği toplam,
  varsayılan 25.000 USD; dolunca o gün yenisi ödemeye alınamaz).

**5. Olağan dışı işlemler otomatik durur, yöneticiler duyar**
- 300 USD ve üstü çekim talebinde şu işaretlerden biri varsa talep açılır ama **incelemeye** alınır: hesap 7 günden
  yeni; son 24 saatin elması önceki 30 günün günlük ortalamasının 5 katından fazla; son 30 günün hediye elmasının %95'i
  tek kişiden. Ekip talebe bakıp nedenini yazmadan ödemeye alamaz; parayı yine başka bir yetkili onaylar.
- Aynı işaretlerle Jeton Noktası'na anında bozdurma **reddedilir** (orada önce bakan kimse yok); kişi Para Çek ile
  talep açabilir. Ajansın ilk büyük ödemesi ya da en büyük ödemesinin 5 katı da incelemeye alınır.
- Bir hesaba bir saatte 5.000.000 elmastan fazla gelirse hesabın nakde çevirmesi 7 gün incelemeye alınır.
- Her birinde yöneticilere bildirim gider; sağlık kontrolünde `payout_review` uyarısı çıkar (GitHub e-postası).
- Eşiklerin hepsi Canlı ayarlar › Ödeme güvenliği'nden değişir; gevşetmek çift onay ister.

**6. Ödemeden önce bağımsız doğrulama**
- Ödemeye alırken ve ödendi işaretlerken sunucu, o kişinin kayıtlarını saatlik denetimden bağımsız olarak yeniden
  kontrol ediyor: bakiye son kayıtla aynı ve eksi değil; son 35 günün elmas kayıtları zincir halinde tutuyor; her çekim
  talebi tuttuğu elması tutuyor; aldığı hediye, ücretli mesaj ve arama, özel albüm elmasları tam; hesaba aktarılan ajans
  hak edişleri ödenmiş bir ödemeyle aynı.
- Ajans ödemesinde: talebin ayırdığı kazançlar o ajansın ve toplamı tutuyor; her komisyon kaynak gelirle (hediye) ve
  oranla tam tutuyor; geri almalar geri aldığı tutar kadar.
- Tutmazsa ödenmez; kişinin nakde çevirmesi kapanır ve yöneticiler duyar. Zorla geçilemez, önce incelenmeli.

**7. Acil durdurma (circuit breaker)**
- Saatlik para denetimi bir tutarsızlık bulunca **bütün ödemeler kendiliğinden durur**: çekim ödemeye alınamaz ve
  ödendi işaretlenemez, ajans ödemesi onaylanamaz ve ödenemez, Jeton Noktası'na bozdurma ve aktarma yapılamaz.
- Bir saatte 15 ya da daha fazla inceleme ya da hesap durdurma olursa da açılır (saldırı ya da hata). Her yönetici elle de açabilir.
- Açıkken talep açılabilir (elmas yalnız tutulur), ret ve iptal çalışır: kimsenin parası kaybolmaz.
- Yalnız **Süper yönetici** kaldırır, nedenini yazarak; para denetimi hâlâ tutarsızlık buluyorsa ancak "zorla".

**8. Değiştirilemez finans kaydı (`finance_log`)**
- Her finans ayarı değişikliği (eski ve yeni değer, öneren, onaylayan, zaman), ödemeye alma, ödeme, ret, inceleme,
  acil durdurma, hesap limiti ve Jeton Noktası satışı yazılıyor.
- Satırlar değiştirilemez ve silinemez. Her satır bir öncekinin özetini (sha256) taşıyor: veritabanında elle bir satır
  değiştirilse ya da silinse zincir bozulur ve saatlik denetim bulur.

**9. Mutabakat (saatlik denetime eklenen kurallar)**

| Kural | Ne demek |
| --- | --- |
| wdmath | Her çekim talebinin USD'si elmas ve elmas değeriyle, ödenen TL'si USD ve kurla tam tutuyor |
| paymath | Ekibin ödediği her ajans ödemesinin TL'si USD ve kurla tam tutuyor |
| commissions | Her ajans komisyonunun tabanı kaynak gelirin elması, payı taban × oran, havuz sınırını geçmiyor, ajansa yazılan pay bu |
| financelog | Finans kaydının zinciri bozulmamış |

Eski kayıtlar (bu sürümden önce, eski hesapla ödenmiş olanlar) canlı izlemeye ve acil durdurmaya girmiyor; **geçmiş
denetimi** onları da tarar.

**10. Geçmiş denetimi**: yönetici istediği an bütün kuralları baştan beri bütün kayıtlarda çalıştırır
(`POST /api/admin/finance/audit`), sonuç saklanır. Hiçbir kaydı değiştirmez ya da silmez; yanlış bulunan bir kayıt ancak
yeni bir düzeltme kaydıyla (ters kayıt) düzeltilir.

**Yedek:** her kurulumdan önce canlı veritabanının yedeği alınıyor; yedek alınamazsa kurulum duruyor (`server.yml`,
önceden vardı). Bu sürüm hiçbir bakiyeyi ya da eski kaydı değiştirmiyor; yalnız yeni tablolar ve sütunlar ekliyor.

**Testler:** `test/finance-guard.test.mjs` (hatalı kur, çift onay, aşırı tutar, günlük sınır, aynı anda çekim, mükerrer
ödeme, inceleme, günlük tavan, acil durdurma, finans kaydı, geçmiş denetimi), `test/finance-breaker.test.mjs` (bozulan
bakiye ödemeyi durdurur, para denetimi bütün ödemeleri durdurur, elle değiştirilen finans kaydı bulunur, saatlik elmas
artışı), `test/money-math.test.mjs` (kuruş hesabı yüz binlerce tutarda, Şanslı hediye sınırı).

**Panel (ayrı depo):** bugünkü panelle çalışan kısım: çift onay (aynı değişikliği ikinci yönetici kaydeder) ve
incelemedeki çekim talebi (panel "Yine de ödemeye başla" penceresini açar, nedeni yazılır). Panelde henüz sayfası
olmayanlar: acil durdurma, hesap limitleri, finans kaydı, geçmiş denetimi ve incelemedeki **ajans** ödemesinin
onayı. Bunlar için panelde sayfa gerekiyor.

### Payoneer ile ödeme (16 Aralık 2026)

Para çekme ve ajans ödemeleri Payoneer ile de gönderilebilir ([`PAYONEER.md`](PAYONEER.md)). Kurallar elle
ödemeyle aynıdır: önce başlatılır ya da onaylanır, iki kişili onay ve Ödendi'nin bütün kontrolleri geçerlidir. Bir
gönderim önce kaydedilir, sonra Payoneer'e sorulur. Bir talebin aynı anda tek gönderimi olabilir. Talebi yalnız
Payoneer'in kendi durumu ödendi yapar; bildirimin içeriğine bakılmaz. Her adım finans kaydına yazılır
(`withdrawal.payoneer_send`, `…_paid`, `…_failed`, `…_cancelled`; ajansta `agency_payout.…`).

## Denetimin baktığı kurallar (`server/api/money-check.mjs`)

| Kural | Ne demek |
| --- | --- |
| Bakiye | Her hesabın jetonu, elması ve oyun jetonu, kayıt defterindeki son satırla aynı |
| Zincir | Her satırın bakiyesi = bir önceki satırın bakiyesi + bu satırın tutarı. Araya satır sokulamaz, satır silinemez |
| Partiler | Her hesabın jetonu, nereden geldiği bilinen jeton partilerinin toplamına eşit |
| Hareket | Her jeton satırı hangi partiden geldiğini yazıyor ve tutar tutuyor |
| Kilit | Kilitli elmas, hesaptaki elmastan fazla değil |
| Yazılmayan kazanç | Doğrulamasız yayıncıya yazılmayan her kazançta (`unpaid_earnings`) elmas satırı ve ajans komisyonu yok; bir kazanç ya tam yazılır ya hiç (24 Aralık 2026, [`YAYINCI_KURALLARI.md`](YAYINCI_KURALLARI.md)) |
| Hediye | Her hediyede alıcıya tam tutarda elmas geçti (ya da yazılmayan kazanç kaydı var). Anında ödenen hediyede gönderenden tam tutarda jeton düştü |
| Ücretli | Her ücretli mesajda ve arama dakikasında ödenen jeton, kazanılan (ya da yazılmayan) elmasa eşit |
| Özel albüm | Her açılan özel albümde açandan fiyat kadar jeton düştü, yayıncıya aynı tutarda elmas geçti |

## Nasıl denetleniyor

1. **Her testten sonra:** Her test dosyası kendi boş veritabanında çalışıyor. Dosya bitince denetim, testlerin
   bıraktığı bütün parayı kontrol ediyor (`server/api/test/harness.mjs`). Böylece yeni yazılan her test de kendiliğinden
   bir para testi oluyor.
2. **Aynı anda rastgele işlem (`test/money-fuzz.test.mjs`):**
   - 10 kişi ve bir Jeton Noktası, 8'er 8'er aynı anda 500 rastgele para işlemi yapıyor: yükleme, satın alma, hediye,
     Çevir, bağ, çanta, mağaza, oyun, Jeton Noktası satışı, elmas bozdurma, iade.
   - Ücretli arama ve Hemen Tanış da karışımda (Aralık 2026): katılma, bekleyenin tam eşleşirken çıkışı, az önce
     eşleşenin çıkışı ve 10 saniyeyi geçmiş ücretli eşleşmeden 12. saniyeden önce çıkış (çıkış ilk dakikayı keser).
     Test, bu çıkışın dakikayı gerçekten kestiğini görene kadar dener; hiç göremezse başarısız olur.
   - İşlemlerin onda biri aynı anda iki kez gönderiliyor (çift dokunma ya da yeniden deneme gibi).
   - Her işlem türü en az bir kez gerçekten geçmeli. Başka bir işlemi bekleyen tür (bağ bitirme: istek ve kabul; çekim
     reddi: talep) bunu `after` ile söyler; eksik kalırsa test önce onları gönderir, iş şansa kalmaz.
   - Hiçbiri sunucu hatası vermemeli ve sonunda para denetiminden geçmeli.
   - Düzeltmelerden sonra 1500 işlemlik 13 tur daha çalıştırıldı, toplam yaklaşık 20.000 işlem. Hiç hata çıkmadı,
     para tuttu.
3. **Canlıda:**
   - Saatte bir arka planda çalışıyor (`MONEY_CHECK_MIN`, varsayılan 60). Sorun bulursa `/api/health`'te
     `money_mismatch` görünür ve uptime kontrolü e-posta atar.
   - Yönetici ya da panel denetimi istediği an çalıştırabilir: `GET /api/admin/money-check`.
   - Canlı sunucu, test sunucusu olduğu dönemin eski kayıtlarını değil, `071` geçişinden sonrasını izliyor. Eski
     kayıtlar istenirse `?all=1` ile denetlenir. Yayında temiz veritabanıyla başlanınca her şey izlenir.

## Bulunan ve düzeltilenler

1. **Ücretli arama bedavaya getirilebiliyordu (açık):**
   - Sunucu bir dakikanın ücretini, kimliği tahmin edilebilen bir kayıtla yazıyordu (`call-12-2`).
   - Arayan kişi bu kimliği önceden başka bir harcamada kullanırsa, 2. dakika ve sonrası hiç ücretlenmiyordu. Kazanan
     yayıncı da hiçbir şey alamıyordu.
   - Düzeltme: Sunucunun kendi kayıtları artık hiçbir isteğin kullanamayacağı bir biçimde yazılıyor (`call:12:2`).
     Aynı durum ücretli mesaj ve bağ kayıtlarında da düzeltildi.
   - Bunu deneyen bir test var.
2. **İade edilen jeton geri dönebiliyordu (açık):**
   - Biri jeton satın alıp bu jetonu bekleyen bir Bağ isteğine ya da açık bir Şanslı çantaya koyduktan sonra mağazadan
     parasını iade alırsa, iade bu bekleyen jetonları görmüyordu.
   - Sonuç: Bağ reddedilince ya da çanta açılmayınca jetonlar ona geri dönüyordu, yani hem parası hem jetonu oluyordu.
     Bağ kabul edilirse ya da çanta dağıtılırsa da karşı tarafa iade edilmiş paradan elmas geçiyordu.
   - Düzeltme: İade artık bekleyen bağ isteğini ve açık çantayı da kapatıyor. İade edilen kısım geri gelmiyor, temiz
     kısım sahibine dönüyor.
3. **İade ile hediye aynı anda kilitleniyordu (hata):**
   - Aynı kişilere aynı anda dokunan bir iade ile bir hediye, veritabanında birbirini bekleyip kilitleniyordu.
   - Kullanıcı "Sunucu hatası" görüyordu. Para kaybolmuyordu; işlem tamamen geri alınıyordu.
   - Düzeltme: İade, hesapları sunucunun geri kalanıyla aynı sırada kilitliyor. Kapattığı bağ isteğinin karşı
     tarafını da baştan kilitliyor, çünkü iade kaydında o kişinin adı geçiyor.
   - Bu hatayı aynı anda rastgele işlem testi iki ayrı biçimde buldu. İkincisi 8 turdan yalnız birinde çıkıyordu.
4. **Ajans asistanı payı geri alınınca kilit kalıyordu (hata):**
   - Pay geri alınınca o paya ait elmas kilidi kalkmıyordu. Asistanın çekebileceği elmas 7 güne kadar olduğundan az
     görünüyordu.
   - Düzeltme: Geri alınan payın kilidi de kalkıyor. Başkasının hediyesinden gelen kilitli elmas alınmıyor, çünkü o
     elmas hediyenin olası iadesini karşılıyor.
5. **Bazı kayıtlar hangi jeton partisinden düştüğünü yazmıyordu (eksik):**
   - İade ve davet ödülü geri alımı için geçerliydi. Artık yazıyor.
6. **Finans paneline gitmeyen para hareketleri (eksik):**
   - Ücretli mesajlar ve arama dakikaları, ödül jetonları (hoş geldin, davet, görev, aile sandığı) ve geri alınmaları,
     aile kurma, oda animasyonu, koltuk rengi, özel oda görseli ve Şanslı çantadan çıkan hediye elmasları panele hiç
     gitmiyordu.
   - Artık hepsi panelin zaten tanıdığı olay türleriyle gidiyor. Panelin kendi kodunda denendi: hepsi kabul edildi.

7. **Odada gönderilen hediye ve Şanslı hediye kilitlenebiliyordu (hata, 19 Kasım 2026):**
   - Odadaki hediye, oda sahibinin hesabını (oda puanı için) gönderen ve alandan sonra, sırasız kilitliyordu. Oda sahibi
     aynı anda o kişilerden birine hediye gönderince ikisi birbirini bekliyordu.
   - Şanslı gönderimi gönderenin aynı jeton partisine iki kez yazıyor (alıcının payı ve kalan). Veritabanı ikinci yazışta
     partinin satın alımını ve jetonu satan Jeton Noktası'nı yeniden denetliyor; aynı anda bir iade ya da Jeton Noktası
     satışı varsa kilitleniyordu.
   - Kullanıcı "Sunucu hatası" görüyordu, para kaymıyordu. Düzeltme: oda sahibi, satın alım ve satan hesap baştan,
     sunucunun geri kalanıyla aynı sırada kilitleniyor (`server/api/send-locks.mjs`).
   - Rastgele işlem testi Şanslı gönderimi (eski sayfanın fiyatı ve sürümü dahil) ve odada hediye eklenince buldu.
   - **İnceleme (20 Kasım 2026):** sahibi baştan kilitlemek yeni bir kilitlenme doğurdu: sahip, odadaki bir hediye
     sürerken anket açınca (mikrofon daveti, müzik, yasak, PK, odaya yeniden girme de) iki işlem birbirini bekliyordu ve
     biri "Sunucu hatası" alıyordu; odanın bütün hediyeleri de birbirini baştan sona bekliyordu (dolu bir odada hediye
     hızı yarıya indi, [`YUK_TESTI.md`](YUK_TESTI.md)). Düzeltme: hediye sahibin hesabına hiç dokunmuyor; oda XP'si
     hediye bitince ayrı bir adımla ekleniyor (`room-xp-add.mjs`, `103_room_xp_pending.sql`; çökme olursa dakikada bir
     süpürme ekler). Gönderen ve alan, yabancı anahtar denetimlerini bekletmeyen bir kilitle (`FOR NO KEY UPDATE`)
     alınıyor; Jeton Noktası yalnız denetimin istediği paylaşılan kilitle, böylece aynı Jeton Noktası'ndan almış iki
     kişi aynı anda Şanslı gönderince birbirini beklemiyor. Rastgele işlem testine sahibin anketleri, odada bağ
     hediyeleri, engeller ve gecenin kendiliğinden bitirdiği bağlar eklendi; test sonunda odadaki her hediyenin
     jetonunun sahibin oda XP'sine bir kez ve eksiksiz geçtiği de denetleniyor (`test/gift-locks.test.mjs`,
     `test/money-fuzz.test.mjs`).
8. **Ajans parası (Aralık 2026):**
   - **Kapanmış haftanın gelirine ters kayıt (önemli):** Merkez sahte bir geliri, haftası kapandıktan sonra ters
     kaydedince yalnız gelirin kendi payı geri alınıyordu. Sahte gelirin kazandırdığı haftalık seviye farkı, onun
     yüzünden yükselen seviyenin diğer gelirlere verdiği fark, asistanın bu farktan payı, BD'nin payı ve üst ajansın
     referans payı ajansta kalıyor, ödeme talebiyle nakde dönebiliyordu. Düzeltme: Ters kayıt artık haftayı o gelir
     olmadan yeniden hesaplıyor; seviye düşerse aradaki fark ajanstan, asistanın cüzdanından, BD'den ve üst ajanstan
     yeni satırlarla geri alınıyor. Eski satırlar silinmiyor, değişmiyor. BD'nin ters kaydı yapılan gelirdeki kendi payı
     da artık geri alınıyor. Test: `test/agency-levels-settled-reversal.test.mjs` (aynı haftanın iki gelirine aynı anda
     ters kayıt dahil). **Sizin kararınız:** Seviye, açık haftada olduğu gibi kapanmış haftada da sahte gelir
     sayılmadan yeniden hesaplanıyor; yani o haftanın gerçek gelirlerinin fazladan aldığı fark da geri alınıyor.
     Bunu istemezseniz söyleyin, yalnız sahte gelirin kendi farkını geri alacak şekilde daraltırız. Hafta kapandıktan
     sonra hesaplanan (geç) gelirler haftanın eski, yüksek oranıyla yazılmıştı; seviye düşünce onların farkı da
     ajanstan, asistandan ve BD'den geri alınıyor. Bu fark her geç gelir için ayrı yazılıyor: geç gelirin kendisi
     de sonradan ters kaydedilirse farkı kendi satırlarıyla birlikte geri veriliyor, yani iki kez alınmıyor (ilk
     sürümde ajans, asistan ve BD farkı iki kez kaybediyordu; test aynı dosyada).
   - **Bağımsız ajansın haftası kapanmıyordu (hata):** Referans payı hesaplanırken üst ajansı olmayan ajans için boş
     bir üst ajansa satır yazılmaya çalışılıyor, haftanın kapanışı hata verip duruyordu (komisyonsuz ilk hafta
     bittikten sonra her bağımsız ajansta). Düzeltildi.
   - **Kapatılan ajansın kazancı ödenemiyordu:** Kapatılan ajansın son dönem kazancı hiçbir zaman ödenemiyordu.
     Artık ajansın sahibi, Gelir'deki Ajans komisyonu kartından (yeni uygulama) kalan parasının son ödemesini
     isteyebiliyor. Alt limit yok; kimlik şartı ve iki kişili onay aynen geçerli. Eski ekibi ve başkası isteyemez.
     Eski uygulamada bu kart kapatılan ajans için görünmez. Açık bir ajansı da olan sahip, kapatılan ajanslarının her
     biri için ayrı kart görür. Kapatılan ajansın sonradan gelen ters kayıtları (eksi satırlar) son ödemeden düşülür;
     talep bekliyorken yeni bir ters kayıt gelirse merkez onu onaylayamaz, reddedip yeniden istetmesi gerekir. Böylece
     ajansın geri ödeyemeyeceği bir borç ödenip kaybolmaz.
   - **BD istatistiği:** Bu düzeltmeden önce ters kaydı yapılmış gelirlerde BD'nin payı geri alınmamıştı ve hâlâ BD
     defterinde duruyor. Panelin BD istatistiği bunları BD defteriyle aynı şekilde sayıyor. Geriye dönük düzeltme
     yapılmıyor (sahiplerin kararı, 4 Aralık 2026): bunlar test döneminin kayıtları ve yayın öncesi sıfırlamayla
     (`reset-data.mjs`, panelde açılış sıfırlaması) hepsi siliniyor.
   - **İki kişili ödeme onayı tek kişiyle kapatılabiliyordu:** Hem onaylama hem ödeme yetkisi olan Finans yöneticisi,
     kuralı kapatıp ödemeyi tek başına yapıp kuralı geri açabiliyordu. Artık kuralı yalnız Süper yönetici (ya da
     uygulamanın yöneticisi) kapatabiliyor, kapandığı andan 24 saat uyarı çıkıyor (kapalıyken başka ayar değişince yeniden çıkmıyor) ve kural açıkken onaylanmış bir ödemeyi
     onaylayan kişi, kural sonradan kapansa da ödeyemiyor.
   - **BD kendini atayabiliyordu:** Operasyon yöneticisi kendi uygulama hesabını büyük bir ajansa BD atayıp platformun
     ödediği BD payını alabiliyordu. Artık kimse kendini ya da kendi ajansına BD atayamıyor, silinmiş hesap atanamıyor;
     panelde BD atama komisyon defteri yetkisine (`app.agency_ledger`) taşındı.

9. **Para çekmede dört eksik (Aralık 2026):**
   - **Kur, para gönderilirken değişebiliyordu (hata):** Personel "Ödemeye başla" deyip bankadan o anki kurla TL
     gönderiyordu. "Ödendi"ye basmadan önce biri Canlı ayarlar'dan ödeme kurunu değiştirirse, talebe ve finans
     paneline gönderilmeyen bir TL yazılıyordu. Düzeltme: kur, ödemeye başlarken talebe yazılıyor; panel o kurla
     gönderilecek TL'yi gösteriyor, "Ödendi" de o TL'yi kaydediyor (`207_withdraw_lock_rate`). Eski paneller de
     doğru TL'yi görür.
   - **Aynı IBAN iki hesaptan aynı anda alınabiliyordu (açık):** "Her IBAN tek hesaba" kuralı, iki hesap aynı saniyede
     talep açınca ikisini de geçiriyordu. Düzeltme: aynı IBAN'lı talepler sırayla işleniyor; ikincisi `iban_taken` alır.
     Bunu deneyen bir test var.
   - **Tek kişi hem başlatıp hem ödendi diyebiliyordu (kontrol eksikliği):** Ajans ödemelerinde olduğu gibi iki kişili
     onay geldi: talebi ödemeye alan kişi "Ödendi"ye basamaz, başka bir yetkili basar (409 `same_actor`). Canlı ayarlar
     › Para çekme sınırları › "Para çekmede iki kişili onay" (varsayılan açık). Yalnız Süper yönetici kapatabilir
     (tek kişilik ekip için); kapatmak ikinci onay ister, bütün yöneticilere bildirim gider.
   - **Para çekme istatistiği yoktu ve liste 200'de kesiliyordu:** Panelde Para çekme sayfasına kartlar geldi
     (Bekleyen, Ödemede, Bu ay ödenen TL, Reddedilen; dönem seçilir; test parası ayrı sayılır,
     `GET /api/admin/withdrawals/summary`). Liste artık sayfalanıyor ("Daha fazla") ve toplamı yazıyor.

10. **Jeton Noktası açıkları (ikinci para incelemesi, 4 Aralık 2026):**
   - **Geri alınan yönetim yüklemesi mağaza jetonunu "temizliyordu" (açık):** Yönetimin Jeton Noktası hesabında Google
     Play'den alınmış jeton varsa, yükleme önce onu veriyor. Yükleme geri alınınca jeton hesaba sıfırdan "toptan" jeton
     olarak dönüyordu: 7 günlük mağaza kilidi 1 güne iniyor ve satın alma sonra iade edilse bile bu jetonlar
     bulunamıyordu (iade edilmiş para hesapta kalıyordu). Düzeltme: geri dönen jeton geldiği partiyi gösteriyor ve
     onun kilidini koruyor; iade artık bankadaki bu jetonu da geri alıyor. Testi var.
   - **0 TL'lik jeton üretimi finansa hiç gitmiyordu (hata):** "Jeton üret" 0 TL ile yapılınca panel bunu 0 tutarlı
     satış diye hep reddediyordu; jetonlar uygulamada vardı ama finansta yoktu ve hata uyarısı sürekli açık kalıyordu.
     Düzeltme: 0 TL'lik üretim finansa satış değil, ücretsiz jeton (promosyon, `toptan_ucretsiz`) olarak gidiyor.
     Daha önce takılıp kalmış olanlar da bu şekle çevrilip yeniden gönderiliyor (`208` geçişi). Panelin formu 0 TL
     yazılınca "bu jetonlar ücretsiz verilmiş sayılır" diye uyarıyor.
   - **Yanlış jeton üretimi geri alınamıyordu (eksik):** Fazladan sıfır yazılan ya da yanlış fiyatlı bir üretim için tek
     yol veritabanına elle dokunmaktı. Artık panelde Yönetim jeton yükleme › Üretimler'de "Geri al" var (neden
     zorunlu, üretim başına bir kez): bankada hâlâ duran kısım geri alınıyor, satılmış ya da yüklenmiş olan alıcıda
     kalıyor; o üretimden yüklenip yükleme geri alınınca bankaya dönen jeton da üretimle birlikte geri alınıyor. Eski APK'lar bu satırı geçmişte görmüyor (yeni uygulama `kinds=2` ile istiyor). Finansa o satışın iadesi olarak, geri alınan payın fiyatıyla gidiyor (`209` geçişi). Testi ve rastgele
     işlem testinde yeri var.
   - **Jeton Noktası rakamları panelde yoktu:** Kullanıcıya satılan jeton, yönetim yüklemeleri (alınan TL ile),
     yayıncılardan alınan elmas (ödenecek TL ile) ve alınan stok finans aktarımına girmiyor (yalnız el değiştiren jeton).
     Artık panelin Jeton Noktası sayfasında seçilen dönem için banka banka ve toplam görünüyor, bugünkü bakiyelerle
     birlikte (`GET /api/admin/jeton/summary`).

11. **Odadan çıkarılan kişi o odaya hediye göndermeye devam edebiliyordu (açık, Aralık 2026):**
   - Oda sahibi birini çıkarsa da o kişi dışarıdan hediye göndermeyi sürdürebiliyordu: hediye sahnede görünüyor,
     Oda roketine yakıt oluyor (roket ödülünü bile kazanabiliyordu), PK'da puan sayılıyor, global hediye ülke
     duyurusunda odanın adını geçiriyordu. Çantam'dan gönderim de aynıydı.
   - Düzeltme: Çıkarılan (süreli ya da kara listede) kişinin o odaya hediyesi 403 ile reddediliyor, hiçbir şey düşmüyor.
     Çıkarılmadan önce gitmiş bir gönderimin tekrarı yine tekrar olarak dönüyor. Odada bulunmak şart koşulmadı:
     bağlantısı kopup gelen birinin hediyesi reddedilmesin diye. Ücretli oda animasyonu (Hareketli) da aynı biçimde
     reddediliyor; böylece çıkarılan kişi sahneye dışarıdan hiçbir şey gönderemiyor.
   - Çantam'da aynı isteğin iki kopyası arasında yasak gelirse, ikinci kopya hata değil ilk kopyanın tekrarını alıyor
     (telefon giden bir hediyeyi gitmedi sanmasın diye).
   - Çıkarılmadan önce Oda roketine konmuş yakıt, roketin ödül sıralamasında sayılmaya devam ediyor; yalnız
     çıkarıldıktan sonrası reddediliyor (sahiplerin kararı, 4 Aralık 2026).
   - Test: `test/gift-room-ban.test.mjs`.
12. **Çantam isteğinin kimliğiyle ücretli hediye "gönderildi" görünüyordu (hata):**
   - Aynı istek kimliğiyle önce Çantam'dan, sonra ücretli hediye gönderilince sunucu "gitti (tekrar)" diyordu, oysa
     jeton düşmemiş, alıcıya bir şey gitmemişti. Para kaymıyordu; telefon yanlış bilgi gösteriyordu.
   - Düzeltme: Bu durumda 409 "Geçersiz istek kimliği"; tekrar yalnız gerçekten ücretli giden hediyeye sayılıyor.
13. **Mağaza alımının defter kimliği istemcinin kullanabileceği biçimdeydi (açık):**
   - Kimlik `buy_<özet>` biçimindeydi; kişi kendi sipariş numarasından bunu hesaplayıp önce küçük bir Çevir'de
     kullanırsa, o satın alma hiç yüklenemiyor, her denemede "Sunucu hatası" alıyordu (Google 3 gün sonra parayı iade
     ediyordu). Kimse para kazanmıyordu ama alım kayboluyordu.
   - Düzeltme: Yeni alımlar `buy:<özet>` ile yazılıyor; `:` hiçbir istemci isteğinde kabul edilmiyor. Eski alımlar eski
     kimlikleriyle kalıyor, tekrarları satın alma satırından bulunuyor.

14. **Finans panelindeki hediye ve komisyon rakamları uygulamadan farklıydı (4 Aralık 2026):**
   - **Çantam hediyesi:** Uygulama çantadan gönderilen hediyeden ajansa komisyon ödemiyor, panel ise her hediye gibi
     ajans ve BD payı yazıyordu. Bekleyen ajans hakedişi olduğundan fazla görünüyordu. Artık çanta hediyesi panele
     "komisyonsuz" işaretiyle gidiyor: yayıncının payı yazılıyor, ajans ve BD payı yazılmıyor. Dönemlik kurallar
     (ajans hedef primi gibi "Uygun gelir" ya da hediye jetonu üzerinden hesaplananlar) da ajans ve BD için çanta
     hediyesini saymıyor. **Bu değişiklikten önce panele gitmiş çanta hediyeleri düzeltilmedi:** onların ajans ve BD
     payı panelde duruyor, yani eski dönemlerin ajans rakamları hâlâ biraz fazla. Geriye dönük düzeltme yapılmıyor
     (sahiplerin kararı, 4 Aralık 2026): bunlar test döneminin kayıtları, yayın öncesi sıfırlamayla siliniyor.
   - **Geç iade:** Mağaza iadesi, kilidi açılmış (ya da harcanmış) hediye elmasını alıcıdan geri alamıyor ama ajansın
     komisyonunu uygulamada geri alıyor. Panel bu kısmın ajans payını hiç geri almıyordu. Artık iadeyle birlikte panele
     "komisyon geri alma" olayı gidiyor: o hediyenin ajans ve BD payı geri alınıyor, yayıncının kazancı kalıyor. Bu
     değişiklikten önceki iadeler için geriye dönük gönderilmiyor (sahiplerin kararı: test dönemi, sıfırlamayla
     siliniyor). Geri alınan kısım dönemlik
     kurallarda da ajans ve BD için "Uygun gelir"den ve hediye jetonundan düşüyor. Panelde bu satır elle ters
     çevrilemiyor (geri alınan payları geri getirmezdi); gerekirse hakedişe düzeltme kaydı giriliyor.
   - **Elle girilen anahtar:** Panelde elle ya da CSV ile olay giren biri uygulamanın tahmin edilebilir anahtarlarını
     (`withdrawal-57`, `ledger-…` gibi) önceden kullanabiliyordu; uygulamanın gerçek olayı o zaman sonsuza dek
     reddediliyordu (arama dakikasındaki açığın aynısı). Artık panel bu biçimdeki anahtarları elle girişte reddediyor;
     API'de de yalnız uygulamanın bağlantısı (Entegrasyonlar › `similarclub`) gönderebiliyor, başka bir entegrasyonun
     anahtarı (ör. ödeme sağlayıcı ya da deneme bağlantısı) reddediliyor.
   - **Hediye istatistikleri:** Panelin ana sayfasında artık **Hediyeler** kartı var (dönemin hediye sayısı, harcanan
     jeton, kazanılan elmas, jeton değeriyle tutar); test jetonuyla gönderilenler ayrı yazılıyor, toplama girmiyor.
     Raporlar › **Hediye hacmi** günlere göre ve uygulamadaki hediye koduyla en çok gönderilen hediyeleri gösteriyor
     (panelde elle kaydedilmemiş hediyeler dahil). Raporlar › Oyun ve hediye test jetonuyla gönderilenleri ayrı sayıyor.
   - Testler: `test/finance-sync.test.mjs` (uygulama), panelde `tests/hediye-akisi.test.ts` ve
     `tests/hediye-sayfalari.test.ts`.
   - **Yayın sırası:** önce panel, sonra uygulama. Eski panel yeni "komisyon geri alma" olayını tanımaz, reddeder;
     uygulama onu panel güncellenince yeniden gönderir.

15. **Açılış sıfırlaması finans panelini temizlemiyordu (eksik, 4 Aralık 2026):**
   - Uygulamanın veritabanı yayına başlarken sıfırlanıyor, ama finans paneli test döneminde gelen her şeyi tutuyordu:
     test yüklemeleri, hediyeler, yayıncı bonusları, kullanım dakikaları, silinmiş hesapların jeton ve elmasları.
     Yayından sonra panelin ana sayfası, kazançlar, borçlar ve ajans komisyonları test dönemini de sayacaktı.
   - Düzeltme: "Veritabanını sıfırla" işi, uygulamayı sıfırladıktan hemen sonra (API daha açılmadan) paneli de
     sıfırlıyor (panel deposu `server/tools/reset-app-data.ts`). Önce panelin bütün veritabanı
     `sifirlama-oncesi-<zaman>.db` dosyasına yedekleniyor ve doğrulanıyor; sonra tek işlemde jeton/elmas hareketleri,
     uygulamanın satın alma ve ödeme kayıtları, komisyonlar ve hakedişler siliniyor. Uygulamanın açtığı
     ajans/BD/yayıncılar silinmiyor: aynı numarayla pasif kalıp uygulamadan ayrılıyor, boşaltılan tabloların numaraları
     da kaldığı yerden devam ediyor. Böylece eski bir kuralın ya da denetim kaydının andığı numara yayından sonra açılan
     yeni bir ajansa, yayıncıya ya da hakedişe gitmiyor (bağımsız incelemenin bulduğu açık: silinen numaralar yeniden
     verilecek, eski kuralın komisyonu ilgisiz bir yeni ajansa yazılacaktı). Etkin bir komisyon kuralı arşivlenecek bir
     tarafa ödeme yapıyorsa iş, daha yedek almadan, hiçbir şey silmeden duruyor. Panel kullanıcıları (iki adımlı doğrulamalarıyla), roller, kurallar, kurlar, ayarlar, elle girilen
     maliyet ve giderler kalıyor. Denetim kaydından hiçbir şey silinmiyor, sıfırlama oraya bir satır olarak ekleniyor.
   - Silinen olayların anahtarları saklanıyor: uygulama eski bir olayı geç gönderirse panel "zaten var" diyor, ikinci
     kez yazmıyor. Panel çalışmıyorsa iş uyarı verip yalnız uygulamayı sıfırlıyor; panelin sürümünde araç yoksa hiçbir
     şey silinmeden duruyor.

16. **Geri alınan yönetim yüklemesinin bekleyen istekteki jetonu kişiye dönüyordu (açık, Aralık 2026):**
   - Yanlış bir yönetim yüklemesi geri alınırken yalnız hesapta duran jeton alınıyordu. Kişi o jetonun bir kısmını
     bekleyen bir bağ isteğine, ilişki teklifine ya da cevap bekleyen ücretli mesaja koyduysa o kısım "harcanmış"
     sayılıyordu. İstek geri çekilince, reddedilince ya da süresi dolunca jeton kişiye dönüyor, yükleme ikinci kez geri
     alınamadığı için onda kalıyordu. Para denetimi bunu görmüyordu: her kayıt kendi içinde doğruydu. Mağaza iadesindeki
     açığın (2. madde) aynısı, bu kez yönetimin geri alma yolunda.
   - Düzeltme: Geri alma önce bu istekleri ve mesajları kapatıyor, içlerindeki jetonu kişinin partilerine koyuyor, sonra
     yüklemenin jetonunu alıyor; kişinin kendi başka jetonu onda kalıyor. Hesaplar öteki para işlemleriyle aynı sırayla
     kilitleniyor. Testleri var (aynı anda kabul, cevap, yeni istek ve hediyeyle yarışan dahil); rastgele işlem testi
     de bu durumu deniyor.
17. **Jeton yüklendikten sonra Google'ın tüketme cevabı alımı bozuyordu (hata, Aralık 2026):**
   - Google Play alımında jeton yüklendikten sonra sunucu Google'a "tüketildi" diyor (paket yeniden alınabilsin diye).
     Bu çağrı koparsa alım jeton yüklenmiş olduğu halde 500 "Sunucu hatası" dönüyordu; yavaşsa cevap 10 saniyeye kadar
     bekliyordu. Para doğruydu (yeniden denemede tekrar olarak dönüyordu) ama uygulama "Ödemen alındı, jetonların
     eklenecek" deyip bakiyeyi ancak yeniden denemede güncelliyordu; sunucu hata uyarısının sayacı da artıyordu.
   - Düzeltme: Tüketme cevabı beklenmiyor; başarısızlığı yalnız sunucu günlüğüne yazılıyor. Uygulama da tüketiyor,
     aynı alımın tekrarı yeniden tüketiyor. Testi var.

## Kalanlar

**30 Kasım 2026:** yukarıdaki düzeltmelerde geçen oda çantası ve şans hediyesi sunucudan ve veritabanından
silindi (`183_oyun_temizlik`); onlara ait açık maddeler (şans hediyesinin günlük ödeme sınırı, silinmiş hesabın çantadan
pay alması) bu yüzden kapandı.

**Sizden karar gerekenler:**
- **Ekranda görülen fiyat kontrolü olmayan yerler:**
  - Bağ, aile kurma, animasyon ve koltuk rengi.
  - Kuralımız şu: Fiyat değiştiyse işlem reddedilir, eski fiyattan para alınmaz. Bunun için uygulamanın gördüğü fiyatı
    göndermesi gerekiyor, yani yeni APK. Öneri: Hediyede yaptığımız gibi yapalım.
  - **Ücretli mesaj ve arama (5 Aralık 2026, yapıldı):** yeni APK sohbette ve arama sorusunda gösterdiği ücreti
    gönderiyor. Ücret arada değiştiyse (ya da ekran henüz ücreti göstermeden "ücretsiz" sanılıyorsa) mesaj gitmez, arama
    çalmaz, jeton alınmaz; kişi yeni ücreti görür, isterse yeniden gönderir. Eski APK'lar ücret göndermiyor: bugünkü
    gibi o anki ücreti ödüyorlar. **Karar sizin:** eski APK'lar böyle mi kalsın (öneri: evet; ücret nadiren değişiyor),
    yoksa ücretli mesaj ve arama için güncellemeye mi zorlansın?
- **Jeton Noktası'nda elmas bozdurma ile Çevir farklı kurla çalışıyor:**
  - Bozdurma derlenmiş kuru kullanıyor, Çevir ise panelden ayarlanan canlı kuru. Kur değişince ikisi ayrışır.
  - Öneri: İkisi de canlı kuru kullansın.
- **Ajans transfer ücreti:** Ücreti yayıncının ödediği ayar ile üst ajans değişikliği bir araya gelince işlem hata
  veriyor. Bu durumda ücreti kimin ödeyeceğine karar verilmeli.

**Claude'un sıradaki işleri:**
- **Kullanıcının hesap geçmişi:**
  - Uygulama yalnız son 50 hareketi gösteriyor, daha eskisine ulaşılamıyor.
  - Sunucuda sayfalama ve uygulamada "daha fazla" düğmesi gerekiyor (yeni APK).
- **Finans paneline hâlâ gitmeyenler:**
  - Abonelik (VIP) satın alımları: gerçek para olduğu için önemli.
  - Ajans asistanı payları.
  - Bunlar panelde yeni bir olay türü gerektiriyor, yani panel deposunda da değişiklik.
- **Günlük mutabakat (panel tarafı):** uygulamanın kendi içindeki mutabakat yukarıda (Ödeme güvenliği › 9). Kalan:
  - Panelin her gün uygulamayla toplamları karşılaştırması gerekiyor.
  - Sebep: Aktarım satırları sırayla okuyor. Çok uzun süren bir işlem 60 saniyelik payı aşarsa, satırı nadiren de olsa
    atlayabilir. Mutabakat bunu da yakalar.
- **Ajans komisyonu:** Tek bir bozuk gelir kaydı, bütün bekleyen komisyonların hesaplanmasını durdurabiliyor. Her
  kaydın kendi içinde hata verip geçmesi gerekiyor.

## Kendiniz denetlemek için

- **Yönetici hesabıyla:** `GET /api/admin/money-check` çalıştırın. Panelde de çağrılabilir (`PANEL_ROUTES`). Sonuç
  boşsa para tutuyor demektir.
- **Bir hesabın bütün hareketleri:** `GET /api/admin/wallet/audit?user=<id>`.
- **Testler:** `cd server/api && PGHOST=127.0.0.1 PGPORT=5432 POSTGRES_USER=postgres POSTGRES_PASSWORD=… node --test --test-concurrency=4 test/*.test.mjs`
- **Daha uzun rastgele tur:** `MONEY_FUZZ_OPS=1500 MONEY_FUZZ_SEED=<sayı> node --test test/money-fuzz.test.mjs`
  - Hata mesajında, hatayı veren tohum yazar. Aynı tohumla aynı tur tekrarlanır.
