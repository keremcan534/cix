# Android'de çizim hatası: boş ekran yerine yeniden açılış

28 Aralık 2026'da Kazanç Detayları'ndaki bir çizim hatası bütün uygulamayı lacivert ve boş bıraktı. O sayfanın kendi
düzeltmesi ayrı (cix#678). Bu belge genel açığı anlatır: hangi ekranda çıkarsa çıksın, böyle bir hata artık kullanıcıyı
boş ekranda bırakmaz. **Yalnız Android uygulaması; yeni AAB gerekir.**

## Neden boş kalıyordu
Android'in kendi çiziminde bir hata çıkınca React Native bütün ekranları bırakır (`ReactHostImpl.handleHostException`).
Hatayı duyan tek yer expo-updates'ti. Uzaktan güncelleme bizde kapalı olduğu için o hiçbir şey yapmıyordu (açık olsaydı
da yalnız ilk 10 saniyeye bakardı). Süreç açık kaldığından Android bunu çökme saymıyor, Play'e kayıt gitmiyordu.
`lib/crash-guard` ve hata ekranları yalnız JavaScript hatalarını yakalar, bunu göremez.

## Şimdi ne oluyor
`app/modules/similar-recover` aynı kancayı dinler:

1. **Hata yutulmaz.** Android'in olağan çökme yoluna verilir: Play Console › Android vitals'ta görünür, Sentry açılırsa
   oraya da gider. Telefonun kendi kaydında `SimilarRecover` satırı vardır.
2. **Uygulama ekrandaysa kendini bir kez yeniden açar.** Bunu ayrı süreçteki küçük bir ekran yapar (`RecoverActivity`,
   `:toparla`), eski süreç bitince uygulamayı açar.
3. **10 dakika içinde ikinci hatada kendi açılmaz.** "Bir sorun oluştu" ekranı ve "Yeniden aç" düğmesi çıkar (tr, en, az).
   Düğmeye basmak sınırı sıfırlamaz. Son açılışın saati telefona yazılamazsa da bu ekran çıkar, döngü olmaz.
4. **Android'in kendi penceresi** ("Similar Club sürekli duruyor"): kısa sürede birkaç çökmede Android bunu gösterebilir ve
   ölen süreci pencere kapanana dek tutar. 2 saniye sonra eski süreci biz bitiririz, pencere de kapanır. Sürecin bittiği
   çekirdeğe sorulur (`Os.kill(pid, 0)`): `runningAppProcesses` ve `/proc` çöken süreci gizliyor, uygulama onun içinde
   açılıp takılıyordu.
5. **Uygulama arka plandaysa** kendiliğinden açılmaz; kişi sonraki açışında baştan başlar.

`plugins/with-recover.js`, o küçük ekranın sürecinde uygulamanın geri kalanının kurulmasını önler. Geliştirme sürümünde
React Native'in kırmızı ekranı durur, bu modül karışmaz.

## Odadayken
Ses ayarlarına dokunulmaz. Süreç bittiği için oda sesi ve mikrofon kapanır, oda bildirimi kalkar. Eskiden ekran boşken
kişi odada kalıyor, oda bildirimi de duruyordu, ama çıkacak ekran yoktu (sanal telefonda ölçüldü). Ses sunucusu
kopan kişiyi yarım dakika kadar daha odada gösterebilir. Açılınca uygulamanın var olan "Yeniden bağlan" önerisi çıkar;
odaya mikrofon kapalı dönülür.

## Play'de ne değişir
Eskiden görünmeyen bu hatalar artık **çökme sayılır**: yeni sürümde çökme oranı bir miktar artarsa sebebi yeni bir bozulma
değil, eskiden gizli kalanların görünmesi olabilir. Kaydın içindeki hata satırına bakılır (`addViewAt` gibi).

## Sentry (28 Aralık 2026: Android'de kapalı)
`play.yml` ve `preview.yml` derlemeye `EXPO_PUBLIC_SENTRY_DSN` vermiyor; `lib/reporting.ts` o olmadan hiç başlamaz. Bu
yüzden Sentry'de Android olayı yok. Açmak için:

1. Sentry'de Android için bir proje (platform: React Native), Settings › Client Keys'ten DSN.
2. GitHub › Settings › Environments › `play` › değişken olarak eklenir; `play.yml`'in `env` bölümüne
   `EXPO_PUBLIC_SENTRY_DSN` satırı bu değişkenden okuyacak biçimde yazılır. DSN depoya yazılmaz.
3. Play Console › Uygulama içeriği › Veri güvenliği'nde kilitlenme kayıtları ve tanılama beyanı buna göre denetlenir.
4. Yeni AAB. Derlemede satır yerleri için kaynak haritası istenirse `docs/SUNUCU.md` › Sentry.

Sentry açılmasa da bu hatalar Play Console'a düşer.

## Nasıl denendi (28 Aralık 2026, sanal telefon, Android 16, küçültülmüş yayın derlemesi)
Kazanç Detayları'nın düzeltilmemiş hâlinde gerçek `addViewAt` hatası çıkarıldı.

| | Eski | Yeni |
|---|---|---|
| İlk hata | lacivert boş ekran, süreç ayakta, çökme kaydı yok | uygulama kendi açılır, `APP CRASH` kaydı düşer |
| 10 dakika içinde ikinci hata | aynı boş ekran | "Bir sorun oluştu" ekranı; düğme uygulamayı açar |
| Android "sürekli duruyor" penceresini çıkarırsa | — | pencere 4 saniye içinde kendiliğinden gider, uygulama açılır |
| Odadayken | kişi odada, bildirim duruyor, ekran boş | bildirim kalkar, ses bağlantısı iki ölçümde 12 ve 23 saniyede kapandı, "Yeniden bağlan" odaya döndürür |

Gerçek telefonda, arka planda çıkan hatada ve Android 16'dan eski sürümde denenmedi.
