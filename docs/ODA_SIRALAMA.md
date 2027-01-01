# Dinamik oda sıralaması

Sahiplerin "SimilarClub – Dinamik Oda Sıralama Sistemi V1.0" belgesi (29 Kasım 2026). Odalar › Popüler sekmesindeki
sıra artık yalnızca kişi sayısıyla belirlenmiyor. Oda; gerçek kullanıcılarına, konuşmaya, kalma süresine, hediyeye, yazılı
sohbete ve tekrar gelenlere göre puan alıyor. Hesabın hepsi sunucuda yapılıyor, telefon puan gönderemiyor.

Kod: `server/api/room-rank.mjs` (toplama, uçlar), `server/api/room-rank-rules.mjs` (puan hesabı ve ayarlar),
`app/src/lib/room-activity-core.ts` ve `app/src/lib/live/room-activity.ts` (telefonun dakikalık raporu).

## Puanlama (varsayılanlar belgedeki gibi)

| Kriter | Nasıl sayılır | Puan | En çok |
| --- | --- | --- | --- |
| Benzersiz kullanıcı | Odadaki her farklı kişi (dinleyiciler dahil). En az 60 sn kalmış olmalı, AFK değil. | 1 | 25 |
| Aktif sesli sohbet | Son 10 dakikada toplam en az 30 sn konuşan her kişi. Konuşma yalnızca mikrofonda, mikrofonu açık kişiden sayılır. | 2 | 20 |
| Odada kalma süresi | Odadakilerin (AFK olmayanların) ortalama kalma süresinin her dakikası. | 1 | 20 |
| Gönderilen hediyeler | Son 30 dakikada odada gönderilen hediyelerin her 1.000 jetonu. | 1 | 15 |
| Aktif yazılı sohbet | Son 10 dakikada odanın sohbetine yazan her farklı kişi (çok mesaj ek puan vermez). | 1 | 10 |
| Tekrar gelen | Odaya son 24 saatte gelmiş, en az 30 dk ayrı kalıp dönmüş ve şimdi odada olan her kişi. | 1 | 10 |

Puan her 60 saniyede bir yeniden hesaplanır.

Liste sırası:
1. Sabitlenen odalar, sabitleme sırasına göre en başta. Sabitlenen oda, içinde kimse yokken de listede görünür.
2. Sonra puana göre.
3. Puan eşitse kişi sayısına göre.

Liste en çok 100 oda gösterir. Bu 100 oda şu sırayla seçilir: önce sabitlenen odalar, sonra kişinin kendi odası
(kapalıyken ve içinde kimse yokken de) ve yönettiği, içinde insan olan odalar, sonra puan, sonra kişi sayısı. Seçilen odalar
listede yukarıdaki sırayla dizilir. 5 Aralık 2026'ya kadar önce en kalabalık 100 oda seçiliyordu. 100'den çok odada insan varken sabitlenen oda,
az kişili ama puanı yüksek oda ve kişinin kendi odası listeden düşüyordu.

Koltuk, VIP, ajans, oda sahibinin seviyesi ve odanın ne kadar süredir açık olduğu puan vermez. Kapalı ve dinlenmedeki
odalar sıralanmaz.

## Bilgiler nereden geliyor

- **Odadakiler ve ne zamandır orada oldukları:** ses sunucusunun (LiveKit) kendi listesinden; yoksa giriş-çıkış
  kayıtlarından.
  - Yalnızca gerçek hesaplar sayılır; bot ve silinmiş hesaplar sayılmaz.
- **Konuşma ve yazılı sohbet:** sunucu odadaki sesi duymaz, oda sohbeti de sunucudan geçmez (telefondan telefona
  gider). Bu yüzden her telefon odadayken dakikada bir kısa rapor gönderir. Raporda şunlar var:
  - kaç saniye konuştuğu,
  - sohbete yazıp yazmadığı,
  - ekrana en son ne zaman dokunduğu,
  - uygulamanın arka planda olup olmadığı.

  Sunucu raporu yalnızca o anda odada olan kişiden sayar. Konuşmayı yalnızca mikrofonda ve mikrofonu açık kişiden
  sayar; bir rapor en çok 1 dakika konuşma getirir. Bir kişinin yazması tek kez sayılır.
- **AFK:** uygulama arka plandaysa ya da kişi 10 dakikadır ekrana dokunmadıysa AFK sayılır. AFK kişi kullanıcı
  sayısına ve kalma süresine katılmaz.
- **Hediyeler:** sunucunun hediye kayıtlarından alınır; iptal olan hediye kayda geçmez.
- **Tekrar gelen:**
  - Kişinin bir odaya gelişi ses izni alındığında kaydedilir.
  - Oda kapanıp yeniden açılsa da aynı sahibin odası aynı oda sayılır.
  - Gir-çık ile puan toplanamaz: kişinin en az 30 dakika ayrı kalıp dönmesi gerekir.

## Yönetim paneli

Canlı ayarlar › **Oda sıralaması** grubunda bütün sayılar kod değişikliği olmadan değişir:
- her kriterin açık/kapalı ayarı, kişi başı puanı ve en çok puanı;
- en az konuşma süresi ve konuşmanın, yazılı sohbetin, hediyenin değerlendirme aralığı;
- bir puan için gereken hediye jetonu ve kalma süresi katsayısı;
- tekrar gelende geriye bakılan süre ve en az ayrı kalma süresi;
- AFK süresi ve sayılmak için en az kalma süresi;
- güncelleme sıklığı (15–600 sn).

Panelde **Oda sıralaması** sayfası:
- Her açık odanın toplam puanı ve altı kriterin ayrı ayrı puanı, kaç kişi, kaç AFK, ortalama kalma süresi görünür.
- **Şimdi hesapla** düğmesi puanı bir dakika beklemeden yeniden hesaplar.
- **Sabitle:** oda sahibinin 8 haneli ID'si, sıra (1 en üst), isteğe bağlı bitiş zamanı ve not. Sabitleme oda sahibine
  bağlıdır; oda kapanıp yeniden açılsa da sabit kalır. Bitiş zamanı geçince kendiliğinden düşer.
- **Kaldır:** sabitlemeyi kaldırır.

Her sabitleme ve kaldırma denetim kaydına yazılır.

## Eski APK'lar

- Eski APK listeyi kendi içinde kişi sayısına göre yeniden sıralar; sabitleme ve puan sırası onda görünmez.
  Yeni APK'da görünür.
- Hangi 100 odanın geleceği ise eski APK için de yeni sıraya göre seçilir. Eski APK da sabitlenen odayı, puanı yüksek
  odayı ve kendi odasını listede görür, yalnız onları kişi sayısına göre dizer.
- Eski APK rapor göndermez. Onu kullanan kişiler odada ve AFK değilmiş gibi sayılır, ama konuşma ve yazma puanı
  getirmez.

## Bilinen sınırlar

- Konuşma ve yazma telefonun raporuna dayanır. Değiştirilmiş bir uygulama "konuştum" diyebilir. Bunun etkisi
  sınırlıdır: yalnızca o anda odada ve mikrofonu açık biri için, raporu başına en çok 1 dakika ve kişi başı en çok
  2 puan (ayardan değişir).
- Raporlar sunucunun belleğinde tutulur; sunucu yeniden başlayınca son birkaç dakikanın konuşma ve yazma puanı sıfırlanır.

## Mikrofonda AFK (30 Kasım 2026)

- Mikrofonu açık olan AFK sayılmaz. Mikrofonu kapalı ve 60 dakikadır ekrana dokunmayan kişi Balkon'a alınır.
- 55. dakikada "Hâlâ burada mısın?" uyarısı çıkar; ekrana dokunmak yeter.
- Odaya "X uzun süre hareketsiz kaldığı için Balkon'a alındı" yazılır.
- Balkon'a alınan kişi 15 dakika mikrofona çıkamaz. Denerse "Uygulamada olmadığın için sistem tarafından mikrofondan indirildin. N dakika sonra mikrofona çıkabilirsin" yazar.
- Süre dolmadan bir mikrofona oturursa (ör. eski uygulamayla) yeniden indirilir.
- Bekleme kaydı sunucunun belleğinde tutulur, veritabanına yazılmaz; sunucu yeniden başlarsa bekleme erken biter.
- Oda sahibi, Patron koltuğundaki kişi ve onaylı ajans sahipleri (13 Ara 2026) hiçbir mikrofonda alınmaz; taçlı 1. koltuk dahil.
- **Değişmez sahip kuralları** (15 Ara 2026): bu muafiyetler, "sahip odaya girince kimse mikrofonundan kalkmaz, 1. koltuktaki de" ve "kilitli mikrofonda kimse kalmaz" kuralları `server/api/test/sahip-kurallari.test.mjs` içinde her koltuk numarası için (1. koltuk dahil) korunur. Koltuk kodunu değiştiren bu testi kırarsa kural bozulmuş demektir; testi değil kodu düzelt. Sahiplerin yeni kalıcı kuralı da buraya eklenir.
- **Sahip odaya girince kimse kalkmaz** (sahip, 1 Ocak 2027; 14-15 Aralık'taki "sahip gelince oturan yer açar" kuralının yerine): 1. koltuk boşsa sahip oraya, doluysa ilk boş mikrofona oturur, boş mikrofon yoksa Balkon'da kalır. 1. koltuktakini yalnız sahibin kendi dokunuşu ("Koltuğuma geç") boş mikrofona alır. Düzen küçülünce dışarıda kalan sahip de boş mikrofona geçer; 1. koltuktaki ancak hiç boş mikrofon yoksa yer açar. 1.2.13 ve öncesi girişte oturanı kaldırmayı ister: sunucu ilk 8 saniyede bunu kabul etmez, sahibi boş mikrofona kendisi koyar (`server/api/rooms.mjs` ownerEntry).
- Kilitli 1. koltuk (15 Ara 2026): oda yöneticileri kilitli 1. koltuğa dokununca "Kilidi aç" çıkar ("1. koltuk yalnız bana" açık olsa da). Oda sahibi kilitli 1. koltuğa oturursa (dokunarak ya da odaya girince) kilit kendiliğinden kalkar ve Moderasyon geçmişine yazılır. Eski APK'larda 1. koltuğa dokunmak menü açmadığı için kilit açmanın tek yolu budur. Başkası için kilit aynen geçerlidir.
- Eski APK'lar dokunma bilgisi göndermediği için onlara hiç dokunulmaz.
- Uygulama arka plana geçince telefon bunu hemen bildirir. Son bildirim "arka planda" diyorsa hareketsizlik süresi işlemeye devam eder.
- Ayarlar: Canlı ayarlar › Oda sıralaması › Mikrofonda AFK: süre 60 dk, bekleme 15 dk; 0 yazılırsa kapanır.
- Teknik: `server/api/afk-seat-rules.mjs`, `room-rank.mjs`; test `test/afk-seat.test.mjs`.

## Panel düzeni (30 Kasım 2026)

- Ayarlar Canlı ayarlar'da kendi sayfasında (Oda sıralaması), kriter kriter ayrı kartlarda: Genel, 1–6 puan kriterleri ve Mikrofonda AFK.
- Her kartta önce "açık mı", sonra "en çok puan", sonra nasıl sayıldığı gelir.
- Oda sıralaması sayfasının üstünde "Puan nasıl hesaplanır" tablosu var: her kriterin durumu, bugünkü sayılarla nasıl puan aldığı, en çok puanı ve toplam.
