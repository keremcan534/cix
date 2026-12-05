# Cömertlik ve Yankı Seviyeleri

> **Güncelleme 6 (17 Kasım):** Aşağıdaki "Açtıkları" listelerinin çoğu henüz yapılmadı; uygulama artık yalnız çalışanları gösteriyor (Cömertlik: seviye rozeti; Yankı: rozet, Ana Sayfa'da öne çıkma, Lv.5'te Anlar paylaşımı). Yankı kazanç bonusu sunucuda yok. Ayrıntı: [`GUNCELLEME_6.md`](GUNCELLEME_6.md).

> **Cömertlik rozetleri (23 Kasım):** Sahiplerin "Cömertlik Rozetleri – Tasarım Seti" uygulandı. 11 grubun (Kuvars Lv.0–4 … Efsane Lv.46–50) her biri iki resimle çizilir (`app/assets/levels/comertlik`, `components/wealth-art.tsx`): seviye ekranındaki rütbe bandında büyük amblem (taş ve adı yazan şerit; aralık, panelden değişebildiği için altında canlı yazı) ve adın yanında yatay plaka (kişinin seviyesi plakanın sayı alanına canlı yazılır; plakadaki basılı sayı silindi). Plaka profil, kişi kartı ve seviye ekranında eski renkli çipin yerine geçer. Seviye ekranı tasarımdaki gibi koyu mürdüm, pembe ve altın: başlık, iki sekme, özet kartı, 4'lü rütbe bandı (benim grubuma kayar), seviye düğmeleri, durum satırı, şeritli ayrıcalık panelleri ve dipnot; iki renk temasında da aynı. Yankı sekmesi aynı görünümü kendi rozetleriyle kullanır. Eşikler, gruplar ve haklar değişmedi; hepsi eskisi gibi sunucudan gelir. Resimler tasarım görselinden kesildi: amblemlerin altındaki aralık etiketi ve plakaların sayıları görüntü işlemeyle temizlendi, tasarımcıdan katmanlı dosyalar gelirse aynı adlarla değiştirilir. Panelden bir grubun adı değişirse amblemin şeridindeki ad resimde kalır.

> **Yankı rozetleri ve ekran düzeltmesi (23 Kasım):** Sahiplerin "Yankı Rozetleri – Tam Tasarım Seti" uygulandı. 10 Yankı grubu (Kıvılcım Lv.1–5 … Efsane Yankı Lv.46–50) Cömertlik gibi büyük amblem ve sayısı canlı yazılan plakayla çizilir (`app/assets/levels/yanki`). Sahiplerin gönderdiği iki ekrana göre sekmeler ayrıldı: Cömertlik'te 4 büyük amblem kaydırılır; Yankı'da 5 amblem ‹ › okları ve noktalarla gezilir (dar telefonda 4). Seviye düğmeleri ince haplar oldu (32 nokta; dokunma alanı yine 44): seçili olan Cömertlik'te altın, Yankı'da pembe. Yanlarında tasarımdaki kitap düğmesi seviye rehberini açar. Birden çok ayrıcalık varsa küçük kartlar yan yana durur; tek ayrıcalıkta sağda taç görünür. "Diğer ayrıcalıklarım" iki sekmede de var; satırlarda tasarımdaki taç ve VIP işaretleri, sağda hediye kutusu bulunur. Taç, hediye, kitap ve satır işaretleri tasarım ekranından kesildi (`app/assets/levels/ekran`); kitaptaki kırmızı bildirim noktası silindi, çünkü gösterecek bir bildirim yok.

"Kullanıcı Seviyesi" ekranının yerini **Cömertlik Seviyesi** ve **Yankı Seviyesi** sekmeleri aldı (`/seviye`, Yankı için `/seviye?tab=charm`).

Ekranlar SimilarClub'ın koyu temasında, kendi amblem ve metinleriyle tasarlandı.

## Ortak yapı

Her iki sekmede de aynı bölümler vardır:

- **Benim kartım:** Puan, seviye rozeti ve sonraki seviyeye kalan puan.
- **Seviye grupları:** Her grubun kendi rengi ve sembolü vardır.
- **Seviye seçimi:** Seçilen seviyenin açtıkları, kilitliyse eksik puan gösterilir.
- **Rehber (?):** Nedir, ne işe yarar, puan nasıl kazanılır, sayılmayanlar ve 0–50 seviye tablosu.

Rozetler profilde, Ben sekmesinde, Keşfet kartlarında ve seviye listelerinde görünür.

## Cömertlik Seviyesi (`src/data/wealth.ts`)

- **Puan:** Geçerli jeton harcamasında 1 jeton = 1 puan.
  - **Yalnız satın alınmış jeton sayılır** (sahiplerin kararı, 4 Aralık 2026): Google Play / App Store alımı, Coins Bank ve toptan alım jetonu (test sunucusunda test yüklemesi). Bir harcamanın bedava jetonla ödenen kısmı sayılmaz: ilk alım hediyesi, kampanya hediyesi, ödül jetonu, Oda roketi ödülü, odada dağıtılan jeton, elmastan çevrilen ya da bozdurulan jeton (`wealth-points.mjs` `PAID_CHANNELS`). Oda XP'sinde ise her jeton sayılır (oda herkesin hediyesiyle büyür).
  - **Sayılmaz:** API oyunlarının bahisleri, jeton transferi, iade edilen alımın jetonları.
  - **Geri dönen jeton sayılmaz (5 Aralık 2026):** jeton geri dönünce harcaması da puandan düşer: geri çekilen, reddedilen ya da süresi dolan bağ ve ilişki isteği, 5 dakikada cevap gelmeyip iade edilen ücretli mesaj, panelin sildiği eşyanın, koltuk renginin ya da oda arka planının iade edilen kısmı. Kabul edilen istek ve cevaplanan mesaj sayılır. Önceden bu jetonlar puan bırakıyordu: aynı jetonla teklif edip geri çekerek dakikalar içinde Cömertlik Lv.10'a (oda açma şartı) ve üstüne çıkılabiliyordu. Bu açıktan puan toplamış kişilerin seviyesi ilk okumada düşer (15 Kasım 2026'dan önceki bağ isteklerinin eski kayıt biçimindeki `bond-<no>-iade` iadeleri de sayılır); aldıkları seviye ödülleri kalır.
  - **Bekleyen jeton (sahiplerin kararı bekleniyor):** cevap bekleyen bağ ya da ilişki isteğinin ve cevap bekleyen ücretli mesajın jetonu, dönene kadar Cömertlik'te harcama sayılır. Bu arada kişi oda açma şartını geçebilir ya da seviye ödülü alabilir; jeton dönünce seviye düşer ama açılan oda ve alınan ödül kalır. Varsayılan ayarlarla bu geçici pay en çok yaklaşık 14.000 puandır (9 bağ isteği × 1.000 + bir ilişki teklifi 5.000; ücretli mesaj 12 jeton): sıfırdan başlayan biri bununla Lv.8'e çıkar, oda açma şartına (Lv.10, 20.333 puan) varamaz; gerçekten 6.400 kadar puanı olan biri ise geçici olarak varabilir. Teklif ya da bağ hediyesinin fiyatı panelden yükseltilirse ya da Canlı ayarlar'da "Bekleyen istek: en fazla" (en çok 50) artırılırsa bu pay da büyür. Daha sıkı seçenek: bekleyen jeton ancak istek kabul edilince ya da mesaj cevaplanınca sayılır.
  - **Yönetim yüklemesi:** yanlış yüklemenin geri alınan jetonu kişiye puan bırakmaz (harcadığı kısım sayılır). Yönetim hesabının kişiye yüklediği ve geri alınan toptan üretim de bankanın harcaması sayılmaz (Jeton Noktası satışı gibi).
  - **Eski harcamalar:** 30 Kasım 2026'da kaldırılan oyun ve hediyelere yapılan harcamalar sayılmaz (`183_oyun_temizlik` işaretler; puan sunucuda `wealth-points.mjs`).
- **Eşikler:** Ortak eğriden gelir (aşağıda). Lv.1 = 10 puan, Lv.50 = 30 milyon puan.
- **Gruplar (11):** Kuvars (Lv.0–4), Opal (5–9), Akik (10–14), Ametist (15–19), Topaz (20–24), Zümrüt (25–28), Yakut (29–32), Safir (33–36), Pırlanta (37–40), Hazine (41–45), Efsane (46–50).
- **Seviye hediyesi:** Altın Fidan (Lv.3–9), Kristal Küre (10–24), Yakut Taç (25–40), Uzay Mekiği (41 ve üstü).
- **Açtıkları:**
  - **Her seviye:** Seviye rozeti ve öne çıkma.
  - **Lv.3:** Seviye hediyesi.
  - **Lv.5:** Giriş efekti.
  - **Lv.10:** Madalya, odada seviye duyurusu.
  - **Lv.20:** Profil çerçevesi.
  - **Lv.33:** Platform duyurusu.
- **Seviye atlama:** Kullanıcıya bildirim gelir.
- **Eski kayıtlar:** Puan, toplam harcamadan başlatılır.

## Yankı Seviyesi (`src/data/charm.ts`)

Her kullanıcıda bulunur.

- **Puan:**
  - Alınan hediyelerden gelen her 1 elmas = 1 puan.
  - Ücretli aramalardan gelen elmas da sayılır.
  - Beğeni ve özel sohbet puanları sunucuya geçildiğinde günlük sınırla eklenecek.
- **Eşikler:** Ortak eğriden gelir (aşağıda). Lv.1 = 10 puan, Lv.50 = 60 milyon puan.
- **Gruplar (10):** Kıvılcım (Lv.0–5), Işıltı (6–10), Parıltı (11–15), Şafak (16–20), Ay Işığı (21–25), Yıldız (26–30), Kutup Yıldızı (31–35), Gökkuşağı (36–40), Kutup Işığı (41–45), Efsane Yankı (46–50).
  - Alınan elmas birçok kişiden toplandığı için son seviyeler Cömertlik'in iki katı puan ister.
- **Kazanca etkisi:** Alınan hediye elmaslarına seviye bonusu eklenir.
  - **Oranlar:** Lv.6 %1, Lv.16 %2, Lv.26 %3, Lv.36 %4, Lv.46 %5.
  - Bonus, gelir geçmişinde "Yankı Bonusu" olarak ayrı satırda görünür.
- **Popülerliğe etkisi:** Keşfet'te çevrimiçi kişiler arasında Yankı seviyesi yüksek olan üstte gösterilir.
- **Açtıkları:**
  - **Her seviye:** Rozet ve keşfette öne çıkma.
  - **Lv.6:** Kazanç bonusu, sohbet balonu.
  - **Lv.11:** Madalya, giriş efekti.
  - **Lv.16:** Mikrofon halkası.
  - **Lv.21:** Profil çerçevesi.
  - **Lv.31:** Özel araç.

## Seviye eğrisi (`levelCurve`, `src/data/wealth.ts`)

İki seviye sistemi de tek bir formülden gelir; elle yazılmış tablo yoktur.

- **Formül:** Lv.L eşiği ≈ A · L^1,5 · G^L.
  - A ve G iki çapadan hesaplanır: Lv.1'in puanı ve Lv.50'nin puanı.
  - **L^1,5 kısmı:** İlk seviyeler hızlı gelir. İlk küçük hediye Lv.1'i açar.
  - **G^L kısmı:** Ortadan sonra her seviye bir öncekinden yaklaşık %24–32 fazla puan ister.
- **Yuvarlama:** 100'ün altı 5'in katına, üstü iki anlamlı basamağa yuvarlanır (1.700, 30.000, 1.100.000).
- **Ayar:** Eşikleri değiştirmek için iki çapa değiştirilir, tablo düzenlenmez.
- **Testler:** `tests/levels.test.ts` şunları sabitler:
  - Çapalar tutar.
  - Her seviye bir öncekinden fazla ister.
  - Sayılar okunur kalır.
  - Ayrıcalık açan seviyelere ulaşılabilir.

| Seviye | Cömertlik | Yankı | Neyle |
| --- | ---: | ---: | --- |
| Lv.1 | 10 | 10 | Bir Gül |
| Lv.2 | 35 | 35 | Bir Kalp |
| Lv.5 | 230 | 250 | Bir Taç'tan az |
| Lv.6 | 370 | 400 | Yankı kazanç bonusu başlar |
| Lv.10 | 1.700 | 1.900 | Bir Roket civarı |
| Lv.20 | 30.000 | 39.000 | |
| Lv.33 | 700.000 | 1.100.000 | Platform duyurusu (Cömertlik) |
| Lv.50 | 30.000.000 | 60.000.000 | |

## Karar bekleyenler

- **Eşikler:** İki çapanın (Lv.1 ve Lv.50 puanları) ürün ekibince onayı. Eğrinin şekli sabit kalır.
- **Yankı bonusu:** Oranlar ve gelir paylaşımıyla nasıl birleşeceği.
- **Görünüm ödülleri:** Çerçeve, giriş efekti ve araç için tasarım içerikleri.
  - Şu an emoji ile temsil ediliyor; mağaza ürünlerine bağlanacak.
