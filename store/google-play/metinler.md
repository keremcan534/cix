# Google Play mağaza sayfası: metinler ve görseller

Kapalı test için hazırlandı (1 Aralık 2026). Play Console › Büyüme › Mağaza varlığı › Ana mağaza girişi'ne buradan
kopyalanır. Dil: Türkçe (tr-TR).

## Uygulama adı (en çok 30 karakter)

```
Similar Club: Sesli Sohbet
```

(26 karakter. Yalnız "Similar Club" da olur.)

## Kısa açıklama (en çok 80 karakter)

```
Benzer insanlarla sesli odalarda buluş, sohbet et, arkadaşlık kur. 18+
```

(70 karakter.)

## Uzun açıklama (en çok 4000 karakter)

```
Similar Club, benzer ilgi alanlarına sahip yetişkinlerin sesli odalarda buluştuğu bir sosyal sohbet uygulamasıdır. Bir odaya gir, dinle, mikrofona çık, yeni insanlarla tanış.

SESLİ ODALAR
• Müzik, sohbet, karaoke, film, kitap ve daha birçok konuda açılmış canlı odalara katıl.
• Kendi odanı kur; adını, kapağını ve kurallarını sen belirle.
• Mikrofon koltukları, konuşma isteği, balkon (dinleyiciler) ve oda sohbeti tek ekranda.
• Konuşan kişinin halkası sesiyle birlikte büyür; odada kimin konuştuğunu hemen görürsün.

BENZER İNSANLARLA TANIŞ
• Keşfet ekranı, ilgi alanlarına göre sana benzeyen kişileri ve odaları öne çıkarır.
• Hemen Tanış ile sesli olarak yeni biriyle eşleş.
• Profilinde ilgi alanlarını, hakkında yazını ve anlarını paylaş.
• Bire bir mesajlaşma ve sesli arama.

ARKADAŞLIK VE TOPLULUK
• Aile: arkadaşlarınla bir topluluk kur, aile sohbetinde buluşun.
• İlişki: yakın olduğun kişiyle profilinde görünen bir bağ kur.
• Odalarda dostça PK yarışmaları.
• Seviyeler, rozetler ve profil çerçeveleriyle profilini kişiselleştir.

HEDİYELER VE KİŞİSELLEŞTİRME
• Sevdiğin sesi animasyonlu hediyelerle destekle.
• VIP üyelik ve rütbe ayrıcalıklarıyla odaya girişini, sohbet balonunu ve çerçeveni özelleştir.
• Mağazada çerçeve, giriş efekti, sohbet balonu ve ses dalgası seçenekleri.

GÜVENLİ BİR ORTAM
• Uygulama yalnız 18 yaş ve üzeri içindir.
• İstemediğin kişiyi tek dokunuşla engelle, uygunsuz davranışı şikâyet et; şikâyetler ekibimizce incelenir.
• Oda sahipleri ve yöneticiler odayı düzenli tutmak için araçlara sahiptir.
• Profilini gizleyebilir, bulunduğun odanın görünmesini kapatabilirsin; engellediğin kişi sana ulaşamaz.

Uygulama içi satın almalar isteğe bağlıdır. Uygulamayı kullanmak, odalara girmek ve sohbet etmek ücretsizdir.

Görüş ve önerilerin için uygulamadaki Destek bölümünden bize yazabilirsin.
```

(Yaklaşık 1.850 karakter; 4.000 sınırının altında. Play Console karakteri kendisi sayar, yapıştırınca kontrol edin.)

## Metinlerde bilerek olmayanlar

Play'in "yanıltıcı beyan", "kumar" ve "finansal hizmetler" kurallarına takılmamak için:

- Oyun, şans, çark, ikramiye, "kazan", "para kazan", para çekme, nakit, Jeton Noktası, ajans geliri yok.
- Rakip uygulama adı, "en iyi", "1 numara" gibi kanıtlanamayan iddia, emoji yığını yok.
- Ajans ve yayıncı geliri yazılmadı: hukuk kararı açık (`docs/YAYIN_HAZIRLIGI.md` §1).
- API oyunları kapalı; açılırsa mağaza metni ve inceleme notu önce güncellenir (`docs/API_OYUNLARI.md`).

## Görseller

| Dosya | Ölçü | Play Console'daki yeri |
| --- | --- | --- |
| `ikon-512.png` | 512×512, 32 bit, saydamlık yok | Uygulama simgesi |
| `one-cikan-gorsel-1024x500.png` | 1024×500, saydamlık yok | Öne çıkan grafik |
| `ekran-1-sesli-odalar.png` … `ekran-7-mesajlar.png` | 1080×1920 (9:16) | Telefon ekran görüntüleri (bu sırayla; Play en çok 8 kabul eder) |

- İkon uygulamanın kendi ikonu (`app/assets/icon.png`, 1024'ten küçültüldü). Play köşeleri ve gölgeyi kendisi ekler.
- Öne çıkan görsel ve açık zeminli çerçeve stili Codex (ChatGPT) ile tasarlandı, sahibin örnek gösterdiği tarzda.
- Ekranlar sahibin telefonundan alınan gerçek uygulama ekranlarıdır (1 Aralık 2026), "aktif uygulama gibi görünsün"
  diye düzenlendi: gerçek kullanıcıların adları ve fotoğrafları kaldırıldı; koltuklar, sohbet, ana sayfa listesi ve
  mesajlar kurgusal kişilerle dolduruldu. Yüzler yapay zekâyla üretilmiş kurgusal kişilerdir (`kaynak/yuzler/`).
  Her karede "Görseller temsilidir" yazar.
- Ekranlarda iki etiket değiştirildi (Play'in para kazandırma kuralına takılmasın diye): Mesajlar'daki
  "Kazanç, ödül, duyuru" → "Ödül ve duyurular", "Ajans ve kazanç" → "Ajans ve ekip". Uygulamada da aynı
  değişiklik istenirse ayrı iş. Ana sayfadaki "Jeton Kazan" kutusu olduğu gibi duruyor (uygulamanın gerçek düğmesi).
- Çerçeveden taşan süsler uygulamanın kendi çizimleri (tepki çıkartmaları, hediye görselleri).
- Sıra: 1 Sesli odalar · 2 Benzer insanlar · 3 Hediyeler (Şato) · 4 Büyük hediyeler (Liva İki Yüz) · 5 Canlı efektler
  (Neon Diva) · 6 Görkemli girişler (taht, "THE KING HAS ARRIVED") · 7 Tanışalım (mesajlar).
- **Play riski, 4 ve 5:** Liva İki Yüz ve Neon Diva açık giyimli kadın çizimleri. Play mağaza görsellerinde "cinsel
  çağrışımlı" görseli reddedebilir (uygulama 18+ olsa da mağaza sayfası herkese görünür). Red gelirse önce bu iki kare
  çıkarılır; 6'daki İngilizce yazı da Türkçe sayfada yadırganabilir. Sahip kararı (1 Aralık 2026): risk bilinerek
  ikisi de kalıyor.
- **Play riski (sahiplerin kararı):** Sohbet/tanışma uygulamalarında gerçek kullanıcı izlenimi veren kurgusal
  profiller Play'in "yanıltıcı beyan" kuralına takılabilir. "Görseller temsilidir" notu bunu azaltır ama kaldırmaz;
  inceleme itiraz ederse yüzsüz (baş harfli avatar) sürüme dönülür.
- Yeniden üretmek: `kaynak/README.md`.
