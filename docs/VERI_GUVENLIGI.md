# Google Play › Veri güvenliği formu (3 Aralık 2026)

Son sürümün koduna (`1561f52b`) göre hazırlandı. Play Console'a elle girilir. Yeni bir veri, izin ya da sağlayıcı
eklenirse bu sayfa, gizlilik politikası ve form birlikte değişir.

## Genel sorular

| Soru | Cevap |
| --- | --- |
| Uygulama veri topluyor mu? | Evet |
| Aktarım sırasında şifreli mi? | Evet (HTTPS/WSS; canlı ses ve görüntü WebRTC) |
| Hesap oluşturma yöntemi | Canlıda açık giriş yöntemlerine göre seçilir. **Bugün Google, e-posta ve telefon kapalı; yalnız cihazla test girişi açık.** |
| Hesap silme adresi | `https://similarclub.online/delete-account` |
| Gizlilik politikası adresi | `https://similarclub.online/en/privacy` veya `/tr/privacy` |
| Hesap silmeden bazı verileri silme | Hayır denmesi önerilir (web'de ayrı bir yol yok) |

## Veri türleri

"Paylaşım" hepsinde **Hayır**: adımıza çalışan sağlayıcıya aktarım (Oracle, Cloudflare, Firebase, Expo, Didit) ve
kullanıcının kendi isteğiyle başkalarına gösterdiği içerik Google'ın istisnalarına girer. Sağlayıcılarla veri işleme
sözleşmeleri (DPA) onaylanmadan bu cevap kesin değildir.

| Tür | Zorunlu mu | Amaç |
| --- | --- | --- |
| Ad | Zorunlu | Uygulama işlevi, hesap yönetimi |
| E-posta adresi (Google/e-posta girişi ya da para çekme açıksa) | Giriş için gerekiyorsa zorunlu | Hesap yönetimi, güvenlik |
| Telefon numarası (doğrulama açılırsa) | İsteğe bağlı | Hesap yönetimi, güvenlik |
| Kullanıcı kimlikleri | Zorunlu | Uygulama işlevi, hesap yönetimi, güvenlik |
| Yaklaşık konum (Yakındakiler; telefonda yaklaşık 5 km'lik alana yuvarlanır, yalnız son hâli, en çok 7 gün) | İsteğe bağlı | Uygulama işlevi. "Geçici işleme": Hayır |
| Diğer kişisel bilgi (doğum tarihi, cinsiyet, şehir, ilgi alanı; kimlik doğrulama sonucu) | Zorunlu (bazı alanlar isteğe bağlı) | Uygulama işlevi, kişiselleştirme, güvenlik |
| Kullanıcı ödeme bilgisi (para çekerken alıcı adı ve hesap) | İsteğe bağlı | Uygulama işlevi, güvenlik ve yasal uyum |
| Satın alma geçmişi | İsteğe bağlı | Uygulama işlevi, güvenlik ve yasal uyum |
| Diğer finansal bilgi (jeton, elmas, hediye, para çekme) | İsteğe bağlı | Uygulama işlevi, güvenlik ve yasal uyum |
| Uygulama içi mesajlar | İsteğe bağlı | Uygulama işlevi, güvenlik |
| Fotoğraflar (profil, albüm, mesaj; doğrulama fotoğrafları Didit'te) | İsteğe bağlı | Uygulama işlevi, güvenlik |
| Videolar (görüntülü görüşme; kaydedilmez, yalnız canlı iletilir) | İsteğe bağlı | Uygulama işlevi. "Geçici işleme": Evet |
| Ses kayıtları (ses tanıtımı, aile sesli mesajı; saklanır) | İsteğe bağlı | Uygulama işlevi. "Geçici işleme": Hayır |
| Müzik dosyaları (oda müziği) | İsteğe bağlı | Uygulama işlevi |
| Uygulama etkileşimleri (oda giriş-çıkış, görüşme, profil ziyareti) | Zorunlu | Uygulama işlevi, kişiselleştirme, güvenlik |
| Diğer kullanıcı içeriği (Anlar, yorum, oda adı, destek talebi) | İsteğe bağlı | Uygulama işlevi, güvenlik |
| Cihaz ya da diğer kimlikler (cihaz izi, bildirim anahtarı) | Zorunlu | Uygulama işlevi, güvenlik |

**Toplanmıyor:** hassas (tam) konum, rehber, SMS, takvim, sağlık, web geçmişi, yüklü
uygulamalar, reklam kimliği. **Çökme kaydı ve tanılama:** mağaza derlemesinde Sentry anahtarı yok, toplanmıyor (kendi sitemizin imzasız iPhone sürümünde ve istenen TestFlight denemesinde açık; o TestFlight sürümü mağazaya gönderilmez);
anahtar eklenirse "Kilitlenme günlükleri" ve "Tanılama" işaretlenir.

**Reklam ölçümü açılınca** (derlemeye `TIKTOK_APP_SECRET` konunca) reklam kimliği toplanır ve TikTok ile paylaşılır; değişen
satırlar: [`REKLAM_OLCUMU.md`](REKLAM_OLCUMU.md). **Google ölçümü**
(Firebase Analytics, izne bağlı): cihaz kimlikleri, uygulama etkileşimleri ve satın alma geçmişi Google ile paylaşılır; amaç
Reklam veya pazarlama, Analiz ([`GOOGLE_OLCUMU.md`](GOOGLE_OLCUMU.md)). **Yükleme kaynağı** için değişen satır: [`YUKLEME_KAYNAGI.md`](YUKLEME_KAYNAGI.md). Anahtarsız sürümde bu sayfa olduğu gibi doğrudur.

## Göndermeden önce sahiplerin kararı ya da işi

1. **Giriş:** Google ya da e-posta girişi açılmalı. Cihazla girişte silme isteyen kişinin kimliğini e-postayla
   kanıtlaması zor; test girişi mağazaya çıkmamalı.
2. **E-postayla silme:** `support@similarclub.online` her gün okunmalı. Silme panelden yapılır (Kullanıcılar › sil;
   yetkili hesapta önce yetki alınır).
3. **Süresiz kalan kayıtlar:** mali, yaptırım, cihaz bağlantısı, oda giriş-çıkış ve denetim kayıtlarını silen bir iş yok.
   Para çekme kaydında ad, ödeme hesabı ve IP kalır. Avukat süre vermeli, sonra otomatik silme yazılmalı.
4. **Sözleşmeler:** Oracle, Cloudflare, Google, Expo, Didit ve GoDaddy için DPA ve yurt dışı aktarım dayanağı.
5. **Avukat onayı:** KVKK (`06`) ve çerez (`14`) metinlerinde hâlâ boş alan var.
6. **YouTube ve sağlayıcı oyunları:** WebView'de açılan hizmetin topladığı veri, özellik yayındaysa formda ayrıca
   değerlendirilir.
