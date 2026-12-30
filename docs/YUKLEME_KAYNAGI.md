# Yükleme kaynağı: reklamdan gelenlerin harcaması

Sahipler, 30 Aralık 2026: "reklamlardan gelip yükleyenlerin harcamasını gösteren bir sistem". Yeni üyenin uygulamayı
nereden yüklediği üyelikte bir kez yazılır; panel, reklamdan gelenlerin ne harcadığını reklam giderinin yanında gösterir.

**Bugünkü durum: yayında değil.** Gizlilik metni sitede (30 Aralık 2026). Sırada sunucu ve panel, sonra yeni mağaza
sürümü.

## Nasıl çalışır

1. Kişi Google Play'den yükler. Play, yüklemenin geldiği bağlantının bilgisini uygulamaya verir (davet kodu da böyle gelir).
2. Sunucu yeni hesap açınca (`isNew`) uygulama bu bilgiyi bir kez kendi sunucumuza yollar. Gidemezse sonraki açılışta
   yeniden dener, 48 saat sonra vazgeçer.
3. Sunucu bilgiden yalnız kaynağı çıkarır ve yazar; geri kalanı atar.

| Kaynak | Ne zaman |
| --- | --- |
| Google reklamı | Google'ın reklam işareti varsa (`gclid`, `gbraid`, `wbraid`, `gad_source`) ya da `utm_source=google` ücretli bağlantıysa |
| TikTok reklamı | TikTok'un işareti (`ttclid`) ya da `utm_source=tiktok` ücretli bağlantıysa |
| Davet bağlantısı | Bağlantıda davet kodu (`kod`) varsa |
| Google Play, reklam işareti yok | Play'in kendisi; reklam işareti gelmemiş |
| Başka bağlantı | Başka bir `utm_source` (ör. profildeki bağlantı); adı yazılır |
| iPhone | Apple böyle bir bilgi vermez |
| Bilinmiyor | Eski sürüm, web üyeliği ya da Play hiçbir şey vermemiş |

- Yalnız reklamın kendi işareti reklam sayılır. Kaynağı bilinmeyen hiçbir zaman reklama eklenmez.
- **Eski üyeler yazılmaz:** 48 saatten eski hesap kabul edilmez. Sayım yeni sürümle başlar.
- **Kampanya**, ağ adını ya da numarasını gönderirse yazılır. Google, yükleme kampanyalarında tıklama numarasından
  kampanyanın bulunmasına izin vermez (Google Ads API, `click_view`, 30 Aralık 2026'da okundu).
- **TikTok'un ne gönderdiği doğrulanmadı.** İlk gerçek yüklemelerden sonra panelde "Başka bağlantı" ve "Bilinmiyor"
  satırlarına bakılmalı: tanınmayan bir ağın gönderdiği alanların adları (değerleri değil) orada görünür. TikTok işaret
  göndermiyorsa kesin sayım için AppsFlyer / Adjust gibi bir ölçüm hizmeti gerekir; o zamana kadar tahmin kalır
  ([`REKLAM_ODEMELERI.md`](REKLAM_ODEMELERI.md)).

## Panelde

- **Muhasebe › Reklam ödemeleri › Reklamdan gelenlerin harcaması:** gelen üye, jeton alan, toplam ve üye başına harcama,
  reklam gideri, 1 TL reklama dönen; altında bütün kaynaklar yan yana, ilk 7 ve 30 günün harcamasıyla.
- **Kişi kartı › Hesap ve güvenlik › Nereden geldi.**
- Seçilen tarihlerde **üye olanların** bugüne kadar ödediği para sayılır: mağaza, web ve Coins Bank; mağaza payı
  düşülmeden, iade ve deneme satışları hariç. Yarım kalan kayıt, telefonunda daha eski hesabı olan, silinen, ekip ve test
  hesapları sayılmaz (tahminle aynı kurallar).
- Gider, kaydın başladığı günden sayılır; öncekinin getirdiği kişiler ayırt edilemez.

## Kişisel veri

`user_install_source` (göç 344): hesap, kaynak, bağlantının adı, kampanya, gün. Tıklama numarası, reklam kimliği ve ham
bilgi **saklanmaz**; reklam ağlarına hiçbir şey gitmez (TikTok'a giden ayrı ve izinli ölçüm: [`REKLAM_OLCUMU.md`](REKLAM_OLCUMU.md)).
Kişinin veri kopyasında (`privacy.installSource`) bulunur, hesap silinince silinir. Kaynak telefonun sözüdür: ödül, fiyat
ya da hak buna bakmaz.

### Gizlilik Politikası maddesi

30 Aralık 2026'da sahibin onayıyla sitede (`/tr/privacy`, `/en/privacy`, sürüm 1.1), 2. bölümde. Avukat görmedi. Kaynağı
`docs/yasal/`:

> - Yükleme kaynağı (yalnız Android): Üye olduğunuzda, uygulamayı nereden yüklediğinizi (ör. bir reklam, davet bağlantısı
>   veya Google Play) ve varsa kampanyanın adını, Google Play'in uygulamaya verdiği bilgiden kaydederiz. Bunu reklamlarımızın
>   sonucunu toplu olarak ölçmek için kullanırız; meşru menfaat. Bu kaydı reklam ağlarıyla paylaşmayız; izninize bağlı TikTok
>   ölçümü 4. bölümdedir. Hesabınız silinince silinir.

> - Install source (Android only): when you sign up, we record where you installed the app from (for example an ad, an
>   invite link or Google Play) and the campaign name if there is one, from the information Google Play gives the app. We use
>   it to measure the overall results of our ads; legitimate interests. We do not share this record with ad networks; the
>   TikTok measurement that depends on your permission is described in section 4. It is deleted with your account.

4. bölümdeki "reklam takip SDK'sı yoktur" cümlesi aynı gün TikTok ölçümünün izinli bildirimiyle değişti
([`REKLAM_OLCUMU.md`](REKLAM_OLCUMU.md), 5. adım).

Play Console › **Veri güvenliği**: "Uygulama etkileşimleri" satırının amaçlarına **Analiz** ve **Reklam veya pazarlama**
eklenir; toplanır: Evet, paylaşılır: bu kayıt için Hayır (TikTok ölçümü açıksa o satır zaten Evet).

## Kod

- `server/api/install-source.mjs` (uçlar ve rapor), `install-source-rules.mjs` (kaynağın okunması), testi
  `test/install-source.test.mjs`.
- `app/src/lib/install-source-core.ts` (kurallar), `install-source.ts` (telefon), testi `app/tests/install-source.test.ts`.
- Panel: `server/ads-sources.ts`, `web/ad-sources.js`, testi `tests/yukleme-kaynagi.test.ts`.

Denenmeyen: Google Play'den gerçek yükleme. Yerelden kurulan APK'ya Play kaynak vermez; ilk gerçek deneme Play'in iç test
kanalıyla yapılır.
