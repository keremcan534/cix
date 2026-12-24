# Hesap silme ve 7 gün geri dönüş süresi

Sahiplerin kararı (24 Aralık 2026): "Hesabı sil" hesabı hemen silmez. Hesap **7 gün** bekler; kişi bu sürede aynı hesapla
giriş yaparsa her şey bıraktığı gibi geri gelir. Süre dolunca hesap kalıcı olarak silinir.

Kod: `server/api/account-wait.mjs` (bekletme ve geri alma), `server/api/account-delete.mjs` (istek, süresi dolanları silme,
panelin listesi), `server/api/social.mjs` `eraseAccount` (silinince neler gider), `server/api/auth.mjs` (girişler), göç
`323_account_delete_wait`. Uygulama: `app/src/lib/delete-wait.ts`, `app/src/app/giris/geri-al.tsx`.

## Beklerken

| Konu | Ne olur |
| --- | --- |
| Oturumlar, bildirimler | Hemen kapanır; kişi sesli odadan, görüşmeden, oyun masasından ve Patron koltuğundan çıkar |
| Başkalarının gördüğü | Silinmiş hesap gibidir: profil, arama ve listelerde yok; hediye ve mesaj gönderilemez; eski kayıtlarda adı "Silinmiş hesap" |
| Kendi odası | Dinlenir, kimse açamaz; yöneticileri, üyeleri ve ayarları durur |
| Jeton, elmas, eşya, mesaj, takip, bağ, aile, ajans | Olduğu gibi durur; ajansa ve aileye kendiliğinden bir şey yapılmaz |
| Haftalık bonus, ödenmiş web siparişi | Yine yazılır |
| Numara, e-posta, Google, Apple, telefon | Hesaba bağlı kalır; aynı telefonda yeni hesap açılmak istenirse silinme günü söylenir (409 `device_has_account`, `eraseAt`). Ekip cihazında bekleyen hesap sınıra sayılmaz |

Takipçi **sayıları** bekleyen kişiyi 7 gün boyunca saymaya devam edebilir; listelerde görünmez.

## Geri alma

- **Yeni uygulama** girişte `askRestore: true` gönderir. Sunucu oturum açmaz, 403 `delete_pending` ile silinme gününü ve bir
  günlük, tek kullanımlık anahtarı verir. Ekranda "Hesabın 5 gün sonra silinecek" yazar: **Hesabımı geri al**
  (`POST /api/auth/restore`) ya da **Çıkış yap** (hesap beklemeye devam eder).
- **Eski uygulamada** bu ekran yoktur: giriş yapmak hesabı doğrudan geri getirir.
- İkisinde de SimilarClub Sistem "Hesabını silme isteğin iptal oldu" mesajını yazar.
- Geri aldıktan sonra yeniden silen için 7 gün baştan başlar.
- Askıdaki hesap girişle geri gelmez, süresi işler.

## Süre dolunca

Tarama 5 dakikada bir çalışır; her hesap kendi işleminde, satırı kilitlenip süresi yeniden okunarak silinir. Son anda giriş
yapan kişinin hesabı ya tam geri gelir ya tam silinir. Sonrasında aynı numara yeni ve boş bir hesap açar.

Yöneticinin panelden sildiği hesap beklemez, hemen silinir.

## Apple'daki giriş izni

Apple ile giren kişinin hesabı kalıcı silinince Apple'daki izin de geri alınır (App Store 5.1.1(v)); uygulama iPhone'unda
**Ayarlar › Apple Hesabı › Apple ile giriş** listesinden kalkar. Kod: `server/api/apple-tokens.mjs`, göç `325_apple_tokens`;
açmak için gereken anahtar: [`SUNUCU.md`](SUNUCU.md) "Apple ile giriş".

- **Girişte:** uygulama Apple'ın tek kullanımlık kodunu (`authorizationCode`, 5 dakika geçerli) gönderir; sunucu giriş
  cevabını bekletmeden bunu izin anahtarına (refresh token) çevirir ve şifreli saklar. Her giriş öncekinin yerine geçer.
- **7 gün beklerken** izin durur; hesabını geri alan bir şey fark etmez.
- **Kalıcı silinince** (süre dolunca, ya da yönetici panelden silince) satır kişiden ayrılır, Apple'a iptal hemen sorulur.
- **Apple'a ulaşılamazsa** ya da anahtarımız kabul edilmezse hesap yine silinir; iptal 5 dakika sonra, sonra her seferinde iki
  kat arayla (en çok günde bir) Apple kabul edene kadar denenir. Günlükte `apple revoke <sebep>` yazar.
- **İptal beklerken** aynı Apple hesabıyla yeni hesap açılırsa izin yeni hesaba geçer ve geri alınmaz.
- **İzin saklanmamış hesapta** (kodu göndermeyen eski uygulamayla girilmiş, ya da anahtar girilmeden önce) Apple'a sorulacak
  bir şey yoktur: hesap silinir, kişi uygulamayı iPhone'undaki aynı listeden kendisi kaldırır. Silmek için yakın zamanda
  yeniden giriş gerektiğinden, yeni uygulamada izin çoğunlukla o girişte saklanmış olur.
- İzinler `.p8` dosyasından türetilen anahtarla şifrelenir; veritabanı kopyası tek başına işe yaramaz. `.p8` değişirse eski
  izinler okunamaz: kişinin sonraki girişinde yenilenir, o sırada bekleyen iptal düşer.

## Panel

Kullanıcılar › Hesaplar › **Silinmeyi bekleyenler** (`GET /api/admin/users/deleting`): kim, ne zaman istedi, kaç gün kaldı,
jeton ve elması, sahibi olduğu ajans, reisi olduğu aile, bekleyen çekim talebi. Yalnız okur; ekip isteği geri alamaz.

## Veri ve ayarlar

- `users.erase_at`: silineceği an. Bekleyen hesapta `deleted_at` ve `erase_at` doludur; silinmiş hesapta yalnız `deleted_at`.
  "Girilebilir mi" koşulu tek yerdedir: `core.mjs` `canSignIn`. `users.erase_hold`: beklerken gizlenen ad ve fotoğraf.
- `apple_tokens`: Apple ile giriş izinleri, şifreli. `APPLE_REVOKE_SWEEP_MS` (varsayılan 5 dakika): bekleyen iptallere bakma
  aralığı.
- `ACCOUNT_DELETE_DAYS` (varsayılan 7; 0 eski davranış: hemen siler), `ACCOUNT_ERASE_SWEEP_MS` (varsayılan 5 dakika).
