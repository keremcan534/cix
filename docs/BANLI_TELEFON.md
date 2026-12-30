# Sıfırlanan banlı telefon

Sahiplerin isteği (30 Aralık 2026): cihaz banı yiyen telefon fabrika ayarlarına döndürülünce de tanınsın.

Sıfırlama, uygulamanın okuduğu bütün kimlikleri değiştirir (docs/YAPTIRIM.md › Cihaz kimliği), sunucu da telefonu yeni
bir telefon sanırdı. Artık sıfırlamanın değiştiremediği üç şeye bakılır (`device-marks.mjs`, göç 346):

| | Nerede durur | Ne yapar | Baştaki hâli |
| --- | --- | --- | --- |
| iPhone ban işareti (`ios_mark_on`) | Apple'da (DeviceCheck) | Girişi reddeder | Açık, anahtar girilince çalışır |
| Android ban işareti (`android_mark_on`) | Google'da (Play Integrity, cihaz hatırlama) | Girişi reddeder | Kapalı, Google onayı gerekir |
| Eski telefon uyarısı (`drm_alert_on`) | Telefonun yayın koruma (DRM) kimliği, yalnız özeti | Kaçak şüphesi'ne uyarı düşer | Açık |
| Eski telefonu engelle (`drm_block_on`) | Aynı kimlik | Girişi de reddeder | Kapalı |

Anahtarlar: Panel › Sistem › Cihaz güvenliği › Sıfırlanan banlı telefon.

## Nasıl işler

- **İşaretin yazılması:** iPhone'da banlı telefon yeni sürümü bir kez açınca (reddedilirken) yazılır. Android'de ban
  verildiği an, telefonun son 13 gündeki jetonuyla yazılır; jeton yoksa uygulama bir sonraki açılışında.
- **Geri gelen telefon:** işaret "bu telefon bir kez banlandı" der, hangisi olduğunu demez. Aynı platform ve modelden, bu
  telefon görünmeden önce son kez görülmüş işaretli telefonlara bakılır. Hepsinin banı sürüyorsa giriş reddedilir (önce
  bitecek olan banla). Bir kısmı bittiyse kimse engellenmez, yetkili uyarılır. Hepsi bittiyse işaret silinir.
- **Ban bitince ya da kaldırılınca:** Android'de jeton varsa hemen, yoksa telefon uygulamayı açınca silinir.
- **İtiraz:** kişi eski hesabıyla girmeyi denerse itiraz ekranı açılır. Yeni hesap açmaya çalışan, ban ekranındaki destek
  adresine yazar.
- **DRM kimliği** bazı telefonlarda ortaktır. Bu yüzden baştan yalnız uyarır; aynı anda kullanılan iki telefon aynı
  kimliği verdiyse ya da model farklıysa hiç sayılmaz. Ham kimlik telefondan çıkmaz.
- **Apple ya da Google cevap vermezse** kimse dışarıda kalmaz; telefon sonraki girişte yeniden sorulur.
- **Görmek:** Panel › Yaptırımlar › Kişi'deki ret kartında "Sıfırlanmış banlı telefon", Kaçak şüphesi'nde telefonun nereden
  tanındığı.

## Sahiplerin yapacakları

**iPhone**

1. developer.apple.com › Certificates, IDs & Profiles › Keys › yeni anahtar, **DeviceCheck** işaretli. `.p8` dosyası bir kez
   indirilir.
2. GitHub › Settings › Secrets and variables › Actions: gizli `DEVICECHECK_KEY` (dosyanın içi), değişken
   `DEVICECHECK_KEY_ID` (anahtarın Key ID'si). Takım kimliği `APNS_TEAM_ID`'den gelir.
3. `Server` iş akışı çalışınca devreye girer.

**Android**

1. Play Integrity kurulumu: docs/EMULATOR.md › Play Integrity'yi açmak. `integrity_on` açık olmak zorunda değil.
2. Google'ın cihaz hatırlama (device recall) başvuru formu: https://forms.gle/2d24B4gNyoVrqztG6
3. Onay gelince Play Console'da Play Integrity ayarlarından açılır, sonra panelde `Android ban işareti` 1 yapılır.

## Sınırlar

- Yeni sürüm ister; eski uygulama jeton ve DRM kimliği göndermez.
- Bir telefon, yeni sürümü hiç açmadan sıfırlandıysa tanınmaz.
- Android işareti Play'den indirilen uygulamada ve Google hesabı olan telefonda çalışır; işaret Google'da 3 yıl durur.
- Uygulamayı değiştirip jetonu göndermeyen biri işaretten kaçabilir.
- İkinci el alınmış banlı telefon da reddedilir: banı kaldırmak yeter.
