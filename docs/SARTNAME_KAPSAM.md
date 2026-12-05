# Şartname kapsamı (v1.2) — prototip durumu

Kaynak: *Tam Özellik Envanteri ve Teknik Ürün Şartnamesi v1.2 (pazar kıyaslaması dahil)*.

Bu bir **tıklanabilir prototip**: backend yok, veriler sahte. "Sunucu tarafında doğrulama", idempotency, denetim kaydı gibi maddeler arayüzde **gösteriliyor/simüle ediliyor**, gerçek güvenlik ancak backend ile sağlanır.

İşaretler: ✅ prototipte var · 🟡 arayüz var, mantık simüle · ⛔ backend / yönetim paneli gerektirir (prototip dışı)

## Kullanıcı tarafı

| Şartname | Durum | Nerede |
| --- | --- | --- |
| M01 Kayıt, giriş, oturum | ✅ | `giris/*`, çıkış: Profil/Ayarlar |
| M02 Profil ve gerçek kişi doğrulama | 🟡 | `giris/profil`, `giris/dogrulama` (selfie, sahte doğrulama) |
| M03 Keşif / eşleştirme, şehir bazlı keşif opt-in (PRIV-01) | ✅ | `(tabs)/kesfet`, `eslesme` |
| M04 Takip, karşılıklı takip | ✅ | profil, sohbet (karşılıklı takip = ücretsiz mesaj) |
| M05 Sosyal akış | ✅ | `(tabs)/anlar` |
| M06 Mesajlaşma, teslim/okundu, ücretli mesaj kuralı, emoji | ✅ | `sohbet/[id]` |
| M07/M09 Sesli/görüntülü arama, dakika ücreti önceden gösterilir | 🟡 | `arama/[id]` (gerçek ses/görüntü yok) |
| M08 Sesli odalar (6.2–6.3) | ✅ | `oda/[id]` — aşağıya bak |
| M10 Mini oyun | ⛔ | Uygulamanın kendi oyunları kaldırıldı (28 Kasım 2026 APK, 30 Kasım 2026 sunucu); oyunlar yalnız API ile sağlayıcıdan gelir ([`API_OYUNLARI.md`](API_OYUNLARI.md)) |
| M11 Hediyeler, fiyat onayı, adet | ✅ | Oda hediye paneli |
| M12 Coin cüzdanı, hareket geçmişi, bekleyen satın alma | ✅ | `cuzdan` |
| M13 Elmas, yayıncı kazancı, para çekme | ✅ | `yayinci/*` |
| M14–M15 Ajans (AG-01…AG-08) | ✅ | `ajans/*` — aşağıya bak |
| M16 VIP 1–15, Cömertlik/Yankı ayrı | ✅ | `vip`, profil rozetleri |
| M17 Topluluk/aile | ✅ | `aile` |
| M18 Bildirim merkezi (sosyal / finans-güvenlik ayrımı) | ✅ | `bildirimler` |
| M19 Engelleme, şikâyet (talep numaralı) | ✅ | kullanıcı profili, oda menüsü |
| M20 Destek merkezi: SSS, kategori, talep no, yanıt, yeniden açma | ✅ | `destek` |
| M22 Görevler, günlük giriş serisi, davet | ✅ | `gorevler` |
| M23 Gizlilik, efektleri kapatma (VIP-01), hesap silme | ✅ | `ayarlar` |
| 31.2 Hediye duvarı | ✅ | kullanıcı profili › Onur; oda, profil ve aramadan gönderilen ve alınan hediyeler kalıcı olarak duvara yazılır |
| 31.9 Kozmetik mağaza: çerçeve, giriş efekti, binek, sohbet balonu, özel ID | ✅ | `magaza` |
| Emoji marketi (ücretsiz temel, ücretli paket, VIP paketi, son kullanılanlar, kilitli önizleme) | ✅ | `magaza` › Emoji, oda & sohbet emoji paneli |

## Sesli oda (6.2, 31.1, 31.7, ek §2–3, §8)

| Madde | Durum |
| --- | --- |
| Standart oda 10, ajans odası 15 mikrofon; oda seviyesiyle +2 / max 15 | ✅ |
| Oda XP ve 1–15 seviye, seviye ödülleri listesi, seviye atlama tek sefer | ✅ (kendi odanda) |
| Konuşma isteği → kabul/ret | ✅ |
| Oda sahibi / oda yöneticisi rolleri; yönetici üst rolü susturamaz, indiremez | ✅ (Yeni Arkadaşlar odasında yöneticisin) |
| Sustur, mikrofondan indir, odadan çıkar, yönetici ata (kontenjan seviyeye bağlı) | ✅ |
| Oda ayarları: ad, duyuru, arka plan (seviye kilitli), şifre, katılımcı limiti, mikrofon kuralı | ✅ |
| Şifreli oda, yanlış şifrede 3 deneme sonrası bekleme (ROOM-01) | ✅ (Futbol Muhabbeti · şifre 1234) |
| Gizli giriş (VIP 9+), moderasyondan gizlenmez | ✅ |
| Etiketli sistem botu, sahibi kapatabilir (BOT-01) | ✅ |
| PK: davet → kabul → geri sayım → tur → sonuç, MVP destekçi, kazanana oda XP | ✅ |
| Oda katkı sıralaması (Lv.3 ile açılır) | ✅ |
| Oda zarfı: dağıtma ve kapma | ⛔ kaldırıldı (30 Kasım 2026) |
| Ortak müzik: lisanslı katalog, sıra, oynat/duraklat/sonraki, yetki; Spotify/YouTube yalnız kendi oynatıcısında açılır | ✅ |
| Giriş efekti / binek, efekt kapatma | ✅ |

## Ajans (4–5, 13, ek §19–29)

| Madde | Durum |
| --- | --- |
| Kodla katılım: şartlar + açık onay, geçersiz/kapalı ajans, mevcut üyelik, bekleyen başvuru kontrolleri (QA-01/02/03) | ✅ (kapalı ajans kodu: `OLD999`) |
| Ajans kurma başvurusu → inceleme → onay → benzersiz kod | ✅ |
| Yayıncının ajans ekranı: performans, hak ediş durumları, etkinlikler, itiraz, platform desteğine doğrudan erişim | ✅ |
| Ajans değiştirme / ayrılma talebi: koşul, bekleme süresi, gerekçe, durum (QA-04) | ✅ |
| Ajans sahibi paneli: genel bakış, performans, üyeler (arama/filtre, başvuru kabul/ret), davetler, kazançlar, görevler, etkinlikler, ekip, destek, ayarlar | ✅ |
| Baş asistan ajans gelirlerini göremez (izin matrisi) | ✅ (panelde "Görünüm: Baş asistan") — gerçek koruma API'de olmalı ⛔ |
| Davet ağı: sınırsız derinlik, kademeli yükleme, filtreler, gizlilik | ✅ |
| Komisyon defteri: iki kaynak türü, yaşam döngüsü durumları, ters kayıt, kural sürümü, itiraz | 🟡 (örnek veri, simülasyon oranları) |

## Ek güncelleme + yeni güncelleme belgeleri

| Madde | Durum |
| --- | --- |
| Oda LV1–15 tablosu (oda / üye / yönetici sınırları + seviye ödülleri), katılımcı sınırı seviyeye göre | ✅ Oda ayarları > seviye tablosu |
| Oda türleri: serbest, sahne, soru-cevap, müzik, etkinlik, özel | ✅ |
| Konuşmacı kuyruğu (sıra numarası, sıradan çıkma, boş koltuğa otomatik geçiş), koltuk kilitleme | ✅ |
| Anket, topluluk hedefi, etkinlik takvimi, soru-cevap, şarkı isteği kuyruğu | ✅ |
| Kişisel ses ayarları (oda sesi, müzik/ses seviyesi, hediye sesleri, büyük hediyeler) | ✅ |
| Moderasyon: geçici yasak, yavaş mod, kelime filtresi, şikayetler, moderasyon kaydı | ✅ |
| Toplu hediye "Hepsini seç", alıcı bazlı sonuç, günlük harcama limiti (gönderimden önce panelde gösterilir) | ✅ Ürün kararı: hediyeler onay sormaz, tek dokunuşla gider; toplam tutar gönderimden önce görünür |
| Arkadaş daveti; davet ödülü = davet edilenin her başarılı jeton alımında 1 birim | ✅ Görevler > Davet ödüllerim |
| Kişisel oda önerileri ("Senin için", gerekçeli) | ✅ |
| Hayran kulübü (seviye, puan geçmişi, ücretsiz kazanım yolları) | ✅ |
| Oyunlar: yalnız API ile bağlanan sağlayıcıların oyunları; her oyunun kendi en düşük seviyesi | ✅ sunucuda ([`API_OYUNLARI.md`](API_OYUNLARI.md)); bugün sağlayıcı yok |
| Günlük / haftalık / aylık sıralamalar + ölçüt açıklaması, ajans ve oda XP sıralaması | ✅ |
| Yayıncı analizi; 5.000 💎 = 1 USD; ajans %40 komisyonu ayrıca ödenir, yayıncıdan kesilmez | ✅ |
| Oda sahibi bonusu %20 (kendi odasındaki uygun hediyeler) | ✅ |
| Ajans menüleri yalnızca ajans üyelerine görünür; ajans sohbet grubu (çevrimiçi/çevrimdışı, sabit duyuru) | ✅ |
| Tek ajans kuralı; ajanslar arası transfer: talep → ajans sahibi onayı (ücretli/ücretsiz) → tamamlanma, adım zaman çizelgesi, itiraz | ✅ Ajans > Transfer / Panel > Transferler |
| Aile sistemi: sahip/yardımcı/üye rolleri, başvuru onayı, aile sohbeti + sessize alma, LV1–15, kapasite, aktif üye tanımı, haftalık bonus %1–5 katkıya göre dağıtım | ✅ |
| Bildirim türleri ayrı ayrı + erteleme (1/8/24 sa), düşük veri modu, hareketi azalt, davet izinleri | ✅ Ayarlar |
| Oturumlar ve oturum sonlandırma, şüpheli giriş / yeniden doğrulama, çoklu hesap/IBAN risk notları | ✅ (gerçek kontrol sunucuda ⛔) |
| İtiraz kategorileri: moderasyon kararı, hesap kısıtlaması, ajans transferi, oyun sonucu | ✅ Destek |
| İşlem geçmişi referans numarası, günlük özet | ✅ Cüzdan |
| Merkezi kazanç & bonus yönetim paneli (USD kuru, ajans %, oda sahibi %, aile oranları, arama bonusları, üst sınır, min. çekim, davet birimi, örnek hesaplayıcı, sürüm geçmişi) | ⛔ Mobil uygulamadan çıkarıldı; ayrı Finance Control platformuna taşınıyor (uygulamada sabit varsayılanlar) |
| Oda kartı (başlığa dokun): kapak seç, ad düzenle, tema, oda ID, seviye kartı, aile (topluluk/ajans), oda üyeleri (sayı/limit, başvuru rozeti), Oda Sahibi Merkezi (%20 pay, trafik paneli, bu oturumun hediye/zirve/süre istatistikleri), oda süslemesi, hediye kaydı, bülten, Paylaş / Davet et | ✅ |
| Tam ekran "Oda Ayarları": oda tipi, tema, kilit (Lv4 veya VIP), oda günlüğü, yayına katılma modu (mikrofon sayısı), mikrofon kontrolü, mikrofon izni (Lv4, oda üyeleri), patron koltuğu (Lv3), üyelik başvurusu (gerekmiyor/başvuru/kapalı), üyeleri/işlevleri kim yönetir, otomatik eleme (7/14/30 gün, her gün 00:00 UTC+3), kara liste, profilde oda görünürlüğü, video gizlilik koruması | ✅ |
| Oda Ayarları › Görünüm: **Oda Süslemesi** (odanın arka planı; Ücretsiz: tema görünümü + oda seviyesiyle açılan 4 sahne, Ücretli: süreli raf, Özel: 5.000 jeton karşılığı kendi görselin 30 gün, 1080 × 1920'ye kırpılır) ve ondan ayrı **Oda Kapağı** (listelerdeki resim, 800 × 800'e kırpılan ücretsiz yükleme). Canlıda jetonu sunucu alır, görseli saklar ve odadaki herkese gösterir; demoda aynı ekranlar yerel durumla çalışır | ✅ (Ücretli rafın görselleri bekleniyor: "Yakında"; docs/GORSEL_URETIM_LISTESI.md §14) |
| Patron koltuğu (Güncelleme 4): Otomatik modda boş koltuğa tek seferde en az 25.000 jeton gönderen oturur, 10 dakika kalır, her hediyesi 10 dakika uzatır; 5 saniyeden sonra oturanın toplamından büyük tek gönderim koltuğu alır. Davet modunda koltuğa oda sahibi oturtur. Rakamlar Canlı ayarlar › Odalar'dan; kararı sunucu verir (`server/api/boss-seat.mjs`) | ✅ (`Yeni Arkadaşlar`, `Karaoke Akşamı` odalarında açık) |
| Oda menüsü ızgara panel: Oyunlar (yalnız açık bir API oyunu varken), Oda Araçları, Oda Ayarları (Paylaş, Efektler, Süsler, Ses, mikrofon gürültü giderme, Mesaj ayarları) | ✅ |
| "Ben" sayfası: profil tamamlama, takipçi/takip/arkadaş/ziyaretçi, Yükleme kartı + VIP/Abonelik/Rütbe kartları, Jeton Kazan / Aile / Davet, Gelir, Çarşı, Kimlik doğrulama, Çanta, Kullanıcı Seviyesi, Müşteri hizmetleri, Güvenlik, Ayarlar | ✅ |
| VIP 1–10 (yüklenen 1 jeton = 1 deneyim puanı, 500k → 400M), 31 hak; VIP abonelik (1/3/6 ay) ve ayrıcalık karşılaştırması; Rütbe (Çavuş, Yüzbaşı, Binbaşı, Albay, Paşa · 30 gün) 27 hak | ✅ `src/data/status.ts` |
| Yükleme ekranı: TRY paketleri, "Sadece İlk Defa" bonusu, VIP bandı | ✅ (ödeme simüle) |
| Görev Merkezi: 7 günlük check-in, yarının ödülleri, gece yarısına geri sayım (Türkiye saatiyle 00:00'a; telefon yurt dışında olsa da), Git/Al | ✅ |
| Gelir / Kazanç detayları, Ödüllü Davet (kayıt ödülü cinsiyetten bağımsız, gelir görevi, %8 gelir / %4 şarj payı, süreli ek bonus), Müşteri hizmetleri | ✅ |
| Kullanıcı profili (Profil / Anlar / Vitrin / Bağlar, Baş Destekçi rozeti, İkili) ve hediye paneli (Hot / Gameplay / Çift / Ayrıcalık, VIP kilitli hediyeler, çanta, favoriler) | ✅ |
| Sekme düzeni: Senin İçin · Anlar · Odalar (ortada büyük düğme) · Mesajlar · Ben; Odalar (Benim/Önerilen, sıralama kartları, kategori sekmeleri, TOP odalar), Senin İçin (kısayol kartları, Hi, Gerçek rozeti), Anlar (konu kartları, yorum), Mesajlar (Arkadaşlarım, Aramalar, ziyaretçiler) | ✅ |
| Merkezi Rol ve Yetki Merkezi: roller, izinler (yasak dahil), kapsamlar (platform/bölge/ajans/oda), çoklu rol ataması, etkin yetki kontrolü, moderasyon kayıtları, denetim kaydı, teknik şartname çıktısı | ✅ `docs/YETKI_MODELI.md` (gerçek koruma sunucuda ⛔) |
| Aile: profil (seviye kartı, duyuru, etiket, haftalık sıralama, Oda/Görev/Çift/Durum/Tema), aile sohbeti, Görevler (sabit ödüllü sandıklar), Aile Kasası, Uyum Köşesi | ✅ |
| Hangi odada olduğu: profil, ajans sohbeti ve aile sohbetinde görünür, dokununca o odaya gidilir (kilitliyse şifre), odada "A, B'yi takip ederek geldi" mesajı (Güncelleme 7: canlı uygulamada sunucudan; satırı odadaki herkes görür, B hâlâ odadaysa) | ✅ |
| Jeton Noktası: cüzdan, yayıncı/ajans/BD defterleri, blokajlı para çekme, otomatik onay / manuel inceleme durumu | ✅ `docs/COINS_BANK.md` (ödeme simüle; kurallar, onay ve mutabakat ayrı Finance Control platformunda) |
| Yayıncı/ajans yaşam döngüsü: ajanssız yayıncı 3 gün → yönetim hesabı, 90 gün pasif → ajanstan düşer, ajans aktivasyonu 20 yayıncı / 10×10 USD, aylık 5 yeni yayıncı, komisyon düşüşü, aday statüsüne düşme; süreler panelden | ✅ (19 Kasım'a kadar aday/aktif ajans ve 90 gün kuralı yalnız demo ekranındaydı; artık sunucuda: [`AJANS_STATUSU.md`](AJANS_STATUSU.md)) |
| Jackpot / şans çarpanlı hediye ve rastgele ödüllü kutular | ⛔ bilinçli olarak eklenmedi (kumar niteliği; lisans/hukuk gerekir) |

## Prototip dışı (backend / yönetim paneli gerektirir) ⛔

- Gerçek ses/görüntü altyapısı (LiveKit/Agora), yayın telemetrisi, tekrar oynatma ve zaman eşlemeli sohbet
- Gerçek ödeme, mağaza satın alma doğrulaması, iade, para çekme sağlayıcısı
- Sunucu tarafı yetkilendirme, idempotency anahtarları, değiştirilemez hareket defteri, denetim kayıtları
- Platform yönetim paneli (ADM-01…ADM-18), komisyon programı yönetimi ve simülasyonu
- Kısa video (yükleme/transcode/akış), canlı alışveriş, harici oyun/dijital ürün sağlayıcıları
- Otomatik moderasyon ve risk analizi
- Komisyon programı canlıya alınmadan önce hukuk/uyum incelemesi (şartname §25)
