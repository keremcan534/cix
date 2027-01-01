# Canlı Oda: Balkon, oda sayacı, katılımcı yönetimi ve sohbet filtreleri

Kaynak: *SimilarClub — Canlı Oda UX/UI ve İşlevsel Geliştirme Şartnamesi*.

> Prototip: backend yok. `src/lib/room-presence.ts` ve `src/lib/chat-feed.ts` sunucunun yerine geçer; diğer kişilerin katılması, ayrılması, mesajları ve hediyeleri simüle edilir. Kurallar ve doğrulamalar bu katmanlarda, arayüzden bağımsız.

## Dosyalar

| Dosya | Görevi |
|---|---|
| `src/lib/room-presence.ts` | Oda başına **tek katılımcı modeli**: odadaki benzersiz kişiler, mikrofon koltukları, moderatör mikrofon susturması, odadan çıkarma yasakları, mikrofon davetleri, olay tekilleştirme, izleyicinin bağlantı durumu. |
| `src/lib/chat-feed.ts` | Sohbet olaylarının türü (sohbet / hediye / sistem / bot), filtreler, tekilleştirme, tür başına geçmiş sınırı. |
| `src/components/room/balcony.tsx` | Balkon şeridi, toplam kullanıcı sayacı, "Odadaki Kullanıcılar" penceresi, mikrofon daveti istemi, bağlantı bandı. |
| `src/components/room/chat-feed.tsx` | Tümü / Hediyeler / Sohbet sekmeleri ve listeleri. |
| `src/components/room/parts.tsx` | Sohbet satırı (hediye satırı ve "gönderilemedi" durumu), koltuk (kişisel sessiz rozeti). |
| `src/components/room/live-room.tsx` (eski `src/app/oda/[id].tsx`) | Entegrasyon: koltuklar artık oda katılımcı modelinden okunur; tüm koltuk, moderasyon ve davet işlemleri o katmandan geçer. |
| `src/data/mock.ts` | Oda dinleyicileri için belirlenimci "misafir" kullanıcılar (`gx-<oda>-<n>`), böylece sayılar gerçek kişilere karşılık gelir ve profilleri açılır. |
| `tests/room-presence.test.ts`, `tests/chat-feed.test.ts` | Otomatik testler. |

## Katılımcı sayımı

Tek kaynak: `deriveView(room)` (başka hiçbir yerde sayı hesaplanmaz).

- **Toplam** = odadaki benzersiz kişiler.
- **Mikrofonda** = odadaki ve bir mikrofon koltuğunda veya **patron koltuğunda** oturan benzersiz kişiler (patron koltuğu konuşan bir koltuktur; PK'ye de katılır).
- **Balkon** = odadaki ama mikrofonda olmayan kişiler. Toplam = Mikrofonda + Balkon her zaman.
- Bir kişi aynı anda iki listede olamaz; koltukta görünüp odada olmayan biri sayılmaz.
- Mikrofon **kapasitesi** (ör. 12) ile mikrofondaki kişi sayısı ayrı tutulur.
- Katılma ve ayrılma olayları olay kimliği taşır; aynı olay bir kez uygulanır. Gecikmiş bir "katıldı" olayı, sonradan ayrılmış birini geri eklemez.
- Gizli giriş: Balkon'deyken listede ve sayıda görünmez; mikrofona geçince görünür.
- Mikrofon sayısı azalırsa kaldırılan koltuktakiler Balkon'ye geçer, odadan düşmez.
- Odalar ilk açıldıklarında oda kartındaki dinleyici sayısıyla başlar; sonraki ziyaretlerde oda olduğu gibi bulunur. Odadan çıkınca yalnızca sen ayrılırsın.
- Aynı oda iki kez açılmış olabilir (oda → profil → aynı oda). Odadan ancak o odanın son ekranı kapanınca ayrılırsın.
- Kara liste (oda ayarları) sunucu modeline eşitlenir: listedekiler odadan çıkar ve giremez; listeden çıkarılan tekrar girebilir. Süresi dolan 10 dk yasaklar etkin sayılmaz.

Örnek (test edildi): 20 mikrofonun hepsi dolu, odada 50 kişi → Balkon 30, Mikrofonda 20, Toplam 50.

## Balkon ve toplam sayaç

- Mikrofonların hemen altında: solda **Balkon · N kişi** ve birkaç küçük avatar + "+kalan"; sağda turkuaz **👥 Toplam** sayacı. Dar ekranda daha az avatar gösterilir, etiket ve sayı kısalmaz.
- Odadaki kişi sayısı yalnız burada yazar. Oda adının altındaki "N kişi · N mikrofon · oda türü" satırı kaldırıldı (Güncelleme 7, madde 9): başlık sıkışıyordu. Oda adının altında yalnız PK ve oda roketi düğmeleri kalır; ikisi de yoksa ad ortada durur, başlığın boyu değişmez. Oda türü (Serbest sohbet, Soru-cevap …) Oda kartında, adın altındaki satırda yazar. Oda sahibinin fotoğrafındaki seviye etiketi iki basamakta da tek satırda kalır ("Lv.15"; eskiden "Lv.1 / 5" diye kırılıyordu).
- Sayacın tamamı dokunulabilir (≥ 40 px yükseklik, erişilebilir etiket). Balkon şeridine dokunmak da aynı pencereyi açar; iki farklı davranış yoktur.
- Mikrofon alanı (panolar ve koltuklar) ekranın en fazla %58'ini kaplar, daha uzunsa kendi içinde kayar. Böylece Balkon ve sohbet küçük telefonlarda da yerini korur.
- Bağlantı yokken sayaç bulut ikonuna döner ve soluklaşır; bant "son alınan durumu gösteriyor" der.

## Odadaki Kullanıcılar penceresi

- Başlık: `N kişi · M mikrofonda · B balkonda` (canlı, modelden).
- Sekmeler: **Balkon** (varsayılan), Mikrofonda, Tümü; isimle arama; kaydırılabilir, sanallaştırılmış liste (yüzlerce kişi).
- Sıra: önce sen, sonra oda sahibi ve yöneticiler, sonra katılma sırası.
- Her satır: avatar, isim (👑 sahip, 🛡️ yönetici), durum (Balkon / N. mikrofon, "mikrofonu kapatıldı", "davet bekliyor", "senin için sessizde", "engelledin"). Satıra dokununca işlemler açılır.

### İşlemler ve yetkiler

Arayüz yalnızca yetkili olunan işlemleri gösterir; **her işlem ayrıca sunucu katmanında doğrulanır** ve reddedilen denemeler denetim kaydına yazılır.

| İşlem | Kim görür | Sunucu kuralı |
|---|---|---|
| Mikrofona davet et | Sahip, yönetici; hedef Balkon'de | Hedef odada ve mikrofonda değil; bekleyen davet yok; aynı kişiye 20 sn içinde yeni davet yok; o an boş (kilitsiz) mikrofon var. |
| Mikrofonunu sustur / aç | Yalnızca **mikrofondaki** kişi için, hedeften üst rol | Balkon'deki kişiye uygulanamaz (açık mikrofonu yok). |
| Benim için sessize al | Herkes (kendisi hariç) | Yalnızca senin ekranında: o kişinin sohbet satırları ve konuşma göstergesi gizlenir. Kimseyi etkilemez, odadan çıkarma veya engelleme değildir. |
| Odadan çıkar | Hedeften üst rol | Onay sorulur. Kişi odadan ve mikrofondan çıkar, **10 dk** tekrar giremez (kalıcı engel değildir; süre dolunca normal oda kurallarıyla girebilir). Kendini ve oda sahibini çıkaramazsın; yönetici yöneticiyi çıkaramaz. Senden üst yetkilinin koyduğu ve süresi dolmamış yasağı (kara liste dahil) yeniden çıkararak değiştiremezsin, kaldıramadığın gibi (sunucu, Aralık 2026). |
| Kara listeye ekle (koltuk menüsü, sahip) | Oda sahibi | Kalıcı giriş yasağı. |
| Profil, hediye gönder, engelle, şikâyet et | Herkes | Mevcut profil, hediye, engelleme ve destek talebi işlevlerine bağlı. |

Koltuk menüsündeki "Mikrodan at", "Mikrofonu kilitle", "Odadan at" (artık onaylı), "Mikrofonunu sustur", "Koltuk değiştir" de aynı sunucu kurallarından geçer. Başkasını mikrofona almak (konuşma isteğini kabul, koltuk değiştirme) yönetici ister; mikrofondaki birini taşımak için ondan üst rol gerekir. Gerçek odada sunucu bir mikrofona tek kişi oturtur: mikrofona geçme, taşıma, konuşma isteği onayı ve davet kabulü aynı odada sırayla yapılır. Aynı anda iki yönetici aynı boş mikrofonu verirse ya da biri o arada o mikrofona geçerse yalnız ilki oturur; öbürüne mikrofonun dolduğu söylenir: mikrofona geçmede ve taşımada "Bu mikrofon dolu", konuşma isteği onayında "Bu mikrofon az önce doldu; isteği yeniden onayla", davet kabulünde "Bu mikrofon doldu; mikrofona geçilemedi." İsteği onaylanamayan kişi kuyrukta bekler. Kilitli mikrofona da kimse oturtulamaz: mikrofona geçmede, taşımada ve onayda "Bu mikrofon kilitli" denir (davet kabulünde yine "Bu mikrofon doldu; mikrofona geçilemedi."). Davete aynı anda iki kez "Kabul" dokunulursa kişi bir kez oturur, ikisi de "kabul edildi" yanıtını alır. Eski uygulamalar koltuğunu kendisi yazdığı için (ya da bağlantı kopup gelince koltuğunu yeniden yazdığı için) yine de iki kişi aynı mikrofonda görünebiliyordu (13 Aralık 2026: B, 2 numarada A'nın üstüne oturmuştu; herkes A'yı görüyordu, B'nin telefonu yalnız kendini). Artık sunucu her 3 saniyede açık odaların koltuklarına bakar (`server/api/seat-settle.mjs`, `SEAT_SETTLE_MS`, 0 = kapalı); iki kişi aynı mikrofondaysa birini bırakır, ötekini mikrofondan indirir: 0 numarada oda sahibi, yoksa orada önce oturan (ya da sunucunun oturttuğu), o da bilinmiyorsa mikrofonu açık olan, sonra odaya önce giren kalır. İnen kişinin telefonu bunu yöneticinin "Mikrodan at"ı gibi görür; eski APK'larda da çalışır. Yeni uygulama ayrıca kendi koltuğunu sunucununkiyle karşılaştırır: 4 saniyeden uzun farklıysa sunucununkine geçer (`lib/live/seat-claims` seatHeal).

Mikrofon izni "Oda üyeleri" olan odada sahibin ya da yöneticinin mikrofona aldığı kişi (davet, taşıma, konuşma isteği onayı) üye olmadan konuşur (sahip, 27 Aralık 2026). Hak mikrofonda kaldığı sürecedir: inince biter, kendi başına çıkmak için üye olması gerekir. Susturulan kişi davetle de konuşamaz. Üye olmayanın düğmesinde "SUSTURMA" değil "ÜYELERE" yazar.

### Oda yetkilileri kontenjanı (15 Aralık 2026)

1 Ocak 2027'den beri yetkili ve Süper Yönetici sayısı seviye seviye panelden değişir (Odalar ve oyunlar › Oda
seviyeleri); aşağıdakiler başlangıç değerleridir. Sahiplerin yeni isteği: Lv.10'dan sonra her seviyede bir artar (Lv.10 2, Lv.11 3, Lv.12 4), Lv.13–15 5 Süper Yönetici.

Sahiplerin kararı: "1 seviye 3 (1 ajans sahibi 1 süper yönetici) / 2 seviye 4 / 3 seviye 5 … 1 ajans sahibi 1 süper
yönetici her zaman toplam yönetici sayısının içinde olmalı", "yetki bunların üzerinde olmamalı" (ajans sahibi burada
oda sahibi).

| Oda seviyesi | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Toplam yetkili (sahip dahil) | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 20 |
| Bunun içinde Süper Yönetici | en çok 1 | | | | | | | | | | | | | | |
| Yönetici (en çok) | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 18 |

- Önceki kural: sahip hariç Lv.1–5 5 … Lv.15 30 yönetici, Süper Yönetici sınırsız.
- Sunucu (`server/api/rooms.mjs` `POST /api/rooms/admin`, `room-rules.mjs` `ROOM_STAFF_CAPS`, `superCap(seviye)`): dolu odaya
  yeni yönetici "Yetkili kontenjanı dolu. Lv.1 odada en fazla 3 yetkili olabilir: sen, 1 Süper Yönetici ve 1 Yönetici.";
  odada Süper Yönetici varken ikincisi "Bu odada zaten bir Süper Yönetici var; önce onu Yönetici yap."
- Sınırı zaten aşan odalar: göç 261 her odada en önce Süper Yönetici yapılanı bırakır, diğerlerini Yönetici yapar ve
  her birini odanın Moderasyon geçmişine "Otomatik sistem" olarak yazar. Fazla yöneticiler çıkarılmaz; oda sınırın
  altına inene kadar yeni yönetici eklenemez (derece değiştirmek ve çıkarmak çalışır).
- Uygulama: Oda ayarları › "Oda yetkilileri" sayısı sahibi de sayar ("2/3"); Oda Seviyesi ekranında "Yetkili" ve
  altında "oda sahibi, 1 Süper Yönetici ve N Yönetici"; kontenjan uyarısı sunucunun cümlesini söyler; odada Süper
  Yönetici varken "Süper Yönetici yap (odada var)" düğmesi kimde olduğunu ve önce onu Yönetici yapmayı söyler. Sayılar
  sunucunun kataloğundan (`rooms.staff`, `rooms.superCap`) gelir, yoksa uygulamanın kendi tablosundan.
- Eski APK: eski sayıları gösterir (Lv.1'de 5) ve kendi sınırını sorar; sunucu yeni kuralı uygular, fazlası 409'la
  reddedilir ve hata kutusunda sunucunun cümlesi görünür.

### Mikrofon daveti akışı

1. Yönetici davet eder (pencereden veya boş koltuğun "Davet et" seçeneğinden, o koltuk için).
2. Sunucu yetkiyi, hedefi, sınırı ve boş mikrofonu kontrol eder; davet 30 sn geçerlidir.
3. Davet edilen kişi **kabul eder veya reddeder**; davet kimseyi otomatik oturtmaz. Sana gelen davette ekranın üstünde Kabul / Reddet istemi açılır (başkasının odasında Balkon'deyken oda sahibi bir kez davet eder).
4. Kabulde o anki boş mikrofona geçilir. Bu arada mikrofonlar dolduysa kimse oturtulmaz ve "boş mikrofon kalmadı" denir.
5. Sonuç (kabul, ret, yanıt yok, boş mikrofon kalmadı) daveti gönderenin sohbetine bir kez yazılır. Davet edilen odadan ayrılırsa davet iptal olur.

"Konuşma istekleri" (kişinin kendi isteği) kabulünde doğrudan mikrofona alma aynen sürüyor; istek zaten kişinin rızası.

## Sohbet filtreleri

| Sekme | Gösterir |
|---|---|
| **Tümü** (varsayılan) | Sohbet, hediye, sistem ve bot olayları tek akışta, zaman sırasıyla. Kişisel "Mesaj ayarları" yalnızca bu sekmeye uygulanır. |
| **Hediyeler** | Yalnızca hediye olayları: gönderen → alan, hediye, adet; ücretli efekt hediyeleri. |
| **Sohbet** | Yalnızca kişilerin oda sohbet mesajları. |

**Sınıflandırma kuralı** (`kindOf`): yazarı olan mesaj → sohbet; yapılandırılmış hediye verisi taşıyan veya hediye türünde işaretlenen olay → hediye; etiketli oda botu → bot; geri kalan her şey (katılma, mikrofon değişikliği, moderasyon, PK durumu, duyuru, zarf) → sistem ve yalnızca Tümü'de. Yazarı olmayan bir olay asla Sohbet'e düşmez.

Davranış:

- Her sekmenin kendi listesi açık kalır: sekme değiştirmek bağlantıyı yenilemez, geçmişi silmez, veri indirmez, hediye animasyonunu veya puanı yeniden çalıştırmaz; her sekme kendi okuma konumunu korur.
- Yeni olaylar hangi sekme açıksa ona uygun görünür; başka türde olay gelince sekme değişmez.
- Eski mesajları okurken yeni olaylar ekranı kaydırmaz (konum sabit kalır, ölçüldü); "↓ N yeni" düğmesi en yeniye götürür. En alttaysan yeni mesajlar akışı izler.
- **Üst üste hediye tek satır** (sahipler, 1 Ara 2026; `src/lib/chat-feed.ts`, `tests/chat-feed.test.ts`): aynı kişi aynı hediyeyi aynı kişilere art arda gönderince (tekrar çarkı) sohbette her gönderim ayrı satır olmaz; üstteki satır "Gül x7" gibi toplam adedi gösterir. Araya başka bir satır girerse ya da bir dakikadan uzun ara verilirse yeni satır başlar. Gönderenin kendi telefonunda da satır çarkla birlikte büyür (önceden yalnız ilk gönderim yazıyordu). Eski APK'larda her gönderim yine ayrı satır.
- **Senden bahsedildi** (Güncelleme 7, madde 2; `src/lib/mention-chip.ts`, `tests/mention-chip.test.ts`): biri adını @ ile yazdı ve o satır görülmeden geçtiyse (sohbet ilerledi, oda küçültülmüştü, üstte bir pencere açıktı ya da uygulama arka plandaydı) sohbetin üstünde sarı bir **"@ Senden bahsedildi ↑"** düğmesi çıkar; birden çoksa "Senden 3 kez bahsedildi". Dokununca o satıra kayar ve satır kısa bir süre sarı yanar; sonraki dokunuş bir sonrakine gider (önce en eskisi). Hediyeler sekmesindeysen Tümü'ne geçer. Satır, sohbet okunabilirken ekranda göründüyse görülmüş sayılır; sohbetten düşen eski satır için düğme çıkmaz. Yalnız oda sohbetinde. Yazarken gizlenir. Telefon kapalıyken ya da bağlantı yokken gelen bahsetme (oda sohbeti telefondan telefona gider, sunucu tutmaz) gösterilemez. Eski APK'larda yalnız eski "senden bahsetti" etiketi ve kısa not var.
- Olaylar kimlikleriyle bir kez eklenir; geçmiş tür başına sınırlanır (sohbet 300, hediye 200, sistem 150, bot 40), böylece yoğun sohbet hediye geçmişini silmez.

## Gerçek zamanlı tutarlılık ve bağlantı

- Katılımcılar benzersiz kullanıcı kimliğiyle tutulur; yeniden bağlanma ikinci kayıt oluşturmaz.
- **Girişler** (`src/lib/room-entrance.ts`, `tests/room-entrance.test.ts`): sunucu odasında ses bağlantısı odadaki herkesi listeler. Odaya girdiğimde içeride olanlar için "odaya girdi" satırı ve giriş efekti gösterilmez; yalnız benden sonra girenler için (ses sunucusunun giriş saatine göre). Giriş efekti girenin kendi mağaza görünüşüdür (giriş efekti, rütbe, VIP rengi; `GET /api/looks`): izleyenin ya da oda sahibi ve yöneticilerin efekti başkasının girişinde oynamaz, oda yetkisi bunu değiştirmez. Odaya yeniden girince (ya da benim bağlantım kopup dönünce) içeridekiler için yeniden "odaya girdi", gidenler için "odadan ayrıldı" yazılmaz, kimsenin efekti oynamaz: her bağlantının ilk listesi sessizce alınır, bağlanırken hiçbir şey değişmez (Güncelleme 7, madde 14; `peerStep`). Biri çıkınca koltuğu ve Balkon hemen güncellenir, ama "odadan ayrıldı" satırı 15 saniye bekler: bu sürede dönen (bağlantısı kopan) için ne "ayrıldı" ne "girdi" yazılır, efekt de oynamaz. Daha geç dönen için iki satır da yazılır, giriş efekti de oynar. **Odadan bilerek çıkan (22 Kasım 2026):** "Odadan çık" (ya da başka odaya geçiş) seçen telefon ses bağlantısını kapatmadan hemen önce odadakilere "bye" der (`room-bus` `{t: 'bye'}`, en çok 0,4 sn bekler). Bunu alan telefon "odadan ayrıldı" satırını beklemeden yazar ve o kişi kaç saniye sonra dönerse dönsün girişi sayar: "odaya girdi" satırı ve giriş efekti gelir (sahipler: hızlı geri gelende efekt çıkmıyordu). "Küçült"te ve bağlantı kopmasında "bye" gitmez; kural eskisi gibi. Eski APK "bye" göndermez (onda 15 saniye kuralı sürer) ve gelen "bye"ı yok sayar. Efektler tek tek, giriş sırasıyla oynar; aynı giriş iki kez eklenmez (`src/lib/entry-queue.ts`). Bağlı çiftin birlikte girişi: [`BAGLAR.md`](BAGLAR.md).
- **Takip ederek gelen** (Güncelleme 7, madde 15; `src/lib/follow-room.ts`, `server/api/presence-room.mjs`): profilde "Şu an odada: … · Git" (ya da ajans/aile sohbetinin "Git"i) ile gelen kişinin o ziyaretteki ilk ses anahtarı takip ettiği kişiyi söyler (`GET /token?via=`). Sunucu, takip edilen o an odadaysa, aralarında engel yoksa ve "Bulunduğum odayı göster" açıksa bunu anahtara katılımcı özelliği (`via`) olarak koyar. Odadaki her telefon bu girişte "odaya girdi" yerine "👣 Kaan, Artemis'i takip ederek geldi" yazar, Artemis hâlâ odadaysa; geleni engellediysem satır hiç yazılmaz. Gelenin kendi ekranında da aynı satır çıkar. Bağlantısı kopup dönen için satır yinelenmez (yeniden bağlanmada `via` gönderilmez). Eski uygulamalar özelliği okumaz, "odaya girdi" yazar.
- Hediye olaylarının sohbet kimliği işlem kimliğinden gelir (`gift:<txId>`); aynı olay tekrar gelirse ikinci satır ve ikinci puan oluşmaz.
- **Bağlantı kopması (test):** Menü › Oda Araçları › *Ses ve bağlantı testi* › *Ağ bağlantısını kes* bu cihazın bağlantısını, aynı yerden geri getirilene kadar keser (yeniden bağlanma kuralları: [`ODA_OTURUMU.md`](ODA_OTURUMU.md)). Bu sürede:
  - sayaçlar, listeler ve PK son alınan durumu gösterir (sunucu değişmeye devam eder);
  - hediye, mikrofon (oturma, inme, kilit, taşıma, istek kabulü), davet, moderasyon, PK başlatma ve iptal yapılmaz, jeton düşülmez ("Bağlantı yok");
  - yazdığın mesaj "Gönderilemedi · tekrar dene" olarak işaretlenir;
  - gelen olaylar tamponlanır. Bağlantı dönünce zaman sırasına göre eklenir, sunucunun yeniden gönderdiği eski olaylar kimlikten elenir ve "N olay eşitlendi" yazılır.

### Arka planda uyumama ve geri bağlanma (30 Aralık 2026)

Sahiplerin kuralı: kişi odada kalmayı seçtiyse bağlantısını biz koparmayız; hareketsiz kalan mikrofondan Balkon'a alınır,
odadan çıkarılmaz.

- **Denemeyi bırakmaz** (`lib/room-session`): 1, 2, 4, 8, 16 saniyelik beş denemeden sonra "Oda bağlantısı kesildi" yazar ama oda
  açık kaldığı sürece her 10 saniyede bir (`SLOW_RETRY_MS`) sessizce yeniden dener. Odadan çıkınca durur.
- **iPhone** (`lib/stay-awake`): iPhone, sesi duran uygulamayı arka planda uyutur; ses motoru da bağlantı kopunca ya da odada
  çalan ses kalmayınca telefonun ses oturumunu kapatır. Oda ya da arama açık ve uygulama arka plandayken sessiz bir ses
  (`assets/sfx/sessiz.wav`) çalar, durdurulursa bir saniyede yeniden başlar. Ses moduna ve oda sesine dokunmaz.
- **Android** (`RoomAudioService`): uyanık tutma 6 saatte bitmez, oda sürdükçe yenilenir; Wi-Fi de açık tutulur. Telefonun pil
  kısıtlaması yine de uygulamayı durdurabilir: oda arka planda 15 saniyeden uzun kopuk kaldıysa dönüşte, haftada en çok bir kez,
  telefonun ayar sayfasını açan bir pencere çıkar (`lib/room-battery`). Google Play izni istenmez.
- Uygulama son açılanlardan kaydırılıp kapatılırsa oda kapanır (eskisi gibi).
- Gerçek telefonda denenmedi.

## Odadayken ekran kapanmaz

Sahiplerin kararı (11 ve 30 Aralık 2026): odadayken, iPhone'da da Android'de de, ekrana dokunulmasa bile ekran kararmaz ve kilitlenmez. Oda küçültülmüşken de böyledir. Odadan çıkınca telefonun kendi süresi geçerli olur. Güç düğmesine basmak ekranı yine kapatır; oda arka planda sürer.

- Kural `app/src/lib/screen-hold.ts`, telefona veren `lib/keep-awake-focus.ts` ve `modules/similar-call-audio` (`keepScreen`). Mesajlar, sohbet ve görüntülü arama da aynı yolu kullanır; biri kapanınca öteki sürüyorsa ekran açık kalır.
- Ayar bir kez değil, uygulama ekrandayken 4 saniyede bir ve uygulamaya dönünce hemen yeniden verilir. Android uygulama arka plandayken pencereyi yeniden kurabilir ve yeni pencerede ayar yoktur; iPhone'da ayar bütün uygulama için tektir, içindeki başka bir parça kapatabilir.
- Testler: `app/tests/screen-hold.test.ts`.

## Hata ve istisna durumları

| Durum | Davranış |
|---|---|
| Balkon boş | Şerit kısa kalır: "Herkes mikrofonda". Pencerede açıklamalı boş durum. |
| Mikrofonda kimse yok / oda boş | Sayılar 0; sekmelerde açıklamalı boş durum. |
| Sayının hızla değişmesi | Tek modelden türetildiği için sayılar her an tutarlı. |
| Mikrofon değiştirirken odadan ayrılma | Ayrılma koltuğu boşaltır, bekleyen davetleri iptal eder. |
| Pencere açıkken verinin değişmesi | Liste ve başlık canlı güncellenir. |
| Davet sırasında boş mikrofonun dolması | Kabul oturtmaz; "boş mikrofon kalmadı". |
| Davetin reddi / zaman aşımı | Kimse oturtulmaz; gönderene bildirilir. |
| Yetkisiz moderasyon | Sunucu reddeder, neden gösterilir, denetim kaydına yazılır. |
| Odadan çıkarma başarısız | Neden gösterilir; sayılar değişmez. |
| Mesaj gönderilemedi | Satır işaretlenir, tekrar denenebilir. |
| Hediye olayı tekrar gelirse | Tek satır, tek puan. |
| Bağlantı kopması / yeniden bağlanma | Yukarıdaki kurallar. |
| Uzun mesaj, çok katılımcı | Satırlar sarılır; listeler sanallaştırılmış; Balkon şeridi en fazla 5 avatar gösterir. |

## Yönetici odayı açar (17 Aralık 2026)

Sahiplerin isteği: oda sahibi odada yokken oda kapanıyor (dinleniyor) ve oda açma Cömertlik Lv.10 ile sınırlı; odanın
yöneticileri, sahibi yokken odayı açabilsin.

- Odalar › Odalarım › Katıl listesinde, yönetici olduğum odalar üye olduklarım gibi **hep görünür**; oda boşken ve
  kapalıyken de. Satırda "Yönetici" / "Süper Yönetici" etiketi; kapalı odanın kapağında küçük **Kapalı** etiketi.
  Kapalı satıra **tek dokunuş** odayı açar ve içine girer (ayrı düğme, onay yok). Açılamayan odada dokununca nedeni
  yazar. Profilde ayrı bir bölüm yok (sahibin düzeltmesi, 17 Aralık 2026).
- Oda, sahibinin odası olarak açılır (adı, kapağı, ayarları, seviyesi). Açan yönetici içeride kalır; sahip gelince
  her zamanki yetkileri geçer. Yönetici çıkınca kimse yetkili kalmazsa oda eskisi gibi kapanır.
- Kenar durumları (kararı bu çalışmada verildi):
  - Sahibin kendisi ya da yönetim kapattıysa (kalıcı kapanış) oda açılmaz.
  - Sahibi askıdaysa ya da hesabını sildiyse oda açılmaz.
  - Odanın ajansı kapandıysa sahibi de yöneticisi de açamaz ([`AJANS_HIYERARSI.md`](AJANS_HIYERARSI.md) › Ajans kapanınca).
  - O odadan yasaklı ya da oda sahibiyle engelleşmiş yönetici açamaz.
  - İki yönetici aynı anda açarsa oda bir kez açılır, ikisi de içeri girer; kayıt bir kez yazılır.
- Panel: Canlı ayarlar › Oda kuralları › Oda › **Yönetici kapanan odayı açar** (`room_admin_open`, varsayılan açık).
  Kapalıyken yalnız oda sahibi açar.
- Panel: aynı yerde **Boş oda kapanır** (`room_empty_close_on` + `room_empty_minutes`, varsayılan kapalı; sahiplerin isteği,
  26 Aralık 2026): son kişi çıktıktan bu kadar dakika sonra boş oda kapanır; açan yine sahibi ya da yöneticisi.
- Eski APK: listeyi görmez; ama yönetici zaten odaya girince oda açılıyordu, bu sürüyor (ayar kapalıysa açamaz).
- Sunucu: [`SUNUCU.md`](SUNUCU.md) › Yetkilisiz oda, `GET /api/rooms/managed`, `POST /api/rooms/open`.

## Testler

`cd app && npm test` — `tests/room-presence.test.ts` (sayım, Balkon/mikrofon geçişleri, ayrılma, tekrar olaylar, çevrimdışı görüntü, gizli giriş, kapasite azalması, yetkiler, odadan çıkarma ve yasak süresi, mikrofon susturma, davet kabul/ret/zaman aşımı/sınır/dolan mikrofon/iptal) ve `tests/chat-feed.test.ts` (sınıflandırma, filtrelerin kaynağı değiştirmemesi, tekilleştirme, yoğun sohbette hediye geçmişi, yeniden bağlanmada sıra).

Playwright (web, 390/360/320 px): sayaç ve pencere başlığı tutarlılığı, Balkon varsayılan sekmesi, davet ve sonucunun duyurulması, tekrar davetin engellenmesi, onaylı odadan çıkarmada sayaçların birlikte düşmesi, kişisel sessiz, oda sahibinin daveti ve kabulde mikrofona geçiş, odadan çıkıp girince tek kayıt, filtre sekmeleri, kaydırma konumunun korunması ve "yeni" düğmesi, bağlantı kopması/geri gelmesi, yatay taşma olmaması.

## Bilinen sınırlar ve karar bekleyenler

- Gerçek zamanlı altyapı yok: bağlantı kopması bir test anahtarıyla simüle ediliyor. Gerçek sunucuda katılımcı listesi ve olaylar için anlık görüntü + sıra numaralı olay akışı önerilir.
- "Okuma konumunu koruma" web'de ölçüldü; iOS/Android'de `maintainVisibleContentPosition` ile aynı davranış beklenir, cihazda doğrulanmalı.
- Odadan çıkarma yasağı süresi (10 dk) ve davet sınırları (30 sn geçerlilik, 20 sn tekrar bekleme) ürün onayı bekliyor.
- Kişisel sessiz şu an oturum boyunca geçerli; kalıcı olsun mu?
- Engellenen kişiler sayılara dahil (odadalar); listede "engelledin" diye işaretli ve soluk görünüyorlar.
- Oda kartındaki "N dinleyici" ile odanın içindeki sayı, odaya girildikten sonra simüle katılma/ayrılmalarla farklılaşabilir; gerçek sunucuda ikisi aynı kaynaktan gelmeli.

## Odadaki müziğin sesi

Müzik mikrofondan gitmez: her telefon şarkıyı kendisi çalar. Müziği yöneten (oda sahibi, yönetici, DJ) müzik penceresindeki **Odada** çubuğuyla müziği herkes için kısar (`POST /api/rooms/music`, `action: 'volume'`, 0–100; `rooms.music_volume`). Müzik çubuğundaki hoparlör düğmesi tek dokunuşla konuşma sesine (35) indirir, ikinci dokunuş eski yerine getirir. Çubukta şarkının adı ve çalan kişi yazar; yer yetmezse şarkının adı kısalır, kişinin adı kalır (27 Aralık 2026). Her telefon kendi müzik sesini bununla çarpar (0,4 sn yumuşak geçiş). Konuşma sesine, mikrofona, gürültü ve yankı engellemeye, Oda sesine dokunmaz. Eski uygulamalar kısılmayı bilmez, müziği eskisi gibi duyar.

**Müzik penceresinde yer listenindir (31 Aralık 2026):** müziği yönetenin penceresinde başlık, arama, şarkı satırları ve alt oynatıcı sıkıdır; dokunma alanları 44'ün altına inmez. **Odada**, **Bu telefonda** ve **Mikrofonlar** çubukları oynatıcının sağındaki hoparlör simgesiyle açılıp kapanır, pencere her açıldığında kapalı gelir. Bu telefonda müzik kapalıysa simge üstü çizili ve kırmızıdır; odanın müziği ya da mikrofonlar sıfırdaysa simgede kırmızı nokta durur. Telefon sesi “Müzik ekle”nin yanındaki telefon simgesindedir ([`TELEFON_SESI.md`](TELEFON_SESI.md)). Pencere Android ve iPhone'da aynıdır; iPhone başka uygulamanın sesini vermediği için telefon simgesi orada çıkmaz, yeri boş kalmaz. 375×812 ekranda görünen şarkı Android'de 3'ten, iPhone'da 4'ten 7'ye çıktı. Yalnız dinleyenin penceresi değişmedi: onun iki ses çubuğu hep açıktır.

**iPhone'da müzik sesi (26 Aralık 2026):** iPhone, yankı engelleme çalışırken konuşma dışındaki sesleri kendiliğinden kısar; bu, yankı engelleme kapatılmadan kapanmaz. Bu yüzden “Bu telefonda” çubuğu iPhone'da daha çabuk yükselir (`lib/live/music` `playerVolume`): çubuğun başladığı yerde müzik eskisinin yaklaşık iki katı güçle çalar, sonda aynıdır. Android, mikrofon, konuşma sesi ve ses oturumu değişmez.

**iPhone'da şarkı ekleme (22 Aralık 2026):** Apple Music şarkılarının dosyasını uygulamalara vermediği için iPhone'da Android'deki gibi bir şarkı listesi yok. Bunun yerine WhatsApp, Dosyalar ya da Safari'deki bir şarkıda Paylaş › Similar Club seçilince şarkı doğrudan Kütüphanem'e eklenir (`app.json` › `CFBundleDocumentTypes`, `app/+native-intent`, `lib/shared-song`, `components/shared-songs`). Denetimler ve sınırlar “Telefondan ekle” ile aynıdır; giriş yapılmamışsa girişe kadar bekler. Şarkı telefonda kalır (aşağıda).

**Çalma listesi telefondaki şarkılara kısayoldur (27 Aralık 2026):** Kütüphanem ve Çalma listesi artık telefonda durur (`lib/live/my-songs`, hesap başına bir liste, her odada aynı): en çok **200** şarkı, her şarkı bir kez. Şarkı çalınca, oda kapanınca, uygulama kapanınca silinmez; yalnız kişi çıkarınca çıkar. Eklemek hiçbir şey yüklemez, sunucuda yer tutmaz.

- **Odaya nasıl gider:** her telefon odanın müziğini dosyadan çalar, o yüzden şarkının sesi sırası gelince sunucudan geçmek zorundadır. `lib/live/song-feeder` yalnız çalan şarkıyı ve sıradaki ikisini gönderir (`POST /api/music/passing`, sonra oda eylemi `ahead`). Bu **geçici kopyayı** hiçbir oda istemeyince sunucu 15 dakika sonra dosyasıyla birlikte siler (`music.mjs` `sweepPassing`, dakikada bir). Kişi başına aynı anda en çok 8 kopya.
- **İnternet:** çalan kişinin telefonu her şarkıyı bir kez gönderir (parça başına yaklaşık 3–8 MB). 12 dakika içinde yeniden çalınan şarkı yeniden gönderilmez.
- **Çalan odadan çıkarsa** gönderilmiş şarkılar biter, müzik durur; geri dönünce listesi kaldığı yerden sürer. Üst yetkili durdurursa ya da kendi şarkısını başlatırsa liste karışmaz, kişi ▶ deyince yeniden başlar.
- **Telefondan silinmiş, 20 MB'tan büyük ya da adı kabul edilmeyen şarkı** atlanır, nedeni satırında yazar; adı reddedilen bir daha gönderilmez.
- **“Dosyalardan seç” ve iPhone'da Paylaş** ile eklenen şarkıya telefon yalnız o an izin verir; o şarkı telefonda uygulamanın kendi klasörüne kopyalanır (`lib/kept-songs`), kütüphaneden silinince gider.
- **Eskiden yüklenmiş şarkılar** (kişi başına en çok 50) kütüphanede kalır ve sunucudaki dosyasından çalar; kişi silince sunucudan da silinir. Eski uygulamayla yapılmış oda listesi, o odaya ilk girişte telefondaki listeye bir kez alınır.
- **Eski uygulamalar** bugünkü gibi çalışır: 50 şarkı sınırı, yükleme ve liste aynı; yeni uygulamanın çaldığını olduğu gibi duyarlar.

**Herkes yalnız kendi eklediğini görür (23 Aralık 2026):** odanın tek bir çalma sırası vardır ama müzik penceresi kişiye yalnız kendi listesini gösterir; oda sahibi ve yöneticiler için de böyledir. O an çalan parça ve kimin eklediği alttaki oynatıcıda herkese görünür; üst yetkili alttakinin çalan parçasını oradan geçer ya da duraklatır. “Listeyi boşalt” yalnız kişinin kendi listesini boşaltır (`clear { mine: true }`); çalan parça başkasınınsa sürer. Hiçbir şey çalmazken ▶ kişinin kendi ilk parçasını başlatır. Süzme uygulamadadır: çok eski uygulamalar odanın bütün sırasını göstermeyi sürdürür.

**Kim kimin müziğine karışır (21 Aralık 2026):** oda sahibi > Süper Yönetici > Yönetici > DJ. Listedeki her parça onu ekleyenindir; çalan parça, çalanın sahibinindir. Aynı yetkidekiler birbirinin müziğine hiç karışamaz: geçme, önceki, duraklatma, sürdürme, durdurma, silme, öne alma, üstüne başka parça ya da Dans Pisti şarkısı çalma, tekrar ve Odada sesi. Yalnız daha üst yetki alttakinin parçasına karışır; herkes kendi parçasını yönetir. Listenin sonuna eklemek kimseye dokunmaz. Listeyi boşaltmak (Kapat) için listedeki her parçaya karışabilmek gerekir. Yetkisi alınmış birinin satırına her yetkili karışabilir. Kural sunucudadır (`music.mjs` `MUSIC_RANK`); eski uygulamalar da reddi “Müzik değişmedi” uyarısıyla görür.
