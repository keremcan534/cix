# Reklam ödemeleri

Sahipler, 28 Aralık 2026: yönetim panelinin ana sayfasında reklam ödemelerini gösteren bir kutu, tıklayınca ayrıntısı.
Aynı kutu ve sayfa reklamın kazandırdıklarını da gösterir (gösterim, yükleme, satın alma oranı…).
Kod paneldedir (cixcontrol: `server/ads.ts`, `server/ads-tiktok.ts`, `server/ads-results.ts`, `web/pages/ad-payments.js`);
bu depo anahtarı taşır ve tahminin sayılarını verir (`server/api/ad-cohort.mjs`). İlk platform TikTok, ikincisi Google Ads (aşağıda); Meta aynı yapıya eklenir.

Panel yalnız okur: bakiye yüklemez, reklam açmaz, kapatmaz, bütçe değiştirmez. Gidere ve kasaya kayıt yazmaz: yüklenen para
ile harcanan para aynı paradır, ikisi toplanmaz.

## Sahibin yapacakları (bir kez)

1. <https://business-api.tiktok.com> › reklam hesabını açan TikTok hesabıyla girin, geliştirici kaydı açın, sonra
   **Create an App**. İzinler (Scope of permission): **Read Ad Account Information**, **Read Business Center**, **Ad Account Balance and
   Transaction**, **Read Ad Groups**, **Consolidated Report**. Başka izin seçmeyin. Dönüş adresi (Advertiser redirect URL):
   `https://similarclub.online/`. TikTok'un incelemesi 2–3 iş günü sürebilir.
2. Onaylanınca uygulamanın sayfasındaki **Advertiser authorization URL** adresini açın, reklam hesabını seçip izin verin.
   Açılan sayfanın adresinde `auth_code=` sonrasındaki yazıyı (varsa `&` işaretine kadar) kopyalayın. Kod 1 saat geçer ve
   bir kez kullanılır.
3. Kendi bilgisayarınızda PowerShell'de aşağıdakini çalıştırın. App ID, Secret ve kodu sorar; anahtarı ekrana yazmadan
   panoya koyar, reklam hesabının numarasını gösterir.

   ```powershell
   & {
     $id = Read-Host 'App ID'
     $gizli = Read-Host 'Secret' -AsSecureString
     $kod = Read-Host 'auth_code' -AsSecureString
     $ac = { param($s) (New-Object System.Net.NetworkCredential('', $s)).Password }
     $govde = @{ app_id = $id.Trim(); secret = (& $ac $gizli).Trim(); auth_code = (& $ac $kod).Trim() } | ConvertTo-Json
     $y = Invoke-RestMethod -Method Post -ContentType 'application/json' -Body $govde -Uri 'https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/'
     if ($y.code -ne 0) { "Olmadı: $($y.message)"; return }
     Set-Clipboard -Value $y.data.access_token
     "Anahtar panoda. Reklam hesabı numarası: $($y.data.advertiser_ids -join ', ')"
   }
   ```

4. GitHub › cix › **Settings › Secrets and variables › Actions › New repository secret**: `TIKTOK_ADS_TOKEN` (panodaki
   anahtar) ve `TIKTOK_ADVERTISER_ID` (reklam hesabının numarası; Reklam Yöneticisi'nde hesap adının altında da yazar).
5. **Actions › Server › Run workflow** (varsayılan dalda). Bitince kutu dolar.

Anahtarı sohbete, belgeye ya da e-postaya yazmayın. Süresi dolmaz; sızarsa TikTok'ta uygulamanın iznini kaldırın. TikTok'un
"Ad Account Balance and Transaction" izni Business Center'da para aktarmayı da kapsar; TikTok bunun yalnız okuyanını
vermiyor. Panelin kodu para aktaran adresi hiç çağırmaz, ama anahtarı bu yüzden banka şifresi gibi saklayın.

## Ne okunur

| TikTok ucu (yalnız GET) | Ne |
|---|---|
| `/advertiser/info/` | Hesabın adı, para birimi, saati, toplam bakiyesi, bağlı olduğu Business Center |
| `/advertiser/balance/get/` | Kullanılabilir bakiye, bekletilen, vergi, reklam kredisi |
| `/bc/account/transaction/get/` | Yükleme, iade, kredi ve vergi hareketleri |
| `/report/integrated/get/` | Kampanyaların günlük harcaması; videoların günlük gösterimi, tıklaması, yüklemesi, kaydı (silinenler dahil) |
| `/adgroup/get/` | Reklamın kime (cinsiyet, yaş, ülke, telefon) ve ne zaman gösterildiği |

- Kullanılabilir bakiye ve hareketler Business Center'dan gelir; izni verenin orada yönetici ve finans yetkilisi olması
  gerekir. Hesap Business Center'a bağlı değilse yalnız toplam bakiye ve harcama görünür, panel eksiği yazar.
- Okunamayan bilgi 0 değil "—" görünür. Yanıt 5 dakika saklanır, **Yenile** yeniden okur.
- Günler reklam hesabının saatiyledir. TL karşılığı panelin kendi kuruyla, yoksa TCMB kuruyladır.
- Gerçek hesapla henüz denenmedi (28 Aralık 2026): panel TikTok'un resmî belgesine göre yazıldı ve deneme sunucusuyla
  sınandı. Anahtar girilince rakamlar Reklam Yöneticisi ile bir kez karşılaştırılmalı.

## Reklamın kazandırdıkları

Sahipler, 28 Aralık 2026: gösterim, yükleme, gelenlerin satın alma oranı; "bunu biz eşleştirebiliriz, kendimiz ekstra bir
şey yapmadan". Uygulamaya olay eklenmedi, TikTok'a yeni veri gitmez.

- **Ölçülen (TikTok):** gösterim, tıklama, yükleme, kayıt; gün, kampanya ve videoya göre. TikTok yüklemeyi ve kaydı yalnız
  reklam ölçümüne izin veren Android kullanıcılarında sayar (`REKLAM_OLCUMU.md`), gerçek sayı daha yüksek olabilir.
- **Tahmin (kendi kayıtlarımız):** kimin reklamdan geldiği bilinmez. Hedef kitle ve saatler reklamdan alınır; o saatlerde
  açılan, hedefe uyan, davetsiz, telefonunda daha eski hesap olmayan yeni kişiler sayılır. Reklamsız en yakın önceki
  haftanın aynı gün ve saatleri "olağan" sayılır ve çıkarılır; kalan reklamın payıdır, eksi çıkarsa 0. Önceki hafta o günkü
  haliyle okunur: iki tarafın da geri dönmek ve satın almak için aynı süresi olur.
- Ülke uygulamada yalnız isteyenin yazdığı bir bilgidir, telefon türü de bazen bilinmez: başka ülke ya da başka telefon
  yazan çıkar, bilinmeyen kalır. İl hedefi sayılamaz; o zaman tahmin yapılmaz ve sebebi yazar.
- Aynı haftadaki başka bir etki (duyuru, etkinlik, tatil) de "reklamın payı"na karışır; az kişide oran oynaktır, bu yüzden
  kişi sayısıyla yazılır. Yılbaşı haftası buna örnektir.
- Gelir jeton satışıdır (mağazalar, web, Coins Bank), mağaza payı düşülmeden; iade ve deneme satışları sayılmaz.
- Kimin hangi reklamdan geldiği yeni sürümle kaydedilir ve ayrı kartta gösterilir: [`YUKLEME_KAYNAGI.md`](YUKLEME_KAYNAGI.md).
  Bu tahmin onunla toplanmaz.

`GET /api/admin/ads/cohort?targets=[…]&windows=…&weeks=N` salt okunur, yalnız toplam sayı verir; ad ya da kimlik vermez.

## Google Ads (29 Aralık 2026)

Ana panelde ayrı bir kutu (**Google Ads · dönem harcaması**) ve Reklam ödemeleri sayfasında ayrı bir sekme: dönemin ve
bugünün harcaması, gösterim, tıklama, yükleme, yükleme başına maliyet; gün gün ve kampanyaya göre. Rakamlar Google'ın
kendi saydığıdır.

**Yeni anahtar yok.** Sunucu, Google Play için zaten kullandığı hizmet hesabıyla (`GOOGLE_SERVICE_ACCOUNT`) okur. Sahip bir
kez şunları yapar; panel hangi adımda kalındığını ve hizmet hesabının adresini kendisi yazar:

1. **Google Cloud** → panelin yazdığı proje → **Google Ads API** → **Etkinleştir**.
2. Aynı projede **Google Ads API genel bakış** (console.cloud.google.com/google/ads-apis/overview) → **Explorer** erişimi
   için başvur. Onay çoğu zaman kendiliğinden gelir. (Ayrı geliştirici anahtarı Eylül 2026'da kalktı.)
3. **Google Ads** → **Yönetici › Erişim ve güvenlik** → **+** → hizmet hesabının adresini en düşük yetkiyle (varsa salt
   okunur) ekle.

Hesap numarası koddadır (`server/api/google-ads.mjs`); başka hesap için sunucunun `.env` dosyasına
`GOOGLE_ADS_CUSTOMER_ID`.

`GET /api/admin/ads/google?from=YYYY-MM-DD` salt okunur: yalnız Google'ın rapor adresini (`googleAds:search`) çağırır.

**Olmayanlar:** Google, kartla ödeyen hesabın bakiyesini ve ödemelerini vermez. Gelenlerin üyeliği ve harcaması kendi
kaydımızdandır ([`YUKLEME_KAYNAGI.md`](YUKLEME_KAYNAGI.md)). TikTok sekmesindeki tahmin, aynı günlerde Google reklamı da sürüyorsa onun getirdiklerini de içerir.
