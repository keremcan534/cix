# Reklam ödemeleri

Sahipler, 28 Aralık 2026: yönetim panelinin ana sayfasında reklam ödemelerini gösteren bir kutu, tıklayınca ayrıntısı.
Kod paneldedir (cixcontrol: `server/ads.ts`, `server/ads-tiktok.ts`, `web/pages/ad-payments.js`); bu depo yalnız anahtarı
taşır. İlk platform TikTok; Meta aynı yapıya eklenir.

Panel yalnız okur: bakiye yüklemez, reklam açmaz, kapatmaz, bütçe değiştirmez. Gidere ve kasaya kayıt yazmaz: yüklenen para
ile harcanan para aynı paradır, ikisi toplanmaz.

## Sahibin yapacakları (bir kez)

1. <https://business-api.tiktok.com> › reklam hesabını açan TikTok hesabıyla girin, geliştirici kaydı açın, sonra
   **Create an App**. İzinler (Scope of permission): **Read Ad Account Information**, **Read Business Center**, **Ad Account Balance and
   Transaction**, **Consolidated Report**. Başka izin seçmeyin. Dönüş adresi (Advertiser redirect URL):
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
| `/report/integrated/get/` | Kampanyaların günlük harcaması (silinenler dahil) |

- Kullanılabilir bakiye ve hareketler Business Center'dan gelir; izni verenin orada yönetici ve finans yetkilisi olması
  gerekir. Hesap Business Center'a bağlı değilse yalnız toplam bakiye ve harcama görünür, panel eksiği yazar.
- Okunamayan bilgi 0 değil "—" görünür. Yanıt 5 dakika saklanır, **Yenile** yeniden okur.
- Günler reklam hesabının saatiyledir. TL karşılığı panelin kendi kuruyla, yoksa TCMB kuruyladır.
- Gerçek hesapla henüz denenmedi (28 Aralık 2026): panel TikTok'un resmî belgesine göre yazıldı ve deneme sunucusuyla
  sınandı. Anahtar girilince rakamlar Reklam Yöneticisi ile bir kez karşılaştırılmalı.
