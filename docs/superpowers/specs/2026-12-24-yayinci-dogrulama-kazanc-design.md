# Doğrulamasız yayıncının kazancı işlemesin: tasarım

Sahiplerin isteği (24 Aralık 2026): yayıncı ajansa hemen bağlanır, ama cinsiyet doğrulaması yapmadan kazancı işlemez;
yoksa erkekler kadın gibi davranabilir. Ekranlar ve kural aynı gün onaylandı.

## Kural

Kural bir günde, **herkes için aynı anda** başlar: Canlı ayarlar › Kimlik doğrulama › `woman_earn_from` (İstanbul 00.00;
boş = kapalı, varsayılan). Sahiplerin seçtiği gün **18 Ocak 2027**; ayarı canlıda sahip girer. O güne kadar doğrulamasız
yayıncılar istisnadır, bugünkü gibi kazanırlar.

O günden sonra bir hesabın kazancı **yazılmaz** (elmas geçmez, ajans komisyonu doğmaz, sonradan da verilmez) ancak
hepsi doğruysa:

1. Cinsiyeti "Kadın", `woman_verified_at` boş ve ekipte bekleyen doğrulaması yok (`woman_check_open`).
2. Onaylı bir ajansın sahibi, Coins Bank ya da ekip test hesabı değil.

**Yazılmış hiçbir şey geri alınmaz**: bakiye, kilitli elmas, yazılmış komisyon ve o güne kadar biten haftanın bonusu
(11–17 Ocak, 18 Ocak 00.00'da kapanır) olduğu gibi kalır.

`woman_verify_from` ayrı bir kuraldır: "Kadın" görünmesi, para çekme, Hemen Tanış. Canlıda 11 Ocak 2027 yazılı; sahipler
24 Aralık'ta onun da 18 Ocak'a alınmasını istedi. Panel, duyurulmuş ve gelmemiş bir günün ileri alınmasına izin verir
(30 gün yeniden sayılmaz); günü canlıda sahip girer. İki şey
kazanç gününe bağlanır: gün girilmişse doğrulama eksikliği ajansa katılmayı engellemez, ve yönetim yayıncısı (ajanssız
kadın) yayıncılığını bu kuralın gününde değil kazanç gününde kaybeder.

| Doğrulamanın hali | Kazanç |
| --- | --- |
| Hiç yok, süresi dolmuş, reddedilmiş, geri çekilmiş, ekipçe sıfırlanmış | yazılmaz (kural başladıysa) |
| Ekip kararı bekliyor | yazılır |
| Onaylı | yazılır; onay iki kez gelse de bir şey değişmez (birikmiş bir tutar yok) |

Gönderen normal öder ve uyarı görmez; jeton platformda kalır. Asistan payı, bağlar ve ilişki sistemi değişmez.

## Approaches

1. **Hiç yazma, ayrı deftere not düş (seçilen).** Kazancın yazıldığı tek yer (`wallet.mjs giftDiamonds`) karar verir;
   yazılmayan tutar `unpaid_earnings`e girer. Doğrulama anında taşınacak para yoktur.
2. Beklemede tut, doğrulanınca ver: sahibin ilk sorudaki kararıyla elendi ("hiç yazılmasın").
3. Yaz ama kilitle: bakiyede görünür, komisyon da doğar; istenenin tersi.

## Parçalar

- `earning-rule.mjs`: kararın tek yeri, tek SQL ifadesi; `now` alır, haftalık bonus haftanın son anına göre sorar.
- `unpaid_earnings` (migration 322): kim, kimden, ne kadar, hangi yoldan, `income_ref` (tekil), hediye, ajans. Yalnız
  eklenir. `recordIncome` ve eksik gelir taraması bu ref'i görünce gelir ve komisyon yazmaz.
- Finans paneli: gönderenin harcaması `coin_spend` / `dogrulamasiz_kazanc` olarak gider (yoksa panelde bakiyesi yüksek
  kalırdı); yayıncı kazancı ve pay gitmez.
- Para denetimi: her hediye, ücretli mesaj/dakika, albüm ve bağ için **ya** elmas satırı **ya** aynı tutarda yazılmadı
  kaydı olur; ikisi birden ya da hiçbiri hatadır.
- Gelir ve Yayıncı Merkezi rakamları, arama özeti ve bildirimler yalnız yazılanı sayar.
- Katılma: gün girilmişse doğrulama eksikliği katılmayı engellemez. Davet bağlantısı hemen bağlar, elle yazılan kod ajans
  onayını bekler.
- `syncWoman`: ekibin onayı yalnız "Kadın" hesaba verilmişse kadın sayar (erkek olarak onaylananlar bugün yanlışlıkla
  işaretli); karar anındaki cinsiyet doğrulama satırında tutulur.
- Uygulama: Gelir ve Yayıncı Merkezi'nde durum kartı, katılınca açılan uyarı, ajans listesinde "Doğrulanmadı".
- Panel: Doğrulamalar › Doğrulanmamış yayıncılar.

## Eski uygulamalar

Yeni alanları görmezler; katılırken ve ajans onaylayınca SimilarClub Sistem'den Türkçe bildirim alırlar. Hiçbir cevabın
şekli değişmez.
