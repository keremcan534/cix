# Payoneer ile ödeme

Yayıncıların para çekme talepleri ve onaylı ajans ödemeleri artık şirketin Payoneer hesabından **panelden tek düğmeyle**
gönderilebilir. Payoneer "ödendi" deyince talep kendiliğinden **Ödendi** olur. Kod: `server/api/payoneer.mjs`
(kurallar), `server/api/payoneer-api.mjs` (Payoneer ile konuşan kısım). Testler: `server/api/test/payoneer*.test.mjs`.

Kullanılan Payoneer ürünü: **Mass Payout** (toplu ödeme) API. Para, şirketin Payoneer'deki program bakiyesinden çıkar.
Kişi Payoneer hesabını uygulamadan **bir kez** bağlar. Payoneer kimliğini kendisi doğrular.

## Nasıl çalışır

1. **Yayıncı bağlar.** Uygulama › Para Çek › **Payoneer** › "Payoneer hesabı aç ve bağla" (ya da "Payoneer hesabım var,
   bağla"). Payoneer'in kendi sayfası açılır. Payoneer onaylayınca kişiye "Payoneer hesabın bağlandı" bildirimi gider.
   Ajans sahibi aynı bağlantıyı Gelir › Ajans komisyonu kartından yapar.
2. **Yayıncı ister.** Para Çek'te Payoneer seçili, yalnız elmas miktarı yazılır. IBAN ya da ad yazılmaz.
3. **Yetkili başlatır** (Para çekme › Ödemeye başla). Bu adım değişmedi: kur sabitlenir, kişi kontrol edilir.
4. **Başka bir yetkili gönderir** (Para çekme › **Payoneer ile gönder**). İki kişili onay açıkken başlatan kişi
   gönderemez. Ödendi'deki bütün güvenlik kontrolleri yeniden yapılır: acil durdurma, hesap engeli, kişinin hesap
   kayıtları.
5. **Payoneer öder.** Sunucu Payoneer'e birkaç dakikada bir sorar. Payoneer'in bildirimi gelirse hemen sorar.
   "Ödendi" gelince talep Ödendi olur ve kişiye "Ödemen yapıldı" bildirimi gider. Finans paneline TL tutarı
   başlatılırken sabitlenen kurla yazılır.

Ajans ödemesi aynı yoldan gider: **Onayla** (değişmedi), sonra başka bir yetkili **Payoneer ile gönder**. Ödeme
referansı kendiliğinden `Payoneer sc-ap…` olur.

**Ödeme bilgilerinde Türkçe harf yok, IBAN'da boşluk yok.** Payoneer'e kişinin adı gitmez; yalnız alıcı numarası, tutar
ve "Similar Club payout" gider. Elle ödenen IBAN / Diğer taleplerinde de ad ve hesap Türkçe harfsiz kaydedilir (ı→i,
ş→s, ğ→g, ü→u, ö→o, ç→c, İ→I), IBAN boşluksuz ve büyük harfle. Panelden kopyalanan değer bankanın ya da Payoneer'in
formuna olduğu gibi yapışır. Bu kural eski APK'larla açılan taleplerde de geçerlidir (sunucu yapar).

### Bir şey ters giderse

| Durum | Ne olur | Siz ne yaparsınız |
| --- | --- | --- |
| Payoneer reddetti (ör. bakiye yetmedi) | Para gitmez. Talep "başlatıldı" olarak kalır. Panelde nedeni yazar ve yöneticilere bildirim gider. | Sorunu giderip yeniden **Payoneer ile gönder**, ya da **Reddet** (elmaslar geri döner). |
| Payoneer'den cevap gelmedi | "Payoneer'e gönderiliyor" olarak kalır. Yeniden gönderilemez. | Bekleyin. Durum birkaç dakikada kendiliğinden yenilenir. **Durumu yenile** ile de sorabilirsiniz. Payoneer ödemeyi hiç almadıysa 15 dakika sonra "başarısız" olur ve yeniden gönderilebilir. |
| Yanlış gönderildi, Payoneer henüz ödemedi | — | **Payoneer'de iptal et**. Payoneer iptal ettiğini söyleyince para gitmemiş sayılır. |
| Payoneer gönderimi sürerken | Elle **Ödendi** ve **Reddet** kapalıdır. | Payoneer'in cevabını bekleyin. |

**Aynı ödeme iki kez gitmez.** Her gönderim önce veritabanına yazılır, sonra Payoneer'e sorulur. Payoneer aynı
referansı ikinci kez kabul etmez. İki yetkili aynı anda bassa da Payoneer'e tek ödeme gider.

### Deneme (sandbox)

Payoneer'in deneme ortamı (`PAYONEER_ENV=sandbox`) **yalnız test jetonlu sunucuda** çalışır. Bugünkü sunucu böyledir.
Burada test jetonundan gelen talep başlatılamaz, ama **Payoneer ile gönder** denenebilir. Payoneer'in "ödendi" demesi
yalnız kaydedilir; talep ödenmiş sayılmaz. Denemeden sonra **Reddet** ile elmaslar geri verilir. Ajans ödemeleri test
sunucusunda hiç ödenmediği için denenemez.

Gerçek anahtarlar (`PAYONEER_ENV=live`) yalnız gerçek paralı sunucuda çalışır. Test jetonlu sunucuda Payoneer seçeneği
görünmez.

## Sizin yapacaklarınız

1. **Payoneer'den Mass Payout ve API erişimi isteyin.** Payoneer'deki hesap manager'ınıza ya da Payoneer destek ekibine
   yazın: "Mass Payout programı ve API erişimi (client id, client secret, program id), önce sandbox." Payoneer bunları
   e-postayla verir. İki kişili onayı (dual approval) Payoneer tarafında da istiyorsanız aynı yazıda isteyin.
2. **GitHub sırları** (`keremcan534/cix` › Settings › Secrets and variables › Actions › New repository secret). Önce
   deneme anahtarlarını girin:

   | Sır | Ne yazılır |
   | --- | --- |
   | `PAYONEER_ENV` | `sandbox` (deneme). Gerçek parada `live`. |
   | `PAYONEER_PROGRAM_ID` | Payoneer'in verdiği program numarası |
   | `PAYONEER_CLIENT_ID` | API client id |
   | `PAYONEER_CLIENT_SECRET` | API client secret |

   Sonraki birleştirmede kurulum bunları sunucuya yazar. Anahtarları kimseye ve sohbete yazmayın.
3. **Bildirim adresi.** Panel › Jeton ve ödemeler › Para çıkışı › **Payoneer** sayfasında "Bildirim adresi" görünür
   (kurulum adresin anahtarını kendisi üretir). Bu adresi Payoneer Admin Console › Settings › bildirim (IPCN /
   webhook) adresine yapıştırın. Bildirim gelmese de sistem çalışır, yalnız birkaç dakika geç görür.
4. **Açın.** Panel › Jeton ve ödemeler › Para çıkışı › **Payoneer açık / kapalı** › 1. Bu kritik bir ayardır: çift onay
   açıksa ikinci bir yönetici de onaylar.
5. **Deneyin** (test sunucusunda, deneme anahtarlarıyla). Yeni APK'li bir telefonda Para Çek › Payoneer › bağlayın
   (Payoneer'in deneme sayfasında kayıt olun). Elmas isteyin. Panelde **Payoneer ile gönder** › **Durumu yenile**.
   Sonra **Reddet**.
6. **Gerçek paraya geçiş.** Sunucu gerçek paraya geçtikten sonra (test jetonu kapalı):
   - GitHub sırlarına gerçek anahtarları ve `PAYONEER_ENV=live` yazın.
   - Payoneer program bakiyesine para yükleyin. Bakiye, panelin Payoneer sayfasında görünür.
   - Gerçek Admin Console'a bildirim adresini yeniden yapıştırın.

Payoneer sunucunun IP adresini isterse: `130.61.230.94`.

## Yeni APK gerekir

Payoneer seçeneği ve bağlama kartı yalnız **yeni APK'de** vardır. Eski APK'ler Payoneer'i görmez ve eskisi gibi
IBAN / Diğer ile ister. Ayar kapalıyken yeni APK de eskisi gibi görünür.

## Ayarlar ve adresler

- Canlı ayar: `payoneer_on` (0/1, varsayılan 0). Panelde: Jeton ve ödemeler › Para çıkışı › Payoneer açık / kapalı.
- Panel sayfası: Jeton ve ödemeler › Para çıkışı › Payoneer. Gösterdikleri: bağlantı, program bakiyesi, bağlayan kişi
  sayısı, son gönderimler.
- `.env` (kurulum yazar): `PAYONEER_ENV`, `PAYONEER_PROGRAM_ID`, `PAYONEER_CLIENT_ID`, `PAYONEER_CLIENT_SECRET`,
  `PAYONEER_NOTIFY_KEY` (kendiliğinden üretilir).
- Uçlar: [`SUNUCU.md`](SUNUCU.md) › Payoneer.
