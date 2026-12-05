# Aile — Faz 6 (optimizasyon ve güvenlik)

Şartnamenin 30 ve 31. bölümleri: 10.000+ aile için ölçek ve hile önlemleri. Önceki fazlar:
[`AILE_FAZ1.md`](AILE_FAZ1.md) … [`AILE_FAZ5.md`](AILE_FAZ5.md). Ekran görüntüsü: [`aile-faz6/bekletme.jpg`](aile-faz6/bekletme.jpg)
(puanları bekletilen kişinin Görev Merkezi'ndeki kartı ve itirazı).

## Ne değişti

**Hile taraması.** Saatte bir (Canlı ayarlar › Aile güvenliği › Tarama sıklığı) aileler taranır ve bulunanlar panelin
**Aileler › Şüpheli** sekmesine düşer:

| Durum | Ne zaman işaretlenir (varsayılan) |
| --- | --- |
| Aynı cihazdan birden çok üye | Bir ailenin 2+ üyesi son 30 günde aynı telefonu kullandı |
| Sık aile değiştirme | Son 7 günde 3+ kez aileye katıldı |
| Karşılıklı büyük hediye | Aynı ailenin iki üyesi son 7 günde birbirine her yönde 20.000+ jetonluk hediye gönderdi |
| Birçok ailede görev ödülü | Son 30 günde 2+ farklı ailede görev ödülü aldı |

**Tarama hiçbir şeyi kendisi almaz** (şartnamenin "orantılı işlem" kuralı). Yönetim her kayda bakar ve gerekçeyle karar
verir:

- **Beklet:** o kişinin o ailedeki yeni puanları yazılır ama aileye ve kişiye eklenmez, bekler; o sürede etkinliği
  ailenin haftalık prestijine ve Birlik Anıtı'na da sayılmaz. Kişi Görev Merkezi'nde bunu görür ve itiraz yazar; kendi
  görev ödülleri "Al" yerine kum saatiyle bekler (boşa gitmez).
- **Serbest bırak** ya da **Temizle:** bekleyen puanlar o an eklenir (kişinin başka bekletilen kaydı yoksa).
- **Puanları geri al:** son 1–30 günün puan hareketleri geri alınır (aile deneyimi ve kişinin katkısı düşer); bekleyen
  puanlar iptal olur. Kişinin bu haftaki katkısından yalnız bu haftanın puanları düşer: geçen haftanın puanı yalnız
  toplamdan düşer, bu haftanın geri alma süresi dışında kalan puanı yerinde kalır (5 Aralık 2026'ya kadar seçilen
  günler geçen haftaya uzanınca kişinin bu haftaki katkısı sıfırlanabiliyordu).

Her karar denetim kaydına yazılır; kişinin itirazı kaydın yanında görünür. Aynı evden aile üyeleri tek telefon
kullanabilir: bu yüzden karar insana bırakıldı. Temizlenen ya da geri alınan bir kayıt 30 gün geçerlidir; tarama aynı
durumu 30 gün sonra hâlâ görürse kayıt yeniden "bakılacak" olur. Bekletilen kayıt taramada güncellenmeye devam eder.
"Şimdi tara" yeni bulunanları ayrıca söyler.

**Uyarı.** Bakılmamış şüpheli kayıt 20'ye ulaşınca sunucunun sağlık uyarısı `family_suspicious` verir (15 dakikada
bir çalışan uptime kontrolü GitHub'dan e-posta atar). Aileler › Genel bakış'ta bekleyen ve bekletilen kayıt sayısı görünür.

**Performans.** Yük testi (aşağıda) dakikalık sayımın 10.000 ailede 7–9 saniye sürdüğünü gösterdi; düzeltmelerden sonra
~0,7 saniye:

| Adım | Önce | Sonra | Ne yapıldı |
| --- | --- | --- | --- |
| Haftalık prestij | 5,6 sn | 0,25 sn | Sorgu tek geçişe çevrildi (veritabanı her aileyi her aileyle karşılaştırıyordu). Artık 5 dakikada bir sayılır (listeler zaten 30 saniye önbellekte); hafta biterken kapanmadan önce son bir kez sayılır. |
| Birlik Anıtı | 1,3 sn (ay sonunda ~13 sn olacaktı) | 0,43 sn | Ayın geçmiş günleri günde bir kez sayılıp saklanır; her dakika yalnız bugün okunur. |
| Aile seviyeleri | 0,7 sn | 0,01 sn | Kurallar her aile için ayrı ayrı okunuyordu, artık bir kez. |
| Aile özeti, puanlar | 0,15 sn | 0,03 sn | Yalnız değişen satırlar yazılır. |

Yalnız değişen satırların yazılması diski de rahatlattı: aile özet tablosu her dakika 10.000 satırı yeniden yazıp 40 MB'tan
85 MB'a şişiyordu, şimdi 3,4 MB'ta duruyor. Günlük aile sayımları **70 gün** saklanır (Görev Merkezi son 60 günü
gösterir), eskisi günde bir silinir; yoksa 10.000 ailede günde ~45 MB büyüyüp hiç küçülmeyecekti. Gün ve zaman indeksleri
eklendi; Birlik Anıtı'nın aşama ödülleri yalnız aşama atlayan ailelere ayrıca verilir. Sayım 5 saniyeyi geçerse sunucu
günlüğüne hangi adımın ne kadar sürdüğünü yazar (`family sweep slow`).

**Günlük sayımlar toplu yazılır (5 Aralık 2026).** Aile gelişimi açıkken dakikalık sayım, bugün aile odasında bulunan,
ailesiyle konuşan ya da hediye gönderen her üyenin günlük sayısını tek tek, her biri ayrı bir kayıt olarak yazıyordu;
değişmeyen sayı da her dakika yeniden yazılıyordu. Yük testinde 30.000 üyenin yazılması 3,5–4 dakika sürdü (dakikalık
sayım bir dakikaya sığmazdı). Artık tek seferde yazılır (aynı 30.000 kişi ~0,8 saniye) ve değişmeyen sayı yeniden
yazılmaz. Puanlar ve görevler aynı sayılarla verilir; uygulamada görünen bir şey değişmez. Bir kişinin günün ilk
sayısı yazılırken veritabanı o kişiyi ve ailesini kısa süre kilitler; toplu yazım bunları önce kendisi, kişileri sonra
aileleri, her birini sıra numarasıyla kilitler, öbür işlemlerin yaptığı gibi. Böylece iki kişiyi kilitleyen bir mesaj
ya da iki aileyi kilitleyen bir mücadele toplu yazımla birbirini beklemez (karşılıklı bekleyişte veritabanı ikisinden
birini iptal ederdi: ya kişinin isteği ya o dakikanın sayımı).

**Aile gücü saklanarak sayılır (5 Aralık 2026).** Aile gücü (üyelerin katıldıklarından beri gönderdiği hediyelerin
jetonu) her dakika bütün ailelerde, ayrıca her aile sayfası açılışında ve her katılmada (aile kilitliyken) bütün hediye
geçmişinden yeniden toplanıyordu; hediye tablosu hiç küçülmediği için iş her hediyeyle büyüyordu. Artık her üyenin
geçmiş haftalardaki hediyeleri haftada bir kez (yeni haftanın ikinci günü, Salı 00.00) toplanıp saklanır (göç
`218_family_power_settled`); her seferinde yalnız ondan sonraki hediyeler (en çok bir hafta ve bir gün) eklenir.
4 milyon hediyelik deneme verisinde (10.001 aile, 100.050 üye; paylaşılan, yüklü geliştirme makinesi):

| Ölçüm | Önce | Sonra |
| --- | --- | --- |
| Dakikalık sayımın aile özeti adımı | 4–13 sn | ~1 sn |
| Çok hediye gönderen 50 kişilik ailenin sayfası (katılma da) | 3 sn (yüklüyken 16 sn) | 0,05 sn |
| 10 kişilik sıradan bir ailenin sayfası | 5 ms | 1 ms |
| Yeni sürümden sonraki ilk sayım: herkesin geçmişi bir kez | — | 18 sn, bir kez (2.000'er kişi, kimseyi bekletmeden) |
| Haftalık ekleme (bir haftanın hediyeleri) | — | ~6 sn, haftada bir |

Güç, haftalık hediye, seviye ve aile kapasitesi eskisiyle birebir aynı (10.001 ailede eski hesapla karşılaştırıldı;
yük testi de karşılaştırır); uygulamada ve eski APK'larda görünen bir şey değişmez. Ayrılan üyenin
saklanan kısmı satırıyla gider, dönen üye eskisi gibi sıfırdan başlar.

## Yük testi (yerel, canlı sunucuda asla)

`server/infra/loadtest/family-load.mjs` bu makinede ayrı bir veritabanına aileleri, üyeleri, günlerini ve
hediyelerini doldurur, sonra dakikalık sayımı (aile gücü ve özeti, puanlar, prestij, anıt, tarama) ve listeleri API
üzerinden ölçer. Hediyeler 5 Aralık 2026'da eklendi: üye başına `--gifts` (varsayılan 40; dünden geriye `--gift-days`
90 güne yayılır, bugün yok: bir günün hediyeleri ilk sayımda topluca Faz 3 puanına dönerdi; 10.000 ailede 4 milyon
satır), `--gifts 0` eklemez. Hediyeli ilk sayım herkesin geçmişini bir kez saklar, sonrakiler yalnız son haftayı
toplar; sayımlardan sonra aile gücü tüm geçmişin toplamıyla karşılaştırılır.

```
PGHOST=127.0.0.1 PGPORT=5432 POSTGRES_USER=postgres POSTGRES_PASSWORD=… node server/infra/loadtest/family-load.mjs --families 10000 --members 10 --days 3 --fresh
```

Veritabanı adı `similar_…_load` olmak zorunda, sunucu yalnız `127.0.0.1`. 30 Kasım 2026, bu geliştirme makinesi (paylaşılan
Postgres), **10.000 aile, 100.000 kişi, 3 günlük etkinlik (841.000 günlük sayım satırı)**:

| Ölçüm | Sonuç |
| --- | --- |
| Dakikalık sayım (sunucu açıldıktan sonra ilk) | 1,4 sn (Anıt'ın geçmiş günleri bir kez sayılır) |
| Dakikalık sayım (sonrakiler) | ~0,7 sn (prestijin sayılmadığı dakikalarda ~0,5 sn) |
| Sıralama listeleri | ilk okuma 50–80 ms, önbellekten 2–3 ms |
| Üyenin ekranları (Aile, Görev Merkezi, prestij, anıt, hazine) | 4–19 ms |
| Tablolar | günlük sayımlar 134 MB (3 gün), aile özeti 3,4 MB, anıt 4,6 MB, puan hareketleri 3 MB |

Üretim makinesi (1 çekirdek) bu makineden yavaştır; 10.000 ailede dakikada yaklaşık bir saniyelik iş beklenir. Günlük
sayımlar 70 günde 10.000 ailede ~3 GB eder: aile sayısı bunun üstüne çıkarken diski izleyin (`docs/YUK_TESTI.md`).

## Eski uygulamalar

Değişen bir şey yok; bekletme yalnız puanları etkiler, eski uygulama bunu görmez (yeni uygulama Görev Merkezi'nde
gösterir).

## Ayarlar ve geri alma

Canlı ayarlar › Aile güvenliği: tarama açık/kapalı, sıklık, dört eşik, uyarı eşiği. Tarama kapatılınca yeni kayıt
düşmez; bekletilen kişiler yönetim serbest bırakana kadar bekler. Göç `171_family_guard` yalnız ekler.
Göç `218_family_power_settled` de yalnız iki sütun ekler: sunucu eski sürüme dönerse eski kod onları okumaz, gücü
eskisi gibi tüm geçmişten toplar; yeniden yeni sürüme geçilince saklananlar hâlâ doğrudur (geçmiş hediyeler değişmez,
eski kodun eklediği üye satırları boş başlar).

## Bilerek bu fazda olmayanlar

Ses etkinliğinin sahteliği (sessiz mikrofonla oturma) oda sıralamasının telefon raporuna bağlı; ayrı bir "sahte ses"
kuralı yok. Davetle gelen hesapların gerçekliği Faz 3'teki "aktif yeni üye" eşiğiyle sınırlı (50 katkı).
