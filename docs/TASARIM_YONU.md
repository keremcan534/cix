# SimilarClub Tasarım Yönü ve Temel UX Kararları (v2)

Bu belge SimilarClub'ın özgün tasarım dilini, her ekranda uygulanacak UX kurallarını ve ilk yeniden tasarlanan ekranı (Hediye gönder paneli) tanımlar.

Durum: **Palet v2 "Gece mavisi" uygulandı** (gece laciverti zemin, turkuaz marka rengi, mercan sosyal, altın para ve VIP; mor tamamen kaldırıldı). Sonraki ekranlar aynı sistemle tasarlanır (bkz. "Sonraki ekranlar").

---

## 1. Tasarım yönü: "Gece mavisi" (ortak frekans)

SimilarClub'ın vaadi: *benzer insanlarla aynı anda, sesle buluşmak.* Görsel kimlik bu fikirden çıkar:

| Karar | Gerekçe |
| --- | --- |
| **Gece laciverti zemin, tek marka rengi turkuaz.** Lacivert yüzeyler (`bg`, `card`, `cardAlt`), eylemler ve marka turkuaz. **Mor yok.** | Tek marka rengi SimilarClub'ı ilk bakışta tanınır kılar. Lacivert sakin ve güven verir, gece kullanımında gözü yormaz. |
| **Renk = anlam.** Turkuaz eylem + canlı/ses (çevrimiçi, konuşuyor, mikrofon açık), mercan **yalnız sosyal** (beğeni, takip, kalp, yakınlık, mesaj), altın **para ve değer** (jeton, hediye, VIP, ödül), yeşil başarılı/onaylandı, kırmızı yalnız hata ve okunmamış sayısı (her zaman ikonla). | Kullanıcı rengi bir kez öğrenir. Mercan ile hata kırmızısı birbirine yakın olduğu için hata durumları ayrıca ikon ve metin taşır. |
| **Parlak dolgularda koyu yazı.** Turkuaz, mercan ve altın butonlarda yazı gece laciverti. Küçük dolgular (seçili çip, etiket) derin turkuaz `#087A80` + beyaz yazı. | Beyaz yazı parlak turkuaz üzerinde 1,75:1, mercanda 2,85:1, altında 1,7:1 ile okunmaz; lacivert yazı 6,7–11:1. |
| **Turkuaz: sesin ve markanın rengi.** Konuşan kişi kalın, nabız atan turkuaz halkayla; açık mikrofon turkuaz ve "AÇIK" yazılı; ana butonlar düz turkuaz. Durum her zaman renk + ikon + yazıyla. | Sesli odalarda neredeyse kimse turkuaz kullanmıyor; tek renk hem markayı hem "canlılık" hissini taşıyor. |
| **Finans ekranları daha sade.** Animasyon, parıltı, gradyan yok; düz kartlar, tabular rakamlar, durum etiketleri. | Para ekranında güven, eğlenceden önce gelir. |
| **Sosyal ekranlar sıcak.** Avatar halkaları, hediye animasyonları, yumuşak köşeler. | Eğlence ve bağ kurma hissi sosyal alanlarda kalır. |

### Tasarım tokenları (kodda: `app/src/theme.ts`)

| Grup | Değerler |
| --- | --- |
| Yüzeyler | `bg #080F1E` · `card #16253C` · `cardAlt #1F3050` · `border #2B3F63` |
| Yazı | `text #FFFFFF` · `textDim #A3B1CF` (bg 8,9:1 · card 7,2:1 · cardAlt 6,1:1) · `primaryText #13D9DF` (koyu zeminde turkuaz yazı, 10,9:1) |
| Anlamlı renkler (`semantic`) | `action`/`live #13D9DF` + `actionInk #04161D` (koyu yazı) · `primary #087A80` dolgu (beyaz yazı 5,1:1) · `social #FF6576` + `socialFill #C93C4F` (beyaz yazı 5:1) · `money #F6BD60` + `moneyInk #3B2300` · `status` (VIP) altın `#F6BD60 → #E89B2C` · `success #22C55E` + `successFill #15803D` · `red #D93A45` (beyaz yazı 4,5:1) · `tonal` (%14 turkuaz) |
| Dolgu gradyanları | `gradient #13D9DF → #0FB8BE` (ana buton, lacivert içerik) · `gradientDeep #0A8F95 → #076A70` (beyaz ikon/yazı taşıyan başlık, balon ve ikon butonları) |
| Boşluk (`space`, 4 pt) | 4 · 8 · 12 · 16 · 24 · 32 |
| Köşe (`radius`) | 8 küçük · 12 kart içi · 16 kart · 24 alt panel · 999 hap/çip |
| Yazı ölçeği (`type`) | 12 açıklama (en küçük) · 14 gövde · 16 büyük gövde · 18 başlık · 22 ekran başlığı · 24 tutar. Tutarlar `tabular-nums` |
| Yazı tipi | **Plus Jakarta Sans**, her metinde (400 · 500 · 600 · 700 · 800). `Text` ve `TextInput` `@/components/text` içinden alınır; kalınlık (`fontWeight`) doğru font dosyasını seçer, iç içe metin üsttekinin kalınlığını alır. Başlıklar `fonts.display` (800) ve `fonts.displayBold` (700). Lint, `react-native`ten doğrudan `Text` alınmasını engeller. |

Açık tema: tokenlar merkezi olduğu için mümkün; ancak eski ekranlarda doğrudan yazılmış ~150 renk kodu var. Açık tema, ekranlar bu tokenlara taşındıkça açılacak (varsayım: lansmanda yalnız koyu tema).

### Bileşen standartları

- **Buton (`Button`).** Varyantlar `hero` (ekran başına bir; basınca aşağı inen tuş), `money` (jeton harcatan / kazandıran eylem), `tonal` (ikincil), `ghost` (üçüncül), `danger` (geri alınamaz). En az 48 px yükseklik. Durumlar: normal, basılı, odak, devre dışı (%50), yükleniyor (sonraki adım).
- **Çip.** 36–40 px yükseklik, seçilince dolgu + beyaz yazı + (çoklu seçimde) onay işareti.
- **Kart.** `card` zemin, 16 px köşe, 16 px iç boşluk, gölge yok.
- **Alt panel (bottom sheet).** Tutamak, başlık, sağ üstte görünür **kapat** düğmesi; dışarı dokununca kapanır.
- **Bildirim satırı (notice).** Tek satır ikon + metin; `info` gri, `warn` altın zemin, `lock` kilit ikonu. Renk tek başına anlam taşımaz, her zaman ikon da vardır.
- **Durum etiketi.** Kısa metin + ton (bilgi / uyarı / başarılı / hata / nötr).
- **İkonlar.** Ionicons; pasif durumda çizgi (`outline`), aktif durumda dolu.
- **Alt sekme çubuğu.** Beş sekme eşit; aktif sekme dolu ikon + yumuşak turkuaz hap ve turkuaz etiket. Kabarık orta düğme yok.
- **Renkli kartlar.** Yüzey lacivert kalır; anlam rengi (mercan / altın / turkuaz) kartı bir köşeden aydınlatan hafif bir ışık olarak girer, kartı doldurmaz.
- **Gruplu liste (`components/list`).** Ayar tarzı ekranlarda küçük büyük harfli etiket, yuvarlak kart içinde ince çizgiyle ayrılmış satırlar, altta dipnot. Satır: tonlu ikon karosu, başlık, isteğe bağlı alt yazı ve tek aksesuar (bir yere gidiyorsa chevron, anahtar ya da değer). Kısa seçenekler `ChoiceChips` ile.
- **Metin bağlantısı (`TextLink`).** Kart içindeki ikincil eylem: renkli yazı ve chevron ikonu. Bağlantı metnine "→" yazılmaz.
- **Arayüz dili Türkçe.** "NEW", "Large", "Hi", "Check-in" gibi İngilizce etiketler ve "2h 48m" gibi birimler yok; geri sayım `02:48:23` biçiminde.
- **Emoji ikon değildir.** Emoji yalnız içerikte (mesaj, tepki, kullanıcı metni) kullanılır. Boş, kilitli ve izin durumlarında `StateIcon` (tonlu daire içinde çizgi ikon), maskot ya da 3D görsel kullanılır. Oda sahibi tacı ve yönetici rozeti de ikondur.
- **Arka plan (`Backdrop`).** Her ana ekranın kendi deniz fotoğrafı (`assets/bg`, `fx/scenes`): lacivert bir örtünün altında, örtü üstte ve altta (başlık ve sekme çubuğu) koyu, kartların arasında açık; parlak fotoğraflar daha koyu örtü (`veil`) alır. Üstte ekranın anlam rengiyle hafif bir ışık. Açık modda aynı manzaranın gündüz hâli ince bir örtüyle durur (`day`, `…-gunduz.webp`; `app/scripts/gunduz-sahne.py` üretir): gece fotoğrafı beyaz örtünün altında yalnız griye döner. Gündüz resminin en koyu yeri bile soluk yazıyı okutur (4,5:1, `tests/backdrop.test.ts`). Odada `StageBackdrop`: oda temasına göre seçilen deniz fotoğrafı, tema renginde örtü, ev sahibi koltuğuna düşen iki spot, sohbetin altında koyulaşan zemin. Oda çizimleri (`ODA_GORSEL_LISTESI.md`) gelince fotoğrafın yerini alır. (Ekim 2026: fotoğrafsız gece göğü denendi; kullanıcı deniz fotoğraflarını istedi, geri alındı.)
- **Efekt ölçüsü.** Parlama (`Gloss`), kenar ışığı (`EdgeLight`) ve ışık süpürmesi (`Shine`) yalnız değerli öğelerde (sıralama, en iyi odalar, ana buton); sıradan kartlar düzdür.
- **Oda sohbeti.** Kullanıcı mesajı: avatar + üstte ad + ayrı balon. Oda olayları ve bot sessiz haplar; kişilerin mesajlarının önüne geçmez.
- **Hareket.** Basma geri bildirimi 90 ms; geçişler ≤ 250 ms. "Hareketi azalt" ve "efektleri kapat" ayarları hediye animasyonlarını ve titreşimi kapatır.
- **Açılış (`fx/intro`, Kasım 2026).** Telefonun açılış ekranıyla aynı kareden başlar: aynı lacivert (`#010E29`), aynı logo, aynı yer. İki cam kafa birbirine bakıp eğilir (boyunlarındaki ince boşluk kapanmaz), aralarında bir kıvılcım çakar; ikisinin ışığı kendi renginde (turkuaz ve mercan, ortasında küçük beyaz bir nokta), kalbin kenarının parıltısına değerek, arkasında kesintisiz bir ışık iziyle iki yandan inip uçta buluşur; kalp uçtan yukarı kendi renklerinde parlayan bir ışıkla dolar (ortası koyu kalır, sütlü beyaza dönmez) ve bir kez atar; atışta kalbin kenarından ince, parlak bir ışık halkası dalga gibi yayılıp söner. Logo yukarı çekilir, "Similar" soldan, "Club" sağdan gelir; biten "Similar Club" yarım saniye kadar durur. Sonra lacivert her zaman bir perde gibi aşağıdan yukarı kalkar (griye dönen bir erime ya da boş lacivert bir an yok): giriş ekranında logo o ekranın kendi logosunun tam üstüne süzülür, isim başlığa doğru giderken söner, başlık kendi yazısıyla perdenin altından çıkar; ana sayfada logo ile isim biraz yukarı kalkıp perde onlara varmadan söner. Dokununca aynı geçiş daha hızlı oynar ve logo o an nerede duruyorsa oradan kalkar (sıçramaz); uçarken ışıkları söner, başları dikleşir, giriş logosunun üstüne logonun kendisi olarak iner. Açılış, alttaki ilk ekran çizilmeden onu açmaz (boş sayfa görünmez; en çok 0,6 sn bekler). Telefonun hareket azaltma ayarında hiç kıpırdamaz: ilk ekran çizilince logo lacivertten önce kaybolur, lacivert yumuşakça erir. "Animasyonları azalt" açıksa hiç oynamaz. Toplam yaklaşık 2,7 sn; ilk ekran bu arada arkada çizilir, ek bekleme yok. Web'de sayfa da yüklenirken telefondaki açılış ekranının aynısını gösterir (lacivert, ortada logo), açılış oradan başlar. Her açılışta bir kez. Zamanlama `lib/intro-timeline.ts`, logonun katmanları ve web'deki açılış resmi `scripts/intro-layers.py`.
- **Küçük dokunuşlar (Kasım 2026).** Hepsi "Animasyonları azalt" ile durur.
  - Basılan şey yayla içe çöker, geri gelir (`useSpringPress`, `PressableScale`): koltuklar, odanın yuvarlak düğmeleri, kartlar.
  - Fotoğraflar yüklenince yumuşakça belirir (`FadeImage`).
  - Bakiyeler ve PK puanı sayaç gibi döner (`RollingNumber`).
  - Liste yüklenirken dönen çark yerine kartların gri taslağı ve üzerinden geçen ışık görünür (`fx/skeleton`).
  - Bekleyen ekranlarda açılışın S ve C harfleri sırayla altına döner (`BrandLoader`). Küçük çark yalnız düğme içinde kalır.
  - Sayı rozeti, sayı artınca bir kez zıplar (`BounceBadge`).
  - Koyu ve açık tema arasında eski zemin yumuşakça kaybolur (`ThemeFade`).
  - Ana Sayfa saate göre karşılar ("Günaydın, Ayşe").
  - Odada mikrofonlar girişte dalga gibi sırayla gelir. Boyları değişince yerlerine kayar.
  - Konuşanın halkası sesiyle büyür (`lib/live/voice-level`).
  - Mikrofona inince telefon bir kez titrer.

---

## 2. Her ekranda uygulanan UX kuralları

1. **Tek birincil eylem.** Ekranda yalnız bir `hero` veya `money` buton.
2. **Önce maliyet, sonra eylem.** Jeton harcatan her ekranda toplam (adet × fiyat × kişi) ve kalan bakiye butondan önce görünür.
3. **Hediye tek dokunuşla gider (ürün kararı).** Gönderen dikkat etmekten sorumlu; varsayılan olarak ek onay yok. Toplam tutar butonun üstünde ve butonun içinde zaten yazıyor. İsteyen kullanıcı Ayarlar'dan "Büyük harcamada ek onay" eşiği (500 / 1.000 / 5.000) açabilir; o zaman buton "Onayla ve gönder" olur.
4. **Yetersiz bakiye işlemi bozmaz.** Eksik miktar yazılır, buton "Jeton yükle" olur, kullanıcı satın almadan odaya dönebilir.
5. **Yetkisiz işlem eylem gibi görünmez.** Kilitli öğe soluk + kilit + gereken seviye; seçilince ne gerektiği ve nasıl açılacağı yazılır.
6. **Durum görünür.** Yükleniyor / bekliyor / başarılı / başarısız / izin yok durumlarının her biri ayrı metin ve ikonla gösterilir.
7. **Modal'dan çıkış açık.** Her panelde kapat düğmesi; geri hareketi bir önceki bağlama döner.
8. **Baskı yok.** Geri sayım, sahte aciliyet, "X jeton daha harca" çağrısı ve sahte popülerlik göstergesi kullanılmaz. Seviye ilerlemesi bilgi olarak, sessizce gösterilir.
9. **Dokunma alanı ≥ 44–48 px, en küçük yazı 12 px, metin kontrastı ≥ 4,5:1.**
10. **Ekran okuyucu.** Her etkileşimli öğenin anlamlı etiketi ve durumu (seçili, işaretli, devre dışı) vardır.
11. **Rakam biçimi tek.** Türkçe ayırıcı (`4.950`), jeton 🪙 ve elmas 💎 ayrı birimler; asla tek bir "bakiye" olarak karıştırılmaz.

---

## 3. Kendi ilkelerimiz

1. **Benzerlik çekirdek fikirdir.** SimilarClub'ın sorusu "kime benziyorum, kiminle aynı dalgadayım?". Eşleşme, öneriler ve oda listeleri bu benzerlikten beslenir; ekranlar kişiyi önce kendine benzeyenlerle buluşturur.
2. **Gece laciverti ve turkuaz.** Zemin lacivert, marka ve eylem rengi turkuaz. Diğer renkler yalnız anlam taşır (bkz. §1).
3. **Ad verme kuralı.** Deniz, denizcilik ve gemicilik temalı ad verilmez: özellik, seviye, rozet, oyun, ürün ve demo verisi adlarında deniz, dalga, liman, fener, gemi, kaptan, inci, mercan gibi sözcükler kullanılmaz. Adlar kısa ve anlaşılır Türkçe sözcüklerdir. Sahibin belgelerinde adı geçen bir özellik o adla anılır. Bugünkü adlar:

   | Ad | Ne anlatır |
   | --- | --- |
   | **VIP** (VIP 1–10) | Yüklemeyle büyüyen üyelik seviyesi (süreli VIP aboneliği ekranda "Abonelik" sekmesidir) |
   | **Rütbe** (Çavuş, Yüzbaşı, Binbaşı, Albay, Paşa) | 30 günlük ayrıcalık programı |
   | **Aile** | Topluluk; Aile sohbeti, Aile kasası |
   | **Balkon** | Odadaki ama mikrofonda olmayan dinleyiciler |
   | **Patron koltuğu** | Tek seferde belirlenen jetonu gönderenin koltuğu (ya da oda sahibinin oturttuğu kişinin) |
   | **Oda sahibi** | Odayı kuran kişi; dinleyici listesinde adının yanında yazar |
   | **Cömertlik** ve **Yankı** | Gönderilen ve alınan hediyelerden gelen iki seviye |

4. **Sakin ekonomi.** Para ekranları sade; harcamaya iten bant, geri sayım ve sahte popülerlik yok (bkz. §2, kural 8).
5. **Hediye paneli üç soruya göre akar:** **Kime → Ne → Ne kadar**, en altta tek eylem.

---

## 4. Ekran: Hediye gönder paneli

Kod: `app/src/components/room/gift-sheet.tsx` (oda ekranından açılır; eski `GiftSheet` kaldırıldı).

1. **Amaç.** Seçilen kişiye/kişilere seçilen hediyeyi, toplam maliyeti görerek göndermek.
2. **Hedef kullanıcı ve bağlam.** Sesli odadaki dinleyici veya konuşmacı; tek elle, oda akışını kaçırmadan.
3. **Birincil eylem.** `Gönder · {toplam}` (altın `money` buton). Duruma göre `Onayla ve gönder`, `Jeton yükle`, `Ücretsiz gönder`, `VIP ayrıcalıklarını gör`, `Önce alıcı seç` (devre dışı) olur. Aynı anda tek eylem.
4. **Bilgi hiyerarşisi.**
   - Başlık satırı: "Hediye gönder", sessiz hediye seviyesi, bakiye çipi (cüzdana gider), kapat.
   - **Kime:** "Herkes (n)" çipi + isimli avatar çipleri (çoklu seçim, seçilende onay işareti).
   - **Raflar:** Popüler · Eğlenceli · Çift · Özel · ★ Favoriler · Çantam (3B çanta simgesi, adet rozeti). Altında rafı açıklayan tek nötr satır ve görünür **Fiyat** sıralama düğmesi (varsayılan → ucuzdan → pahalıdan).
   - **Izgara:** 4 sütun; görsel, ad, fiyat. En fazla bir köşe rozeti (3D / ♪). Kilitli hediyede fiyat yerine "🔒 VIP n".
   - **Özet:** hediye, `fiyat × adet × kişi`, yakınlık (ikili hediyelerde), sağda **Toplam**.
   - **Bildirim satırı:** kalan bakiye / eksik tutar / onay uyarısı / kilit nedeni / çanta kaynağı.
   - **Eylem satırı:** adet düğmesi (×1 ▾, ön ayarlar) + birincil buton.
5. **Bileşenler.** Alt panel, çip, raf çipi, hediye karosu, durum satırı, `Button` (`money`, `hero`, `tonal`, `ghost`).
6. **Etkileşimler.**
   - Karoya dokun: seç.
   - Uzun bas: favoriye ekle/çıkar.
   - Kilitli karo: seçilir, ama eylem "VIP ayrıcalıklarını gör" olur.
   - Gönder tek dokunuşla gönderir. Kullanıcı Ayarlar'dan ek onay açtıysa eşik üstünde ilk dokunuş onay durumuna geçer; seçim değişince onay düşer.
   - Gönderimden sonra panel kapanır, odada animasyon ve sistem mesajı çıkar.
   - Bakiye çipi ve "Jeton yükle" cüzdana gider; geri tuşu odaya döner.
7. **Durumlar.**

   | Durum | Ne görünür |
   | --- | --- |
   | Koltukta kimse yok | Açıklama ve devre dışı buton |
   | Alıcı seçilmedi | "Önce alıcı seç" |
   | Yeterli bakiye | Kalan bakiye |
   | Yetersiz bakiye | Eksik tutar ve "Jeton yükle" |
   | Eşik üstü tutar | Onay uyarısı, "Vazgeç" ve "Onayla ve gönder" |
   | Kilitli hediye | Gereken seviye ve senin seviyen |
   | Çanta | Kaynak ve adet; adet yetmezse "Adedi azalt" |
   | Boş raf (favori, çanta) | Rafa nasıl hediye ekleneceği |

   Ağ hatası ve "gönderiliyor" durumu backend gelince eklenecek (açık konu).
8. **Küçük ekran.**
   - Panel en fazla ekranın %82'si.
   - Izgara kayar; özet ve eylem satırı sabit kalır.
   - Uzun hediye adı tek satırda kısaltılır.
   - Alıcılar ve raflar yatay kayar.
9. **Erişilebilirlik.**
   - Alıcı çipleri `checkbox`, raflar `tab`, karolar `button`; hepsinin durumu (seçili, işaretli) okunur.
   - Karo etiketi ad, fiyat, kilit ve favori bilgisini içerir.
   - Toplam ayrıca okunur.
   - Dokunma alanları ≥ 36–52 px; en küçük yazı 12 px.
   - Renk tek başına anlam taşımaz (ikon + metin).
10. **Bağlantılar.**
    - Oda alt çubuğundaki altın hediye butonu açar.
    - Koltuktaki kişiye "Hediye gönder" o kişi seçili açar.
    - Cüzdan / jeton yükleme ve VIP merkezi buradan açılır.
    - Gönderim, odadaki hediye animasyonuna ve sistem mesajına bağlanır.

**Korunan işlevler.** Çoklu alıcı ve herkesi seçme, dört kategori, fiyat sıralama, favoriler (uzun basma), ücretsiz çanta ve stok düşümü, VIP kilidi, adet ön ayarları ve etiketleri, ikili hediye yakınlığı, hediye seviyesi, cüzdan geçişi, oda tarafındaki bakiye düşümü, defter kaydı, PK puanı, katkı sıralaması ve efekt ayarları.

**Kabul kriterleri.**
- [ ] Gönder düğmesine basmadan önce toplam ve kalan bakiye görünür.
- [ ] Varsayılan ayarda hediye tek dokunuşla gönderilir, onay penceresi açılmaz.
- [ ] Kullanıcı ek onayı açtıysa eşik üstünde tutar yazan tek bir onay adımı olur, ikinci pencere açılmaz.
- [ ] Bakiye yetmiyorsa eksik tutar yazar ve eylem "Jeton yükle" olur.
- [ ] Kilitli hediye gönderilemez; neden ve çözüm yazar.
- [ ] Çantadan gönderimde jeton düşmez, stok düşer.
- [ ] Kapat düğmesi ve dışarı dokunma paneli kapatır.

---

## 5. Açık konular ve geçici varsayımlar

| Konu | Geçici varsayım |
| --- | --- |
| Alt navigasyon: A (5 eşit) mı B (4 + ortada oda aç) mı | Bugünkü yapı B'ye yakın; iki seçenek prototiplenip görev süresi ve hata oranıyla test edilecek |
| Açık tema | Lansmanda yalnız koyu tema; tokenlar hazır |
| Marka yazı tipi | Karar verildi: Plus Jakarta Sans (bkz. tasarım tokenları) |
| Hediye animasyon formatı | Küçükler Lottie, büyükler şeffaf video; ayrı iş |
| Yüksek tutar onayı | Varsayılan kapalı (ürün kararı); kullanıcı Ayarlar'dan açabilir |
| Şans / jackpot hediyeleri | Yok. Hukuki görüş olmadan eklenmeyecek |
| Kulüp logosu, dini ve milli sembollü hediyeler | Lisans ve hassasiyet incelemesi olmadan yok |

## 6. Sonraki ekranlar (onaydan sonra, bu sırayla)

1. **Canlı oda:**
   - Konuşmacı / dinleyici ayrımı
   - Konuşma isteği ve iptali
   - Ayrılırken mikrofonun kapanması
   - Boş ve hata durumları
2. **Ana Sayfa ve Keşfet:**
   - Takip edilenlerin canlıları
   - "Bunu gösterme" seçeneği
   - Aramanın yükleniyor, boş ve hata durumları
3. **Coin satın alma ve cüzdan:**
   - Paket koşulları
   - Ödeme bekliyor, başarılı ve başarısız ekranları
4. **Mesajlar:**
   - Mesaj istekleri
   - Gönderildi, iletildi ve hata durumları
   - Engelleme, raporlama ve sessize alma
5. **Profil** ve **İlk kullanım:**
   - İlgi alanı seçimi atlanabilir olur.
   - Mikrofon izni ancak konuşmacı olunca istenir.
6. **Yayıncı, ajans, BD ve Admin panelleri:** aynı sistemle sadeleştirilir.

Her ekran bu belgedeki 10 başlıkla (amaç → bağlantılar) ve kabul kriterleriyle teslim edilir.

## 7. Kodla çizilen efektler (çerçeve, giriş, koltuk emojisi)

Görsel dosya satın almadan, lisans riski olmadan ve uygulama boyutunu büyütmeden, tamamen SimilarClub'a özgü efektler. Hepsi telefonun yerel animasyon motorunda (yalnız transform ve opacity) çalışıyor. "Hareketi azalt" açıkken hareketsiz gösteriliyor, "Efektleri kapat" açıkken başkalarının efektleri gelmiyor.

**Avatar çerçeveleri** (`components/fx/frames.tsx`). Katmanlar: nefes alan ışık halesi, efekt katmanı, dönen renk halkası, avatar ve en önde süsler.

| Çerçeve | Efekt |
| --- | --- |
| Ses Halkası | Turkuaz-mor halka, avatardan yayılan ses halkaları (imza) |
| Yörünge | Mavi-mor halka, etrafında dönen üç ışık |
| Aurora | Çok renkli dönen halka, köşelerde yanıp sönen kıvılcımlar |
| Ateş | Sıcak renkli hızlı halka, yükselen korlar |
| Altın Taç (VIP 4) | Altın halka, kıvılcımlar, sallanan taç |

**Koltukta çerçeve ve konuşma halkası** (`lib/seat-cell.ts`). Her koltuk kendi hücresinde kalır: yanda yuvanın kenarına, üstte sıra aralığına, altta ismin satırına kadar. Resimli çerçevelerin (kanatlar, taçlar, sarkan taşlar) ne kadar yayıldığı her resimden ölçülüdür (`data/frame-art.ts`); resim hücreye sığmazsa fotoğraf küçülür, çerçeve ismin, yandaki koltuğun ya da üst sıranın üstüne binmez. Konuşma halkası her dalga ve her çerçevede aynıdır: yüzün hemen dışında, fotoğrafın ve çerçevenin arkasında başlar, sesle en çok yüzün yedide biri kadar dışarı büyür; konuşanın kendi ekranında ve başkalarınınkinde aynı görünür.

**Giriş efektleri** (`components/fx/entry.tsx`). Tek zaman çizelgesi (~3,2 sn):
1. Bant kayarak gelir ve avatardan parçacıklar saçılır.
2. Bant üzerinden ışık süpürmesi geçer.
3. Yaratık bandın arkasından geçer.
4. Bant sağa çıkar.

| Efekt | Özellik |
| --- | --- |
| Işıltı | Derin turkuaz bant, turkuaz ve altın parçacıklar |
| Şimşek | Mavi bant, çift şimşek parlaması |
| Kuyruklu Yıldız | Gece bandı, geçen kuyruklu yıldız |
| Ejderha (VIP 7) | Kızıl bant, geçen ejderha |
| VIP | Altın bant |

Mağazada her giriş efekti "Önizle" ile tam boyutta oynatılabilir. Odaya katılan diğer kişilerin de zaman zaman giriş efekti olur.

**Koltuk emojisi.** Koltuktaki kişinin seçtiği emoji avatarının üzerinde yaklaşık 2,6 saniye oynar.
