# Emülatör engeli

Sahipler (21 Aralık 2026): "uygulamaya emülatör ile giriş yapılamasın".

İki kat:

1. **Emülatör engeli** (Canlı ayarlar › Cihaz güvenliği › Emülatör engeli, **varsayılan açık**). Uygulama her girişte ve
   her açılışta telefonun emülatör işaretlerini gönderir (`deviceInfo.emu`). Sunucu güçlü bir işaret görürse girişi ve
   yeni hesap açmayı reddeder: kişi "Similar Club emülatörde kullanılamaz." görür (İngilizce ve Azerbaycanca da). Açık
   oturum, uygulama yeniden açılınca kapanır.
2. **Play Integrity denetimi** (aynı yerde, **varsayılan kapalı**). Açılınca Android'de her girişte Google Play'den
   cihaz doğrulaması istenir. Google "değiştirilmemiş gerçek cihaz" (`MEETS_DEVICE_INTEGRITY`) ve "Play'den indirilmiş
   uygulama" (`PLAY_RECOGNIZED`) demezse giriş reddedilir: "Bu cihaz doğrulanamadı. …". Aşağıdaki kurulum yapılmadan
   açılmamalı.

Kod: uygulamada `app/modules/similar-device-check` (Android) ve `app/src/lib/device-check*.ts`; sunucuda
`server/api/device-env.mjs`.

## Neye bakılır

Güçlü işaretler (biri yeter, reddeder):

| İşaret | Ne |
| --- | --- |
| `qemu` | Sistem ayarı `ro.kernel.qemu` / `ro.boot.qemu` = 1 (Android Studio, çoğu QEMU tabanlı emülatör) |
| `hardware` | Donanım adı goldfish, ranchu, vbox86, nox, ttVM_x86, android_x86, ldplayer |
| `build` | Yapı izi "generic"/"unknown" ile başlar, model "Emulator", "Android SDK built for", "sdk_gphone", Genymotion, Windows Android alt sistemi |
| `files` | Yalnız emülatörlerde olan dosyalar (QEMU boruları; BlueStacks, Nox, LDPlayer, MEmu, MuMu, Genymotion dosyaları) |
| `packages` | Yalnız emülatörlerle gelen başlatıcı ve yardımcı uygulamalar (BlueStacks, Nox, MEmu, LDPlayer, MuMu, Genymotion) |
| `pc_games` | Google Play Games (Windows bilgisayar) |
| `ios_simulator` | iPhone simülatörü |

Zayıf işaretler yalnız kayda yazılır, tek başına kimseyi reddetmez: `x86` (Intel işlemcili telefonlar da var),
`no_sensors` (hareket sensörü olmayan ucuz tabletler), `not_device` (`expo-device`'ın geniş tahmini).

Bir işaretin gerçek telefonlarda da çıktığı görülürse sunucuda `STRONG` listesinden çıkarılır; yeni uygulama gerekmez.

## Kim engellenmez

- Eski uygulama sürümleri (1.2.8 ve öncesi): işaret göndermezler, hiç etkilenmezler.
- Yöneticiler ve moderatörler.
- Canlı ayarlar › Cihaz güvenliği › **Emülatörde girebilen ID'ler**'e yazılan uygulama ID'leri (bilgisayarda deneme
  yapan ekip). Yeni hesap emülatörde hiç açılamaz: ID önce telefonda açılmış olmalı.
- Play Integrity açıkken: Google cevap vermezse, telefon doğrulama alamazsa (Google hizmetleri olmayan telefonlar, ör.
  yeni Huawei'ler) ya da uygulama doğrulamayı isteyemezse giriş engellenmez, yalnız cihaz "doğrulanmadı" kalır.
- Web sürümü: tarayıcı emülatör sayılmaz, buna bakılmaz.

## Retleri görmek

Panel › Şikâyet ve ceza › Yaptırımlar › Kişi: **Emülatör ve cihaz doğrulama retleri** kartı. Bugün, 7 ve 30 günde kaç ret
(emülatör / Play Integrity / sıfırlanmış banlı telefon, docs/BANLI_TELEFON.md), son 50 ret: saat, neden ve işaretler, giriş yolu, hesap (biliniyorsa, "Kaydı aç"), cihaz,
sürüm. Kayıt `device_env_refusals` tablosunda (göç 309; cihaz ve neden başına dakikada en çok bir satır).
`GET /api/admin/sanctions/env-refusals` (Yaptırımlar yetkisi).

## Play Integrity'yi açmak: sahiplerin yapacakları

Sunucu, Google Play satın alma doğrulamasında kullandığı hizmet hesabıyla (`GOOGLE_SERVICE_ACCOUNT`, zaten canlıda)
Play Integrity jetonlarını da çözer. Yeni anahtar gerekmez; yalnız Google tarafında iki şey açılır:

1. **Play Console** ana sayfası (uygulama seçmeden) → **Kurulum › API erişimi** (Setup › API access). Burada bağlı olan
   **Google Cloud projesinin adını** not edin (satın alma hizmet hesabı bu projededir). Menü adları Play Console'un
   diline göre biraz farklı olabilir.
2. **Play Console** → Similar Club → **Test ve yayın › Uygulama bütünlüğü** (Release › App integrity) → **Play Integrity
   API** bölümü → **Cloud projesi bağla** (Link a Cloud project) → 1. adımdaki projeyi seçin.
3. **Google Cloud Console** (console.cloud.google.com) → üstte aynı projeyi seçin → **API'ler ve Hizmetler › Kitaplık**
   → "**Google Play Integrity API**" → **Etkinleştir**.
4. (İsteğe bağlı) Play Console › Uygulama bütünlüğü › Play Integrity API › **Yanıtlar**: varsayılan ayarlar yeterli;
   "cihaz bütünlüğü" yanıtı açık olmalı (varsayılan açık).
5. Yeni uygulama sürümü (bu değişikliği taşıyan AAB) Play'de yayında olsun. Play Integrity yalnız Play'den indirilen
   sürümü tanır: GitHub'daki önizleme APK'ları "tanınmayan sürüm" sayılır.
6. Sonra panelde Sistem › Cihaz güvenliği › **Play Integrity denetimi**'ni açın. Bilgisayarda ya da önizleme APK'sıyla
   deneme yapacak ekibin ID'lerini önce **Emülatörde girebilen ID'ler**'e yazın.
7. İlk günler panelde retleri izleyin: Play Integrity satırı beklenmedik çok ret gösterirse (gerçek kullanıcılar) denetimi
   kapatıp bize haber verin.

Kota: Google günde 10.000 doğrulama ücretsiz verir (her giriş bir doğrulama). Aşılırsa Google cevap vermez, girişler
engellenmeden geçer; Play Console'dan kota artışı istenebilir.

Google Play Games'in bilgisayar sürümünde uygulamanın hiç görünmemesi için ayrıca Play Console › **Test ve yayın ›
Gelişmiş ayarlar › Form faktörleri**'nde "Google Play Games on PC" kapalı olmalı.

## Riskler

- **Gerçek telefonun emülatör sanılması:** güçlü işaretler gerçek telefonlarda bulunmayan şeylerdir (emülatör dosyaları,
  emülatör donanım adı, emülatöre özel uygulamalar). Yine de çok eski ya da özel yazılım (custom ROM) yüklenmiş bir
  telefonun yapı izi "generic" olabilir. Böyle bir şikâyet gelirse panelde retlerin işaretlerine bakılır; kişi
  Emülatörde girebilen ID'lere yazılır ya da o işaret sunucuda zayıfa alınır.
- **Play Integrity açılınca:** root'lu, kilidi açık (bootloader) ya da Google sertifikası olmayan telefonlar girişte
  reddedilir. Bu, emülatörden fazlasını kapatır; açmadan önce bu kabul edilmeli.
- **Atlatma:** işaretleri gizleyen, değiştirilmiş emülatörler emülatör engelini geçebilir; Play Integrity bunları da
  yakalar (açıkken).
