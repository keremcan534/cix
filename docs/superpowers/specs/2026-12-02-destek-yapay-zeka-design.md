# Destek: genel sorulara yapay zekâ yanıtı (Claude Haiku)

**İstek (sahipler, 2 Aralık 2026):** destek, API kredisiyle en ucuz modelle (Haiku) yanıtlansın. Kredi 200 dolar; harcama
**toplam 190 doları geçmesin, karttan ek ücret çıkmasın.**

## Ne yapar

- Yeni uygulamadan açılan bir talepte, soru geneldeyse ("jeton nasıl yüklenir") birkaç saniye içinde yanıt yazar. Yanıt
  "Yapay zekâ yanıtı" diye etiketlidir (Anthropic kuralı: kullanıcı yapay zekâyla yazıştığını bilmeli).
- Gerisi bugünkü gibi personelin sırasında kalır: fotoğraflı talepler, geri bildirim, güvenlik, şikâyet, itiraz, ceza,
  ajans transferi, oyun sonucu; iade, gelmeyen ödeme, ban, çalınan hesap, yaş, tehdit gibi sözler geçenler (bunlar hiç
  gönderilmez); modelin "personele" dediği her şey; hata, zaman aşımı, sınır doldu.
- Kullanıcı formda "Yalnız yetkili yanıtlasın" seçebilir; sonra da "Yetkiliye aktar" diyebilir.
- Hesapta hiçbir işlem yapamaz: araç, veritabanı okuma ya da yazma yok; yalnız metin üretir.

## Yapmaz

Para, ceza, hesap kararı vermez; kişinin kaydını görmez; fotoğraf okumaz; eski uygulamaların taleplerine dokunmaz.

## Para sınırı (üç kat)

1. **Sunucu:** her çağrıdan önce en kötü durum ücreti bütçeden ayrılır (tek satır, tek `UPDATE`: aynı anda gelen istekler
   sınırı geçemez). Toplam en çok 190 $ (koddaki tavan; panelden yalnız düşürülür), günde en çok 5 $ (panelden 1–20).
   Bittiğinde çağrı yapılmaz, talepler personele kalır. Toplam kendiliğinden sıfırlanmaz.
2. **Sonucu bilinmeyen çağrı** (zaman aşımı) ayrılan ücretin tamamı harcanmış sayılır.
3. **Anthropic hesabı (sahipler):** otomatik yükleme kapalı, çalışma alanı harcama sınırı. Kartı koruyan budur; sunucu
   kartı göremez.

## Yollar (Approaches)

| Yol | Artı / eksi |
| --- | --- |
| **Genel soruya doğrudan yanıt, gerisi personele (seçilen)** | Kullanıcı beklemez; yanlış yanıt riski sınırlandırıldı (aşağıda) |
| Personele taslak | En güvenlisi; kullanıcı yine personeli bekler, personelin işi az azalır |
| Her şeye yanıt | Para ve ceza konusunda yanlış söz verme riski; reddedildi |

## Yanlış yanıta karşı

Yalnız yazılı bilgi metninden yanıtlar; sayılar kodun sabitlerinden gelir. Yanıtta metinde olmayan bir sayı, bağlantı,
telefon, e-posta ya da "iade edildi / yüklendi / banın kalktı" gibi bir söz varsa yanıt atılır, talep personele kalır.
Bir talepte en çok 3 yanıt. Personel yazdıysa yapay zekâ bir daha yazmaz.

## Gizlilik

Gönderilen: talebin metni ve yazışması. Gitmeyen: ad, ID, fotoğraf. Telefon, IBAN, e-posta, bağlantı, uzun numaralar
gönderilmeden önce silinir. Anthropic metni genelde 30 gün içinde siler. Gizlilik metnine eklenir.

## Açma

Kapalı gelir. `ANTHROPIC_API_KEY` GitHub gizlisi + panelde Canlı ayarlar › Destek › "Yapay zekâ yanıtı" = 1.
