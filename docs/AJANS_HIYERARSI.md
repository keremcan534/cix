# Ajans hiyerarşisi ve ajans komisyonu

## Ajanslar birbirine bağlı değil (10 Aralık 2026, sahiplerin kararı): geçerli kural

Her ajans kendi yapısındadır, kimseye bağlı değildir; yayıncısı kendi sorumluluğundadır. İki ajans arasındaki **tek**
ilişki referanstır: bir ajans yeni bir ajans getirince belirli bir süre ödül alır (aşağıda **Referans ajans
komisyonu**). Veritabanında bu kayıt `agencies.parent_id` ve geçmişiyle `agency_parents` tablosudur; `level` 1 =
kendi geldi, 2 = bir ajans getirdi (zincirin uzunluğu değil).

- Getiren ajans, getirdiklerinin yalnız **adını ve durumunu** görür: kod, seviye, yayıncı, rakam, puan, talep yoktur ve
  panellerini açamaz. Bunu açan bir ayar yoktur. Kazandığı ödül kendi defterinde, getirilen ajansın adıyla görünür (ödül
  haftalık komisyonun yüzdesi olduğu için tutarı dolaylı gösterir).
- Ödül süresi bitince bağ kalmaz; getirilen ajans listede kayıt olarak durur. Getiren ajans kapanırsa ödül durur,
  getirilen ajans etkilenmez.
- Getirilen ajans da başka ajans getirip ödül kazanabilir. İki ajans birbirini getirmiş olamaz.
- "Bu ajansı kim getirdi" kaydını yalnız merkez yazar ve düzeltir (panel › Ajans merkezi › Ajanslar › ajans ›
  **Getiren ajansı düzelt**, `POST /api/admin/agency/parent`).
- **BD** (yönetim çalışanı) yalnız kendisine bağlı (getirdiği) ajansların komisyonundan pay alır ve yalnız onları görür;
  o ajansın getirdiği ajans ona sayılmaz.
- Kaldırılanlar: bağımsızlık başvurusu, referans ajans değiştirme ve alt ajans kapatma talepleri; geçiş komisyonu;
  katman sınırı; `parent_sees_subs`, `parent_sees_sub_earnings`, `parent_min_rate`, `parent_zero`, `max_levels`
  ayarları ve ajans (üst ajans değiştirme) transfer ücreti. Eski kayıtlar ve tablolar silinmez.

## Ajans seviyeleri (24 Kasım 2026, sahiplerin tablosu): geçerli komisyon kuralı

Bu bölüm aşağıdaki "Komisyon formülü" ve "Performans motoru" bölümlerinin **yerine geçer**: havuz sınırı, kademeler,
performans puanına göre oran ve üst ajans farkı artık komisyon yazmaz (kayıtları ve ekranları geçmiş için durur).

| Seviye | Komisyon | Haftalık elmas eşiği | Uygulamada |
| --- | --- | --- | --- |
| 0 · Gönül Bağı | %35 | — (avantaj seviyesi) | görünmez |
| 1 · Başlangıç | %50 | 200.000 – 299.999 | görünmez |
| 2 · Bronz | %60 | 300.000 – 499.999 | görünür |
| 3 · Gümüş | %70 | 500.000 – 749.999 | görünür |
| 4 · Altın | %80 | 750.000 – 999.999 | görünür |
| 5 · Platin | %90 | 1.000.000 – 1.499.999 | görünür |
| 6 · Elmas | %100 | 1.500.000 ve üstü | görünür |

- **Hafta:** Pazartesi 00:00 – Pazar 23:59:59 (Türkiye). Eşik, ajansın **kendi** yayıncılarının o hafta kazandığı
  elmastır (komisyon matrahı: hediye, şans hediyesi, ücretli mesaj ve arama; iade düşer). Eşiği tamamlayamayan bir
  önceki seviyeyi alır.
- **Aktif yayıncı şartı:** seviye 1 ve üstü için o hafta bu ajansta en az 10 USD (10.000 elmas) kazanan 20 yayıncı.
  Tutmazsa ajans Gönül Bağı (%35) alır.
- **Yeni ajans:** onaydan itibaren ilk 4 hafta hiçbir şart aranmaz, komisyon sabit Başlangıç %50.
- **Referans ajans:** her ajans yalnız kendi yayıncılarıyla değerlendirilir; getiren ajans seviye farkından pay almaz.
- **Hesap:** hafta içinde her gelir %35'le yazılır (ajans bunu anında görür). Pazartesi 00:00'da hafta kapanır, ulaşılan
  seviyenin farkı tek "Haftalık seviye" satırı olarak eklenir; asistan bu farktan da payını (elmas) alır, BD kendi
  oranını. Kapanmış haftaya geç gelen gelir o haftanın oranıyla yazılır. Haftanın kararı bir kez yazılır, sonradan
  değişen tablo onu değiştirmez.
- **Ekranlar:** uygulama › Ajans ofisi › Özet "Bu hafta" kartı (elmas, aktif yayıncı, sonraki seviyeye kalan, geçen
  hafta); panel › Ajans merkezi › Haftalık seviyeler (her ajansın haftası, süren haftanın önizlemesi) ve Defter ve
  kurallar › Haftalık ajans seviyeleri (tablo). Elle oran ve kademe verilmez.
- **Ekonomi notu:** en üst seviyede 1.000 jetonluk hediye (220 TL) yayıncıya 1 USD (49 TL), ajansa 1 USD daha, BD'ye
  (matrah + ajans payı) × %5 = 0,1 USD bırakır; haftalık yayıncı bonusuyla birlikte en çok ~2,6 USD ≈ 127 TL.
- Kod: `server/api/agency-levels.mjs`, `agency-level-rules.mjs`, `agency-lib.mjs` (`calcEvent`), migration 122;
  testler `test/agency-levels.test.mjs`, `test/agency.test.mjs`.

## Eski kural (24 Kasım 2026'ya kadar)

Aşağıdaki hiyerarşi, formül, performans ve yetki anlatımının üst/alt ajans kısımları geçmiş içindir; geçerli olan en
baştaki iki bölümdür.

Bu belge iki şartnameyi birlikte uygular: **"Üst Ajans, Alt Ajans ve Çok Katmanlı Ajans Yönetim Sistemi"** (Ş1) ve
**"Performansa Dayalı Dinamik Komisyon"** (Ş2). İkisi çeliştiğinde Ş2 geçerlidir (aşağıda "Çelişkiler").

Kod: `server/api/agency-lib.mjs` (kurallar, komisyon motoru), `agency-perf.mjs` (performans motoru),
`agency-ops.mjs` (transfer, ödeme, bağımsızlık), `agency.mjs` (ajans paneli API), `agency-admin.mjs` (merkez API),
`migrations/005_agency_network.sql` (veri yapısı), `test/agency.test.mjs` (kabul testleri).
Uygulama: `app/src/lib/agency-net.ts` (istemci ve türler), `app/src/components/agency-net*.tsx`,
`app/src/app/ajans/index.tsx` (giriş), `ajans/ofis.tsx` (ajans paneli), `ajans/merkez.tsx` (merkez paneli).

## Komisyon matrahı (doğrulandı)

Matrah, **yayıncının aldığı hediye elmaslarıdır**. Yayıncının kendi elması azalmaz: ajans komisyonu yayıncıdan
kesilmez, platform tarafından ayrıca ödenir. Mevcut %40 kuralı bu matrah üzerinden toplam ajans havuzudur.
Hangi gelir türlerinin matraha girdiği merkezin `income_types` ayarıdır (varsayılan: hediye, şans hediyesi ve iade
dahil; kampanya, bonus, görev ödülü, diğer hariç). İade negatif matrahtır ve komisyonu aynı oranlarla geri alır.

**Kur:** 1.000 elmas = 1 USD (sahiplerin kararı, 24 Kasım 2026; önce 5.000). Değer Canlı ayarlar › `diamonds_per_usd`'den
gelir; sunucu ödemeyi bu değerle yazar. Ajans ekranlarındaki USD ve Yayıncılar listesinden paylaşılan tablo (CSV /
E-postayla gönder / Haftalık Rapor) aynı değeri kullanır. Tablo kuru izlemiyor, hep 5.000 elmas = 1 USD ile yazıyordu:
24 Kasım'a kadar bu doğruydu; 24 Kasım'daki 1.000 kararından 5 Aralık 2026'ya kadar paylaşılan tablolarda USD sütunları 5
kat düşüktü (elmas sütunları doğru). O dönem sunucu test modundaydı (test jetonları; test döneminin kayıtları yayın öncesi
silinir, [`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md) › Açılış). 5 Aralık 2026'dan önceki APK'lar güncellenene kadar tabloyu
5.000 ile yazmaya devam eder. Tutarlar sunucuda tam sayı olarak 1/10.000 elmas biriminde hesaplanır, veritabanında
`numeric(20,4)` elmas olarak tutulur.

## Hiyerarşi

Merkez → Ajans → Yayıncı. Bir yayıncı aynı anda tek ajansa bağlıdır; veritabanı da bunu zorlar
(`agency_streamers_one_open` tekil dizini). Referans kaydı zamana bağlı tutulur (`agency_parents.valid_from/valid_to`).

Ajans durumları: `draft → pending → approved`, ayrıca `rejected`, `suspended`, `closed`. Her geçiş
`agency_status_history` tablosuna yazılır. Askıya alma ve kapatma geçmişi silmez.

### Ajans kapanınca (20 Aralık 2026)

Sahiplerin isteği: "kapanan ajansın odası yönetici tarafından da açılamasın"; "ailesi dağıtılsın, ajans sohbeti pasif
duruma düşsün, ailesindeki yayıncılar başka aileye geçerken süre istenmesin". Önceden ajans kapanınca yalnız ajansın
durumu değişiyordu; odası, ailesi bundan habersizdi ve oda açılmaya devam ediyordu.

**Oda** (`agency-room-hold.mjs`): ajansın odası (`agencies.room_id`) hemen kapanır, içindekiler çıkar. Oda sahibi, oda
yöneticileri, platform yöneticisi, panel ve otomatik açılış (tarama) dahil kimse açamaz ve giremez: "Bu odanın ajansı
kapandı; oda açılamaz". Oda silinmez; yöneticileri, üyeleri ve ayarları durur.

- Kural oda sahibinin kimliğine bakar (odanın ID'si sahibinin ID'sidir): sahibi odayı kapatıp aynı ID ile yenisini de
  açamaz ("Odanın bağlı olduğu ajans kapandı; yeni oda açamazsın").
- Yeniden açılır: oda başka bir açık ajansa bağlanırsa (panel › Oda bağla; kapanan ajansla bağı kendiliğinden kalkar),
  oda sahibinin kendi açık ajansı olursa, ya da yönetim odayı serbest bırakırsa (panel › Kapananlar › ajans › **Odayı
  serbest bırak**; `POST /api/admin/agency/room` `roomNo: null`).
- Kapatılan ajans yeniden açılamaz, yalnız askıdaki açılır. Askıdaki ajansın odası eskisi gibi çalışır.
- Kapalı ya da reddedilmiş ajansa oda bağlanmaz, oda oluşturulmaz (409).
- Bu kuraldan önce kapanmış ajansların odaları da kapsanır: açık olan ilk taramada (30 sn) kapanır.

**Aile** (`families.mjs closeFamilyOfAgency`): ajans sahibinin **reisi olduğu** aile aynı anda dağılır, dağıtma süresi
beklenmez, üyelere bildirim gider; geri gelmez. Üyesi olduğu başkasının ailesine dokunulmaz. O ailedeki herkesin (ve
kapanmadan önce o aileden ayrılmış olanların) aile değiştirme beklemesi kalkar. Kuraldan önce kapanmış ajansların
aileleri kendiliğinden dağılmaz.

**Sohbet** (`agency-chat.mjs`): pasif olur. Kapanırken içinde olanlar (sahip, ekip, yayıncılar) eski mesajları okur,
kimse yazamaz (409), üyelerin çevrimiçi bilgisi görünmez. `GET /api/agency/chat/groups` satırında `passive: true`.

**Ajans sohbetinde @bahset** (27 Aralık 2026): "@" yazınca ajanstaki kişiler çıkar; birinin fotoğrafına basılı tutmak da
adını yazar. Bahsedilen kişiye bildirim gider (Ayarlar › Bildirimler › Ajans bildirimleri kapalıysa gitmez), satır onda
altın çerçeveli görünür.

Yayıncı edinme yolları: davet kodu, bağlantı, başvuru ve merkez ataması. **Davet (ajans çağırır, yayıncı kabul eder) 22 Kasım 2026'dan beri kapalı** (sahiplerin kararı): "Yayıncı davet et" düğmesi kalktı, sunucu her uygulamanın davetini reddeder, bekleyen davetler iptal edildi (yayıncıya bildirim gitmedi). Yayıncı ajans koduyla ya da ajansın davet bağlantısıyla gelir. Sunucunun `.env`'inde `AGENCY_INVITES=1` daveti yeniden açar.

Katılım onayı `join_policy.requires_approval` ile yönetilir.

Referans ajans açma: yalnız merkez (`POST /api/agency/sub/create` ya da panelden). Onaydan önce yayıncı eklenemez ve
komisyon yazılmaz.

## Komisyon formülü

Bir gelirin anında zincir `[yayıncının ajansı, üst ajansı]`, her ajansın o andaki oranı `oran(a)` olsun.

```
alt ajans payı      = matrah × oran(alt)
üst ajans payı      = matrah × (oran(üst) − oran(alt))
toplam              = matrah × oran(üst)          ≤ matrah × pool_cap
doğrudan üst ajans  = matrah × oran(üst)           (yayıncı doğrudan üst ajansa bağlıysa)
```

- `pool_cap` (varsayılan 0,40) ve `top_rate` (varsayılan 0,40) merkez ayarıdır, kodda sabit değildir.
- Üst ajansın farkı en az `parent_min_rate` (varsayılan %1) kalır: alt ajans oranı `top_rate − parent_min_rate`'i aşamaz.
  `parent_zero` açıkken en yüksek seviyede fark sıfır olabilir (varsayılan kapalı).
- Oranlar **geriye dönük değişmez**: her oranın `effective_from` tarihi vardır, yeni oran hep gelecekten başlar.
- **İdempotent:** her gelir `income_events.source_ref` ile tekildir, komisyonu `agency_commissions.income_event_id`
  ile bir kez yazılır (`ON CONFLICT DO NOTHING`). Aynı istek iki kez gelse de ikinci kayıt oluşmaz.
- **Hediye sırasında yazılamayan gelir:** hediye gider, gelir kaydı yazılamazsa ajans işi onu hediyeden (`gift_events`)
  ekler ve komisyonunu hesaplar. 10 dakikada bir çalışan iş son 2 saatin hediyelerine bakar; son 35 günün tamamına
  günde bir, sunucu her açıldığında ve panelden arka plan işleri çalıştırıldığında (`jobs/run`) bakar. Komisyon aynı
  çıkar; yalnız 2 saatten eski bir eksik en geç bir gün sonra eklenir (Aralık 2026: her çalışmada 35 günü baştan
  okumak, 1,2 milyon hediyede 2 saniye sürüyordu). 35 günlük tarama düşerse (veritabanının 60 saniyelik sınırı, bir
  kilit) aynı çalışma son 2 saate yine bakar; tarama her 10 dakikada değil, 1 saat sonra, sonra 2, 4… saatte (en çok
  günde bir) yeniden denenir.
- **Hesaplanmayı bekleyen komisyonlar** (hediyenin işleminde hesaplanamayan gelir): ajans işi, paneldeki "Komisyonları
  hesapla" (`commissions/run`) ve "Dönemi kapat" (`periods/close`) her geliri ayrı işlemde hesaplar. Biri hesaplanamazsa
  (ör. bir kilit) günlüğe yazılır, bekler ve sonraki çalışmada yeniden denenir; ötekiler yazılır, dönem yine kapanır.
  Yanıt kaç gelirin bakıldığını, hesaplandığını ve hesaplanamadığını söyler (`checked`, `computed`, `failed`; dönem
  kapanışında `calc` içinde). Aralık 2026'ya kadar bu iki düğme hepsini tek işlemde hesaplıyordu: biri düşünce
  hesaplananlar da geri alınıyor, istek hata veriyor, dönem kapanmıyordu; ödenen asistanların hesabı da iş bitene kadar
  kilitli kalıyor, getirdikleri yayıncılara gelen hediyeler bekliyordu.
- Her pay `agency_ledger` tablosuna ayrı satır olarak yazılır (`direct`, `difference`, `transition`, `fee`,
  `adjustment`, `reversal`, `assistant`). Finansal ve geçmiş tabloları değiştirilemez ve silinemez (veritabanı tetikleyicisi
  `agency_no_delete` / güncelleme koruması); düzeltme ve iptal ayrı satırdır.
- Her komisyon kaydı hangi ayar ve oran sürümleriyle hesaplandığını `rule_version` alanında saklar.

**BD komisyonu** ayrı defterdedir (`bd_ledger`) ve ajans havuzundan düşmez: `bd_policy.rate × matrah`
(`basis`: `base`, `pool` veya `base_plus_pool`; varsayılan %5, `pool`). Sahiplerin kararı (25 Kasım 2026): BD'nin işi
uygulamaya ajans getirmek ve bu ajanslara destek olmak; komisyonunu yalnız sorumlu olduğu ajansların toplam ajans
komisyonundan alır (10 Aralık 2026: o ajansların getirdiği ajanslardan almaz), yayıncıların elmasından almaz. Platform öder, ajansın payı azalmaz. Oran panelde: Ajans merkezi ›
Ağ kuralları › **BD komisyonu**. Panelde daha önce kaydedilmiş bir `bd_policy` varsa o geçerlidir.

**Örnek** (varsayılanlar): 10.000 elmaslık hediye, alt ajans Başlangıç seviyesinde (%25):
alt ajans 2.500, üst ajans 1.500 (%40 − %25), toplam 4.000 elmas = 0,80 USD. Yayıncının 10.000 elması aynen kalır.

## Referans ajans komisyonu

Sahiplerin kararı (25 Kasım 2026): bir ajans (A) referansıyla yeni bir ajans (B) getirince, B'nin A'ya bağlandığı takvim haftası (Pazartesi 00:00 – Pazar 23:59:59, Türkiye) A komisyon almaz; sonraki 4 haftanın her birinde B'nin o haftaki toplam komisyonunun %5'i, hafta kapanınca (Pazartesi 00:00, ajans seviyeleriyle aynı anda) A'nın bakiyesine eklenir. B'nin komisyonundan bir şey kesilmez (platform öder). 5. haftadan sonra A, B'den komisyon almaz. Kural herkese bağlandığı tarihe göre uygulanır.

- Ayar: panel › Ajans merkezi › Ağ kuralları › **Referans ajans komisyonu** (`referral_policy`: `pct` 0,05, `free_weeks` 1, `weeks` 4).
- Kayıt: A'nın defterinde `difference` satırı (eski uygulamalar da referans kazancı olarak sayar), not "Referans ajans: B · n/4. hafta %5", ref `referral:<hafta>:<B>`; her hafta bir kez. A'ya ajans bildirimi gider. Tutar A'ya B'nin haftalık komisyonunu dolaylı gösterir; sahiplerin kuralının doğal sonucu.
- Kod: `agency-levels.mjs` `payReferral`; test `test/agency-referral.test.mjs`.

## Ajans asistanı

Ajans sahibi, ajansının yayıncılarından ya da ekibinden birini asistan yapabilir (varsayılan en fazla 1,
`assistant_policy.max`). Asistanın getirdiği yayıncıların gelirinde, ajansın kendi komisyonunun (`direct`) sahibin
belirlediği yüzdesi aynı işlemde asistanın cüzdanına elmas olarak geçer; sahibin hesabına eksi bir `assistant` satırı
yazılır. Pay haftada bir değişir ve sonraki pazartesi 00:00'dan (Türkiye) geçerlidir; iade ve ters kayıt payı da geri
alır. Ayrıntı: `docs/AJANS_ASISTANI.md`.

## Performans motoru (§Performans)

Her ajans yalnızca **kendi doğrudan yayıncılarıyla** ölçülür; alt ajansın başarısı üst ajansın puanına sayılmaz.

Kriterler (her biri 0–100):

| Kriter | Ölçüm | Normalleştirme |
|---|---|---|
| Hacim (`volume`) | Pencere içi matrah | En iyi ajansa oran × 100 |
| Aktif yayıncı (`active`) | Son `active_days` günde gelir alan yayıncı | En iyi ajansa oran × 100 |
| Ortalama (`average`) | Hacim / kazanan yayıncı | En iyi ajansa oran × 100 |
| Büyüme (`growth`) | (hacim − önceki pencere) / önceki, [−1, 1] | (g + 1) × 50 |
| Tutma (`retention`) | Pencere başındaki yayıncılardan kalanlar | oran × 100; başta yayıncı yoksa 50 |
| Yeni yayıncı (`acquisition`) | Pencerede katılan | En iyi ajansa oran × 100 |
| Operasyon (`operations`) | Merkezin verdiği puan | Olduğu gibi |
| Güvenilirlik (`reliability`) | 100 − ihlal puanı | Olduğu gibi |

```
puan = Σ (kriter_k × ağırlık_k) / Σ ağırlık_k        (ağırlıklar merkez ayarı, toplamı 100)
```

Seviyeler (varsayılan, hepsi merkezden değiştirilebilir):

| Seviye | Asgari puan | Asgari aktif yayıncı | Alt ajans oranı | Üst ajans farkı |
|---|---|---|---|---|
| Başlangıç | 0 | 0 | %25 | %15 |
| Gelişen | 40 | 3 | %30 | %10 |
| Başarılı | 60 | 5 | %35 | %5 |
| Üst ajansı geçmiş | 60 | 5 | %38 | %2 |
| Çok yüksek performans | 80 | 10 | %39 | %1 |

"Üst ajansı geçmiş" seviyeleri, alt ajansın puanı üst ajansınkinden yüksekse açılır (`overtakes`) ve her iki tarafa bildirim gider.

Seviye değişimi kuralları: yükselme için `promotion_min_periods`, düşme için `demotion_min_periods` ardışık dönem
aynı yönü göstermeli; bir seferde en fazla `max_step` seviye; ani hacim artışı işaretlenir ve kesinleşmesi beklenir;
merkez seviyeyi geçici olarak sabitleyebilir (`tier_hold_until`). Yeni oran **bir sonraki dönemden** geçerlidir
(`performance.effective = next_period`), geçmiş kazançlar değişmez. Deneme değerlendirmesi (`dryRun`) hiçbir oranı
değiştirmez ve ardışık dönem sayısına girmez.

Üst ajans, alt ajansın puanını, seviyesini veya oranını değiştiremez; denemesi reddedilir ve denetime yazılır.

## Transfer

- Yayıncı ayrılma: mevcut ajansın onayı (`needs: ['from']`).
- Yayıncı taşıma: mevcut ve yeni ajansın onayı, `transfer_policy.require_center` açıksa merkez.
- Karar süresi `decision_days`; süre dolunca otomatik işlem (zamanlanmış iş).
- Ücret: `son 30 gün matrah × fee_rate`, matrah `free_below_diamonds` altındaysa ücretsiz. Ücreti kimin ödediği
  (`fee_payer`) ve hangi hesaba gittiği (`fee_account`) ayardır; `owner_choice` açıkken mevcut ajans ücretsiz bırakabilir.
- Geçmiş gelirler eski ajansta kalır; yeni ajans yalnızca transferden sonraki gelirden komisyon alır.

## Ödeme

Ödenebilir tutar: kapanmış dönemlerin ödenmemiş komisyonları, eksi olarak da cezalar (hemen sayılır, aşağıda **Ajans cezaları**). Dönem kapanışı `period_close_days` sonra veya merkezce.
**Bakiyeler (21 Aralık 2026)**: panelde Ajans merkezi › Bakiyeler, `GET /api/admin/agency/balances` (izin
`agencies.view`, salt okunur): her ajansın çekilebilir, hesaplanan, ödemedeki ve ödenen tutarı; son dönemler, ne zaman
kapandıkları (elle mi kendiliğinden mi) ya da ne zaman kapanacakları; kapanan haftanın denetimi: bonus ve seviye koşusu
bitti mi, kuralın ödediği halde bonusu yazılmayan, cüzdana ya da bildirime düşmeyen bonus, iki kez yazılan ve ajans
defterine düşmeyen komisyon.

Talep: `payouts/request` (asgari `payout_policy.min_diamonds`, para birimi USD/TRY). **İki kişi kuralı**
(`two_person`): onaylayan ve ödendi işaretleyen farklı merkez yetkilileri olmalı. Her adım `agency_payout_history`'de.

**Jeton Noktası'na aktarım (6 Aralık 2026, sahipler: "yurt dışından ödeme yapacak durumda değiliz")**: ajans sahibi
ödenebilir tutarın tamamını uygulamadan (Gelir › Ajans komisyonu ya da Ajans ofisi › Ödemeler › "Coins Bank'a aktar")
seçtiği bir Jeton Noktası'na aktarır: `POST /api/agency/payouts/bank` `{id, bank, ref}`. Kararlar:

- Yalnız kapanmış dönemlerin kazancı (cezalar düşülür), ödeme talebiyle aynı satırlar. Tam elmas gider; küsurat bir
  düzeltme çiftiyle (`adjustment`) sonraki ödemeye kalır.
- Anında: elmaslar o an Jeton Noktası'na **elmas olarak** geçer (yayıncının "Anında bozdur"u gibi, kanal `bozdurma`;
  banka onları Çevir ile jetona çevirir, çekemez). Karşılığını (ödeme kuruyla TL) Jeton Noktası ajansa uygulama dışında öder.
- Yalnız ajans sahibi; ödeme yetkili personel aktaramaz. Ödeme talebi yolu da açık kalır; bekleyen bir talep varken aktarılamaz.
- Alt sınır yayıncının bozdurmasıyla aynı (100 elmas); kapatılan ajansın son ödemesinde alt sınır yok.
- Geri alınan kayıt beklerken aktarılmaz (elmas incelemesi, 6 Aralık 2026): iade edilen bir hediyenin geri alımı açık
  döneme düşer; dönem kapanıp kazançtan düşülene kadar aktarım reddedilir (409 `reversal_debt`, listede `bankSale.debt`).
  Jeton Noktası'ndaki elmas geri alınamadığı için. Sahibin para çekme hakkı (`assertCashOut`) aranır; banlı Jeton Noktası'na
  aktarılmaz. Merkezin raporunda "Ödenen ajans ödemesi" yalnız merkezin ödediğini sayar; aktarılan ayrı yazılır (`bankPaid`).
- Kayıt: ödenmiş bir ajans ödemesi (`agency_payouts.bank_id`, `transfer_id`, `pay_tl`) ve bankanın aktarım listesinde bir
  `diamond_sale` satırı (`coin_transfers.agency_id`). Merkez bir şey göndermediği için finans paneline ödeme olarak gitmez.
- Merkez kapatabilir: Ajans ayarları › Ödeme kuralları › `payout_policy.bank_sale` (yazılmamışsa açık). Sunucu bakımda
  `jeton` ya da `exchange` kapatılınca bu da kapanır. Eski uygulamada düğme yoktur; aktarılan ödeme "Ödendi · TRY" ve
  notuyla görünür.

## Yetkiler (RBAC)

Ajans içi roller `staff_roles` (Ajans sahibi, Yayıncı asistanı, BD yöneticisi, Finans sorumlusu …) ve izinleri:
`streamers.view`, `streamers.invite`, `subagencies.view`, `subagencies.create`, `reports.performance`,
`reports.commission`, `reports.export`, `payouts.request`, `staff.manage` vb. Merkez izinleri platform rolüne bağlıdır
(`agencies.manage`, `agencies.ledger`, `agencies.payouts`, `agencies.settings` …). Tüm denetimler sunucudadır;
uygulama yalnızca sunucunun döndürdüğü izinlere göre sekmeleri gösterir. Yetkisiz denemeler de `agency_audit`'e yazılır.

## Veri yapısı (migration 005)

`agency_settings` (sürümlü ayarlar, gerekçeli), `agencies`, `agency_status_history`, `agency_parents`,
`agency_streamers`, `agency_requests`, `agency_rates`, `agency_transitions`, `income_events`, `agency_periods`,
`agency_commissions`, `agency_ledger`, `agency_payouts`, `agency_payout_history`, `agency_transfers`, `staff_roles`,
`staff_assignments`, `bd_assignments`, `bd_ledger`, `agency_violations`, `agency_perf_runs`, `agency_perf_scores`,
`agency_tier_history`, `agency_appeals`, `agency_notices`, `agency_audit`, `presence_log`.

## API

Ajans tarafı (`agency.mjs`):

| Uç nokta | İş |
|---|---|
| `GET /api/agency/me` | Üyelik, ajanslarım, davetler, isteklerim, platform izinleri |
| `GET /api/agency/lookup?code=` | Kodla ajans bul |
| `POST /api/agency/join` | Kod/bağlantı/başvuru ile katılım isteği. Cinsiyet doğrulaması eksikse yanıtta `verify: {state, blocked, day}` |
| `POST /api/agency/requests/respond` · `requests/cancel` | Daveti kabul/ret, isteği geri çek |
| `POST /api/agency/transfer` | Ayrılma veya başka ajansa geçiş talebi |
| `GET /api/agency/overview?id=` | Panel özeti: kazanç, oran, performans, bildirim |
| `GET /api/agency/streamers?id=` | Ajansın kendi yayıncıları (`scope=sub` reddedilir); doğrulaması eksik olanda `verify: {state, blocked, day}`. Silinmiş hesap `deleted: true` ile en sonda gelir (29 Ara 2026): kazanç listesinde durur, Ekip › Ekibe ekle'de çıkmaz. Uygulama ekibe eklenecek yayıncıyı bütün listeden, ID ya da adla aratır (`lib/agency-team.ts`). |
| `GET /api/agency/subagencies?id=` | Getirilen ajanslar: yalnız ad ve durum |
| `GET /api/agency/commissions?id=&kind=&format=csv` | Komisyon defteri, toplamlar, CSV |
| `GET /api/agency/performance?id=` · `report?id=&group=` | Puan, kriterler, geçmiş; dönemsel rapor |
| `GET /api/agency/requests?id=` · `POST invite` · `POST requests/decide` | Katılım istekleri |
| `POST /api/agency/sub/create` · `sub/submit` · `sub/decide` | Merkezin referans ajans kaydı ve onayı |
| `POST /api/agency/apply` | Ajans başvurusu |
| `GET /api/agency/roles` · `staff` · `POST staff/set` · `staff/remove` | Ekip ve roller |
| `GET /api/agency/payouts` · `POST payouts/request` · `payouts/cancel` | Ödeme talepleri |
| `GET /api/agency/transfers` · `POST transfers/approve` | Transfer kararları |
| `POST /api/agency/appeal` | İtiraz |
| `GET /api/agency/notices` | Bildirimler |
| `GET /api/agency/assistants` · `assistants/candidates` · `POST assistants/add` · `assistants/share` · `assistants/remove` | Ajans asistanı (`docs/AJANS_ASISTANI.md`) |

Merkez tarafı (`agency-admin.mjs`): `tree`, `overview`, `list`, `create`, `decide`, `status`, `rate`, `tier`,
`parent`, `assign`, `settings` (GET/POST), `performance/run`, `performance`, `commissions/run`, `income`,
`commissions/reverse`, `reclaim`, `reclaims` (GET), `adjust`, `periods/close`, `payouts` (GET), `payouts/decide`, `transfers` (GET),
`transfers/decide`, `audit`, `roles`, `staff`, `bd`, `ops-score`, `violation`, `appeals`,
`appeals/decide`, `simulate`, `report`, `bd-report`, `jobs/run` — hepsi `/api/admin/agency/…` altında.

## Yayıncıyı eski ajansına geri alma

Bir yayıncı başka bir hesap açıp başka bir ajansa geçmiş, sistem bunu yakalayamamış ama ajanslar kanıtlamışsa merkez
yayıncıyı eski ajansına **geri alır** (sahipler, 5 Aralık 2026). Panelde: Ajans merkezi › Ajanslar › eski ajans ›
**Yayıncıyı geri al** (yetki `app.agency_ledger`); kayıtlar Defter ve kurallar › **Eski ajansına geri alınan
yayıncılar**.

- Merkez yayıncının ID'sini, **hangi günden beri** (varsayılan: bu haftanın pazartesi 00:00'ı, Türkiye; en çok 31 gün
  geri) ve kanıt notunu yazar.
- O günden beri yayıncının şu anki ajansına yazılan her komisyon, asistan payı, BD payı ve kapanmış haftanın seviye
  farkıyla birlikte **ters kaydedilir** (`commissions/reverse` ile aynı yol). Merkezin daha önce ters kaydettiği
  komisyon ters kayıtlı kalır, kimseye yazılmaz.
- Yayıncının yeni ajanstaki bağı o gün biter (o günden sonra başladıysa hiç kalmaz, `end_reason = 'reclaimed'`), eski
  ajanstaki bağı o gün başlar. Aynı gelirler (ve o arada ajanssız geçen gelirleri) **eski ajans için yeniden
  hesaplanır**: eski ajansın kendi oranıyla, haftalık seviyesine sayılarak.
- Eski komisyon satırı silinmez: `reclaimed_at` ve `reclaim_id` ile işaretlenir; gelirin yeni satırının numarası
  `AKM-<gelir>-2`. İstatistikler, sıralamalar ve haftalık seviye (ajansın kendi sayfası ve paneldeki ajans listeleri:
  ağaç, finans listesi, Ajans seviyeleri, alt ajanslar) işaretli satırı saymaz.
- Yayıncının kendi elması değişmez. Bekleyen transfer talepleri iptal olur. İki ajansa bildirim gider, merkezin
  denetim kaydına `streamer.reclaim` yazılır. Aynı istek (`ref`) ikinci kez gelirse hiçbir şey taşınmaz.
- Yeni ajans o parayı çekmişse bakiyesi eksiye düşer; eksi, sonraki kazancından düşülür.
- Finans paneline `agency_move` olayı gider: panel o günden beri yayıncının hediyelerindeki ajans ve BD payını yeni
  ajanstan alıp (`commission_reversal`) eski ajansa yazar (`commission_move`); yayıncının payı yerinde kalır.

## Ajans cezaları

Kanıtlanan durumlarda (başka ajansın yayıncısını kandırıp çekmek, sahte hesap kullandırmak…) merkez ajansa **ceza
keser** (sahipler, 5 Aralık 2026). Ceza **elmas** olarak işler. Panelde: Ajans merkezi › Ajanslar › ajans › **Ceza kes**
(yetki `app.agency_ledger`); türler ve kesilen cezalar Defter ve kurallar › **Ceza türleri** ve **Kesilen cezalar**.

- **Ceza türleri** merkezin elindedir: adı, varsayılan tutarı (0: her seferinde yazılır), ihlal puanı (0–100,
  güvenilirlik puanından düşer), açık/kapalı. Başlangıçta altı tür vardır (Yayıncı ayartma, Sahte ya da çoklu hesap,
  Sahte hediye ya da kazanç oyunu, Kurallara aykırı yayın, Ödeme ya da belge sahteciliği, Diğer); tutarları sahipler
  panelden belirler.
- Ceza kesilince ajans defterine **eksi** bir satır yazılır ve **hemen** sayılır, dönem kapanmasını beklemez. Bakiye
  eksiye düşebilir; eksiyken ajans para çekemez ("Ajansının ceza borcu var: … elmas"). Yeni kazançlar önce borcu kapatır,
  bakiye artıya geçince kalan çekilir (alt limit yine geçerli).
- Ajansın sonuçlanmamış bir ödeme talebi varsa ceza o talepten düşmez, bir sonrakinden düşer; panel bunu uyarır.
- Ajansa bildirim gider. Ajans itiraz ekranından itiraz edebilir; haklı bulunursa merkez cezayı **iptal eder**: aynı
  tutar artı satırla geri yazılır, ihlal puanı artık sayılmaz. Hiçbir kayıt silinmez.
- Kimse kendi ajansına (sahibi, yayıncısı, ekibi ya da asistanı olduğu) ceza kesemez ya da iptal edemez.
- Eski uygulamalar cezayı ajans defterinde "Düzeltme" olarak, notuyla görür; uygulama güncellemesi gerekmez.

## Yayıncı cezaları

Ajans cezasının yayıncı karşılığı (sahipler, 5 Aralık 2026; `streamer-penalty.mjs`, migration 231). Panelde: Ajans
merkezi › Defter ve kurallar › **Yayıncıya ceza kes** (yayıncının 8 haneli ID'si), **Yayıncı ceza türleri** ve **Yayıncılara
kesilen cezalar** (yetki `app.agency_ledger`).

- Türler ajans cezasındaki gibi merkezin elindedir (ad, varsayılan tutar, açık/kapalı; ihlal puanı yok). Başlangıçta altı
  tür vardır, tutarları 0'dır: sahipler panelden belirler.
- Yayıncının elması eksiye düşemez. Bu yüzden ceza, yayıncının **çekilebilir** elmasından hemen alınır; yetmeyen kısım
  **ceza borcu** olur (sahiplerin "borç sistemi"). Hediyeden gelip kilidi açılmamış elmasa dokunulmaz (mağaza iadesine
  karşılıktır); kilit açılınca o da önce borcu öder.
- Borç varken yayıncı o kadar elmasını çekemez, çeviremez, bozduramaz ("Ceza borcun var: … elmas"). Gelen her elmas önce
  borcu kapatır: harcama denemesinde ve her 10 dakikada bir kendiliğinden ("Ceza borcu ödendi" satırı).
- Yayıncıya SimilarClub Sistem'den bildirim (kategori "Yayıncı cezası ve iptali"), ajansı varsa ajansına bildirim gider.
- **İptal**: o cezanın tutarı kadar borç silinir, kalanı (ödenmiş olan) elmas olarak geri yazılır. Hiçbir kayıt silinmez.
- Kimse kendi hesabına ceza kesemez ya da iptal edemez. Ceza ve borç kişinin veri kopyasında (`streamerPenalties`).
- Eski uygulamalar cüzdan geçmişinde "Ceza: …", "Ceza borcu ödendi", "Ceza iptal: …" satırlarını görür; uygulama
  güncellemesi gerekmez.

## Uygulama ekranları

- **Ajans** (`/ajans`): sunucu adresi varsa sunucunun ajans ağı; ajanslarım, üyelik, davetler, katıl/başvur.
  Sunucu adresi olmayan derlemelerde eski yerel prototip görünür.
- **Ajans paneli** (`/ajans/ofis?id=`): Özet, Yayıncılar, Referans ajanslar, Performans, Kazanç, Talepler, Ekip, Asistanlar
  (yalnız sahip). Sekmeler sunucunun verdiği izinlere göre açılır.
- **Ajans Merkezi** (`/ajans/merkez`): Genel (KPI ve organizasyon ağacı), Onaylar, Performans, Kurallar
  (ayarlar ve komisyon simülatörü), Denetim.
- Sunucuya ulaşılamazsa paneller "Örnek veri — sunucu bağlantısı yok" etiketiyle örnek veri gösterir ve işlem
  düğmeleri çalışmaz. Komisyon istemcide hesaplanmaz; simülatör de sunucuya sorar.

## Çelişkiler ve kararlar

- **Alt ajans oranını kim belirler?** Ş1 üst ajansın belirlemesine izin verir, Ş2 yasaklar. Ş2 geçerli: oranı
  yalnızca performans motoru veya merkez belirler.
- Ş1'deki örnek oranlar iş kuralı olarak sabitlenmedi; hepsi `agency_settings` üzerinden değiştirilebilir ve her
  değişiklik gerekçesiyle saklanır.

## Bilinen sınırlamalar

- Komisyon iptali (`commissions/reverse`) BD defterindeki satırı geri almıyor.
- Askıdaki ajans komisyon kazanmaya devam ediyor (yeni yayıncı ve referans ajans alamıyor).
- Kapanmış döneme düşen geç gelir, içinde bulunulan döneme yazılıyor.
- Paneldeki haftalık ve "bu ay" kazanç toplamları gelirin tarihine değil, defter satırının yazıldığı ana göre
  gruplanıyor (dönem ve ödeme hesabı gelir tarihine göre doğru).
- Ekibe yalnızca ajansın kendi yayıncılarından biri eklenebiliyor (arayüz; API kullanıcı kimliği istiyor).
- Ajans rollerinden birinin adı veritabanında hâlâ "Üst ajans yöneticisi" (migration 005); adı değiştirmek yeni bir
  migration ister.
- Canlı sunucuya bu uç noktalar `DEPLOY_SSH_KEY` tanımlanıp dağıtım yapılana kadar gitmez.
- Ajans komisyonu ve nakde çevirme için hukuk görüşü gerekir (`docs/YAYIN_HAZIRLIGI.md` madde 1).

## Ajans kodu 4 hane (27 Kasım 2026)

Sahiplerin isteğiyle yeni açılan her ajansın ve her yeni asistanın kodu **4 haneli** olur (örn. `K7MP`). Kodda harf ve rakam var; 0/O ve 1/I gibi birbirine karışanlar kullanılmaz. Bu kuralla yaklaşık 1 milyon farklı kod üretilebilir. Ajans kodu ile asistan kodu hiçbir zaman aynı olmaz.

- Mevcut ajanslar 8 haneli kodlarını korur; eski kodlar ve paylaşılmış linkler çalışmaya devam eder.
- Sunucu 4 ile 10 hane arasındaki her kodu arar.
- Eski APK'lar da 4 haneli kodla arayıp katılabilir, çünkü uygulamanın arama kutusu 4 haneden itibaren arıyor.
- Kısa kod daha kolay tahmin edilir. Bu yüzden yanlış kod denemesi kişi başı sayılır: bir saatte 10 yanlış koddan sonra (arama ve katılma birlikte) o kişi bir saat kod deneyemez ve "Çok fazla yanlış ajans kodu denedin" uyarısını görür.
  - Sınır sunucuda `AGENCY_CODE_MISSES` ile değiştirilebilir (`agency-lib.mjs`).
- Migration: `138_agency_code_4.sql`. Test: `server/api/test/agency-code.test.mjs`.
