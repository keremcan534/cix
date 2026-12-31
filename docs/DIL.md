# Uygulamanın dili (Türkçe, İngilizce, Azerbaycan Türkçesi)

Ekip kararı (20 Aralık 2026): uygulama her ülkede kendi dilinde açılır, dil desteği yoksa İngilizce açılır; **Türkiye'de
hep Türkçe açılır**.

## Hangi dilde açılır

`app/src/lib/i18n-core.ts` `langOf`, sırayla:

1. Ayarlar › Görünüm ve erişilebilirlik › **Dil**'de seçilen dil (telefonda `dil.txt` dosyasında durur).
2. Türkiye saatinde olan ya da bölgesi Türkiye olan telefon: Türkçe (telefonun dili ne olursa olsun).
3. Azerbaycan saatinde olan ya da bölgesi Azerbaycan olan telefon: Azerbaycan Türkçesi (`az`, ə ile yazılır).
4. Telefonun dillerinden uygulamada olan ilki (Almanya'daki Türkçe telefon Türkçe açılır).
5. İngilizce.

Aynı kural Android'in oda bildirimi (`RoomWords.kt`) ve iPhone'un Canlı Etkinliği (`RoomActivityWidget.swift`) için de
yazılıdır; biri değişirse üçü değişir. Mikrofon, kamera gibi izin pencerelerini telefonun kendisi çizer: yazıları
`app/i18n/native/` içindedir ve telefonun kendi dilini izler.

Dil açılışta belli olur ve uygulama kapanana kadar değişmez. Ayarlar'dan değişince uygulama yeniden başlar.

## Yeni ekran yazarken

**Yazıyı düz Türkçe yaz.** `<Text>Odadan çık</Text>` derlenirken `i18n/plugin.js` (Babel) tarafından sözlükten okunur.
Sonra:

```
cd app
npm run i18n        # sözlükte eksik (+) ve artık kullanılmayan (-) sözler; sunucununkiler de
npm run i18n:same   # programın karşılaştırdığı sözlerin listesi
```

Eksikleri hem `i18n/en.json` hem `i18n/az.json` içine ekle. `tests/i18n.test.ts` eksik bırakmaz.

| Durum | Yazılışı |
| --- | --- |
| Değerli söz | `` `${n} kişi` `` → anahtar `"{0} kişi"` |
| İngilizce çoğul | `"{0} {0\|person\|people}"` |
| Aynı sözün bir dosyada başka anlamı | anahtar `"Açık@@app/ayarlar.tsx"` |
| Programın sakladığı, gönderdiği, karşılaştırdığı söz (şikâyet nedeni, şehir, durum) | `raw('Dolandırıcılık')`; çizerken `shown(neden)` |
| Sunucunun Türkçe okuduğu ürün adı | `turkish(item.name)` |
| Sunucunun hata yazısına bakan kod | `e.message` değil `rawMessage(e)` |
| Türkçe ek ("5'ten", "İstanbul'dasınız") | `lib/tr.ts` işlevleri; öbür dillerde eksiz döner |
| Yazı olmayan söz (lisans, demo verisi, günlük) | `i18n/not-text.json` |

## Sunucu

Sunucu her şeyi Türkçe yazar, veritabanındaki satırlar Türkçe kalır. Uygulama `X-App-Lang: en` ya da `az` gönderirse
yanıttaki sunucu yazıları çıkışta çevrilir (`server/api/i18n.mjs`, sözlük `server/api/i18n/`). **Dil söylemeyen her
uygulama (1.2.7 ve öncesi, panel, site) bugünkü Türkçe yanıtı olduğu gibi alır.** Bildirimler telefonun kaydettiği dilde
gider (`push_tokens.lang`, göç 301). Reddin Türkçesi `errorTr`, cüzdan satırının çevirisi `reasonShown` alanındadır.

## Çevrilmeyenler

- İnsanların yazdıkları: mesaj, oda adı, kural, biyografi.
- Tek kişiye gönderilen duyuru (kişisel olabilir, çeviriye gönderilmez).
- Panel, yasal sayfalar, web mağazası ve yalnız ekibin gördüğü sunucu yazıları.
- Resmin içine çizilmiş yazılar: Cömertlik ve Yankı taşlarının adları. Ana sayfanın dört kısayolu çevrilir: öbür dillerde
  yazısız resmin (`*-yazisiz.webp`) üstüne ad yazılır.

## Yazısı resme çizili görseller

Ana sayfanın dört kısayol kutusu (`app/assets/home/kisayol`) ve Odalar bannerları (`app/assets/banners`) Türkçe yazıyı
resmin içinde taşır. Türkçede bu resimler aynen kullanılır; öbür dillerde `-yazisiz.webp` kopyası çizilir, yazısı üstüne
kodla yazılır (`PLAIN_TILES`, `PLAIN_ART`). Böyle yeni bir resim eklenince yazısız kopyası da eklenir. Panelden yüklenen
banner resmi olduğu gibi görünür.

## Panelde yazılanlar kendiliğinden çevrilir

Ekip panelde yalnız Türkçe yazar; ayrı dil kutusu yoktur. Hediye, mağaza ürünü, oda arka planı, iz türü ve çıkartma paketi
adları, bannerlar, açılış ekranı ve herkese giden duyurular için sunucu 20 saniyede bir yeni yazı arar, İngilizce ve
Azerbaycancasını Claude'a yazdırır ve `auto_words` tablosunda (göç 302) saklar (`server/api/auto-words.mjs`). Çeviri gelene
kadar ya da gelmezse yazı Türkçe görünür. Yazı değişince yeniden çevrilir. Sayısı ya da bağlantısı değişmiş çeviri
kullanılmaz, en çok 5 kez denenir.

- Anahtar destek yapay zekâsınınki (`ANTHROPIC_API_KEY`); harcama onun bütçesinden (Canlı ayarlar) düşer. Anahtar yoksa ya
  da bütçe dolmuşsa yazılar Türkçe kalır.
- 20 Aralık 2026'da yayında olan adlar ve duyurular elle çevrildi: `server/api/i18n/names.json`. Beğenilmeyen bir çeviri de
  buraya yazılarak düzeltilir; bu dosya her zaman önce gelir.
- Adlar kataloğun sürümünü büyütür, açık telefonlar yeni adı kendiliğinden okur.
