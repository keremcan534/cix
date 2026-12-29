# Stripe ile web mağazası

Web mağazası ([`WEB_MAGAZA.md`](WEB_MAGAZA.md)) Stripe'a bağlandı. Alıcı Stripe'ın **kendi ödeme sayfasına**
(Stripe Checkout) gider. Kart bilgisi bizim sunucumuza ve sayfalarımıza hiç gelmez. Yalnız kartla ödeme alınır ve her
ödemede 3D Secure istenir. Kod: `server/api/payments/stripe.mjs`, testler: `server/api/test/web-store-stripe.test.mjs`.

## Sizin yapacaklarınız

### Şimdi: test anahtarıyla deneme

1. **Stripe test ortamını sahiplenin.** 9 Aralık'ta similarclub00@gmail.com adına bir test ortamı (sandbox) açıldı,
   **16 Aralık'ta kendiliğinden silinir.** Gelen e-postadaki bağlantıdan sahiplenin ya da kendi Stripe hesabınızın
   test anahtarlarını kullanın.
2. **GitHub sırları** (`keremcan534/cix` › Settings › Secrets and variables › Actions › New repository secret):
   - `STRIPE_SECRET_KEY`: Stripe › Developers › API keys. En iyisi yalnız şu izinleri olan bir **restricted key**
     (`rk_…`): Checkout Sessions *Write*, PaymentIntents *Read*, Charges *Read*, Refunds *Write*, Disputes *Read*;
     panelin Ana panel › Stripe bakiyesi kutucuğu ve Nakit ve bütçe › Stripe'tan Wise'a geçenler listesi için Balance
     *Read* ve Payouts *Read*.
     Tam yetkili `sk_…` da çalışır.
   - `STRIPE_WEBHOOK_SECRET`: aşağıdaki webhook'u ekleyince Stripe'ın gösterdiği `whsec_…`.
   - **Publishable key (`pk_…`) hiçbir yere girilmez:** ödeme Stripe'ın sayfasında, bizim sayfada kart formu yok.
3. **Webhook** (Stripe › Developers › Webhooks › Add endpoint):
   - Adres: `https://<sunucu>/api/store/webhook/stripe` (bugün `https://130-61-230-94.sslip.io/api/store/webhook/stripe`)
   - Olaylar: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
     `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `charge.refund.updated`,
     `charge.dispute.created`, `charge.dispute.closed`
4. Panel › Web mağazası › Ayarlar › Sağlayıcı: **Stripe (test modu)**. Test kartı `4242 4242 4242 4242` (ileri bir
   tarih, herhangi bir CVC). 3D Secure denemesi için `4000 0027 6000 3184`.

Test anahtarı Stripe'ın test parasıdır: **yalnız test sunucusunda** (bugünkü sunucu) çalışır, gerçek jeton vermez.

### Sonra: gerçek satış

1. **Stripe'ın onayı (en önemli madde, aşağıda "Uygunluk riski").** Hesap açılırken işi açıkça yazın ve onayı yazılı
   alın.
2. Hesap SIMILARCLUB LTD adına, İngiltere hesabı. Ödemeler Wise GBP hesabına gelir. Alıcı TL öder, Stripe GBP'ye
   çevirip yatırır (çevirme ücreti alır).
3. Gerçek anahtar (`rk_live_…` ya da `sk_live_…`) aynı sırra (`STRIPE_SECRET_KEY`) yazılır. Gerçek modda webhook ayrıca
   eklenir, onun `whsec_…`'i `STRIPE_WEBHOOK_SECRET` olur.
4. Sunucu test modundan çıkar (`TEST_MODE = 0`) ve `.env`'e `STORE_PROVIDERS_APPROVED=stripe` yazılır. **Bu satır sizin
   kararınızdır.** Satır yokken gerçek anahtar ödeme alamaz. Diğer onaylar: [`WEB_MAGAZA_YAYIN.md`](WEB_MAGAZA_YAYIN.md).
5. Stripe › Settings › Public details: ekstrede görünen ad (ör. `SIMILARCLUB`), destek e-postası, site adresi.
6. Radar kuralları: önerimiz, Türkiye dışı kartları Stripe'ta da engellemek. Mağaza zaten kart ülkesi izinli listede
   değilse jetonu bekletir.

## Uygunluk riski (Stripe'ın kısıtlı işler listesi)

Kaynak: Stripe'ın İngiltere için kısıtlı ve yasaklı işler listesi, stripe.com/gb/legal/restricted-businesses
(22 Eylül 2026 sürümü).

- **Sanal para / oyun içi para: "kısıtlı" (yasak değil, onay ister).** Listede oyun içi para satışı kısıtlı. Sanal
  dünyayı işleten firmaya istisna tanınıyor; jetonu biz çıkarıyoruz ve yalnız bizde harcanıyor, en güçlü dayanağımız bu.
  Stripe onay vermeyebilir. Onay verirse de "her hizmete özel, değiştirilebilir ya da geri alınabilir" diyor.
- **Yayıncının elması paraya dönüşmesi: en büyük risk.** Listede "içinde parasal değer saklanan" sanal kredi ve kişiden
  kişiye para aktarımı (yasak) var. Alıcının parası jeton → hediye → yayıncının elması → nakit yolunu izliyor. Stripe
  bunu para aktarımı gibi görebilir. Ödemeyi biz yapıyoruz, Stripe üzerinden değil, ama başvuruda açıkça yazılmalı.
  Yazılmazsa hesap sonradan kapatılabilir ve bakiye tutulabilir. İçerik üreticisi platformları da "kısıtlı" listede.
- **Jetonla oynanan oyunlar: yasak.** Ödülü para ya da maddi değer olan şans oyunları ve beceri yarışmaları listede
  **yasak**. Onay yolu da yok. Elmas paraya çevrilebildiği için, jetonla girilip elmas ya da jeton kazanılan her oyun bu
  maddeye girer. Bugün oyunlar kapalı (30 Kasım'da silindi), açılırsa Stripe hesabı riske girer.
- **Yetişkin içerik:** "yetişkin canlı sohbet" yasak. Moderasyonun ve 18+ yaşın bu anlamda olmadığı başvuruda yazılmalı.

**Önerimiz:** Hesabı açarken (ya da stripe.com/gb/contact üzerinden satışla konuşarak) işi olduğu gibi anlatın:
"Sesli sohbet uygulaması, kullanıcı yalnız bizde harcanan jeton alır, yayıncıya hediye eder, yayıncı ajansı
üzerinden kazancını bizden banka havalesiyle alır, satın alınan jetonla oynanan oyun yok." Onayı yazılı alın.
Oyunları Stripe'a sormadan açmayın.

## Nasıl çalışıyor

- Sipariş açılınca Stripe'ta bir Checkout Session açılır: sunucunun fiyatı, TL, sipariş numarası
  (`client_reference_id` ve metadata), en az 31 dakika süre. Aynı sipariş için istek tekrarlansa da tek oturum açılır
  (`Idempotency-Key: checkout:<sipariş no>`).
- **Jeton yalnız Stripe'ın kendi cevabıyla yüklenir.** Bildirim (webhook) imzası doğrulanır: sabit zamanlı karşılaştırma
  yapılır, 5 dakikadan eski bildirim reddedilir. Bildirimin içeriğine güvenilmez, oturum Stripe'tan yeniden okunur.
  "Ödendi" için Stripe'a bir kez daha sorulur. Tutar, para birimi, test/gerçek modu ve kart ülkesi siparişle
  tutmazsa jeton yüklenmez, sipariş bekletilir.
- Aynı bildirim 100 kez gelse de tek yükleme olur. Bildirim kendi kaydımızdan önce gelirse hata dönülür, Stripe
  biraz sonra tekrar gönderir. Bildirim hiç gelmezse dönüş sayfası ve mutabakat işi Stripe'a sorar.
- İade panelden iki kişiyle yapılır, Stripe'a tek istek gider (`refund:<sipariş>`). Stripe panelinden yapılan iade ve
  itiraz (chargeback) da bildirimle gelir, jetonlar Google Play iadesindeki gibi geri alınır. Kısmi iade incelemeye
  düşer.
- Stripe API sürümü sabit: her istek `Stripe-Version: 2026-11-18.endive` ile gider (`STRIPE_VERSION`), hesabın kendi
  varsayılan sürümü ne olursa olsun. Kartla sınırlama `allowed_payment_method_types` ile yapılıyor.
- **Managed Payments kapalı gönderilir** (`managed_payments[enabled]=false`). Yeni Stripe hesaplarında varsayılan açık
  geliyor (Stripe satıcı olarak görünür) ve kartla sınırlamayı reddediyor: 16 Aralık'ta ödeme sayfası bu yüzden
  açılmıyordu. Satıcı biziz; koşullar, makbuz ve iade bizim.

## Stripe'tan Wise'a geçen para ve gerçek kesinti

Stripe biriken parayı kendiliğinden (bugün her pazartesi) Wise GBP hesabına gönderir; panelden para gönderilmez.
`GET /api/admin/store/stripe-money` yalnız okur: son 10 aktarım, içindeki satış, iade ve kesinti, gönderim günü ve her
satışta Stripe'ın gerçekten kestiği tutar (kuruş). Satışın kesintisi `metadata.order_no` ile siparişe, oradan panel
defterindeki `purchase-<no>` satışına bağlanır. Radar ve itiraz ücreti en yakın satışın kuruyla TL'ye çevrilir.

Panel bunu saatte bir okur (`server/stripe-payouts.ts`): aktarımı Wise'daki girişle eşler, 3 günde ulaşmazsa Uyarılar'a
yazar, tahmini kesinti (%5,25) ile gerçeğin farkını satışın gününe ayrı bir satır olarak işler.
