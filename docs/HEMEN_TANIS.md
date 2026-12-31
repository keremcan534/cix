# Hemen Tanış (rastgele sesli/görüntülü eşleşme)

Kaynak: *Similarclup – Hemen Tanış Özellik Gereksinimleri*. Uygulama şu an prototip olduğu için eşleştirme sunucusu yerine zamanlayıcılar kullanılıyor. Durum geçişleri, ücret ve kaynak kuralları ise gerçek akışla aynı.

## Canlı sürüm: çağrı kartı (27 Aralık 2026)

Bugün telefonlarda çalışan Hemen Tanış budur (`server/api/one-on-one.mjs`, `match-rings.mjs`; uygulamada `components/live-match.tsx`). Aşağıdaki "Dosyalar" ve sonrası ilk prototipi anlatır; prototip yalnız sunucusuz demo sürümünde açılır.

Sahiplerin isteği: erkek sıraya girince uygulamadaki uygun kadın yayıncılara "Biri tanışmak istiyor · Katıl" kartı çıkar, ilk basan görüşür.

| Konu | Kural |
|---|---|
| Kime gider | Uygulaması açık (canlı hattı bağlı) bütün uygun yayıncı kadınlara: hangi sayfada, odada, mikte ya da Balkon'da olursa olsun. O türün aramasını (sesli / görüntülü) kapatan, "Beni kimler arayabilir?" ayarı uymayan, engelleşen, son 10 dakikada onunla eşleşen, görüşmede olan ve Hemen Tanış'a giremeyen (doğrulama, yaptırım, ekip/test duvarı) almaz. |
| Bekleyen kadın varsa | Kart çıkmaz; eskisi gibi hemen eşleşir. |
| Kart | Gelen aramanın kartıyla aynı bileşen (`components/incoming-call.tsx`), aynı titreşim. Katılmadan önce kim olduğu yazmaz. Ücretli eşleşmede "Sesli · Her dakika 60 elmas kazanırsın" yazar; ücretsizde yalnız "Sesli" ya da "Görüntülü" (sahiplerin kararı: "ücretsiz" yazmaz). |
| Katıl | İlk basan alır; sunucu eşleştirme kilidinde (28028) sırayla bakar, bir karttan en çok bir görüşme çıkar. Diğerlerinde kart hemen kapanır; aynı anda basan "Başka biri senden önce katıldı." görür. Görüşme cevaplanan arama gibi açılır: mikteki kişi Balkon'a iner, odası susar, bitince yerinde kalır. |
| Reddet | Kart yalnız o kişide kapanır; mikte kalır, oda sesi değişmez. |
| Süre | 40 saniye. Erkek çıkarsa, eşleşirse ya da uygulaması 12 saniye ses vermezse kart erken kapanır. Uygulama arka plana gidince kart silinir, dönünce hâlâ bekleyen varsa yeniden okunur. |
| Kimse katılmazsa | Erkek "Şu an müsait kimse yok", **Tekrar dene** ve çevrim içi kadınları (Selam, Ara) görür. Jeton ve ücretsiz hak gitmez. |
| Başka biriyle tanış | Aradığı kişi açmazsa, reddederse ya da meşgulse arama sonu ekranında çıkar; aynı türle Hemen Tanış'ı kendiliğinden başlatır. Hemen Tanış'a giremeyene çıkmaz. |
| Kart yağmuru | Son 10 dakikada kimsenin katılmadığı 5 çağrısı olan erkeğin yeni beklemesi kart çıkarmaz; sırada normal bekler. |
| Eski uygulama (1.2.10 ve öncesi) | Kartı bilmez, sunucu ona göndermez. Eski uygulamadaki erkeğin beklemesi yeni uygulamalı yayıncılarda kart çıkarır; kendisi 40 saniyeden sonra da eskisi gibi bekler. |
| Uygulama kapalıysa | Bildirim gitmez. |

Fiyat, ücretsiz hak ve elmas kuralları değişmedi: ücretsiz eşleşmede yayıncı elmas kazanmaz.

**Uçlar:** `POST /api/match/state` `{ring: true}` (yeni uygulama; kimse katılmadıysa `{state: 'idle', nobody: true}`) · `GET /api/calls/current?rings=1` → `{call, rings: [{id, mode, seconds, earn}]}` · `POST /api/match/accept` `{ring}` → `{call, rights}` ya da 409 `ring_taken` / `ring_over` · canlı hat `GET /api/live?match=1` → `{type: 'match_ring', ring, on}`. Tablo `match_rings` (göç 333; 30 gün sonra silinir).

**Testler:** `server/api/test/match-ring.test.mjs`, `money-fuzz.test.mjs` (aynı karta aynı anda basma), `app/tests/match-ring.test.ts`.

## Dosyalar

| Dosya | Görevi |
|---|---|
| `src/lib/media.ts` | Mikrofon ve kameranın sahibi: oda mı, bire bir görüşme mi? Aynı anda tek bire bir görüşmeye izin verir. |
| `src/lib/match.ts` | Eşleşme motoru: belgedeki 12 durum, ücretlendirme, iade, meşgul kontrolü. |
| `src/components/match-layer.tsx` | Her ekranda görünen katman: arama göstergesi, eşleşme kartı (odadayken de çıkar), sonuç bildirimleri. |
| `src/app/eslesme.tsx` | Hemen Tanış ekranı: Sesli Tanış / Görüntülü Tanış, filtre, test senaryoları, durum geçmişi. |
| `src/app/tanis.tsx` | Görüşme ekranı: mikrofon, kamera, sonlandır, sonraki, şikâyet, engelle, görüşme sonu özeti. |
| `src/app/oda/[id].tsx` | Oda kamerası. Görüşme başlayınca koltuk bırakılır, mikrofon ve kamera kapanır, kullanıcı odada kalır. |
| `src/app/arama/[id].tsx` | Doğrudan aramalar da aynı medya kuralına bağlı (Senaryo C). |

## Kurallar

- **Ücret:**
  - Sesli 20 jeton/dk, görüntülü 40 jeton/dk (`MATCH_PRICE`).
  - Arama ve kabul bekleme ücretsiz. Ücret bağlantı kurulduğu an başlar.
  - İlk dakika (sahiplerin kuralı, 25 Kasım 2026; Canlı ayarlar › Birebir ve eşleşme): görüşme 10 saniyeyi geçerse tam 1 dakika alınır, daha kısası ücretsizdir. Yayıncı ilk dakikanın elmasını görüşme 30 saniyeyi geçerse kazanır; 10–30 saniye arası biten görüşmenin dakikası kimseye elmas olmaz, sistemde kalır.
  - Sonraki her dakika başında ücret alınır. Bakiye bir sonraki dakikaya yetmeyecekse uyarı çıkar; dakika dolunca görüşme güvenli şekilde sonlanır.
  - Bakiye yetersizse görüşme hiç başlatılmaz.
- **Reddetme, iptal, bağlantı hatası:** Ücret alınmaz.
- **Beklerken çıkış (canlı sürüm, Aralık 2026):** Bekleyen kişi geri tuşuna ya da Vazgeç'e bastığında sunucu onu tam o anda biriyle eşleştirmiş olabilir; telefonu bunu henüz duymamıştır. Sunucu böyle bir eşleşmeyi (12 saniyeden yeni) çıkışta kapatır, karşı taraf "Görüşme bitti" görür. Kapatma normal kapatma gibidir; yalnız ilk dakika için süre, bağlantısı kopan görüşmedeki gibi telefonların eşleşmeye son sinyaline kadar sayılır. Çıkanın telefonu eşleşmeyi hiç duymadığı için süre sıfırdır, ücret doğmaz (çıkış zayıf bağlantıda 10 saniyeden sonra gelse de). Eskiden bu eşleşme çıkan kişinin telefonunda ekransız sürüyor, ödeyen dakika ücreti ödüyordu. Eski APK'lar da yalnız beklerken çıktığı için sunucudaki düzeltme onlarda da geçerli. Yeni APK ayrıca ekrandan çıkarken yolda olan cevapların getirdiği eşleşmeyi kapatır ve biten görüşmenin geç gelen ses bağlantısıyla odaya girmez.
- **Oda:**
  - Kabul edince mikrofon koltuğu (patron koltuğu dahil) boşaltılır, mikrofon ve kamera kapanır, konuşmacı sırasından çıkılır. Kullanıcı odada kalır.
  - Görüşme boyunca odada koltuğa oturma, mikrofon, kamera ve sıraya girme kilitlidir; dokununca nedeni yazar.
  - Görüşme bitince hiçbir şey kendiliğinden açılmaz.
  - Ödeyenin jetonu bittiği için biten eşleşmede "Jeton yükle" düğmesi çıkar ([`ARAMA_JETON.md`](ARAMA_JETON.md)).
  - Görüşme sürerken odaya giren kişi dinleyici olarak başlar.
- **Meşgul:** Başka bir bire bir görüşmedeyken yeni eşleşme başlamaz, bulunan eşleşme "meşgul" ile kapanır. Doğrudan arama da "Meşgulsün" uyarısıyla reddedilir.
- **Güvenlik:** Görüşme ekranından şikâyet etme ve "engelle ve görüşmeyi bitir" var. Eşleşme havuzu engellenenleri, arama kabul etmeyenleri ve kısıtlı hesapları dışarıda bırakır.

## Kabul testleri (web prototipinde, Playwright ile)

| # | Senaryo | Sonuç |
|---|---|---|
| 1 | Mikrofonu açık kullanıcı eşleşmeyi kabul eder | ✅ Koltuktan iner, odada kalır, odada "görüşmedesin" şeridi çıkar |
| 2 | Kamerası açık kullanıcı kabul eder | ✅ Oda kamerası kapanır, üyelik sürer |
| 3 | Dinleyici kabul eder | ✅ Odadan çıkarılmaz |
| 4 | Görüşmede oda mikrofonu | ✅ Mikrofon/el kaldırma kilitli, uyarı gösterilir |
| 5 | Görüşmede oda kamerası | ✅ Kamera düğmesi yok/kilitli, ikinci yayın oluşmaz |
| 6 | Görüşme sonrası | ✅ Koltuğa ve kameraya otomatik dönüş yok (odaya yeniden girişte de) |
| 7 | Görüşmedeyken ikinci görüşme | ✅ "Meşgulsün: Zaten bir Hemen Tanış görüşmesindesin" |
| 8 | Karşı taraf reddeder / bağlantı kurulamaz / görüşme kopar | ✅ Üçünde de ücret 0, oda üyeliği korunur |
| 9 | Ücret | ✅ 15 sn sesli görüşme = 20 jeton; 10 sn altı = 0 (iade) |

Test senaryoları telefonda da denenebilir: *Hemen Tanış → Test senaryosu (demo)*.

**Not:** Bu testler web sürümünde, tek kişiyle ve sahte (simüle) ses/görüntüyle yapıldı. Belgenin istediği gerçek cihaz ve çok katılımcılı testler için önce ses/görüntü altyapısının (LiveKit) kurulması gerekiyor.

## Sunucuya taşınacaklar

- **Durum makinesi:** Eşleşme durumları ve geçişleri sunucuda olmalı (`match_sessions`: id, kullanıcılar, mod, durum, zaman damgaları). İstemci yalnızca olayları gösterir.
- **Ücret:** Süre ve ücret, medya sunucusunun "bağlandı / ayrıldı" olaylarından hesaplanır. Her dakika tahsilatı benzersiz bir işlem kimliğiyle cüzdan hareketine yazılır; aynı istek tekrar gelse de ikinci kez ücret alınmaz.
- **Kaynak kilidi:** "Tek aktif bire bir görüşme" kilidi kullanıcı başına sunucuda tutulur. Medya tarafında oda yayın izni geri alınır (LiveKit `canPublish=false`), oda dinleme izni (`canSubscribe`) korunur.
- **Karar bekleyenler:**
  - Hemen Tanış ücretli mi olacak, fiyatlar ne olacak?
  - Görüşme süresi sınırı olsun mu?
  - Aynı kişiyle tekrar eşleşmeye ne kadar süre sonra izin verilsin?
