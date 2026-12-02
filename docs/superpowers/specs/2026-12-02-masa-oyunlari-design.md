# Masa oyunları: Okey, Pişti, Batak (2 Aralık 2026, onay bekliyor)

## İstek

Sahipler: uygulamanın içine çok şık, basit oyunlar (okey, kart oyunları); görseller Codex ile, çok lüks. Ayrıca görseli
bozmadan hız.

## Neden dikkat

28–30 Kasım 2026'da bütün yerleşik oyunlar (ücretsiz oda masaları dahil) sahiplerin kararıyla silindi. Bu iş o kararın
yalnız **ücretsiz masa oyunları** kısmını geri alır. Şans oyunu, bahis ve jetonlu oyun geri gelmez.

## Kurallar

- Jeton, elmas, bahis, ödül yok; cüzdana hiç dokunmaz. Kazanan yalnız kupa ve o gecenin puanını görür.
- Kumar havası yok: fiş, zar, para görseli ve sözü yok (`store-words` testleri aynen kalır).
- Mağaza: içerik beyanına yazılır. Gizli açılmaz: yayınlandığı sürümde herkese açıktır. Sunucudaki anahtar yalnız arıza
  içindir.
- Her şeyi sunucu yapar: dağıtma, sıra, hamle kontrolü. Bir oyuncunun eli yalnız ona gider. Seyirci kimsenin elini görmez.
- Eski uygulamalar masayı hiç görmez; cevaplar değişmez.

## Oyunlar

| Oyun | Kişi | Not |
|---|---|---|
| Okey | 4 | Klasik; seri, grup, yedi çift; okeyle bitiş iki kat |
| Pişti | 2 ya da 4 | 4'te eşli; pişti 10, vale piştisi 20 |
| Batak | 4 | İhaleli, kozlu; 11 el |

Sonra (2. sürüm): Tavla, Ludo, Dört Taş, XOX, Renk Kartları (son dördünün kuralları git geçmişinde hazır).

Boş yerlere **Bot** oturur ve "Bot" yazar; tek kişi de oynayabilir. Süre 30 saniye; üç kez oynamayanın yerine bot geçer.

## Nerede

Oda menüsü › Oyun masası. Odada tek masa; sahip ya da yönetici açar, herkes oturur ya da izler. Ses odası sürer. Masa
tam ekran açılır, küçültülünce odada küçük bir "Masa" düğmesi kalır.

## Yollar

1. **Silinen masa altyapısını git'ten geri al, Okey/Pişti/Batak'ı sunucuda yaz (seçilen).** Sıra, süre, engelleme, ayrılma
   kuralları denenmiş ve testli. Eksik: okey yalnız telefonda çalışıyordu, sunucuya taşınır.
2. Hazır oyun şirketi (API oyunları): hızlı ama görünüm bizim olmaz, aylık ücret ve veri paylaşımı var.
3. WebView içinde HTML oyun: daha yavaş, uygulamanın görünümüne uymaz.

## Yük

Eski sürüm her hamlede bütün odaya "masayı yeniden oku" diyordu; 200 kişilik odada her hamle 200 istek demekti. Yeni
sürüm herkese açık durumu pakette yollar; yalnız oturanlar kendi elini okur. Bot hamlesi ek yük getirmez sayılır; yük
testi yayından önce yapılır.

## Görsel

Codex 41 görsel üretir (`codex-masa-oyunlari-promptu.md`); sayılar ve harfler kodla. Claude Opus kodu yazar; aynı dosyaya iki
yazar girmez. Görseller gelene kadar geçici çizimle çalışır.

## Bitti demek için

Kural testleri (bitiş, süre, ayrılma, bot, engel, aynı anda iki hamle, gizli el), telefon boyunda ekran görüntüleri, tam
test takımı, yük testi, belgeler, mağaza beyanı notu.
