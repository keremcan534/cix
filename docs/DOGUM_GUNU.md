# Doğum günü kutlaması

Sahiplerin isteği (6 Aralık 2026): profilinde doğum tarihi olan herkese, kadın erkek fark etmeksizin, doğum gününde
otomatik kutlama ve hediyeler.

## Ne olur

- **Ne zaman:** Türkiye saatiyle doğum günü başlayınca (00.00'dan sonraki ilk birkaç dakikada; sunucu 5 dakikada bir
  bakar). 29 Şubat doğumlular artık olmayan yıllarda 28 Şubat'ta kutlanır.
- **Kutlama mesajı:** SimilarClub Sistem'den, telefona bildirim olarak da düşer. Yeni uygulamada kadın ya da erkek
  tasarımlı bir kutlama kartıyla görünür; eski uygulama aynı mesajı Similar Ekibi ödül kartı olarak gösterir.
- **Çantam'a hediyeler:** doğum günü çerçevesi ve doğum günü sohbet balonu. Kadına pembe/gül altını tasarım, erkeğe ve
  cinsiyetini seçmemiş olana lacivert/altın tasarım. Kişi Çantam'dan takar.
- **Odalarda:** o gün odaya girişi renkli bir satırla görünür: "🎂 Ayşe odaya girdi · Bugün doğum günü! 🎉". Rütbe
  karşılaması olan kişinin karşılamasının sonuna eklenir.
- **Süre:** hediyeler ertesi gün 00.00'da Çantam'dan kalkar; giriş satırı da o gün biter.
- **Yılda bir kez:** sunucu kimi hangi yıl kutladığını tutar. Doğum tarihi bir kez girilir; destek sonradan düzeltse
  bile aynı yıl ikinci kez verilmez.
- **Satılmaz:** bu dört eşya mağazada görünmez, satın alınamaz; panelde açılsa bile satışa çıkmaz.
- Para hareketi yok.

## Panel

- **Kullanıcılar › Kutlamalar › Doğum günü kutlaması** (ayar): aç/kapat, mesajın başlığı ve metni (`{ad}` kişinin adı
  olur; şans oyunu sözü yazılamaz).
- **Kullanıcılar › Kutlamalar › Doğum günleri** (sayfa): açık mı, tasarımlar, seçilen günde kimlerin kutlandığı
  (uygulama ID'siyle) ve bugün sırada bekleyen sayısı.
- Başlangıçta **kapalı** gelir; personel panelden açar.

## Eski uygulamalar

Mesaj eski uygulamada da görünür. Çerçeve ve balonun çizimi yeni uygulamada olduğu için eski uygulama bunları çizmez
(kişinin yüzü çerçevesiz görünür); giriş satırı eski uygulamada düz "odaya girdi" olarak kalır.

## Teknik

`server/api/birthday.mjs`, `birthday-rules.mjs`, migration `228_birthday.sql`; uygulama: `data/catalog.ts` (`gift`),
`data/frame-art.ts`, `data/bubbles.ts`, `lib/room-entrance.ts` `birthdayArrivalLine`, `components/team-inbox.tsx`.
Çizimler yerel Codex ile yapıldı (`gorseller/dogum-gunu`).
