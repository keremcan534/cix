# Google Play'i olmayan telefonlar (Huawei): sitedeki APK

- **Sayfa:** similarclub.online/huawei (`huawei.html`, GoDaddy'de elle yüklü). Düğme GitHub'daki en son APK'yı indirir
  (`releases/latest/download/similar-club.apk`); yeni sürüm çıkınca sayfada bir şey değiştirmek gerekmez.
- **APK nereden gelir:** `preview.yml`, varsayılan dala giren her `app/**` değişikliğinde derler. Gerçek kullanıcı kurduğu
  için demo kısayolları kapalıdır (`EXPO_PUBLIC_DEMO=0`, yalnız "Build APK" adımında). Varsayılan dala giren her şey bu
  APK'ya hemen gider, Google Play sürümünü beklemez.
- **Güncelleme:** uygulama açılışta yeni yapıyı kendisi haber verir ve indirir. Zorunlu sürüm penceresi bu APK'da
  Google Play'i değil bu sayfayı açar (`lib/app-update` › `requiredUpdateUrl`).
- **Google'sız telefonda olmayanlar:** Google ile giriş, Google Play'den jeton ve VIP, uygulama kapalıyken bildirim.
- **İmza:** Google Play'in imzasından farklıdır; Play'den kurulu uygulamanın üstüne kurulmaz, önce o silinir.
