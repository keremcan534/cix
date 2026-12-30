# Reklam ölçümü (TikTok, Android)

TikTok reklamından gelen kişinin uygulamayı kurup üye olduğunu TikTok'a bildirir. TikTok App Events SDK 1.7.1
(`com.github.tiktok:tiktok-business-android-sdk`, 1 Eylül 2026, MIT). iPhone'da ve web'de yok.

**Bugünkü durum: kapalı.** Derlemede TikTok anahtarı (`TIKTOK_APP_SECRET`) olmadıkça SDK başlamaz, izin sorulmaz,
Ayarlar'da satırı görünmez ve reklam kimliği izni (`AD_ID`) uygulamaya girmez.

## Ne gider, ne gitmez

| Olay | Ne zaman |
| --- | --- |
| `InstallApp` (SDK'nın kendi olayı) | İzin veren kişinin yeni kurulumunda, bir kez |
| `Registration` (standart olay) | Sunucu hesabın o anda açıldığını söyleyince (`isNew: true`), hesap başına en çok bir kez |

- **İzin:** Giriş ekranında işaretsiz gelen, isteğe bağlı bir kutu; sonradan Ayarlar › Yasal bilgiler › Reklam ölçümü.
  İzin telefona aittir, çıkış yapınca değişmez. İzinden önce olan hiçbir şey sonradan gönderilmez.
- **İzin geri alınınca** gönderme hemen kapanır, bekleyen olaylar, SDK'nın telefona yazdığı reklam kimliği ve
  rastgele kimlik silinir; sonraki açılışta SDK hiç başlamaz. Daha önce
  gönderilen geri alınmaz.
- **Kapatılanlar:** açılış (`LaunchAPP`), 2. gün (`2Dretention`), satın alma ve abonelik izleme, ekran ve dokunma kaydı,
  ekran görüntüsü, SDK'nın kendi performans ölçümü. Son dördünden bazılarını TikTok kendi sunucusundan açabiliyor; bu
  yüzden telefonda da kapalı: SDK uygulamanın ekranlarını görmez, satın alma dinleyicisi boş olanla değiştirilir.
- **Gönderilmeyenler:** ad, telefon, e-posta, uygulama kimliği, oda, mesaj, ses, hediye, jeton, ödeme.
- **SDK'nın kendiliğinden gönderdikleri:** reklam kimliği, kendi ürettiği rastgele kimlik ve oturum kimlikleri, Google
  Play yükleme kaynağı ve tıklama/kurulum zamanı, telefon modeli, Android sürümü, ekran ölçüsü, dil ve ülke, ağ türü,
  IP adresi, tarayıcı kimliği (user agent), uygulamanın adı ve sürümü, olayın saati, kendi hata kayıtları. Adres:
  `analytics.us.tiktok.com` (TikTok başka bir adres verebilir).

## Güncelleyenler yeni kurulum sayılmaz

SDK, içinde olduğu ilk açılışta `InstallApp` gönderir; eski kullanıcı güncelleyince de. Uygulama bunu şöyle keser:
ölçümlü sürüm ilk açıldığında kurulum zamanı ile güncelleme zamanı aynı mı diye bakar ve telefona yazar. Aynı değilse ya
da izin ilk açılıştan 24 saat sonra geldiyse `InstallApp` kapalı başlar.

- Kalan pay: uygulamayı silip yeniden kuran kişi Android için yeni kurulumdur ve sayılır.
- Eksik pay: ilk günden sonra ya da uygulamayı güncelledikten sonra izin veren kişinin kurulumu sayılmaz.
- Bir kaydın TikTok'a ulaştığı garanti edilemez: işaret göndermeden önce yazılır, arada kapanan uygulamada kayıt
  kaybolur, iki kez sayılmaz.

## Açmak için (sahibi)

1. TikTok Events Manager'da uygulamanın sayfası › Ayarlar › TikTok Uygulama Etkinlik SDK'sı › **Uygulama Gizli
   Anahtarını göster**; değeri kopyala. Sohbete ya da dosyaya yazma.
2. GitHub › `cix` › Settings › Environments › **play** › Add environment secret. Ad: `TIKTOK_APP_SECRET`, değer: kopyaladığın. (27 Aralık'ta girildi.)
3. Play Console › Uygulama içeriği › **Reklam kimliği**: "Evet"; amaç: Reklam veya pazarlama, Analiz.
4. Play Console › **Veri güvenliği**: aşağıdaki satırlar.
5. **Yapıldı (30 Aralık 2026).** Site › Gizlilik Politikası (tr ve en): "reklam izleme SDK'sı yok" cümlesi değişti; metin
   `docs/yasal/` 4. bölümde. İlk taslağı: "İzin verirsen, reklamımızdan
   gelip gelmediğini ölçmek için uygulamayı kurduğun ve üye olduğun, reklam kimliğin ve cihaz bilgilerinle TikTok'a
   bildirilir. İzni Ayarlar'dan kapatabilirsin."
6. Yeni mağaza sürümü (AAB). İzin ekranı ve ölçüm ancak o sürümle gelir.

Kapatmak: gizliyi silip yeni sürüm çıkarmak. Yayındaki sürümde uzaktan kapatma anahtarı yok; TikTok tarafında kapatılabilir.

### Veri güvenliği formunda değişen satırlar

| Tür | Toplanır | Paylaşılır | Zorunlu mu | Amaç |
| --- | --- | --- | --- | --- |
| Cihaz ya da diğer kimlikler | Evet | **Evet** | Reklam kimliği isteğe bağlı | Reklam veya pazarlama, Analiz (öncekilere ek) |
| Uygulama etkileşimleri | Evet | **Evet** | Kurulum ve üyelik bildirimi isteğe bağlı | Reklam veya pazarlama, Analiz (öncekilere ek) |
| Tanılama | **Evet** | **Evet** | İsteğe bağlı | Analiz (SDK'nın kendi hata kaydı) |

## Denenen (27 Aralık 2026, küçültülmüş derleme, sanal telefon, TikTok'a bağlantı kapalı)

SDK'nın göndermek için telefona yazdığı olaylara bakıldı:

- İzin yokken SDK'nın hiçbir dosyası oluşmadı. İzin verilen temiz kurulumda yalnız `InstallApp`.
- Eski sürümün üstüne güncellemede `InstallApp` yok. Yeni hesapta bir `Registration`; aynı hesapla yeniden girişte artmadı.
- Ayarlar'dan kapatınca bekleyen olay ve kimlikler silindi, yeniden açılışta geri gelmedi.
- Anahtarsız derlemede izin kutusu ve `AD_ID` izni yok.

Denenmeyen: gerçek telefon, TikTok'a gerçekten ulaşma, Google Play'den kurulum, satın alma.

## Beklenen sonuçlar (gerçek TikTok hesabıyla henüz denenmedi)

| Deneme | Beklenen |
| --- | --- |
| İzin verilmiş temiz kurulum ve ilk açılış | Bir otomatik yükleme olayı |
| Tekrar açılış | Ek yükleme veya kayıt yok |
| İlk kez başarıyla hesap oluşturma | Bir standart kayıt olayı |
| Aynı yanıtın tekrar işlenmesi veya eski hesapla giriş | Ek kayıt yok |
| İzin verilmemiş ya da geri çekilmiş | TikTok'a yeni veri aktarımı yok |
| Sahte satın alma akışı | TikTok satın alma olayı yok |

Test kipindeki olaylar TikTok'un uygulama sahipliği doğrulamasını tamamlamaz; ilk gerçek, izinli kullanım tamamlar.

## Kod

- `app/modules/similar-ad-measure`: SDK ve kapatılan yerleri (`TikTokMeasure.kt`); anahtar yalnız derleme ortamından.
- `app/src/lib/ad-measure-core.ts`: kurallar; `ad-measure.ts`: telefona bağlanışı. Testi `app/tests/ad-measure.test.ts`.
- `app/src/components/ad-consent.tsx`: kutu ve anahtar. Kayıt haberi `app/src/lib/live/account.ts`.
- `app/plugins/with-ad-measure.js`: anahtarsız derlemeden `AD_ID` iznini çıkarır.
- `.github/workflows/play.yml`: anahtarı yalnız kuran adımlara verir. Önizleme APK'sı anahtarsızdır.

### SDK sürümü yükseltilirken

Sürüm sabittir. Yükseltmeden önce yeni kaynakta bak: `TikTokBusinessSdk.networkSwitch` ve
`TTInAppPurchaseWrapper.sBillingProxy` alanları duruyor mu, `IBillingProxy` aynı mı, ekran dinleyicisi hâlâ verilen
`Application` üzerinden mi kuruluyor, yeni otomatik olay eklenmiş mi. Alan bulunamazsa SDK başlamaz.
