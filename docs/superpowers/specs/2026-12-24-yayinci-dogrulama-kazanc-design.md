# Doğrulamasız yayıncının kazancı işlemesin: tasarım

Sahiplerin isteği (24 Aralık 2026): yayıncı ajansa hemen bağlanır, ama cinsiyet doğrulaması yapmadan kazancı işlemez;
yoksa erkekler kadın gibi davranabilir. Ekranlar ve kural aynı gün onaylandı.

## Kural

Bir hesabın kazancı **yazılmaz** (elmas geçmez, ajans komisyonu doğmaz, sonradan da verilmez) ancak hepsi doğruysa:

1. Canlı ayarlar › Kimlik doğrulama › `woman_earn_rule` açık (varsayılan **kapalı**; sahip açar).
2. Cinsiyeti "Kadın", `woman_verified_at` boş ve ekipte bekleyen doğrulaması yok (`woman_check_open`).
3. Onaylı bir ajansın sahibi, Coins Bank ya da ekip test hesabı değil.
4. Kural ona başlamış: `woman_earn_from` günü geldi (sahibin verdiği tarih: **15 Ocak 2027**, 00.00 İstanbul), **ya da**
   hesap yeni: kendisi ya da ilk ajans bağı, ayar açıldıktan sonra (o an yönetim yayıncısı olan yeni sayılmaz).

Yani ayar açıldığında yayıncı olanlar **istisnadır**: o güne kadar bugünkü gibi kazanırlar. Günü tek ayar taşır; profilde cinsiyet, para
çekme ve Hemen Tanış için olan `woman_verify_from` (11 Ocak 2027) ayrı bir gündür ve bu kuralı başlatmaz.
Başka ajansa geçmek ya da ayrılıp dönmek kimseyi "yeni" yapmaz. **Yazılmış hiçbir şey geri alınmaz**: bakiye, kilitli
elmas, yazılmış komisyon ve o güne kadar biten haftanın bonusu olduğu gibi kalır.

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

- `earning-rule.mjs`: kararın tek yeri. JS (`blockedNow`) ve SQL (`blockedSql`) aynı ifadeden gelir; `at` alır, haftalık
  bonus haftanın son anına göre sorar.
- `unpaid_earnings` (migration 321): kim, kimden, ne kadar, hangi yoldan, `income_ref` (tekil), hediye, ajans. Yalnız
  eklenir. `recordIncome` ve eksik gelir taraması bu ref'i görünce gelir ve komisyon yazmaz.
- Finans paneli: gönderenin harcaması `coin_spend` / `dogrulamasiz_kazanc` olarak gider (yoksa panelde bakiyesi yüksek
  kalırdı); yayıncı kazancı ve pay gitmez.
- Para denetimi: her hediye, ücretli mesaj/dakika, albüm ve bağ için **ya** elmas satırı **ya** aynı tutarda yazılmadı
  kaydı olur; ikisi birden ya da hiçbiri hatadır.
- Gelir ve Yayıncı Merkezi rakamları, arama özeti ve bildirimler yalnız yazılanı sayar.
- Katılma: ayar açıkken doğrulama eksikliği katılmayı engellemez. Davet bağlantısı hemen bağlar, elle yazılan kod ajans
  onayını bekler.
- `syncWoman`: ekibin onayı yalnız "Kadın" hesaba verilmişse kadın sayar (erkek olarak onaylananlar bugün yanlışlıkla
  işaretli); karar anındaki cinsiyet doğrulama satırında tutulur.
- Uygulama: Gelir ve Yayıncı Merkezi'nde durum kartı, katılınca açılan uyarı, ajans listesinde "Doğrulanmadı".
- Panel: Doğrulamalar › Doğrulanmamış yayıncılar.

## Eski uygulamalar

Yeni alanları görmezler; katılırken ve ajans onaylayınca SimilarClub Sistem'den Türkçe bildirim alırlar. Hiçbir cevabın
şekli değişmez.
