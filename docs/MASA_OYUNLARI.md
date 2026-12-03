# Oyun masası (Okey, Pişti, Batak)

2 Aralık 2026, sahiplerin isteği: odada şık, basit masa oyunları. **Ücretsizdir:** jeton, elmas, ödül, sıralama ve
kayıtlı puan yoktur. Puanlar masada kalır, masa kapanınca silinir. Bu yüzden şans oyunu değildir; yine de mağaza
formlarında "oyun var" diye yazılır ([`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md), oyunların beyanı).

## Kullanıcı ne görür

- **Oda menüsü › Oyun masası.** Oda sahibi ve yöneticiler oyunu ve uzunluğunu seçip masayı açar. Odada aynı anda bir masa olur.
- Masa varken mikrofonların üstünde bir **şerit** durur: hangi oyun, kaç kişi, "Sıra sende!". Dokununca masa açılır.
- Masa tam ekrandır, oda arkada sürer: sesler ve müzik kesilmez. Aşağı ok masayı küçültür, koltuk sizde kalır.
- Boş koltuğa odadaki herkes oturur. Oyun başlayınca boş kalanlara **bot** geçer. Süren oyunda botun yerine de oturulur.
- Süre biterse masa o kişinin yerine oynar; üst üste iki kez olursa yerine bot geçer.
- El bitince 9 saniye sonra yeni el dağıtılır; "Hemen devam" beklemez. Masada kimse kalmazsa masa silinir.
- Menüde: nasıl oynanır, masa sesi (yalnız bu telefonda), masadan kalk, masayı kapat.

| Oyun | Kişi | Seçenek | Kural özeti |
| --- | --- | --- | --- |
| Okey | 4 | 3, 5 ya da 10 el | Seri/grup ya da 7 çift. Bitiş 2 puan; çiftle ya da okey atarak 4. Biten taş gösterilir. |
| Pişti | 2, ya da 4 (eşli) | tek el, 51, 101 puan | As ve Vale 1, sinek 2'lisi 2, karo 10'lusu 3, çok kart 3, pişti 10, Vale piştisi 20. |
| Batak | 4 | 3, 5 ya da 11 el | İhaleli: 5–13 söz, en yüksek söyleyen kozu seçer. Söz tutmayan sözü kadar kaybeder. |

## Nasıl çalışır

- **Sunucu dağıtır ve karar verir** (`server/api/tables.mjs`, kurallar `server/api/tables/*.mjs`). Her hamle denetlenir; her
  telefona yalnız kendi elini gösterir. Değiştirilmiş bir uygulama başkasının elini göremez, sırasız oynayamaz.
- Masa `game_tables` tablosunda (migration `199`) oda başına tek satırdır; bir gün dokunulmayan silinir. Hesap silinince
  kişi masalardan çıkarılır. Veri kopyasına girmez: kişisel bir kayıt değil, süren oyunun o anki hali (`my-data-tables.mjs`).
- **Odadaki herkese** yalnız özet gider (açıldı, kişi değişti, başladı, bitti). **Hamleler** yalnız oturanlara ve masası
  açık olanlara gider.
- Aynı anda en çok 150 masa (`TABLES_MAX`). Okey'de en yavaş hamle denemede 7 ms sürdü.
- **Eski uygulamalar** bu paketi ve adresi tanımaz: hiçbir şey görmez, hiçbir şey bozulmaz.
- **Kapatma anahtarı:** Canlı ayarlar › Kapalı özellikler › Oyun masası (`tables`). Yeni masa, oturma ve el durur; süren el
  biter. Yalnız acil durum içindir; incelemede kapatıp sonra açmak için kullanılmaz.

## Uygulama

- `app/src/lib/tables/*`: sunucu cevabının okunması (bozuk ya da tanınmayan cevap "masa yok" sayılır), Okey ıstakası, kartlar.
- `app/src/lib/live/tables.ts`: masanın telefondaki hali. `app/src/components/tables/*`: ekranlar.
- **3 Aralık 2026 tasarımı:** salon arka planı, altın çerçeveli çuha, oyun kapakları, resimli kâğıtlar, ıstaka, kupa ve
  bot yüzleri Codex ile çizildi (`tables/*.webp`); kart simgeleri (kupa, karo, sinek, maça) aynı kaldı.
- **Görseller** (kart simgeleri) `app/scripts/make-table-art.py` ile çizilir (`app/assets/images/tables/`). Yeni bir görsel geldiğinde yalnız
  `app/src/components/tables/art.ts` değişir; istenecekler listesi: depo kökünde `codex-masa-oyunlari-promptu.md`.
- **Sesler** `app/assets/sfx/` (Kenney, CC0; [`VARLIK_KAYNAKLARI.md`](VARLIK_KAYNAKLARI.md)).
- "Animasyonları azalt" ve "Tüm efektleri kapat" ayarlarına uyar.

## Testler

- Sunucu: `server/api/test/tables.test.mjs` (26 test): kurallar, izinler, aynı anda iki hamle, süre, gizli eller, kapatma anahtarı.
- Uygulama: `app/tests/tables.test.ts` (15 test): sunucunun ürettiği her görünüm okunur, bozuk veriler, ıstaka taş kaybettirmez.
- Ekranlar telefon boyunda (390 × 844 ve 360 × 640) tarayıcıda, gerçek kurallarla botlara karşı denendi.
- **Denenmedi:** gerçek telefonda; birkaç gerçek kişiyle LiveKit üzerinden; yük altında (yayından önce `docs/YUK_TESTI.md`
  yöntemiyle 50 ve 150 masa denenmeli).
