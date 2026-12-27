# Mesaj izni

Sahiplerin isteği (24 Aralık 2026): bir hesap, Coins Bank hesabı gibi özel mesajlarda telefon numarasını yazabilsin ve
mesajlaşması ücretsiz olsun; ama Coins Bank'ın para yetkileri açılmasın.

- **Verdiği iki şey:** özel mesajda (yazılı ve sesli) telefon numarası paylaşmak, herkese ücretsiz mesaj yazmak. Ona da
  "numaranı yazar mısın" denebilir. Ücretsiz mesajdan yayıncı kazanç almaz.
- **Vermediği:** IBAN, bağlantı, sosyal medya hesabı, odada ya da profilde numara, takipsiz fotoğraf, jeton satışı.
  Karşı taraf kendi numarasını yine yazamaz; ona yazan kişinin mesaj ücreti değişmez.
- **Nereden:** Panel › Kişi kartı › Hesap ve güvenlik › Mesaj izni. Yalnız Süper yönetici, gerekçeyle açar ve kapatır; kişinin
  kaydına yazılır (`message_right_on`, `message_right_off`). İzni olanların listesi aynı kartta.
- **Sürüm:** ücretsiz mesaj ve sesli mesajda numara her sürümde çalışır. Yazılı numarayı uygulamanın kendi süzgeci de
  durdurduğu için bu izni bilen sürüm (1.2.9'dan sonraki ilk sürüm) gerekir.
- **Hesap silinince** izin kalkar; kişinin veri kopyasında `messageRightSince` olarak yer alır.

Kod: `server/api/dm-right.mjs`, `users.message_right_at` (migration 329), uygulamada `useSharesNumber` (`lib/live/admin.ts`).
