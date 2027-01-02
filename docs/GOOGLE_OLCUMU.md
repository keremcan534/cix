# Google ölçümü (Firebase Analytics, Android)

Sahip, 2 Ocak 2027: Google Ads, ödeme yapan kullanıcıyı öğrensin. İzin veren kişinin adımları Google Analytics for
Firebase ile bildirilir; Google Ads bu olayları oradan içe aktarır. iPhone'da ve web'de yok. Firebase projesi bildirimlerin
kullandığı mevcut proje (`similar-club`); Analytics 2 Ocak 2027'de açıldı. TikTok ölçümü ayrıdır ve değişmedi
([`REKLAM_OLCUMU.md`](REKLAM_OLCUMU.md)).

## Ne gider

| Olay | Ne zaman | Yinelenme |
|---|---|---|
| `sign_up` | sunucu hesabın o anda açıldığını söyleyince | hesap başına bir |
| `room_join` | odanın ses bağlantısı kurulunca | katılım başına bir; kendiliğinden yeniden bağlanma sayılmaz |
| `room_10min` | aynı oda oturumunda bağlı geçen süre 600 saniye olunca | oturum başına bir; kopuk süre sayılmaz, küçültülmüş ve arka plandaki oda sayılır |
| `gift_sent` | sunucu hediyeyi kesinleştirince; `gift_kind`: `paid` / `free` (çanta) | işlem başına bir, tekrar cevabı sayılmaz |
| `coin_store_view` | Jeton Yükle'de paketler görününce | ekran açılışı başına bir |
| `begin_checkout` | Play'in ödeme penceresi istenince ya da yeni kart siparişi açılınca | deneme başına bir |
| `sc_first_paid_topup` | hesabın ilk gerçek jeton ödemesi (Play, uygulamada ya da sitede kart) | hesap başına bir, **tutarsız** |

- **Play satışının geliri** yalnız Firebase'in kendi `in_app_purchase` olayından gelir (Firebase – Google Play bağlantısı
  gerekir). Uygulama hiçbir satın alma ya da gelir olayı göndermez: Google elle gönderileni ayıklamaz, aynı satış iki kez
  sayılırdı. Kartla ödemenin tutarı Google'a gitmez; kendi raporumuzdadır ([`ILK_ALICI.md`](ILK_ALICI.md)).
- **İlk ödemeye sunucu karar verir** (`first-topup.mjs`, `first_topup_claims`, göç 363): uygulama rastgele bir numarayla sorar,
  hesap için tek numaraya "evet" denir. Aynı anda iki ödeme, tekrar bildirim, başka telefon ikinci "evet" almaz. Kaybolan
  cevap aynı numarayla yeniden sorulur. İzinden önce yapılan, 7 günden eski ve iade edilmiş ilk ödeme söylenmez. Test ödemesi
  ve Coins Bank yüklemesi ödeme sayılmaz. Jeton teslimi bunu beklemez.
- **Gönderilmeyenler:** ad, telefon, e-posta, kullanıcı numarası, oda, mesaj, ses, cinsiyet, yaş, kart, ödeme numarası.
- **SDK'nın kendiliğinden gönderdikleri:** ilk açılış, oturum, güncelleme, bildirim alındı/açıldı (yazısı değil), Play satın
  alması; reklam kimliği, kendi rastgele kimliği, cihaz modeli, Android sürümü, dil, ülke, Play yükleme kaynağı. Ekran adları kapalı.

## İzin

- Giriş ekranında işaretsiz, isteğe bağlı kutu; sonradan Ayarlar › Yasal bilgiler › **Google ölçümü**. Telefona aittir.
- İzne kadar her şey kapalı (`AndroidManifest.xml`). İzinden önce olan hiçbir şey sonradan gönderilmez; odadayken verilen
  izinde süre o andan sayılır. Geri alınınca toplama durur, telefondaki ölçüm kaydı ve rastgele kimlik silinir.
- Kişiye özel reklam izni her zaman kapalıdır.
- Yalnız izin verenler görünür: Google'daki sayı gerçek sayıdan azdır. Doğru sayı kendi raporumuzdadır.
- Eski kullanıcı izin verince Firebase ona da `first_open` yazar: `first_open` Google Ads'e dönüşüm olarak alınmamalı.

## DebugView ile bakmak

`adb shell setprop debug.firebase.analytics.app com.similarclub.app`, uygulamayı yeniden aç, Ayarlar'dan izin ver; Firebase ›
Analytics › DebugView. Kapatmak: aynı komut, sonuna `.none.`. DebugView olayları raporlara ve Google Ads'e girmez.

## Kapatmak

Uygulamadan: `modules/similar-google-measure` çıkarılan sürüm. Hemen: Firebase'de Analytics bağlantısını kapatmak. Sunucu ucu
tek başına zararsızdır.

## Kod

`app/modules/similar-google-measure` (Kotlin), `app/src/lib/google-measure-core.ts` (kurallar), `google-measure.ts`,
`app/src/components/google-consent.tsx`, `server/api/first-topup.mjs`. Testler: `app/tests/google-measure.test.ts`,
`server/api/test/first-topup.test.mjs`. `firebase-analytics`, bildirimlerin `firebase-messaging` sürümüyle birlikte yükseltilir.
Reklam kimliği izni (`AD_ID`) bugün TikTok anahtarlı derlemede kalır (`plugins/with-ad-measure.js`); o anahtar kaldırılırsa
Google ölçümü için ayrıca bırakılmalı.
