# Oyun masası (Okey, Pişti, Batak, Ludo, Fiske)

2 Aralık 2026, sahiplerin isteği: odada şık, basit masa oyunları. **Ücretsizdir:** jeton, elmas, ödül, sıralama ve
kayıtlı puan yoktur. Puanlar masada kalır, masa kapanınca silinir. Bu yüzden şans oyunu değildir; yine de mağaza
formlarında "oyun var" diye yazılır ([`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md), oyunların beyanı).

## Kullanıcı ne görür

- **Oda menüsü › Oyun masası.** Oda sahibi ve yöneticiler oyunu ve uzunluğunu seçip masayı açar. Odada aynı anda bir masa olur.
- Masa varken mikrofonların üstünde bir **şerit** durur: hangi oyun, kaç kişi, "Sıra sende!". Dokununca masa açılır.
- Okey, Pişti ve Batak tam ekrandır, oda arkada sürer: sesler ve müzik kesilmez. **Ludo** ve **Fiske** odanın üst kısmında durur,
  altta odanın sohbeti, mikrofonu, sesi, emojisi ve hediyesi kullanılır (aşağıda "Ludo" ve "Fiske"). Aşağı ok masayı küçültür, koltuk sizde kalır.
- **İlk mikrofon sırası masa açıkken de görünür** (27 Aralık 2026), beş oyunda da: izleyenler ilk sıraya oturur, konuşmaları ve
  emojileri görünür. Ludo ve Fiske odanın başlığının ve ilk sıranın altında başlar; Okey, Pişti ve Batak'ta sıra pencerenin
  içinde, başlığın altındadır. Koltuklar odanın kendi koltuklarıdır: boşa dokunan oturur, birine dokununca kartı açılır (tam
  ekran masa önce küçülür). Patron koltuğunda biri varsa o da sıradadır. Arka sıralar masa kapanınca geri gelir. Ölçüler
  `app/src/lib/tables/room-row.ts` içindedir; 700'den kısa ekranda yüzler ve tahta küçülür.
- **Kazanan, roket ve genel hediye bandı** masa açıkken de her zamanki yerinde, odanın üstünde çıkar (27 Aralık 2026). Tam ekran
  masada da görünür; banttan başka odaya geçen kişinin masası küçülür.
- **Okey, Pişti ve Batak'ta emoji** (27 Aralık 2026): üst çubukta, menünün yanındaki gülen yüz odanın kendi emoji ekranını masanın
  içinde açar; masa küçülmez. Emoji mikrofonda oturanın koltuğunda, masada oynayanın masadaki yüzünde görünür. İkisinde de
  oturmayana neden gönderemediği yazılır. Seçince, yana dokununca ve geri tuşunda kapanır. Ludo ve Fiske'de odanın altındaki
  emoji düğmesi kullanılır, masada ayrı düğme yoktur.
- Boş koltuğa odadaki herkes oturur. Oyun başlayınca boş kalanlara **bot** geçer. Süren oyunda botun yerine de oturulur.
- Süre biterse masa o kişinin yerine oynar; üst üste iki kez olursa yerine bot geçer.
- El bitince 9 saniye sonra yeni el dağıtılır; "Hemen devam" beklemez. Masada kimse kalmazsa masa silinir.
- Menüde: nasıl oynanır, masa sesi (yalnız bu telefonda; Ludo ve Fiske'de tahtanın köşesindeki düğmede), masadan kalk, masayı kapat.

| Oyun | Kişi | Seçenek | Kural özeti |
| --- | --- | --- | --- |
| Okey | 4 | 3, 5 ya da 10 el | Seri/grup ya da 7 çift. Bitiş 2 puan; çiftle ya da okey atarak 4. Biten taş gösterilir. |
| Pişti | 2, ya da 4 (eşli) | tek el, 51, 101 puan | As ve Vale 1, sinek 2'lisi 2, karo 10'lusu 3, çok kart 3, pişti 10, Vale piştisi 20. |
| Batak | 4 | 3, 5 ya da 11 el | İhaleli: 5–13 söz, en yüksek söyleyen kozu seçer. Söz tutmayan sözü kadar kaybeder. |
| Ludo | 2 ya da 4 | Klasik 4 pul (varsayılan), Hızlı 2 pul | Bütün pullarını ilk eve sokan kazanır. Roketli kareler pulu çoğunlukla ileri, bazen geri uçurur. |
| Fiske | 2, ya da 4 (eşli) | yok | Diski çekip bırak, kendi dokuz pulunu köşe deliklerine sok. Kırmızı son puldan önce girmeli. |

## Ludo (22 Aralık 2026, sahiplerin isteği)

**Kurallar**
- 6 atan pulunu yola çıkarır. 6 atan, pul kıran ya da pulunu eve sokan bir daha atar; üst üste üçüncü 6 sırayı geçirir.
- Eve tam sayıyla girilir. Yıldızlı karelerde, çıkış karelerinde ve yan yana duran iki pulda kırma olmaz.
- **Üst üste boş zar yok (23 Aralık 2026):** arka arkaya iki kez hiçbir pulunu oynatamayan kişinin üçüncü zarı mutlaka
  oynanabilen bir sayı gelir (çıkışta 6, evin önünde gereken sayı). Bu, uygulamadaki kurallarda da yazar.
- **Roketli kareler:** yolda 4 tane vardır. Üstüne gelen pul roket olur; 100 uçuşun 70'i 1–6 kare **ileri**, 30'u (tuzak) 1–3
  kare **geri** gider. Yönü ve kaç kare uçacağını sunucu rastgele seçer; geri giden pul çıkış karesinin arkasına düşmez,
  roketin indirdiği yeni bir roketli kare bir daha uçurmaz. (İlk hali: 8 kare, yarı yarıya ileri/geri, ikisi de 1–6 kare.
  Kullanıcılar "çok geri atıyor, fazla var" dediği için 23 Aralık 2026'da değişti.)
- **1.2.9'un açtığı masada** roketli kare yine 8'dir: o sürüm sekizini de çizer. Yeni uygulama masayı `rockets: 4` ile açar ve
  kaç roket çizeceğini masadan okur. Yeni uygulamanın açtığı masaya 1.2.9 ile oturan 8 roket görür, dördü uçurmaz.
- Zarı ve roketi **sunucu atar**; değiştirilmiş bir uygulama kendi zarını gönderemez. Tek hamle varsa kendiliğinden oynanır.
- Hamle süresi 15 saniye. Ölçülen maç süresi (300 maçın ortancası; insan hızında, zara 1,2, pul seçmeye 2 saniye): 4 kişi 4 pul
  29 dakika, 4 kişi 2 pul 9 dakika, 2 kişi 4 pul 11 dakika, 2 kişi 2 pul 4 dakika. Süreyi roketler değil, pul sayısı ve kırmalar
  belirler: roket kuralı değişince 4 kişi 4 pul en çok 2 dakika kısalıyor.

**Ekran**
- Tahta ekranın enindedir, benim rengim hep sol alttadır. Masa tahtanın bittiği yerde biter; altta odanın sohbeti, yazı alanı,
  mikrofonu, "Oda sesi", mesajları ve hediyesi açıktır. Yazarken tahta sohbetin son satırlarına yer açar. Oda roketi ve müzik
  çubuğu masa açıkken gizlenir.
- Hediye, giriş, roket, Hareketli ve Şanslı efektleri tahtanın **altında** kalır, oyunun üstüne hiçbir efekt çizilmez (22 Aralık
  2026; oda içi API oyunlarıyla aynı kural). Şanslı şeritleri tahtanın altındaki sohbet alanında çıkar; duyuru bandı odanın üstündedir.
- Zar, oyuncunun yanında durur; sıra sendeyken parlar ve **zarın kendisine dokunulur** (ayrı düğme yoktur).
- **1.2.9'da zar takılıyordu:** telefonda ilk atıştan sonraki her atışta zar havada donuk duruyor, sonra sayı çıkıyordu. Telefonun
  tekrar eden animasyonu değerin **durduğu yerden** başlar, tarayıcınınki baştan; bu yüzden tarayıcıda görünmez. Döngüden önce
  değer 0'a alınır (`Animated.loop` kullanan her yerde gerekir). Peş peşe aynı sayı gelince ikinci atışın dönmemesi de düzeldi.
- **Emoji:** oyuncu odanın emoji ekranından bir emoji seçince emoji, oyundaki profil fotoğrafının üzerinde oynar; mikrofonda
  olması gerekmez (Sahne animasyonları yine yalnız mikrofondan gönderilir). Mikrofonu olmayan oyuncunun emojisini yalnız masası açık olanlar görür. "Koltuk tepkileri" ayarına uyar.
- **Ses:** tahtanın sağ üst köşesindeki küçük düğme iki çubuk açar: "Müzik" ve "Oyun sesi". Yalnız bu telefonda saklanır.
  Odada müzik ya da video çalarken, görüşmedeyken ve "Oda sesi" kapalıyken oyunun müziği susar.

**Dosyalar:** kurallar `server/api/tables/ludo.mjs`; tahtanın sayıları ve hareketlerin hesabı `app/src/lib/tables/ludo.ts` (süreler iki
tarafta aynı olmalı, testi var); ekran `app/src/components/tables/ludo.tsx` ve `ludo-sounds.tsx`; tablo izni göç `317`.
Görseller ve müzik: [`VARLIK_KAYNAKLARI.md`](VARLIK_KAYNAKLARI.md) madde 6.

**Eski uygulamalar** Ludo'yu tanımaz: odada masa yokmuş gibi görür, o odada başka masa açmak isterlerse "açık bir Ludo masası
var" cevabını alırlar.

## Fiske (22 Aralık 2026, sahiplerin isteği)

Karambol (carrom) oyunu, bizim adımız ve bizim çizimimizle. Ludo'dan ayrı bir oyundur; masanın düzeni, müzik ve ses çubukları,
emoji ve "efektler oyunun altında kalır" kuralı Ludo'yla aynıdır.

**Kurallar**
- 9 açık, 9 koyu, 1 kırmızı pul. 2 kişi karşı karşıya oynar; 4 kişide karşılıklı oturanlar eştir. Başlayan taraf açık pulları alır.
- Oyuncu **diski** kendi çizgisine koyar, geri çekip bırakır. Kendi pulunu köşedeki deliğe sokan bir daha vurur, sokamayan
  sırayı verir. Rakibin pulunu sokarsan onun hanesine yazılır.
- Disk deliğe düşerse sıra geçer ve o tarafın bir pulu ortaya döner.
- **Kırmızı** son puldan önce girmeli. Sokan, aynı vuruşta ya da hemen sonrakinde kendi pulunu da sokarsa kırmızı onundur, yoksa
  ortaya döner. İki kez döndükten sonra sokanda kalır (oyun uzayıp gitmesin diye). Kırmızı alınmadan giren son pul geri döner.
- Bütün pullarını ilk bitiren taraf kazanır; bir oyun bir maçtır.
- Vuruşu **sunucu hesaplar**: telefon yalnız diskin yerini, yönünü ve gücünü gönderir, pulların nereye gideceğine karar veremez.
- Vuruş süresi 20 saniye. Botlarla ölçülen maç (60'ar maçın ortancası): 2 kişi 37, 4 kişi 32 vuruş, yaklaşık 2 dakika; insanla daha uzun
  sürer. Bot bilerek kusursuz vurmaz.

**Ekran**
- Tahta ekranın iki kenarına kadar uzanır ve benim tarafım hep alttadır; herkes tahtayı kendi yönünden görür.
- Disk **kendi çizgisinin üstünde** sağa sola kaydırılır (alttaki ayrı oluk sahiplerin isteğiyle kalktı). Geri çekince ok gücü,
  noktalı çizgi ilk neye çarpacağını gösterir. Parmak diske geri dönerse vuruş yapılmaz.
- Sıradaki oyuncunun nişanı öbür telefonlarda **canlı** görünür (odanın bağlantısından saniyede en çok 10 küçük paket; sunucuya gitmez).
  Bot da vurmadan önce nişan alır.
- Oyuncular ve kalan pul sayıları tahtanın üstünde tek sıradadır; kırmızıyı alanın yanında taç durur.
- Sağ üstteki **ayar düğmesi**: "Müzik", "Oyun sesi" ve **"Nasıl oynanır ve kurallar"** (resimli). Aynı sayfa üç nokta menüsünde de vardır.
- "Animasyonları azalt" açıkken pullar yolunu göstermeden yeni yerine geçer.

**Dosyalar:** kurallar ve bot `server/api/tables/fiske.mjs`, çarpışmaların hesabı `server/api/tables/fiske-shot.mjs`; telefonun sayıları ve
vuruşu oynatma hesabı `app/src/lib/tables/fiske.ts` (iki taraf aynı olmalı, testi var); ekran `app/src/components/tables/fiske.tsx`, kurallar
sayfası `fiske-rules.tsx`; canlı nişan `app/src/lib/live/room-bus.ts` (`aim`); tablo izni göç `318`. Görseller ve sesler:
[`VARLIK_KAYNAKLARI.md`](VARLIK_KAYNAKLARI.md) madde 6.

**Eski uygulamalar** Fiske'yi Ludo gibi tanımaz: odada masa yokmuş gibi görür, başka masa açmak isterlerse "açık bir Fiske masası
var" cevabını alırlar.

## Nasıl çalışır

- **Sunucu dağıtır ve karar verir** (`server/api/tables.mjs`, kurallar `server/api/tables/*.mjs`). Her hamle denetlenir; her
  telefona yalnız kendi elini gösterir. Değiştirilmiş bir uygulama başkasının elini göremez, sırasız oynayamaz.
- Masa `game_tables` tablosunda (migration `199`) oda başına tek satırdır; bir gün dokunulmayan silinir. Hesap silinince
  kişi masalardan çıkarılır. Veri kopyasına girmez: kişisel bir kayıt değil, süren oyunun o anki hali (`my-data-tables.mjs`).
- **Odadaki herkese** yalnız özet gider (açıldı, kişi değişti, başladı, bitti). **Hamleler** yalnız oturanlara ve masası
  açık olanlara gider.
- Aynı anda en çok 150 masa (`TABLES_MAX`). Okey'de en yavaş hamle denemede 7 ms sürdü.
- **Eski uygulamalar** bu paketi ve adresi tanımaz: hiçbir şey görmez, hiçbir şey bozulmaz.
- **Kapatma anahtarı:** Canlı ayarlar › Kapalı özellikler › Oyun masası (`tables`). Yeni masa, oturma ve el durur; süren el
  biter. Yalnız acil durum içindir; incelemede kapatıp sonra açmak için kullanılmaz.

## Uygulama

- `app/src/lib/tables/*`: sunucu cevabının okunması (bozuk ya da tanınmayan cevap "masa yok" sayılır), Okey ıstakası, kartlar.
- `app/src/lib/live/tables.ts`: masanın telefondaki hali. `app/src/components/tables/*`: ekranlar.
- **3 Aralık 2026 tasarımı:** salon arka planı, altın çerçeveli çuha, oyun kapakları, resimli kâğıtlar, ıstaka, kupa ve
  bot yüzleri Codex ile çizildi (`tables/*.webp`); kart simgeleri (kupa, karo, sinek, maça) aynı kaldı.
- **Görseller** (kart simgeleri) `app/scripts/make-table-art.py` ile çizilir (`app/assets/images/tables/`). Yeni bir görsel geldiğinde yalnız
  `app/src/components/tables/art.ts` değişir; istenecekler listesi: depo kökünde `codex-masa-oyunlari-promptu.md`.
- **Sesler** `app/assets/sfx/` (Kenney, CC0; [`VARLIK_KAYNAKLARI.md`](VARLIK_KAYNAKLARI.md)).
- "Animasyonları azalt" ve "Tüm efektleri kapat" ayarlarına uyar.

## 4 Aralık 2026: arayüz ve akıcılık turu

Sahipler "Okey gibi oyunların arayüzü ve performansı patlak" dedi. Tarayıcıda telefon boyunda (360 × 640 ve 390 × 844)
botlara karşı oynanarak bakıldı; her sunucu haberinde ekranın hangi parçasının kaç kez yeniden çizildiği sayıldı.

Bulunan arayüz hataları ve yapılanlar:
- **El sonu penceresi üst çubuğu kapatıyordu.** Sonuç açıkken masa küçültülemiyor, menü (masayı kapat, nasıl oynanır)
  açılamıyordu; izleyen biri iPhone'da masadan çıkamıyordu. Pencere artık çubuğun altında başlar. Kısa telefonda kupa
  küçülür, puan listesine yer kalır.
- **"Seri diz" seriyi ayırmıyordu.** Bir seri ve çok sayıda dağınık taş olunca bütün taşlar boşluksuz yan yana diziliyor,
  seri bulunmamış gibi görünüyordu. Artık seriler ve gruplar her zaman arada bir boşlukla durur (testi var).
- **Batak'ta söz sırasında masa büyüyüp küçülüyordu.** Söz sırası sana gelince düğmeler açılıyor, masa kısalıyor; botların
  sırasında yine uzuyordu. Söz ve koz bitene kadar düğmelerin yeri hep ayrılır; sıra sende değilken "Söz sırası
  bekleniyor…" yazar.
- Dar telefonda (360) sağ ve soldaki oyuncunun yeri ekranın 4 piksel dışına taşıyordu; artık içeride.

Akıcılık (yapılanlar):
- **Sıra sendeyken bütün masa saniyede iki kez yeniden çiziliyordu** (geri sayım yüzünden, hiçbir şey değişmese bile).
  Artık geri sayım saniyede bir ve yalnız sırası olan kişinin yüzünü çizer; son saniyelerin sesi ayrı küçük bir parçada.
- **Kendi hamlende masa iki kez çiziliyordu:** sunucunun haberi ve hamlenin cevabı aynı masayı getiriyordu. Aynı masa
  ikinci kez gelince (25 saniyelik okuma da) hiçbir şey çizilmez. Masa açılırken sunucuya iki yerine bir kez sorulur.
- Istakadaki her taş, eldeki her kart ve her oyuncu yeri ayrı parça oldu: biri değişince ötekiler çizilmez. Batak eli her
  haberde yeniden sıralanmıyor. Odanın kendi değişiklikleri (hediye, konuşma) masayı artık yeniden çizmez.
- Oda şeridindeki ve masa seçimindeki 900 piksellik oyun resimleri, kartlardaki resimli yüzler ve kart arkası küçük
  yerlerinde küçük açılır (Android).
- Sunucu: her hamlede oyuncuların adları veritabanından iki yerine bir kez okunur. Haberin büyüklüğü aynı (Okey'de bir
  oyuncuya yaklaşık 800 bayt); oda genelinde yine yalnız özet gider. Eski ve yeni uygulama aynı paketi okur.

Ölçüm (tarayıcı, geliştirme sürümü; sayılar parçanın kaç kez çizildiği; tek koşu, yön gösterir):

| Durum | Parça | Önce | Sonra |
| --- | --- | --- | --- |
| Okey, sıra sende, 5 sn hiçbir şey olmadan | bütün masa | 10 | 0 |
| | ıstakadaki taşların kutuları | 160 | 0 |
| | oyuncu yerleri | 49 | 5 |
| Okey, bir taş at + üç botun eli (2 haber) | bütün masa | 15 | 2 |
| | ıstakadaki taşların kutuları | 249 | 7 |
| | oyuncu yerleri | 68 | 7 |
| Pişti, bir kart + botun kartı (2 haber) | bütün masa | 13 | 6 |
| | kartların kutuları | 65 | 18 |
| Batak, bir kart + üç bot (4 haber) | bütün masa | 10 | 5 |
| | eldeki kartların kutuları | 150 | 33 |
| | oyuncu yerleri | 42 | 8 |

Gerçek telefonda ölçülmedi; LiveKit yerine sahte bir sunucuyla, haberler tarayıcıya elle aktarılarak denendi.

## 5 Aralık 2026: el sonu penceresi ve çift dokunuş

Kod okunarak bulundu, yalnız uygulamada düzeltildi (sunucu değişmedi):
- **El sonu penceresi biri kalkınca kayboluyordu.** Pencere açıkken biri masadan kalkar ya da odadan çıkarsa, pencere
  herkeste kapanıp 1–2 saniye sonra yeniden açılıyor, kazananın altın yağmuru baştan başlıyordu. Maç sonunda herkes tek
  tek kalkarken bu her çıkışta oluyordu. Botlar hiç kalkmadığı için denemede görülmemişti. Artık pencere el bitince bir
  kez açılır ve el bitik kaldıkça yerinde durur.
- **"Hemen devam (7)" sayacı bütün pencereyi saniyede bir yeniden çiziyordu,** kazananın 34 altın parıltısıyla birlikte
  (her saniye yaklaşık 140 yeni animasyon parçası). Artık saniyede yalnız düğme çizilir.
- **Hızlı ikinci dokunuş kırmızı hata gösteriyordu.** Mobil veride Okey'de ortadaki taşa iki kez dokununca ilk çekiş
  geçiyor, ikincisi sunucuya geç varıp reddediliyor, ekranda "Önce bir taş at" çıkıyordu. Pişti ve Batak'ta cevap
  gelmeden ikinci kartı oynamak, Okey'de "Eli bitir"e iki kez basmak da aynıydı. Artık cevap gelene kadar ikinci hamle
  gönderilmez; atılan kart ya da taş da bu arada ele geri dönmez.

Ölçüm (bilgisayarda; ekranın kendisi gerçek, telefon parçaları sahte): sonuç penceresi açıkken 3,3 saniyede pencere 4
kez yerine hiç çizilmedi, 552 yerine 0 animasyon parçası kuruldu. Birinin kalkması pencereyi kapatıp açmadı (önce: bir
giriş ve bir altın yağmuru daha). İki hızlı dokunuşta sunucuya 2 yerine 1 hamle gitti, hata çıkmadı. Yeni bir el,
yeni bir maç ve kaçırılan bir el önceki gibi kendi penceresini açar.

**Eski APK'lar:** sunucu değişmedi; eski uygulamada bu üç kusur sürer. Zararsızdır: sunucu ikinci hamleyi zaten güvenle
reddeder.

## Testler

- Sunucu: `server/api/test/tables.test.mjs` (51 test): kurallar, izinler, aynı anda iki hamle, süre, gizli eller, kapatma anahtarı,
  Ludo'nun zarı ve roketi, Fiske'nin çarpışmaları, kırmızısı ve botu.
- Uygulama: `app/tests/tables.test.ts` (37 test): Ludo tahtasının sunucuyla aynı olması, zarın her atışta baştan dönmesi, roketin hedefe inmesi, emojinin oyuncunun yerinde
  çıkması; sunucunun ürettiği her görünüm okunur, bozuk veriler, ıstaka taş kaybettirmez,
  seri dağınık taşlardan ayrı durur, aynı masa ikinci kez çizilmez, el sonu penceresi biri kalkınca yeniden açılmaz,
  hamleler tek tek gider. `app/tests/fiske.test.ts` (9 test): Fiske'nin ölçüleri sunucuyla aynı, pullar sunucunun dediği yerde durur,
  noktalı çizginin gösterdiği çarpma gerçekten olur, başka telefondan gelen bozuk nişan yok sayılır.
- Ekranlar telefon boyunda (390 × 844 ve 360 × 640) tarayıcıda, gerçek kurallarla botlara karşı denendi.
- **Denenmedi:** gerçek telefonda; birkaç gerçek kişiyle LiveKit üzerinden; yük altında (yayından önce `docs/YUK_TESTI.md`
  yöntemiyle 50 ve 150 masa denenmeli).
