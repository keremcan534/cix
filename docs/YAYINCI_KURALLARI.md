# Yayıncı, para çekme ve aile kuralları

Müşterinin notları ve sahibin kararları (18 Kasım 2026). Kod: `server/api/streamer-rule.mjs`, `server/api/families.mjs`.

## Kim yayıncıdır

- Ajans sahibi, cinsiyeti ne olursa olsun.
- En az 10 üyeli ailenin sahibi, cinsiyeti ne olursa olsun; Canlı ayarlar'da bitiş günü kaydedilirse yalnız o güne kadar (aşağıda "Aile liderliğinin yayıncılık hakkının bitişi").
- Bir ajansa kayıtlı ve sözleşmesi onaylı kadın hesap (cinsiyet doğrulaması olmayanın kazancı: aşağıda).
- İlk 3 gün ajans seçmeyen ya da ajanstan çıkmış kadın hesap: yönetimde kalır ve yayıncı sayılır.

**Yönetim yayıncısı:** ilk 3 gün ajans seçmeyen (ya da ajanstan çıkmış) kadın hesap. Ajans kodu, bağlantı, başvuru ve ajans daveti reddedilir; bir ajansa yalnız ajansın ve merkezin onayladığı transfer talebiyle geçer. Kazancı ve para çekme hakkı sürer, üzerinden ajans komisyonu oluşmaz. Yönetim › Kullanıcılar aramasında (8 haneli ID ile de) `streamer: management` olarak görünür. Erkek hesap ve cinsiyetini seçmemiş hesap yönetim yayıncısı sayılmaz (erkekler hiç ajansa katılamaz). Süre: ajans ayarları › `streamer_policy.pick_days`.

Yayıncı olmak birebir mesaj ve aramada kimin ödeyip kimin kazandığını belirler.

**Onaylı yayıncı erkeği sıcaklık sınırı olmadan arar (27 Aralık 2026, sahiplerin kararı):** arama için istenen sıcaklık seviyesi yayıncıyı, onu arayanlardan korumak içindir. Ajanstaki onaylı yayıncı (kadın, sözleşmesi ve ajansı onaylı; doğrulama kuralı başlayınca yüzü de doğrulanmış) bir erkeği sesli ya da görüntülü ararken seviye aranmaz; ücreti yine erkek öder. Erkek onu ararken seviye bugünkü gibi gerekir. Ajansı olmayan (yönetim) yayıncıda, sözleşmesi bekleyende ve aranan kişi erkek değilse kural değişmedi. Erkeğin "Beni kimler arayabilir?" seçimi, sesli/görüntülü arama ayarı ve engeli geçerlidir. Kod: `one-on-one.mjs` `pairOf`, `streamer-rule.mjs` `approvedStreamerSql`.

**Erkek birebirde hep öder (6 Aralık 2026, sahiplerin kararı):** erkek ajans sahibi ve erkek aile lideri para çekme ve bozdurma için yayıncı sayılır, ama ücretli mesaj, sesli/görüntülü arama ve eşleşmede yayıncı sayılmaz: kim ararsa arasın, yayıncı kadınla görüşmesinin dakikasını o öder, kendisi birebirden elmas kazanmaz. Ücretsiz eşleşme ve arama hakları ona da her erkek gibi işler. Yayıncı olmayan kadınla görüşmesi değişmedi. Kod: `one-on-one.mjs` `earnerSql`.

**Ücretli mesajda 5 dakika kuralı (18 Kasım 2026):** yayıncı ücretli mesajın elmasını ancak 5 dakika içinde cevap verirse alır; cevap gelmezse jeton gönderene iade edilir. Otomatik mesaj, hazır cevap ve şablonlar yalnız kadın yayıncılarda. Ayrıntı: [`OTOMATIK_MESAJ.md`](OTOMATIK_MESAJ.md).

## Doğrulamasız yayıncının kazancı yazılmaz (sahiplerin kararı, 24 Aralık 2026)

Yayıncının cinsiyet doğrulaması zorunlu: erkek hesabın kadın gibi davranıp kazanmasının önüne geçer. Doğrulamadan ajansa
katılmak serbesttir, kazanmak değildir. Kod: tek karar yeri `server/api/earning-rule.mjs`; tasarım:
[`superpowers/specs/2026-12-24-yayinci-dogrulama-kazanc-design.md`](superpowers/specs/2026-12-24-yayinci-dogrulama-kazanc-design.md).

**Nasıl açılır:** Canlı ayarlar › Kimlik doğrulama › **"Doğrulamasız yayıncının kazancı: başlangıç günü"**
(`woman_earn_from`). Sahiplerin seçtiği gün **18 Ocak 2027** (Pazartesi 00.00, bonus haftasının başı). Boşken kural
kapalıdır. Gün en erken yarın olabilir; değişikliği ikinci onay ister (çift onay açıksa). Boşaltmak kuralı kapatır.

**Gün gelene kadar** kazanç bugünkü gibi yazılır; kazanılmış hiçbir şey silinmez. Gün girilince:

- Doğrulamasız "Kadın" hesap da ajansa katılabilir: davet bağlantısıyla hemen, elle yazılan kodla ajans onaylayınca.
- Doğrulamamış yayıncılara SimilarClub Sistem'den günü söyleyen bildirim gider; Yayıncı Merkezi ve Gelir'de kart çıkar.

**O günden sonra** doğrulaması olmayan "Kadın" hesaba gelen kazanç yazılmaz ve **doğrulayınca da geri verilmez**:

| Kazanç | Ne olur |
|---|---|
| Oda hediyesi, toplu hediye, çantadan hediye, bağ hediyesi, şanslı hediyenin alıcı payı | Elması geçmez |
| Ücretli mesaj, arama dakikası, özel albüm | Elması geçmez |
| Ajans komisyonu ve asistan payı | Kaynağı yazılmadığı için doğmaz |
| Haftalık yayıncı bonusu | Hafta kapanırken doğrulaması yoksa ödenmez; yazılmayan kazanç bareme sayılmaz |

Gönderenin jetonu her zamanki gibi harcanır, uyarı görmez. Yazılmayan her tutar bir kez `unpaid_earnings` tablosuna
yazılır (yalnız kayıt; bakiye değildir) ve sıralamalara, seviyelere, gelir sayılarına girmez.

**Doğrulama durumu ve kazanç:**

| Durum | Kazanç |
|---|---|
| Doğrulandı | Yazılır, o andan itibaren. Sağlayıcının cevabı iki kez gelse de bir kez işler |
| Selfie çekti, ekip kararı bekliyor | Yazılır |
| Ekip kararı bekliyor, ama yapay zekâ erkek okudu ya da ekip daha önce reddetti | Karar çıkana kadar yazılmaz |
| Hiç denemedi, süresi doldu, reddedildi | Yazılmaz |
| Doğrulaması geri alındı ya da sıfırlandı | Yeniden doğrulayana kadar yazılmaz; önceki kazancı kalır |

**Kimleri etkilemez:** ajans sahibi, ajans asistanının payı, Coins Bank ve Jeton Noktası hesapları, ekip test hesapları,
erkek ve cinsiyetini seçmemiş hesaplar. Ajanssız kadın hesap (yönetim yayıncısı) o günden sonra doğrulanana kadar yayıncı sayılmaz.

**Kim nerede görür:** yayıncı Yayıncı Merkezi ve Gelir'in üstündeki kartta (bugün ve toplam yazılmayan), ajans sahibi
Ajans ofisi › Yayıncılar'da ("Doğrulanmadı"), ekip panel › Doğrulamalar › **Doğrulanmamış yayıncılar**'da. Eski uygulama
kartları göstermez; kazancı yazılmayan yayıncı günde bir kez SimilarClub Sistem'den bildirim alır.

## Kim para çekebilir

| Hesap | Para Çek | Jeton Noktası'na elmas bozdurma | Çevir (elmas → jeton) |
|---|---|---|---|
| Kadın | Evet | Evet | Evet |
| Ajans sahibi (onaylı ajans) | Evet | Evet | Evet |
| En az 10 üyeli ailenin sahibi | Evet (bitiş günü kaydedildiyse o güne kadar) | Evet (aynı) | Evet |
| Ajans asistanı (onaylanmış, süren; onaylı ajansta), erkek de olsa (15 Aralık 2026) | Evet (asistanlık sürdükçe) | Evet (aynı) | Evet |
| Erkek | Hayır | Hayır | Evet |
| Cinsiyetini seçmemiş | Önce seçmeli | Önce seçmeli | Evet |

- Sunucu reddeder; eski APK'da düğme görünür ama işlem yapılmaz ve nedeni yazılır.
- Yeni APK bu hesaplarda Para Çek ve bozdurma düğmelerini göstermez.
- Yönetimin atadığı Jeton Noktası hesapları cinsiyetten bağımsız jeton satmaya devam eder.
- Ajans asistanı (sahiplerin kararı, 15 Aralık 2026): erkekler yayıncı olamaz ama ajans asistanı olup yayıncı getirebilir
  ([`AJANS_ASISTANI.md`](AJANS_ASISTANI.md)); asistanlık sürdükçe kazancını çekebilir ve bozdurabilir. Hak ajans
  sahibininki gibi bütün elmasları kapsar; asistanlık bitince biter. Kod: `streamer-rule.mjs` `agencyAssistantSql`.
- Kuraldan önce açılmış bekleyen çekim talepleri olduğu gibi kalır; panelden karara bağlanır.
- **10 üye sınırı** Canlı ayarlar › Aile › "Aile sahibinin çekim hakkı" ile değişir.

## Aile liderliğinin yayıncılık hakkının bitişi (sahiplerin kararı, 29 Kasım 2026)

Aile planının 1. kararı (Master Family System v1.0): aile lideri olmak artık yayıncılık saymayacak. Sahiplerin onayladığı geçiş: **30 gün önceden duyuru, kazanılmış bakiyelere dokunulmaz.** Kod: `server/api/streamer-rule.mjs`, bildirimler `server/api/family-streamer.mjs`.

**Nasıl açılır:** Canlı ayarlar › Aile ve bağlar › Aile › **"Aile liderliğinin yayıncılık hakkı: bitiş günü"**. Gün `2027-01-15` ya da `15.01.2027` diye yazılır.

- Gün, kaydedildiği andan **en az 30 tam gün** sonrası olmalı (29 Kasım'da kaydedilirse en erken 30 Aralık 2026). Daha erken gün reddedilir; geri alma (rollback) da bu kurala uyar.
- Her değişiklik ikinci kez onay ister ("Emin misin?"), kayda ve denetim kaydına (`audit_events`) yazılır.
- Varsayılan (boş): bitiş günü yok, bugünkü kural sürer.

**Kimler etkilenir:** yalnız aile lideri olduğu için yayıncı sayılanlar: en az 10 üyeli (Canlı ayarlar › "Aile sahibinin çekim hakkı: en az üye") ailenin lideri olup ajans sahibi, ajansta onaylı yayıncı ya da yönetim yayıncısı olmayanlar.

| Kim | Gün gelene kadar | Gün geldikten sonra (İstanbul saatiyle 00.00) |
|---|---|---|
| Erkek aile lideri | Yayıncı, Para Çek ve bozdurma açık (birebirde yine öder, yukarıda) | Yayıncı değil: ücretli mesaj ve aramada öder, kazanmaz; Para Çek ve Jeton Noktası'na bozdurma kapalı; Çevir açık |
| Kadın aile lideri (yalnız aile sayesinde yayıncı) | Yayıncı | Yayıncı değil (ücretli mesaj ve arama kazancı biter); kadın hesap olarak Para Çek açık kalır |
| Ajans sahibi olan aile lideri | Değişmez | Değişmez (ajans sahibi olarak yayıncı) |
| Yönetimdeki ya da ajanstaki kadın yayıncı lider | Değişmez | Değişmez |
| 10 üyeden küçük ailenin lideri | Zaten yayıncı değil | Değişmez |

**Bakiyeler ve süren işler:**

- Kazanılmış elmaslara ve jetonlara dokunulmaz; hiçbir bakiye silinmez, hiçbir hareket yazılmaz.
- **O güne kadar açılmış çekim talebi** olduğu gibi kalır: yönetim panelden her zamanki gibi öder ya da reddeder (ret elmasları geri verir). Gün geldikten sonra yeni talep ve Jeton Noktası'na bozdurma reddedilir: "aile liderlerinin bu hakkı … tarihinde sona erdi. Kazandığın elmaslar hesabında kalır, Çevir ile jetona çevirebilirsin."
- Günden önce gönderilmiş ve cevap bekleyen ücretli mesaj (5 dakika kuralı) ve günden önce başlamış arama başladığı gibi sonuçlanır: kazanan yine lider olur.
- Lider olarak kalır; aile, rütbeler ve ailenin her şeyi aynen sürer.

**Bildirim (SimilarClub Sistem, tür "Yayıncılık ve para çekme hakkı"):**

- Gün kaydedilince etkilenen herkese birkaç dakika içinde bildirim gider (telefon da çalar): hangi günden itibaren bittiği, kazandığı elmasların kendisinde kaldığı, erkek lidere ayrıca o güne kadar açtığı çekim talebinin işleneceği ve Çevir'in açık kaldığı; kadın lidere para çekme hakkının sürdüğü.
- Gün geçmeden 10 üyeye ulaşıp lider olan kişi de bir sonraki taramada (5 dakikada bir) aynı bildirimi alır; o kişiye kalan süre 30 günden kısa olabilir.
- Gün değiştirilirse bildirim alanlara yeni gün yazılır ("Daha önce … olarak bildirilen tarih değişti").
- Gün kaldırılırsa ("Varsayılana dön") bildirim alanlara iptal bildirimi gider; gün geçmişse "hak geri geldi" bildirimi.
- Eski APK'da bildirim Similar Ekibi'nde duyuru kartı olarak görünür. Yeni uygulama `GET /api/wallet/cash-out` yanıtındaki `endsOn` ile hakkın biteceği günü de gösterebilir (bu sürümde ekran eklenmedi).
- Bu tür Canlı ayarlar › SimilarClub Sistem › Kapalı bildirimler'den kapatılırsa bildirim gitmez; bu yüzden kapatılmamalı.

**Bilinen risk:** cinsiyet hesap sahibinin beyanıdır. Kendini kadın olarak seçen bir erkek hesap kuralı aşabilir. Ödeme öncesi kimlik kontrolü bu açığı kapatır.

## Aileden ayrılma

- Yayıncı aileden kendi isteğiyle ayrılınca **90 gün** başka bir aileye katılamaz ve aile kuramaz.
- Ayrıldığı aileye geri dönebilir.
- Aileden çıkarılan kişi beklemez.
- Yayıncı olmayan kişi beklemez.
- Süre Canlı ayarlar › Aile › "Aileden ayrılan yayıncının bekleme süresi" ile değişir.
- Ajanstan ayrılma kuralı değişmedi: transfer gerekir.
