# Hesap şifresi ve şifreyle giriş

Çıkıp yeniden giren kişi her seferinde SMS kodu beklemesin diye (22 Aralık 2026, sahiplerin isteği). SMS, Google, Apple
ve e-posta girişi olduğu gibi durur; şifre onların yanına eklenir.

## Nasıl çalışır

- **SMS ile giren** kişinin şifresi yoksa kodun hemen ardından şifresini belirler (iki kez yazar). Yeni üyede profil
  ekranından önce gelir. Eski üyelerde bir sonraki SMS girişinde çıkar; açık oturumlar kapanmaz.
- **Şifreyle giriş**: giriş ekranında uygulama ID'si ya da telefon numarası ve şifre.
- **Şifremi unuttum**: numaraya SMS kodu, sonra yeni şifre. Google, Apple ya da e-postayla girilen hesap (numarası
  doğrulanmış olsa da) o yolla girip Ayarlar › Şifre'den değiştirir.
- **Ayarlar › Şifre**: ilk şifre için son 10 dakikada giriş yapılmış olmalı; değiştirmek için eski şifre ya da son 10
  dakikada giriş yeter. Değişince diğer oturumlar (web mağazası da) kapanır ve "Şifren değişti" bildirimi gider.
- Google, Apple ve e-postayla girenlerden şifre istenmez.
- Sunucu şifreyi kaydedemezse kişi "Şimdilik geç" ile uygulamaya girer; bir sonraki SMS girişinde yeniden sorulur.

## Yeni telefondan girişte neden ek SMS yok

Şifreyle giriş, tanınmayan telefonda da kod istemez: istek SMS beklememekti, telefonunu değiştiren ya da numarasına
ulaşamayan kişi de girebilsin. Onun yerine deneme sınırları sıkıdır, tek cihaz kuralı eski telefonu kapatır ve hesaba
"Hesabına yeni bir telefondan giriş yapıldı" bildirimi gider; içinde ne yapılacağı yazar. Bildirim yeni
girişin kapattığı eski telefona da gelir (`push.mjs`, son bir gün).

Şifreyle açılan oturum **hesabı taşıyamaz**: numara ya da e-posta değiştirmek, hesabı silmek ve eski şifreyi yazmadan
şifre değiştirmek için SMS koduyla, Google, Apple ya da e-postayla girilmiş olmalı (`sessions.by_password`, 403
`reauth_required`). Şifresini öğrenen biri girse bile sahibi SMS koduyla hesabını geri alır.

## Hesabına giremeyene telefonla giriş tanımlamak (`server/api/phone-login.mjs`)

Telefonuna format atan kişi Google adresini hatırlamıyorsa hesabına giremez; Google, Apple ya da e-postayla açılan hesaba
numarayla da girilmez (numara orada yalnız doğrulanmış işaretidir). Çözüm yönetim panelinde, **Kullanıcılar › Kişi kartı ›
Hesap ve güvenlik › Giriş** (1 Ocak 2027, sahiplerin isteği):

- **Hangi adresle girdiği** yazar. Süper yönetici tam görür, öbürleri gizli (`ki•••4@gmail.com`).
- **Telefon tanımla** (yalnız Süper yönetici; `POST /api/admin/users/phone-login` `{id, phone, reason}`): kişi 7 gün içinde
  giriş ekranında o numarayı yazıp SMS kodunu girince bu hesaba girer, şifresini belirler, eski telefonun oturumu kapanır.
  Numara ancak o anda hesaba yazılır ve kalıcı giriş yolu olur. Google girişi de durur.
- Başka hesabın numarası, kod gitmeyen ülke ve mağaza inceleme numarası kabul edilmez. Yeni numara bekleyenin yerine geçer.
- Denetim kaydına gerekçe ve gizlenmiş numara yazılır (`phone_login_grant`); hesaba güvenlik bildirimi gider.
- Tablo: `phone_logins` (359). Test: `server/api/test/phone-login-grant.test.mjs`.

## Güvenlik (`server/api/password.mjs`)

- Yalnız özet saklanır: `user_passwords` (316), her şifreye ayrı tuzlu scrypt (N=32768, r=8, p=3). Şifre ve özeti
  günlükte, cevaplarda, panelde, veri kopyasında ve hata mesajında yoktur. Hesap silinince satır da silinir.
- 8–64 karakter. Yalnız rakam, sıralı ya da çok bilinen şifre, kendi ID'si, numarası ya da adı kabul edilmez.
- Yanlış deneme: bir ID ya da numara için bağlantı başına 15 dakikada 10, her yerden toplam günde 50; bir bağlantıdan ne
  denenirse denensin saatte 60. Hesabın daha önce açık olduğu telefonun kendi sayacı vardır (15 dakikada 10, günde 50), yabancıların
  denemeleri onu kilitlemez. SMS kodu sayaçları ayrıdır: kodla giriş hep açık kalır.
- Olmayan ID, şifresiz hesap ve yanlış şifre aynı cevabı aynı işten sonra alır.
- Yasak, emülatör engeli, tek cihaz ve oturum kuralları öbür girişlerle aynı yoldan geçer (`auth.mjs` `signedIn`).
- Mağaza inceleme numarasından şifre istenmez.

## Eski sürümler

Uygulama düğmeyi `GET /api/config` `signIn.password` doğruysa gösterir; eski sunucuda görünmez. Eski uygulama yeni
alanları (`needsPassword`, `hasPassword`) okumaz, SMS ile girmeye devam eder.

Testler: `server/api/test/password.test.mjs`, `app/tests/password-rules.test.ts`.
