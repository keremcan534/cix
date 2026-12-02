# Panel deposunu başka bir GitHub'a taşımak

**Karar (28 Kasım 2026, sahipler):** panel APK'da görünmediği için aynı depoda kalıyor. Doğrulandı: finans paneli ayrı
bir web sitesi, kodu APK'ya girmez; uygulamanın içindeki eski Yönetim ekranı da yeni APK'nın paketinde yok (Android
paketinde "Canlı ayarlar", "Panel kullanıcıları", "Yönetim sitesi" yazıları geçmiyor). Odadaki oda yönetimi (atma, oda
içi susturma) oda sahibinin ve yöneticilerinin aracı olarak uygulamada kalır. Aşağıdaki adımlar ileride taşımak
istenirse diye duruyor; `FINANCE_REPO` boş kaldıkça kurulum bugünkü depodan alır.

Finans paneli (Finance Control) bugün ayrı bir depoda: `keremcan534/similarclup-finance-control`. Sunucuya her kurulumda
(`.github/workflows/server.yml`, `panel` işi) panelin son hali bu depodan alınıp kurulur; ama yalnız panel deposunun kendi
testleri (`.github/workflows/test.yml`) o commit'te geçtiyse. Testi olmayan ya da kırmızı bir commit'te panel güncellenmez,
sunucudaki panel olduğu gibi çalışır ve `panel` işi sebebiyle kırmızı olur. Artık hangi depodan
alınacağı bir GitHub ayarıdır: depoyu başka bir hesaba ya da kuruluşa taşıyınca kod değişmeden kurulum oradan devam eder.

> **Önemli:** Panel deposu bugün **herkese açık** (public). Para çekme ve ajans ödemelerini onaylayan bir panelin kodu
> herkese açık olmamalı. Taşırken **gizli (private)** yapın. Uygulama deposu (`cix`) da açık; onu da gizli yapmayı düşünün.

## Yol 1 (önerilen): GitHub'ın "Transfer" özelliği

Geçmiş, PR'lar ve ayarlar birlikte taşınır; eski adres bir süre yeni adrese yönlenir.

1. Panel deposunda **Settings › General › Danger Zone › Transfer ownership**. Yeni hesabın ya da kuruluşun adını yazın.
   Yeni hesapta aynı adda bir depo olmamalı.
2. Taşınan depoda **Settings › General › Change visibility › Make private**.
3. `cix` deposunda **Settings › Secrets and variables › Actions**:
   - **Variables** sekmesi › **New repository variable**: ad `FINANCE_REPO`, değer `yenihesap/depo-adi`.
   - **Secrets** sekmesi › **New repository secret**: ad `FINANCE_REPO_TOKEN`. Değer: yeni hesapta açılan bir
     "fine-grained" erişim anahtarı (GitHub › Settings › Developer settings › Personal access tokens › Fine-grained):
     yalnız panel deposu, yetkiler **Contents: Read-only** ve **Actions: Read-only** (kurulum panelin testlerinin geçtiğini
     buradan okur), süresi en çok 1 yıl (bitince yenisini koyun).
4. **Actions › Server › Run workflow** ile bir kurulum başlatın. Kurulum kaydında `panel` işi yeşil olmalı; kırmızıysa
   ilk satırı sebebi söyler ("okunamadı": anahtar ya da depo adı yanlış; "hiç çalışmamış": taşınan depoda Actions
   kapalı ya da `test.yml` yok). Panel o zamana kadar eski haliyle çalışır, kapanmaz.

## Yol 2: yeni boş depo

Taşıma yerine kopya isterseniz: yeni hesapta boş, gizli bir depo açılır, panelin bütün geçmişi oraya gönderilir
(`git clone --mirror` ve `git push --mirror`), sonra yukarıdaki 3. ve 4. adım. Eski depoyu sonra arşivleyin ya da
silin; iki depoda ayrı ayrı değişiklik yapılırsa hangisinin kurulduğu karışır. Bunu Claude da yapabilir: yeni deponun
hesabına Claude GitHub uygulaması kurulduktan sonra.

## Ayarlar

| Ayar | Nerede | Ne yapar |
| --- | --- | --- |
| `FINANCE_REPO` | cix › Actions › Variables | Panelin alındığı depo (`sahip/ad`). Boşsa eski depo. |
| `FINANCE_REF` | cix › Actions › Variables | İsteğe bağlı: hangi commit, etiket ya da dal. Boşsa deponun varsayılan dalı. Hangisi olursa olsun panel yalnız o commit'te kendi testleri geçtiyse kurulur. |
| `FINANCE_REPO_TOKEN` | cix › Actions › Secrets | Depo gizliyse ya da başka hesaptaysa okuma anahtarı (Contents ve Actions: Read-only). |

## Taşıdıktan sonra kontrol

- Panelin adresi (`https://panel.<alan adı>`) ve giriş bilgileri değişmez; panel aynı sunucuda çalışır.
- Panel deposunun kendi ayarları (Actions sırları, dal kuralları, kimlerin erişimi) yeni hesapta yeniden gözden geçirilmeli.
- Claude oturumlarında yeni depo da eklenmeli (oturumun depo listesi), yoksa panel tarafındaki işler (sayfa, yetki
  listesi) yapılamaz.
- Panelde iki adımlı doğrulama herkes için açık kalmalı (`DENETIM.md` › Önemli 6).
