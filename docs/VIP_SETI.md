# VIP seti (VIP 1–10 tasarım paketi)

Müşterinin paketi (20 Kasım): "vip 1-10lvl sistem". İçinde her VIP seviyesi için bir rozet, bir profil çerçevesi (durağan ve hareketli SVGA), bir sohbet balonu, bir kişi kartı tasarımı, bir giriş efekti (SVGA) ve giriş efektinin resmi var. Paketin "beni oku" dosyasındaki yerleşim böyle uygulandı:

| Paketteki | Nerede |
| --- | --- |
| VIP rozetleri | VIP sayfasında "VIP rozeti" kartı seçilen seviyenin rozetini gösterir. Profilde ve kişi kartında VIP 1–10 olan kişinin adının yanında eski "VIP n" yazısı yerine kendi seviyesinin rozeti çıkar. |
| Profil çerçeveleri | VIP sayfasında "Profil çerçevesi" kartı seçilen seviyenin çerçevesini gösterir. |
| Hareketli çerçeveler | Her seviyenin hareketli çerçevesi o seviyeye gelenin **Çantam**'ına gelir. |
| Sohbet balonu | VIP sayfasına "Sohbet balonu" kartı eklendi, seçilen seviyenin balonunu gösterir. Balon o seviyeye gelenin **Çantam**'ına gelir. |
| Kişi kartı | **21 Kasım paketiyle değişti, 22 Kasım'da düzeltildi:** her kişinin kartı aynı mor kart, ince pembe neon kenarlı; üst kenarına kişinin VIP seviyesinin süsü oturur (VIP 1 buz kristali … VIP 10 alevli taç; VIP 0 = VIP olmayan herkes: süssüz kart). Seviye sunucudaki gerçek VIP seviyesidir (Rütbe sayılmaz). Süs sadece görseldir, dokunmayı engellemez, hak vermez. İlk kesimde süsler kartın üst çizgisinde kesilmişti, telefonda kart kenarı süsleri kapatıyor gibi görünüyordu; 22 Kasım'da her süs paketteki VIP 0–10 örnek görselinden kartın üstüne binen kısmıyla birlikte tam olarak yeniden kesildi, 4 kat büyütülüp temizlendi (`app/assets/vip/card-topper/topper-N.webp`) ve örnekteki yerine (kartın genişliğine göre) oturtuldu. Tasarımcıdan yüksek çözünürlüklü, şeffaf zeminli halleri gelirse aynı adlarla değiştirilir; yerleri `person-card-art.tsx` `CARD_TOPPERS` içinde. |
| Giriş efekti | Her seviyenin giriş efekti o seviyeye gelenin **Çantam**'ına gelir. Odaya girenin adı efektin üst kısmında, yumuşak koyu bir bandın üstünde yazar. |
| Giriş efekti resimleri | VIP sayfasına "Giriş efekti" kartı eklendi, seçilen seviyenin resmini gösterir. Aynı resim mağazada efektin ikonu olarak da kullanılır. |

## VIP ikonu: ayrı bir VIP ayrıcalığı (16 Ara 2026)

Sahibin kararı: fotoğrafın sağ üst köşesindeki küçük VIP ikonları (eski 15'li set, `app/assets/art/vip-01-uye` … `vip-15-imparator`) silinmedi; "VIP ikonu" adıyla ayrı bir ayrıcalık oldu.

- **Nerede görünür:** odadaki koltukta, profilde, kişi kartında ve listelerde fotoğrafın sağ üst köşesinde; yeri ve boyutu eskisi gibi. Resimli çerçeve takılıyken çizilmez (değişmedi).
- **VIP sayfası:** ayrıcalıklar ızgarasında "VIP ikonu" kartı; kaydırılan seviyenin ikonunu gösterir, VIP 1'den itibaren açık. Kart uygulamanın kendi kartıdır (Sohbet balonu ve Giriş efekti gibi), sunucu ve panel değişmedi.
- **Yalnız var olan seviyeler:** ikon sadece Seviye ve VIP ayarlarındaki VIP seviyeleri için çıkar (bugün 1–10). Listede olmayan bir seviyede (ör. 11) son ikon değil, hiç ikon çıkmaz. 11–15 görselleri (Asil, Lord, Kont, Dük, İmparator) uygulamada duruyor, ileride seviye eklenirse kendiliğinden görünür.
- VIP sayfasının büyük seviye rozeti (`app/assets/vip/levels/badge-N`) ayrı bir şeydir; ikisi kodda da ayrı adlandırıldı (`VIP_ICON_ART` / `VIP_LEVEL_ART`).
- Eski APK'lar ikonu zaten gösteriyor (11+ için de); kart yeni APK ile gelir.

## VIP sayfası rozet renginde (20 Kasım, akşam)

Müşteri: "VIP rozetinin rengiyle ana ekranları eşleştirsin; VIP rozeti tabeladaki çerçevenin yerine gelsin; hepsi böyle eşleşsin."

- **Tabela (üstteki büyük kart):** her seviyede kendi rozetinin renginde (VIP 1–2–4–8 lacivert/mavi, 3 yeşil, 5–6–10 kırmızı, 7–9 mor). Kanatlı halka kalktı, yerine o seviyenin rozeti çıkar. Altın kenar ve altın dalgalar kaldı.
- **Sayfa zemini, hak kartları ve alttaki bilgi kutusu:** kaydırılan seviyenin rozet renginde; kartların kenarı o seviyenin kenar tonunda (VIP 1 gümüş, VIP 8 buz mavisi, diğerleri altın).
- Rozetler 192 piksel; tabelada büyütüldüğü için çok keskin ekranlarda hafif yumuşak görünebilir. Paketin büyük rozet dosyaları gelirse daha keskin yapılır.
- Eski APK'lar eski görünümü gösterir; yeni görünüm yeni APK ile gelir.
- Tabela resimleri `app/scripts/vip-hero-assets.py` ile üretildi (tasarımın VIP 1 tabelasından, halkasız, rozet rengine boyanmış).

## Çantam'a gelenler

- Sahibin kararı (20 Kasım): **süresiz**, **satışta değil**. Yalnız VIP ödülü olarak gelir.
- Her seviye için 3 eşya: çerçeve, balon, giriş efekti. Toplam 30 eşya. Adları "VIP 3 Çerçevesi", "VIP 3 Balonu", "VIP 3 Girişi" gibi.
- Her eşyanın bir **Seviye ödülü** var: VIP 3'e gelen 1, 2 ve 3'ün üçer eşyasını alır. Ödül kişinin Çantam'ı bir sonraki açılışında gelir. Seviyeyi zaten geçmiş olanlar da alır. SimilarClub Sistem haber verir.
- Sunucu bunları ilk açılışta **bir kez** ekler. Dosyalar depoya yüklenir, eşyalar mağazaya raftan kalkmış olarak girer.
- Panelde her şey görünür ve değişir:
  - **Hediye ve mağaza › Mağaza:** eşyaların adı, fiyatı, VIP seviyesi, satışta olup olmadığı. İsterseniz satışa açabilirsiniz; şu anki fiyat yer tutucu (1.000.000), açmadan önce fiyat yazın.
  - **Seviye ve VIP › Seviye ve görev ödülleri:** hangi seviyenin ne aldığı.
  - Panelden silinen ya da değiştirilen eşya bir daha eklenmez.

## Bilinmesi gerekenler

- **Eski APK'lar** yöneticinin eklediği çerçeve, balon ve giriş efektini çizemez. Ödül onların Çantam'ına da gelir ama görünmesi için yeni APK gerekir. VIP sayfasındaki yeni resimler, rozet ve kişi kartı renkleri de yeni APK ile gelir.
- Balonun ortası mesaja göre uzar, kenarlardaki süsler olduğu gibi kalır. VIP 10'un ortadaki tacı uzun mesajlarda biraz yayılır.
- VIP seviyesi 10'dan fazla yapılırsa üst seviyeler VIP 10'un resimlerini gösterir.
- VIP seviyesi düşerse (sahipler, 16 Aralık 2026) eşyalar Çantam'da kalır ama seviyesi yetmeyen takılıysa çıkarılır, "VIP N gerekli" diye kilitli görünür ve takılamaz; seviye geri gelince yeniden takılır (`vip-lapse.mjs`, [`SUNUCU.md`](SUNUCU.md) › VIP düşüşü).
- Seviyeye ulaşınca set eşyaları kendiliğinden takılır (sahipler, 16 Aralık 2026): boş yuvaya ya da alt seviyenin set eşyasının yerine; kişinin kendi seçtiği eşyaya dokunulmaz. Elle çıkarılan, yeni bir seviyeye ulaşılana kadar geri takılmaz. Düşüşte bir alt seviyenin set eşyası takılır.

## Teknik

- Sunucu: `server/api/vip-set.mjs`, `migrations/106_vip_set.sql`, dosyalar `server/api/vip-set/` (çerçeve: durağan PNG + hareketli WebP; giriş: yığılmış MP4 + ikon; balon: PNG; `manifest.json`: çerçevenin fotoğraf yeri, balonun köşeleri ve renkleri). Depo (S3) ayarlı değilse hiçbir şey eklenmez, sonraki açılış yeniden dener. Testlerde `VIP_SET=0`.
- Uygulama: `app/assets/vip/levels/`, `app/src/components/vip/level-art.ts`, `lib/vip-screen.ts` (`withSetRights`, `levelArtFor`), `components/vip/vip-rights.tsx`, `components/ui.tsx` `VipTitle`, `components/person-card-art.tsx` `CardPanel`.
- Dosyaları yeniden üretmek: SVGA'lar sunucunun kendi araçlarıyla çevrilir (`tools/svga-to-webp.py`, `tools/svga-to-fx.py --fill 1`), sonra `python app/scripts/vip-set-assets.py <paket> <çevrilenler>`. Ayrıntı betiğin başında.
- Test: `server/api/test/vip-set.test.mjs`, `app/tests/vip-screen.test.ts`.
