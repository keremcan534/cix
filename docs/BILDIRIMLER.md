# Bildirimler

Sahiplerin şikâyeti (30 Kasım 2026): "uygulama içinde bildirimler problemli". Üç ayrı sorun vardı:

| Sorun | Sebep | Kim çözer |
| --- | --- | --- |
| Telefona bildirim gelmiyor (uygulama kapalıyken arama çalmıyor, mesaj düşmüyor) | Firebase kurulmamış | Siz, aşağıdaki adımlarla (15 dakika) |
| Uygulamanın üstünde herkese "abcccc" yazıyor | Canlı ayarlar › Acil durum › Duyuru alanında deneme yazısı kalmış | Siz, panelden (1 dakika) |
| Bildirimler ekranı boş kalıyor, eskiler kayboluyor | Liste yalnız telefonda tutuluyordu | Yapıldı: liste artık sunucuda (yeni APK) |

## 1. Firebase kurulumu (telefona bildirim)

Kod hazır: sunucu ve APK, Firebase anahtarları girilince kendiliğinden açılır. Anahtarlar girilmeden Android'e hiçbir
bildirim gitmez. Bu yalnız arama çalmasını etkilemez; mesaj, hediye, takip, aile, ödeme ve SimilarClub Sistem
bildirimlerinin hiçbiri gitmez.

**Firebase tarafı:**

1. [console.firebase.google.com](https://console.firebase.google.com) adresine şirketin Google hesabıyla girin.
   **Proje ekle** deyin. Ad "Similar Club" olabilir. Google Analytics gerekmez, kapatabilirsiniz.
2. Proje açılınca **Android uygulaması ekle** (Android simgesi):
   - Paket adı tam olarak `com.similarclub.app` olmalı, tek harf farkı olursa bildirim gitmez.
   - Takma ad isteğe bağlı. SHA-1 boş kalabilir.
   - **google-services.json indir** deyin. Sonraki adımları "İleri" ile geçin.
3. Sol üstte dişli › **Proje ayarları** › **Hizmet hesapları** (Service accounts) sekmesi › **Yeni özel anahtar
   oluştur** (Generate new private key). Bir JSON dosyası iner. **Bu dosya bir şifredir:** WhatsApp'a, e-postaya, sohbete
   koymayın.
4. Aynı sayfada **Cloud Messaging** sekmesine bakın: "Firebase Cloud Messaging API (V1)" **Etkin** (Enabled) olmalı.
   Değilse yanındaki bağlantıdan açın.

**GitHub tarafı** (`cix` deposu › Settings › Secrets and variables › Actions › **New repository secret**):

5. Ad `GOOGLE_SERVICES_JSON`, değer: 2. adımda inen `google-services.json` dosyasının **bütün içeriği**. Dosyayı Not
   Defteri ile açıp hepsini kopyalayın.
6. Ad `FCM_SERVICE_ACCOUNT`, değer: 3. adımda inen dosyanın **bütün içeriği**.

**Açmak:**

7. Actions › **Server** › Run workflow. Sunucu anahtarı alır.
8. Actions › **Preview builds** › Run workflow. Yeni APK Firebase dosyasıyla derlenir. Kayıtta "Firebase file added: push
   notifications on." yazmalı. "push stays off" uyarısı çıkarsa dosya yanlıştır, büyük ihtimalle paket adı farklıdır.
9. Telefonlara yeni APK'yı kurun, uygulamayı açın, bildirim iznine **İzin ver** deyin. Android 13 ve sonrası bunu bir kez
   sorar. Reddedildiyse telefonun Ayarlar › Uygulamalar › Similar Club › Bildirimler'den açılır.
10. Deneme: bir telefonda uygulamayı tamamen kapatın, başka bir hesaptan ona mesaj atın ve arayın. Mesaj bildirimi düşmeli,
    arama çalmalı.

**Bilmeniz gerekenler:**

- Eski APK'lar Firebase dosyası olmadan derlendi. Onlara bildirim gitmez; yeni APK'yı kurmak gerekir.
- Mesaj bildirimleri: "Yalnızca samimi kişilerden bildirim al" seçeneği herkeste açık başlar (18 Kasım kararı). Bu
  yüzden tanımadığınız birinin mesajı, yayıncının otomatik mesajı da dahil, telefona bildirim düşürmez. Mesaj yine
  Mesajlar'da görünür. Kapatmak isterseniz söyleyin, varsayılanı değiştiririm.
- Anahtar dosyası bir gün açığa çıkarsa: Firebase › Hizmet hesapları'ndan o anahtarı silin, yenisini oluşturun,
  `FCM_SERVICE_ACCOUNT`'u güncelleyip 7. adımı tekrarlayın.
- iPhone için ayrıca Apple'ın bildirim anahtarı (APNs) gerekir. Apple geliştirici hesabı açılınca yapılır.

## 2. "abcccc" duyurusu

Canlı sunucunun ayarlarında uygulamanın üstünde herkese görünen bir duyuru kayıtlı: `abcccc`. Biri panelde denemiş
olmalı.

**Kaldırmak:** finans paneli › **Canlı ayarlar** › **Acil durum** › **Duyuru**. Kutudaki yazıyı silin, boş bırakıp
kaydedin. 30 saniye içinde telefonlardan kalkar, uygulamayı güncellemek gerekmez.

Duyuru gerçekten acil bir şey için var (bakım, kesinti). En çok 300 harf. Boş kutu duyuruyu kaldırır.

## 3. Bildirimler ekranı (yeni APK)

Önceden liste yalnız telefonda tutuluyordu ve yalnız uygulama açıkken doluyordu. Uygulama silinince boşalıyor, kapalıyken
gelenler hiç görünmüyordu. Artık sunucuda tutuluyor (`server/api/notices.mjs`, tablo `notices`):

- Aynı hesap her telefonda aynı listeyi görür. Uygulama kapalıyken gelenler de listede. Bunun için Firebase gerekmez.
- Aşağı çekince yenilenir, sona inince eskiler gelir. "Tümünü okundu say" ve okunanlar sunucuya yazılır. Ana Sayfa ve
  Anlar'daki zil sayısı da sunucudan gelir.
- Dokununca, telefona düşen bildirimin götürdüğü yere gider: kişi, oda, aile, cüzdan. SimilarClub Sistem bildirimi
  Mesajlar'da o sohbeti açar.
- **Listeye düşmeyenler:** mesajlar (Mesajlar'da zaten var), çalan arama (cevapsız arama düşer), aile sohbeti satırları.
- Kişi başı son 200 bildirim, en çok 90 gün. Hesap silinince listesi de silinir.
- **Gizlilik politikasına eklenmeli:** bildirimlerin içeriği, gönderenin adı dahil, sunucuda 90 güne kadar tutulur.
- Eski APK'larda değişen bir şey yok; onlarda liste eskisi gibi telefonda kalır.

Ayrıntı: [`DURUM_LISTESI.md`](DURUM_LISTESI.md) › "Bildirimler sunucuda".
