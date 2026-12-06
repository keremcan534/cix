# Aile Sistemi: bugünkü durum, yeni ekranlar ve yol haritası

Bu belge, sahiplerin **"SimilarClub — Master Family System v1.0"** şartnamesinin (35. bölüm, Faz 0) cevabıdır. Önce
bugün uygulamada, sunucuda ve panelde Aile ile ilgili ne varsa okundu; sonra şartnameyle yan yana kondu; en sonda yeni
ekranlar çizildi ve işi altı faza bölen bir yol haritası çıkarıldı. **Bu belgeyle hiçbir kod değişmedi**: çalışan Aile
sistemi olduğu gibi duruyor. Kod yazımı, siz planı ve aşağıdaki kararları onayladıktan sonra Faz 1'den başlayacak.

Şartnamenin bölüm bölüm saklanmış hali repo dışında, `AILE_SISTEMI_SARTNAME.md` dosyasında. Ekranların kaynağı bu
klasörde: [`aile-tasarim/ekranlar.html`](aile-tasarim/ekranlar.html) (tarayıcıda açılır; resimler oradan çekildi).

## Kısaca

Bugünkü Aile sistemi boş değil, ama başka bir fikir üzerine kurulmuş. Bugün bir ailenin **gücü, üyelerinin gönderdiği
hediyelerin jetonundan** geliyor; seviyesi, kapasitesi, sıralaması ve haftalık sandıkları hep bu hediye toplamına bağlı.
Şartname ise tersini istiyor: "en çok harcayan değil, en canlı aile" öne çıksın; hediye sıralamada en fazla 10 puan,
anıtta en fazla %10 pay alsın; ailenin hiçbir puanı jetona dönmesin. Yani iskelet (aile kurma, katılma, başvuru, davet,
sohbet, görev, rol, panel listesi) yeniden kullanılacak, **puan ve ödül mantığı ise yeniden kurulacak**.

Çalışan ve olduğu gibi kalacak parçalar şunlar: kişi başı tek aile kuralı veritabanında zaten kilitli; kurma ücreti
panelden değişiyor ve eski telefonlara "güncelle" deniyor; yetkiler sunucuda doğrulanıyor; ad, etiket ve duyuru
iletişim filtresinden geçiyor; aile şikâyet edilebiliyor; hesap silinince ve "verimi indir" denince aile verisi
doğru işleniyor; dinamik oda sıralaması aileye ayrıcalık vermiyor.

Şartnameyle **çelişen** dört yer var ve bunlar sizin kararınızı istiyor (ayrıntısı en sonda): 10 ve üstü üyeli
ailenin reisi bugün "yayıncı" sayılıp para çekebiliyor; haftalık sandıklar ödül jetonu veriyor; uygulama "haftalık aile
bonusu (tahmini)" gösteriyor; reis aileden çıkınca liderlik kendiliğinden en eski yardımcıya geçiyor. Ayrıca iki gerçek
hata bulundu: aile listesi yalnızca **en yeni 300 aile** arasından seçiliyor (eski ve güçlü aileler listeden düşebiliyor)
ve her açılışta tüm ailelerin hediye toplamı baştan hesaplanıyor (aile sayısı arttıkça sunucuyu yorar).

## Yeni ekranlar

Ekranlar uygulamanın kendi tasarım diliyle çizildi: koyu "Pembe" tema, Plus Jakarta yazı tipi, aile sahnesinin gece
fotoğrafı, uygulamada zaten kullanılan 3B ikonlar (çadır, taç, kupa, kılıçlar, sandıklar) ve çerçeve görselleri. Arma
olarak altın kenarlı bir kalkan kullanıldı; içine ailenin seçtiği simge oturuyor. İsimler ve sayılar örnektir.

<table>
<tr>
<td align="center" width="33%"><img src="aile-tasarim/kesfet.jpg" width="260"><br><b>1 · Aileler (keşfet)</b></td>
<td align="center" width="33%"><img src="aile-tasarim/kur.jpg" width="260"><br><b>2 · Aile kur</b></td>
<td align="center" width="33%"><img src="aile-tasarim/merkez.jpg" width="260"><br><b>3 · Aile Merkezi</b></td>
</tr>
</table>

**Keşfet** ekranı bugünkü tek listenin yerini alıyor. Üstte arama (ad ya da Aile ID), hemen altında bekleyen davet
kartı, sonra "Sana önerilen, Haftanın, Yükselen, Yeni kurulan" sekmeleri geliyor. Öneri yalnızca hediyeye bakmıyor:
dil, şehir, ilgi alanı ve arkadaşların hangi ailede olduğu sayılıyor. Her kartta arma, ad, etiket, seviye, kategori,
çevrim içi sayısı, doluluk ve tek bir düğme var; düğmenin yazısı ailenin üyelik türünü söylüyor (Katıl, Başvur,
Davetle). "Kendi aileni kur" düğmesi ekranın altına sabitlendi ve ücreti üzerinde gösteriyor.

**Aile kur** ekranında kapak, arma, ad, etiket, dil, slogan, kategori ve "kimler katılabilir" seçimi tek sayfada.
Altta şartnamenin kurma koşulları (seviye 5; 6 Aralık 2026'dan Cömertlik Lv.10, oda açmadaki gibi, Yankı sayılmaz; hesap 7 gün, ceza yok, başka ailede değil) kişinin kendi durumuyla
birlikte işaretleniyor; eksik koşul varsa düğme kapanıyor ve neyin eksik olduğu yazıyor. Kartın son cümlesi "aile kurmak
para kazandırmaz, ajansını değiştirmez" diyor; ajans ile aile karışmasın diye.

**Aile Merkezi** ailenin ana sayfası. Üstte kapak, büyük arma, ad, Aile ID ve slogan; altında seviye çubuğu (aile
deneyimi), üye/kapasite, çevrim içi, haftalık sıra ve ailenin durumu ("Çok aktif, Aktif, Sakin, Hareketsiz"). Sekiz
kısayol (Sohbet, Odalar, Görevler, Üyeler, Hazine, Sıralama, Etkinlikler, Koleksiyon) uygulamanın 3B ikonlarıyla
duruyor. Sonra sabit duyuru, haftanın ortak görevi, açık aile odaları ve kişinin kendi katkısı geliyor. Yönetim
düğmeleri (ayarlar dişlisi) yalnızca yetkisi olana görünüyor.

<table>
<tr>
<td align="center" width="33%"><img src="aile-tasarim/uyeler.jpg" width="260"><br><b>4 · Üyeler ve rütbeler</b></td>
<td align="center" width="33%"><img src="aile-tasarim/sohbet.jpg" width="260"><br><b>5 · Aile sohbeti</b></td>
<td align="center" width="33%"><img src="aile-tasarim/gorevler.jpg" width="260"><br><b>6 · Görevler</b></td>
</tr>
</table>

**Üyeler** ekranı beş rütbeyi kendi başlıkları ve kontenjanlarıyla gösteriyor (Aile Reisi 1/1, Reis Yardımcısı 2/2,
Aile Yöneticisi 3/5, Kıdemli Üye ve Aile Üyesi). Bir üyeye dokununca açılan menü, dokunan kişinin yetkisine göre
seçenek gösteriyor; kontenjanı dolu rütbe soluk ve gerekçesiyle duruyor, "Aileden çıkar" gerekçe soruyor. Başvurular
ve davetler aynı ekranın sekmelerinde.

**Aile sohbeti** bugünkü sohbetin büyümüş hali: sabitlenmiş duyuru şeridi, yanıtlama, sesli mesaj, oda paylaşma kartı,
aile içi hediye satırı ve "Burak aileye katıldı" gibi sistem satırları. **Aile Asistanı** insan gibi görünmüyor: mavi
"Sistem" etiketli ayrı bir kartla seviye atlama, karşılama ve görev hatırlatmalarını yazıyor.

**Görevler** ekranının üstünde bugünkü katkı halkası ve kişisel aile seviyesi (ör. Lv.4 Aile Dostu, 1.840 / 3.000)
var. Günlük görevler şartnamedeki puanları ve günlük üst sınırları gösteriyor (sohbet 15/25, oda 30/60 gibi), ortak
aile görevi ise ayrı, yeşil bir kartta ailenin ödülüyle duruyor. En altta neyin sayılmadığı açıkça yazıyor: aynı mesajı
tekrarlamak, gir-çık yapmak, boş koltukta beklemek.

<table>
<tr>
<td align="center" width="33%"><img src="aile-tasarim/siralama.jpg" width="260"><br><b>7 · Aile sıralaması</b></td>
<td align="center" width="33%"><img src="aile-tasarim/anit.jpg" width="260"><br><b>8 · Birlik Anıtı</b></td>
<td align="center" width="33%"><img src="aile-tasarim/hazine.jpg" width="260"><br><b>9 · Hazine ve koleksiyon</b></td>
</tr>
</table>

**Sıralama** ekranında haftanın, ayın, yükselenlerin, yenilerin ve ülkenin listesi; ilk üç aile kürsüde. Kişinin kendi
ailesi altta vurgulu bir kartta ve **puanın nereden geldiği** yedi çubukla açıkça gösteriliyor (aktif üye 20, aktiflik
oranı 15, görevler 20, sosyal etkileşim 15, oda 10, devamlılık 10, hediye 10). Böylece "hediye atan kazanır" algısı
oluşmuyor; aile neyi geliştirmesi gerektiğini görüyor.

**Birlik Anıtı** ailenin ortak eseri: Temel Taşı, Birlik Sütunları, Aile Mührü, Işık Kulesi ve Birlik Anıtı. Biten
aşamalar altın, sıradaki aşama pembe ve yüzdeyle dolan bir mühür, kilitli aşamalar kesik çizgiyle duruyor. Katkı
görevlerden, ortak sesli odadan, farklı üyelerin katılımından ve devamlılıktan geliyor; hediyenin payı en fazla %10
ve bu ekranda açıkça yazıyor. Anıt çizimi bu çalışma için özgün olarak yapıldı; başka bir uygulamanın kopyası değil.

**Hazine** para tutmuyor: üstte ailenin birlik puanı ve "jetona, elmasa dönmez, kimseye aktarılmaz" cümlesi var.
Sandıklar bugünkü Ahşap, Yeşil, Kırmızı sandık görselleriyle duruyor ama jeton değil kozmetik açıyor. Koleksiyon
ailenin ve kişinin olarak iki sekme; her parçanın durumu (takılı, süreli, kalıcı, hangi seviyede açılır) üzerinde.

<table>
<tr>
<td align="center" width="33%"><img src="aile-tasarim/profil-oda.jpg" width="260"><br><b>10 · Profilde ve odada aile</b></td>
<td align="center" colspan="2"><img src="aile-tasarim/panel.jpg" width="560"><br><b>11 · Panel: Aileler</b></td>
</tr>
</table>

**Profilde** aile kartı arma, ad, etiket, aile seviyesi, rütbe, kişisel seviye, katılma tarihi ve başarılarla görünüyor;
"Profilimde ailemi göster" anahtarıyla gizlenebiliyor. **Odada** başlıkta ailenin etiketi ve seviyesi, koltuklarda
üyelerin küçük aile etiketi, odaya bir aile üyesi girince sistem satırı var. **Odalar listesinde** aile çipi bugünkü
gibi kalıyor; aile seviyesi odanın sırasını değiştirmiyor.

**Panel** bugünkü sade panel görünümünde. "Aileler" sayfası sekmelere ayrılıyor: genel bakış (toplam ve aktif aile,
üyeler, günlük/haftalık aktiflik, ayrılma oranı, görev tamamlama, açık aile odası, etkinlik katılımı, bekleyen
dağıtma, manipülasyon şüphesi), aileler tablosu (durum ve uyarılarla), puan hareketleri, şüpheliler, liderlik
sorunları, ayarlar, seviyeler ve rütbeler, görevler. Sağdaki kart şartnamenin bütün sayılarını gösteriyor ve her
değişiklik denetim kaydına düşüyor. Kişiler her yerde 12 haneli uygulama ID'siyle görünüyor.

## Bugün ne var: karşılaştırma tablosu

Her satır şartnamenin bir isteği. Etiketler: **Çalışıyor** (mevcut ve çalışıyor), **Eksik** (mevcut ancak eksik),
**Hatalı** (mevcut ancak hatalı ya da şartnameyle çelişiyor), **Kullanılır** (yeniden kullanılabilir), **Yapılacak**
(geliştirilmesi gerekiyor), **Bağımlı** (başka modüle bağımlı), **Karar** (ek ürün kararı gerekiyor).

| # | Şartname istiyor | Bugün | Etiket |
| --- | --- | --- | --- |
| 1 | Kullanıcı her yerde "Aile" görür | Ekranlar "Aile" diyor; "kabile" yalnızca kod içi adlarda | Çalışıyor |
| 2 | Kişi aynı anda tek ailede, veritabanında da kilitli | Üyelik tablosunun anahtarı kişi | Çalışıyor |
| 3 | Ajans ile aile bağımsız; aile para avantajı vermez | Katılımda ajans engeli yok; ama 10+ üyeli ailenin reisi "yayıncı" sayılıp para çekebiliyor | Karar |
| 4 | Benzersiz ad, kısa etiket | Ad 2–24 harf ve açık aileler arasında tek; etiket en fazla 8 harf | Çalışıyor |
| 5 | Görünür, benzersiz Aile ID | Veritabanı numarası var; ekranda yok, ID ile arama yok | Kullanılır |
| 6 | Slogan ve açıklama | Yalnızca 200 harflik tek duyuru | Eksik |
| 7 | Arma, kapak, bayrak, rozet görseli | Yok; yalnızca tema rengi | Yapılacak |
| 8 | Ülke, dil, ilgi alanları, kategori (panelden yönetilir) | Yok | Yapılacak |
| 9 | Kurma koşulları: seviye 5, hesap 7 gün, cezasız, başka ailede değil | Yalnızca "başka ailede değil" ve yayıncı bekleme süresi | Eksik |
| 10 | Kurma ücreti 5.000 jeton, panelden değişir, kampanya yapılabilir | Canlı ayarlar'da 4.999; eski APK'ya "güncelle" deniyor, jeton çekilmiyor | Çalışıyor |
| 11 | Ad, etiket, açıklama moderasyonu | İletişim filtresi; aile şikâyet edilebiliyor ve panelde görünüyor | Çalışıyor |
| 12 | Herkese açık ve başvurulu üyelik | İkisi de var | Çalışıyor |
| 13 | Yalnızca davetle ve geçici kapalı üyelik | Yok | Yapılacak |
| 14 | Başvur, geri çek, onayla, reddet, başvuru notu | Var (en fazla 5 bekleyen başvuru); not yok | Eksik |
| 15 | Davet et, kabul ya da ret | Var (takip ettiklerin arasından) | Çalışıyor |
| 16 | Davet bağlantısı | Yalnızca düz paylaşım metni | Yapılacak |
| 17 | Katılma koşulları: seviye, hesap yaşı, dil, ülke, otomatik kabul | Yalnızca kapasite | Yapılacak |
| 18 | Ayrıl, çıkar; üyelik geçmişi | Ayrılma ve çıkarma var; gerekçe, bildirim ve geçmiş kaydı yok | Eksik |
| 19 | Ayrılınca herkes için 24 saat bekleme | Yalnızca yayıncıya 90 gün; diğerleri hemen başka aileye geçebiliyor | Karar |
| 20 | Beş rütbe ve kontenjanlar (Reis 1, Yardımcı 2, Yönetici 5) | Üç rol (Lider, Yardımcı, Üye); yardımcı sayısı sınırsız | Eksik |
| 21 | Rütbe adları, sayıları ve yetkiler panelden | Kodda sabit | Yapılacak |
| 22 | Yetki sunucuda; kimse eşit ya da üst yetkiliyi çıkaramaz | Sunucuda doğrulanıyor; yardımcı yalnızca üyeyi çıkarabiliyor | Çalışıyor |
| 23 | Reis devri: yeni reis kabul eder, kayda geçer | Devir anında oluyor; kabul de kayıt da yok | Eksik |
| 24 | Otomatik kontrolsüz devir yok; 15/30/45 gün hareketsizlik süreci | Reis ayrılınca liderlik kendiliğinden en eski yardımcıya geçiyor; süreç yok | Hatalı |
| 25 | Dağıtma: uyarı, 72 saat iptal süresi, arşiv | Son üye çıkınca aile kapanıyor; dağıtma yok | Yapılacak |
| 26 | 10 aile seviyesi, aile deneyimiyle (AXP), kapasite 30'dan 250'ye | 15 seviye, hediye jetonuyla; kapasite 50 + seviye başı 25 | Hatalı |
| 27 | Kişisel katkı puanı (AKP) ve 10 kişisel seviye | Yok; görev puanları her açılışta yeniden hesaplanıyor, saklanmıyor | Yapılacak |
| 28 | Haftalık prestij (APP), 7 parçalı formül, hediye en fazla 10 | Sıralama yalnızca haftalık hediye jetonuna göre | Hatalı |
| 29 | Birlik puanı (ABP), yalnızca ortak işlerden | Yok | Yapılacak |
| 30 | Puan hareketi kaydı: aynı olay iki kez puan vermez, iptal geri alınır | Kayıt yok; ama puan zaten sunucu kayıtlarından hesaplanıyor (telefon puan gönderemiyor) | Kullanılır |
| 31 | Seviyeyle açılan tema, çerçeve, emoji, giriş efekti… | Seviyeyle açılan 6 tema | Eksik |
| 32 | Ailenin hiçbir puanı ve ödülü paraya dönmez | Haftalık sandık ödül jetonu veriyor; "haftalık aile bonusu (tahmini)" gösteriliyor | Karar |
| 33 | Merkezi görev motoru (görevler panelden tanımlanır) | 7 sabit günlük görev; puanları Canlı ayarlar'da | Kullanılır |
| 34 | Günlük ziyaret görevi | Aile yoklaması var | Kullanılır |
| 35 | Odada geçen süre, sesli sohbet, AFK sayılmaz | Oda dakikası sunucu kayıtlarından; konuşma ve AFK için oda sıralamasının telefon raporu kullanılabilir | Kullanılır |
| 36 | Haftalık, ortak ve özel dönem görevleri | Yok | Yapılacak |
| 37 | Gece 00:00 ve Pazartesi döngüsü (İstanbul saati) | Gün ve hafta İstanbul saatiyle; haftanın sonucu saklanmıyor, ödül dağıtılmıyor | Eksik |
| 38 | Kalıcı aile sohbeti | Var: metin ve aile içi hediye; 4 saniyede bir yenileniyor | Eksik |
| 39 | Yanıt, sabitleme, silme, görsel, sesli mesaj, etiketleme, okunmamış | Yok; özel mesajların görsel ve ses altyapısı kullanılabilir | Bağımlı |
| 40 | Aile içi moderasyon: susturma, silme, geçmiş | İletişim filtresi, genel susturma, hız sınırı var; aile içi araç yok | Eksik |
| 41 | Ayrılanın sohbete erişimi sunucuda kapanır | Sunucu her istekte üyeliğe bakıyor | Çalışıyor |
| 42 | Aile Asistanı (sistem hesabı) | Yok; "SimilarClub Sistem" bildirim altyapısı örnek alınabilir | Kullanılır |
| 43 | Duyurular | Tek duyuru | Eksik |
| 44 | Birden çok aile odası (genel, üyelere özel, etkinlik), oda bağlama | Aile odası = reisin açık odası | Eksik |
| 45 | Odada aile adı, rozeti, üye etiketleri | Odalar listesinde sahibin ailesi çipi var; koltuklarda yok | Eksik |
| 46 | Aile seviyesi ana oda sıralamasına avantaj vermez | Dinamik oda sıralamasında aile payı yok | Çalışıyor |
| 47 | Profilde aile alanı ve görünürlük ayarı | Profilde aile adı ve rol var; seviye ve gizlilik anahtarı yok | Eksik |
| 48 | Bildirimler | Başvuru, kabul ve davet bildirimleri var | Eksik |
| 49 | Çevrim içi üyeler | "Birlikte oynuyor" listesi; kişinin gizlilik ayarına uyuyor | Çalışıyor |
| 50 | Keşfet sekmeleri ve öneri | Tek liste, haftalık hediyeye göre; yalnızca adla arama | Eksik |
| 51 | (Liste doğruluğu) | Liste yalnızca en yeni 300 aile arasından seçiliyor; eski aileler düşebiliyor | Hatalı |
| 52 | Aile Merkezi | "Ailem" ekranı: üyeler, hafta, görev, oda, kurallar | Eksik |
| 53 | Aktivite geçmişi (sosyal ve yönetim ayrı) | Yok | Yapılacak |
| 54 | Aileler arası Aile Mücadelesi | Yok (odaların PK'sı ayrı bir şey) | Yapılacak |
| 55 | Birlik Anıtı | Yok | Yapılacak |
| 56 | Aile Hazinesi (para değil) | Haftalık sandıklar ödül jetonu veriyor | Karar |
| 57 | Koleksiyon (aile ve kişisel) | Yok; kişisel Çantam, çerçeveler ve profil işaretleri kullanılabilir | Kullanılır |
| 58 | Görseller (arma kütüphanesi, anıt, çerçeveler) | Uygulamanın 3B ikonları ve sandıklar var; arma ve anıt sanatı yok | Bağımlı |
| 59 | (Şartnamede yok) Uyum Köşesi: ailedeki ikililer | Var | Karar |
| 60 | Panel göstergesi (aktif aile, DAU/WAU, ayrılma, şüphe…) | Yok | Yapılacak |
| 61 | Panelden yönetim: profil, üyeler, kayıtlar, askıya alma, kısıtlama, puan düzeltme | Liste (en yeni 300) ve ücretsiz aile kurma | Eksik |
| 62 | Bütün sayılar merkezi ayarlarda | Canlı ayarlar'da: ücret, yayıncı bekleme, görev puanları, sandıklar, tema seviyeleri | Kullanılır |
| 63 | Kritik değişiklikler denetim kaydına | Ücretsiz kurma ve Canlı ayarlar değişiklikleri kayıtlı | Çalışıyor |
| 64 | 10.000+ aile için ölçek; sıralama 60 saniyede bir toplu | Her açılışta ailelerin hediye toplamı baştan hesaplanıyor; "Ailem" sırası için tüm aileler taranıyor | Hatalı |
| 65 | Hesap silme ve kişisel veri kopyası | Aile verisi dahil, reis silinirse aile devrediliyor | Çalışıyor |
| 66 | Hile: çoklu hesap, anlaşmalı hediye, gir-çık, sahte davet | Kendine hediye sayılmıyor; aynı cihaz işaretleri ceza modülünde var | Bağımlı |

Toplam 66 satırın 13'ü çalışıyor, 18'i eksik, 5'i hatalı ya da şartnameyle çelişiyor, 8'i yeniden kullanılabilir
parça, 14'ü sıfırdan yapılacak, 3'ü başka bir modüle bağlı ve 5'i sizin kararınızı istiyor.

## Yol haritası

Şartnamenin 34. bölümündeki sırayı izliyoruz. Her faz kendi içinde tamamdır: sunucu, veritabanı, uygulama ekranı, panel
ve testler birlikte gelir; her faz bir **Canlı ayarlar anahtarıyla** açılır ve kapanır. Kapalıyken eski davranış aynen
sürer. Veritabanı değişiklikleri yalnızca ekleme yapar (yeni tablo, yeni sütun; numaralar 146'dan başlar), hiçbir veri
silinmez; geri almak anahtarı kapatmak demektir. Sahada eski APK'lar olduğu için her fazda "eski telefon ne görür"
sorusu ayrıca cevaplanır: eski uygulamalar bugünkü adresleri ve alanları almaya devam eder, yeni bilgiler yalnızca
yeni sürümün istediği ek alanlarda gelir.

**Faz 0, inceleme**, bu belgeyle bitti.

**Faz 1, çekirdek** (ekranlar 1, 2, 3, 4 ve 11). Aile profiline slogan, açıklama, kategori, dil, ülke, ilgi alanları,
arma ve kapak eklenir; Aile ID görünür olur ve aramada çalışır. Arma ve bayrak başta hazır bir kütüphaneden seçilir,
kapak yüklemesi mevcut görsel kontrolünden geçer. Kurma koşulları (seviye, hesap yaşı, ceza, ücret) sunucuda denetlenir
ve hepsi panelden değişir. Üyelik türlerine "yalnızca davet" ve "geçici kapalı" eklenir; başvuruya not, katılmaya
koşul, davete bağlantı gelir. Beş rütbe kontenjanlarıyla ve panelden yönetilen yetki tablosuyla kurulur. Reis devri
yeni reisin kabulüyle olur; reis devretmeden aileden çıkamaz; dağıtma 72 saatlik iptal süresiyle arşive gider. Üyelik
geçmişi ve yönetim kayıtları tutulmaya başlar. Keşfet sekmeleri ve öneri gelir; **en yeni 300 aile hatası ve her
açılışta yapılan ağır toplama burada düzeltilir** (haftalık değerler bir özet tablosunda tutulur). Panelde Aileler
sayfası genel bakış, aile ayrıntısı, askıya alma, kısıtlama, yeniden açma ve ayarlarla büyür; yeni panel adresleri hem
uygulamanın hem panelin yetki listelerine yazılır. Bu fazda aile seviyesi ve kapasite hesabı **bugünkü gibi kalır**;
seviye değişikliği Faz 3'tedir. Eski APK: bugünkü listeyi ve ekranları görür; yeni rütbeler ona eski üç rol adıyla
gider (Reis Yardımcısı "Yardımcı", Yönetici ve Kıdemli Üye "Üye"), koşul eksikse Türkçe bir hata cümlesi alır.

**Faz 2, sosyal** (ekranlar 5 ve 10). Aile sohbeti yanıt, sabitleme, yetkili silme, okunmamış sayısı, etiketleme,
görsel ve sesli mesaj, oda paylaşma kartı kazanır; görsel ve ses için özel mesajların altyapısı kullanılır, yeni bir
mesajlaşma sistemi kurulmaz. 4 saniyede bir yenileme yerine uygulamanın canlı hattı kullanılır. Aile içi susturma ve
mesaj geçmişi gelir. Aile Asistanı sistem hesabı olarak karşılama, rütbe değişikliği, seviye atlama ve görev
hatırlatmalarını yazar; metinleri ve sıklığı panelden ayarlanır. Birden çok duyuru olur. Aile odaları: ailenin
bağladığı odalar (genel, üyelere özel, davetli, etkinlik) merkezde listelenir; odada aile etiketi ve üye etiketleri
görünür; oda sıralamasına dokunulmaz. Profilde aile kartı ve gizlilik anahtarı gelir; bildirim tercihleri eklenir.

**Faz 3, gelişim ve görevler** (ekran 6). Puan motoru kurulur: her puan hareketi kaynağının kimliğiyle bir kez yazılır,
iptal edilen hediye ya da hileli hareket geri alınır, puan düzeltmesi gerekçe ister. Kişisel katkı puanı şartnamedeki
kazanım tablosu ve günlük üst sınırlarla işler; aile deneyimi katkıdan gelir (1'e 1, katsayı panelden). On aile
seviyesi ve on kişisel seviye devreye girer; kapasite şartnamedeki tabloya geçer. Geçiş günü hiçbir ailenin kapasitesi
mevcut üye sayısının altına düşmez (ayrıntı kararlar bölümünde). Görev motoru günlük, haftalık, ortak ve özel dönem
görevlerini panelden tanımlanır hale getirir; ödül bir kez verilir. Odadaki süre sunucunun kendi kayıtlarından, konuşma
ve AFK bilgisi yeni oda sıralamasının her dakika gelen telefon raporundan alınır; sunucu sesi dinlemez, konuşma
kaydedilmez. Bugünkü hediye ağırlıklı günlük görevler yeni uygulamada yerini yenilerine bırakır. Aile durumu (Çok
aktif, Aktif, Sakin, Hareketsiz) hesaplanır; hareketsizlikte seviye düşmez.

**Faz 4, rekabet ve sıralama** (ekran 7). Haftalık prestij puanı yedi parçalı formülle dakikada bir toplu hesaplanır,
her Pazartesi 00:00'da hafta kapanır, sonuç saklanır ve ödüller (rozet, prestij, deneyim) bir kez dağıtılır. Haftanın,
ayın, yükselen, yeni, en aktif, en başarılı görev ve ülke listeleri gelir. Aile Mücadelesi: davet, kabul ya da ret,
canlı tablo, geçmiş, hileli puanın çıkarılması, iptal ve itiraz; hediyenin payı en fazla %10; ödül yalnızca rozet,
prestij, deneyim ve kozmetik. Bahis ya da para kazancı yoktur.

**Faz 5, özgün ekosistem** (ekranlar 8 ve 9). Aile Hazinesi birlik puanıyla çalışır ve sandıklar kozmetik açar.
Birlik Anıtı beş aşamasıyla, canlı ilerlemesi ve kutlama animasyonuyla gelir. Koleksiyon ailenin ve kişinin olarak
ayrılır; kişisel parçalar mevcut Çantam'a, çerçeveler mevcut çerçeve sistemine yazılır; aileden ayrılınca hangi
parçanın kalacağı kurala bağlanır. Bu faz için sanat gerekir: arma kütüphanesi, anıt aşamaları, aile çerçeveleri,
sohbet temaları ve giriş efektleri. Sanatı sizin görsellerinizden keseriz.

**Faz 6, optimizasyon ve güvenlik.** Özet tablolar ve önbellek gözden geçirilir; 10.000 aile ve yoğun saat için yük
testi yerel ortamda yapılır (canlı sunucuda asla). Hile taraması panelin "Şüpheli" sekmesine düşer: aynı cihazdan çok
üye, kısa sürede gir-çık, karşılıklı anlaşmalı hediye, aile değiştirerek ödül toplama. İşlem orantılıdır: incele,
beklet, geri al, yönetici incelemesi ve itiraz kaydı. Panel göstergesi tamamlanır, uyarılar eklenir.

Her fazın sonunda şartnamenin 33. bölümündeki kabul testleri o fazın konuları için yazılır ve tüm test takımı (sunucu,
uygulama, panel) yeşil olmadan faz bitti sayılmaz. Test edilmemiş hiçbir şey "çalışıyor" diye raporlanmaz.

## Sizin kararınız gereken konular

Aşağıdakiler para, hukuk ya da geri dönüşü zor konular. Her birinde önerimizi yazdık; onaylarsanız Faz 1'e başlarız.

**1. Aile reisinin para çekme hakkı.** Bugün en az 10 üyeli ailenin reisi "yayıncı" sayılıyor; erkek de olsa para
çekebiliyor ve ücretli mesajdan kazanıyor (`DENETIM.md` bu konuyu zaten açık karar olarak tutuyor). Şartname ise
ailenin sosyal olduğunu, ekonomik avantaj sağlamadığını ve ajans gelirine dokunmadığını söylüyor. Bu hak durdukça
insanlar para için aile kurar, üye şişirir; aile sistemi şartnamenin istediği şeye dönüşemez. **Önerimiz:** yeni bir
anahtarla aile reisliğinin yayıncılık sayılması kapatılsın; bugün bu yolla yayıncı olanlara 30 gün önceden haber
verilsin, birikmiş bakiyelerine dokunulmasın. Faz 1'i bu karar beklemeden başlatabiliriz; anahtar ayrı bir iştir.

**2. Haftalık sandıkların ödül jetonu vermesi.** Bugün aile sandıkları her üyeye haftada en fazla 220 ödül jetonu
veriyor (yalnızca Çarşı'da harcanır, çekilemez). Şartname hazinenin para olmadığını ve aile puanlarının jetona
dönmediğini söylüyor. **Önerimiz:** Faz 5'te sandıklar kozmetik açar hale gelince jetonlu sandık kapansın; o güne
kadar bugünkü gibi sürsün. Eski APK'lar sandık açmaya çalışırsa "uygulamayı güncelle" cevabı alsın, jeton verilmesin.

**3. "Haftalık aile bonusu (tahmini)" yazısı.** Uygulama ailenin seviyesine göre bir bonus havuzu gösteriyor ama hiçbir
yerde ödenmiyor; şartname aileye komisyon ve bonus olmamasını istiyor. Gösterilen ama ödenmeyen para hem güven hem
hukuk sorunu. **Önerimiz:** yeni uygulamadan kaldırılsın, sunucu eski uygulamalara bu alanı sıfır göndersin.

**4. Seviye sistemine geçiş günü.** Bugün 15 seviye var ve hediye jetonuyla yükseliyor; yenisi 10 seviye ve
etkinlikle yükseliyor. Bugünkü kapasite en az 50 iken yeni tabloda başlangıç 30. Geçişte ailelerin seviyesi düşerse
üyeler "ailemiz geriledi" diye görür; 30'dan kalabalık aileler dolu sayılır. **Önerimiz:** geçiş günü her aileye bir
kez "başlangıç deneyimi" yazılsın; tutarı, mevcut üye sayısını alacak kapasitedeki seviyenin alt sınırı olsun (45
üyeli aile Lv.3 Güçlenen Aile ile başlar). Bu kayıt puan hareketlerinde "geçiş" diye görünür ve gerekirse geri
alınabilir. Kimse aileden çıkarılmaz; kapasitesi aşılmış aile yalnızca yeni üye alamaz.

**5. "Kullanıcı seviyesi 5" hangi seviye?** Uygulamada tek bir kullanıcı seviyesi yok: VIP, Rütbe, Cömertlik (harcama)
ve Yankı (aldığı hediye) var. Şartname üyelikte VIP ya da jetonun zorunlu olmamasını istiyor. **Önerimiz:** Cömertlik
ya da Yankı seviyelerinden yüksek olanı en az 5 olsun; panelden değişsin. İsterseniz ileride etkinliğe dayalı bir
hesap seviyesi ayrıca konuşulur.

**6. Ayrılınca bekleme.** Şartname herkes için 24 saat istiyor; bugün yalnızca yayıncılar için 90 gün var (ajans
kazancı için aile değiştirmeyi önlüyor). **Önerimiz:** ikisi birlikte kalsın: herkese 24 saat, yayıncıya 90 gün; ikisi
de panelden değişsin.

**7. Reisin ayrılması ve hesabını silmesi.** Şartname kontrolsüz otomatik devri yasaklıyor. **Önerimiz:** reis
devretmeden ya da dağıtma başlatmadan aileden çıkamasın. Reis hesabını silerse (bunu engelleyemeyiz) aile en kıdemli
Reis Yardımcısına "vekil" olarak geçsin, kayda düşsün ve panelin "Liderlik sorunları" listesine girsin; yönetim onaylar
ya da değiştirir.

**8. Kurma ücreti.** Canlı ayarlar'da bugün 4.999, şartnamede 5.000 yazıyor. Panelden tek tıkla değişir; eski
uygulamalar zaten "güncelle" uyarısı alıyor. **Önerimiz:** 5.000 olsun.

**9. Uyum Köşesi.** Ailedeki ikilileri gösteren bu bölüm şartnamede yok ve Çift hediyesi görevine bağlı. **Önerimiz:**
Aile Merkezi'nden kaldırılmasın ama kısayollar arasında yer almasın; ikili bağlar profilde ve Bağlar ekranında sürsün,
Çift hediyesi görevi yeni görev listesine girmesin.

**10. Kullanıcı görselleri.** Kapak yüklemek moderasyon yükü getirir. **Önerimiz:** Faz 1'de arma ve bayrak yalnızca
hazır kütüphaneden; kapak yüklemesi mevcut görsel kontrolünden ve şikâyet akışından geçsin. Aile sohbetinde görsel ve
sesli mesaj Faz 2'de, özel mesajlardaki aynı kurallarla açılsın.

## Geliştirici eki

### Yetki tablosu (varsayılan; Faz 1'de panelden değişir)

| İşlem | Reis | Reis Yardımcısı | Aile Yöneticisi | Kıdemli Üye | Aile Üyesi |
| --- | --- | --- | --- | --- | --- |
| Profil, arma, kapak, kategori düzenleme | ✓ | ✓ | – | – | – |
| Duyuru yazma ve sabitleme | ✓ | ✓ | ✓ | – | – |
| Başvuru onay ve ret, davet gönderme | ✓ | ✓ | ✓ | – | – |
| Davet bağlantısı paylaşma | ✓ | ✓ | ✓ | ✓ | – |
| Rütbe verme (kendinden alt rütbelere, kontenjan içinde) | ✓ | ✓ (Yönetici ve altı) | – | – | – |
| Aileden çıkarma (kendinden alt rütbe) | ✓ | ✓ | ✓ (Kıdemli Üye ve Aile Üyesi) | – | – |
| Sohbette susturma ve mesaj silme | ✓ | ✓ | ✓ | – | – |
| Etkinlik ve aile odası açma, oda bağlama | ✓ | ✓ | ✓ | – | – |
| Hazineden sandık açma | ✓ | ✓ | – | – | – |
| Yönetim kayıtlarını görme | ✓ | ✓ | ✓ | – | – |
| Reislik devri, dağıtma talebi | ✓ | – | – | – | – |

Her işlem sunucuda yetki tablosuyla denetlenir; ekranın düğmeyi gizlemesi yalnızca kolaylıktır.

### Veritabanı (mevcut adlandırmayla, 146'dan başlayan migration'lar)

Mevcut tablolar korunur ve genişletilir: `families` (slogan, açıklama, kategori, dil, ülke, ilgi alanları, arma,
bayrak, kapak, durum: açık/askıda/kapalı/arşiv, üyelik türüne `invite` ve `closed`, katılma koşulları, dağıtma zamanı),
`family_members` (yeni `rank` sütunu; eski `role` eski uygulamalar için kalır), `family_requests` (başvuru notu),
`family_invites`, `family_messages` (yanıt, sabitleme, silen, tür, medya). Yeni tablolar: `family_membership_log`
(katıldı, ayrıldı, çıkarıldı, rütbe), `family_invite_links`, `family_leadership_transfers`, `family_activity` (sosyal
geçmiş; yönetim ve güvenlik kayıtları `audit_events`'te kalır), `family_score_events` (kaynak kimliği tekil; AKP, AXP,
ABP hareketleri ve geri alımlar), `family_member_days` ve `family_weeks` (günlük ve haftalık özetler; sıralama buradan
okunur), `family_task_defs`, `family_task_progress`, `family_task_claims`, `family_rooms` (bağlı odalar),
`family_challenges` ve `family_challenge_scores`, `family_monument`, `family_collectibles`. Ayarlar Canlı ayarlar'da
(`live-registry.mjs`) ya da seviye tabloları gibi büyük olanlar için Yönetim tablosunda durur. Kişiye bağlı her yeni
tablo `my-data` kopyasına ya da gerekçesiyle `my-data-tables.mjs`'e yazılır; hesap silme her birini ele alır.

### API (bugünkü adresler korunur, yenileri eklenir)

Bugünkü `/api/families`, `/api/family`, `/api/family/*` adresleri ve cevaplarındaki alanlar eski APK'lar için aynen
kalır; yeni alanlar yalnızca ek olarak gelir ve yeni sürüm `v=2` ile ister. Eklenecekler: `POST /api/family/update`,
`POST /api/family/apply` (not ile), `POST /api/family/invite-link` ve bağlantıyla katılma, `POST /api/family/rank`,
`POST /api/family/transfer` ve `/transfer/answer`, `POST /api/family/disband` ve `/disband/cancel`,
`GET /api/family/log`, `GET /api/family/tasks` ve `POST /api/family/tasks/claim`, `GET /api/family/rankings`,
`GET /api/family/score`, `GET /api/family/treasury` ve `POST /api/family/treasury/open`, `GET /api/family/collection`
ve `POST /api/family/collection/equip`, `GET /api/family/monument`, `/api/family/events/*`, `/api/family/challenges/*`,
`POST /api/family/rooms/link` ve `/unlink`. Yönetim tarafı `/api/admin/families/*` (gösterge, ayrıntı, askıya alma,
kısıtlama, yeniden açma, puan düzeltme, ayarlar); her biri `PANEL_ROUTES`'a ve panelin `APP_ROUTES`'una izniyle girer,
`audit_events`'e önce ve sonra değeriyle yazar. Her yeni adres kimlik, yetki, girdi doğrulama, hız sınırı, Türkçe
hata cümlesi ve sayfalama ile gelir; `docs/SUNUCU.md` tablosu güncellenir.

### Puanın kaynağı

Telefonun gönderdiği hiçbir sayı puana dönüşmez. Sohbet mesajı sunucunun kendi tablosundan (tekrar ve çok kısa mesaj
elenir), oda süresi sunucunun oda kayıtlarından, konuşma ve AFK bilgisi oda sıralamasının telefon raporundan (yalnızca
o dakika odada ve mikrofonu açık olan için, raporda en fazla bir dakika), hediye kesinleşmiş hediye kayıtlarından
(kendine hediye sayılmaz, iptal geri alınır), davet ödülü davet edilen kişi gerçekten etkinleşince gelir. Her puan
hareketi kaynağının kimliğiyle bir kez yazılır; aynı olay iki kez puan veremez. Üyelik o olayın anındaki üyeliğe göre
sayılır, sonradan aile değiştiren kişi eski ailesinin puanını taşımaz.

### Yayın ve geri alma

Her faz kendi anahtarıyla kapalı gelir, test sunucusunda açılır, sizin onayınızla herkese açılır. Sorun çıkarsa
anahtar kapatılır ve bugünkü davranışa dönülür; eklenen tablo ve sütunlar veri kaybı olmadan yerinde kalır. Seviye
geçişindeki "başlangıç deneyimi" ayrı puan hareketleri olarak yazıldığı için tek tek geri alınabilir.
