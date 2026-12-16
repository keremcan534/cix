# Jeton Noktası ve yayıncı/ajans yaşam döngüsü

Uygulamada: **Ben > Jeton Noktası** (`app/src/app/coins-bank.tsx`), kurallar `app/src/data/rules.ts` (uygulamada sabit varsayılanlar, salt okunur).

> Ad karışmasın: bu belge uygulamadaki Jeton Noktası'nı (ekran adı "Coins Bank") anlatır. Uygulamadan bağımsız **web
> jeton mağazası** başka bir şeydir: [`WEB_MAGAZA.md`](WEB_MAGAZA.md) (panelde "Coins Bank (web mağaza)").

Finans yönetimi (kurallar, ödeme onayı/reddi, mutabakat) mobil uygulamada yer almaz; ayrı Finance Control platformuna taşınıyor. Uygulamada kullanıcı bakiyesini görür, çekim talebi oluşturur ve talebin durumunu izler; manuel incelemedeki talepte "Finans ekibi inceliyor" notu görünür.

## Para birimleri
- **Coins**: satın alınır, hediyede harcanır.
- **Diamonds**: yayıncı kazanç ölçüsü; Coins ile aynı bakiye değildir (`creatorDiamondsPerCoin`, `diamondsPerUsd` = 5.000 💎 = 1 USD).
- **Oyun bakiyesi**: API oyunlarının kazançları ([`API_OYUNLARI.md`](API_OYUNLARI.md)); eski oyunların bakiyesi 30 Kasım 2026'da sıfırlandı. Bahisler önce buradan düşer; hediye edilemez, elmasa veya paraya çevrilemez.
- **Bonus Credits**: kampanya/davet bakiyesi; varsayılan olarak çekilemez (`bonusCashable = 0`).

## Akışlar
1. Coins satın alma → ödeme sağlayıcısı doğrular → bakiye **bir kez** yansır (idempotent).
2. Hediye → Coins düşer → dağıtım motoru yayıncı elmasını ve hak edişleri kurala göre hesaplar → her işlem benzersiz ref + denetim kaydı + kural sürümü.
3. Yayıncı / Ajans / BD Jeton Noktası: toplam, bekleyen (`pendingDays`), kesinleşmiş, çekilebilir, ödeme sürecinde, tamamlanan/reddedilen, geçmiş.
4. Para çekme: min `minWithdrawDiamonds`, max `maxWithdrawDiamonds`, haftalık `weeklyWithdrawLimitDiamonds`; doğrulanmış ödeme hesabı; talep anında bakiye **bloke**; başarısız ödeme doğrulanınca serbest; aynı bakiye iki talepte kullanılamaz; `autoApproveUnderDiamonds` altı otomatik, üstü manuel onay.

## Jeton Noktası ana hesabı (`app/src/lib/coins-bank.ts`)
- **Elmas → jeton yalnızca ana Jeton Noktası hesabında.** Diğer hesaplar (yayıncı, ajans, kullanıcı) sunucuda reddedilir; uygulamadaki "Dönüştür" düğmesi kaldırıldı, yerine "Anında bozdur" bilgisi geldi.
- **6 Aralık 2026: ajans hak edişi de Coins Bank'a aktarılır.** Ajans sahibi ajansın ödenebilir elmasını Coins Bank'a aktarır; banka elmasları aynı şekilde elmas olarak alır ve ajansa TL öder (`AJANS_HIYERARSI.md` › Ödeme).
- **29 Kasım 2026: bozdurulan elmas bankaya elmas olarak geçer** (sahiplerin isteği: "elmas transferi elmasa işler"). Banka yayıncıya değerini öder, elmasları istediğinde Gelir › Çevir ile jetona çevirir (Çevir'in oranıyla, komisyonsuz). Bu elmaslar çekilmez ve başka Coins Bank'a bozdurulmaz. Aşağıdaki %3'lü dönüşüm bu tarihten önceki kayıtlar içindir.
- **(29 Kasım 2026'ya kadar) Dönüşüm değere göre ve %3:** Jeton Noktası yayıncıya/ajansa elmasın resmi değerinin tamamını öder (`elmas ÷ diamondsPerUsd × usdTry`) ve karşılığında jeton değerinden (Canlı ayarlar › 1.000 jeton = 220 TL, 24 Kasım 2026) %3 fazla değerde jeton alır: **1 elmas = (1 ÷ 1.000) × 49 (ödeme kuru) × (1.000 ÷ 220) × 1,03 ≈ 0,229 jeton.** Oran sabit sayı değildir; kur, elmas kuralı veya jeton değeri değişince kendiliğinden değişir. Jeton aşağı yuvarlanır, Jeton Noktası %3'ü geçemez.
- **Stok ve satış geliri (17 Aralık 2026):** Jeton Noktası'nın stoğu yönetimin kendi jetonudur: üretim fiyatsız yapılır ve gelir yazılmaz. Gelir satışta yazılır: Coins Bank'ın bir kişiye sattığı her jeton, satış anında **Coins Bank satış değeri** (Canlı ayarlar › Jeton Noktası › Coins Bank satış değeri: 1.000 jeton = ? TL; varsayılan 220 = jeton başı 0,22 TL) eksi **Coins Bank satışında fire** (varsayılan %5) ile: 1.000 jeton × 0,22 × 0,95 = 209 TL. Sahiplerin kuralı: "satılan jeton × 0,95 × 0,22". Değişiklik sonraki satışlara uygulanır; 17 Aralık'tan önceki satışlar migration 295 ile o günkü orana getirildi, fiyatla yapılmış eski üretimlerin gelir kaydı iade edildi. Yönetim jeton yüklemesinin hesaplayıcısı da bu orandan başlar (o işlemde elle değiştirilebilir); yönetim yüklemesinde kişinin ödediği tutar gelir yazılır.
- Kur (`usdTry`) Finance Control'den güncellenir; testler: `app/tests/economy.test.ts`.

## Sunucuda (`server/api/wallet.mjs`, `jeton.mjs`; ayrıntı `docs/SUNUCU.md`)
- **Jetonun kaynağı tutulur:** her yükleme bir parti (Google Play, App Store, ilk alım hediyesi, Jeton Noktası, toptan, bozdurma, Çevir), tarihi ve kimden geldiği ile. Hediye edilen her elmas hangi partiden geldiğini bilir.
- **Kilit:** mağazadan alınıp hediye edilen jetonun elması **7 gün**, Jeton Noktası'ndan alınanınki **1 gün** kilitli; sonra çekilebilir kazanca geçer. Gelir ekranında iki bölüm: **Çekilebilir kazanç** ve **Kilitli elmas**.
- **Jeton Noktası hesabı** yalnız yönetici tarafından açılır; stok yönetimden toptan alınır (dekontla), satış kişiye aktarımla yapılır (dekont/havale numarası kaydedilir), yayıncının elması anında bozdurulabilir.
- **Kayıtlar:** yükleyen, yüklenen, aktaran, alan, işlemi yapan, IP, dekont, tarih; defter, aktarımlar ve yönetici işlemleri değiştirilemez/silinemez. Bir hesabın bütün para kaydı yönetici denetim görünümünde.
- **İade:** mağaza iadesinde harcanmamış jeton ve henüz kilitli elmas geri alınır; kilidi açılmış kısım raporlanır.
- Yayıncı **para çekme** (IBAN) sunucuda henüz yok; ajans ödemeleri tasarımıyla birlikte gelecek.

## Uygulamada kilitli elmas (`app/src/lib/diamond-locks.ts`)
- **Gelir** ekranı: toplam elmasın altında iki parça (çubuk + iki kutu) **Çekilebilir kazanç** ve **Kilitli elmas**; ilk kilidin ne zaman açılacağı yazar. Altında **Kilitli elmas** listesi: tutar, gönderen, hangi jetonla (Mağaza jetonu · 7 gün / Jeton Noktası · 1 gün), kalan süre ve ilerleme çubuğu.
- Çevir, Para çek, Anında bozdur ve Jeton Noktası > Yayıncı kazancı yalnız çekilebilir kısmı kullanır; kilitli tutar istenirse sunucuyla aynı mesaj çıkar ("… elmasın kilidi henüz açılmadı; çekilebilir bakiyen … elmas").
- Kilit süresi dolunca elmas kendiliğinden çekilebilir kazanca geçer ve "Kilitli elmasların açıldı" bildirimi gelir (uygulama kapalıyken açılanlar için ilk açılışta).
- Hediye, arama ve bunların bonusları kilitlenir; görev, ajans ve aile bonusu kilitlenmez. Uygulama gönderenin jetonunun kaynağını göremediği için yerel demoda hep 7 gün varsayar; gerçek kaynak ve kilit sunucudadır (`GET /api/wallet/earnings`). Süreler `rules.ts`: `pendingDays` (7), `jetonPendingDays` (1). Testler: `app/tests/diamond-locks.test.ts`.

## Komisyonlar (yayıncıdan kesilmez)
- Ajans: `agencyCommission` (%40) × bağlı yayıncıların uygun kazancı.
- BD: `bdCommission` (%5) × BD'nin getirdiği ajansın uygun yayıncı tabanı; her kazanç için **bir kez** hesaplanır (çift komisyon engeli). BD'ye varsayılan olarak ban yetkisi verilmez (Rol ve Yetki Merkezi).
- Örnek: yayıncı 100.000 💎 = 20 USD, ajans 40.000 💎 = 8 USD, BD ayrı → platform yükümlülüğü 28 USD + BD.

## Yayıncı ve ajans kuralları (süreler panelden ayarlanır)

Sunucudaki karşılığı ve güncel değerler (geri düşme sınırı 20): [`AJANS_STATUSU.md`](AJANS_STATUSU.md). Aşağıdaki alan adları uygulamanın örnek modundaki adlardır.

| Kural | Varsayılan | Alan |
| --- | --- | --- |
| Ajanssız yayıncı N gün içinde ajansa katılmazsa yönetim hesabına geçer; kazancı ve çekimi normal devam eder, ajans kazancı oluşmaz | 3 gün | `hostAgencyJoinDays` |
| Ajansa kayıtlı yayıncı N gün çevrimiçi olmaz ve çekim yapmazsa ajanstan düşer, yönetim hesabına aktarılır | 90 gün | `agencyHostInactiveDays` |
| Ajans aktivasyonu: getirilen yayıncı | 20 | `agencyActivationHosts` |
| …bunlardan kazanç hedefini tutan | 10 yayıncı × 10 USD | `agencyActivationEarners`, `agencyActivationEarnUsd` |
| Hedefe ulaşmayan ajans **aday ajans** kalır | — | `agencyStatus()` |
| Her ay eklenmesi gereken yeni yayıncı | 5 | `agencyMonthlyNewHosts` |
| Hedef tutmazsa komisyon düşüşü | 5 puan | `agencyCommissionPenalty` |
| Aktif ajans bu sayının altına inerse tekrar aday olur | 15 | `agencyDemoteBelowHosts` |

## Tablolar
wallets, wallet_transactions, payment_orders, gifts, gift_transactions, diamonds_ledger, creator_earnings_ledger, agency_earnings_ledger, agency_commission_rules, bd_commission_ledger, bonus_ledger, creator_payout_accounts, agency_payout_accounts, payout_requests, payout_transactions, financial_rules, audit_logs. Güncel bakiyeler önbellektir; esas kaynak işlem defterleridir; düzeltme ters kayıtla yapılır.

## Güvenlik
Sunucu tarafı doğrulama, yinelenen satın alma/ödeme engeli, atomik bakiye+defter güncellemesi, şüpheli işlemlerin incelemeye alınması, ödeme hesabı değişikliğinde yeniden doğrulama, kritik değişikliklerin denetim kaydı, görevler ayrılığı (finansal ayarı değiştiren ödemeyi onaylayamaz). Canlıya almadan önce mağaza ödeme politikaları, finansal mevzuat ve ödeme sağlayıcısı gereksinimleri ayrıca doğrulanmalıdır.

## Geliştirme sırası
1) Coins cüzdanı + defter 2) ödeme sağlayıcısı + satın alma doğrulama 3) hediye + Diamonds motoru 4) yayıncı kazanç/çekim 5) ajans hak ediş/çekim 6) BD komisyon/ödeme 7) merkezi finansal kurallar paneli 8) iade, denetim, güvenlik, mutabakat.

## Ödeme bilgileri (14 Aralık 2026)

Coins Bank hesabı **Coins Bank › Ödeme bilgilerim** ekranında WhatsApp numarasını ve en çok 5 IBAN'ını (Ad Soyad, IBAN,
banka, not) bir kez kaydeder. Sohbette mesaj kutusunun yanındaki **cüzdan** düğmesi "WhatsApp numaramı gönder" ve
"Ödeme bilgilerini gönder" (birden çok IBAN varsa her biri ayrı) seçeneklerini açar; bilgi yoksa ekleme ekranına götürür.
Alıcı bunu kart olarak görür: WhatsApp kartında "WhatsApp'tan yaz" (wa.me) ve "Numarayı kopyala", ödeme kartında Ad Soyad,
banka, dörtlü gruplu IBAN, not ve "IBAN'ı kopyala". Kart gönderildiği anın kopyasıdır; Coins Bank IBAN'ını sonradan
değiştirse de alıcının elindeki mesaj aynı kalır (alıcı neye ödediğini görür). Eski APK kartı yazı olarak görür. Yalnız
`coins_bank` rolü kaydeder ve gönderir; bilgileri yalnız kendisi ve yöneticiler görür (panel › Kullanıcılar › Ödeme
bilgileri). Hesap silinince bilgiler silinir, gönderilmiş kartlar sohbette kalır.

