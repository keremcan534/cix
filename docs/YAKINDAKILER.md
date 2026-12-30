# Yakındakiler: telefonun yaklaşık konumuna göre

Sahiplerin kararı, 28 Aralık 2026. Keşfet › Yakındakiler artık telefonun **yaklaşık** konumuyla çalışır. İzin vermeyen, eski uygulamayı kullanan ya da konumu bulunamayan kişi eskisi gibi profilindeki şehre göre görür ve görünür.

## Kurallar

- **İzin** yalnız Yakındakiler'de, "Devam et" ya da "Konumu aç"a basınca sorulur. Yalnız yaklaşık konum istenir; arka planda okunmaz.
- **Telefonda yuvarlanır:** gönderilen, bulunulan yaklaşık 5,5 km'lik alanın orta noktasıdır (`app/src/lib/near-cell.ts`). Sunucu geleni yeniden yuvarlar.
- **Görünen yalnız uzaklıktır:** "10 km içi", "20 km", "30 km"… 100'den sonra 50'şer. 10'un altı hiç yazmaz. İkinizden birinin konumu yoksa ve şehriniz aynıysa "50 km içi" yazar (sahipler, 30 Aralık: "Aynı şehir" değil, km). Koordinat kimseye gönderilmez, panelde de görünmez.
- **Uzaklık** kartta, profilde ve Anlar'da aynıdır. İki tarafın da konumu varsa telefona göre, yoksa iki şehre göre.
- **Uzaklık sınırı yok** (sahiplerin kararı, 28 Aralık: Azerbaycan'da da kullanıcı var): uzaktakiler de uzaklığıyla görünür ("1.800 km").
- **Sıra:** önce 50 km'ye kadar olanlar, yakından uzağa; sonra aynı şehirden konumu olmayanlar ("50 km içi"); sonra daha uzaktakiler. Aynı uzaklıkta çevrim içi olan önce. En çok 100 kişi.
- **Kim görünmez:** engel varsa, profilini gizleyip takip etmediğin kişi, silinen hesap. Erkek kadınları, kadın erkekleri görür.
- **Uzaklığımı gizle** (Ayarlar › Keşfet, herkese açık, kapalı başlar): açıkken konum kimse için kullanılmaz; kişi başkalarını yine yakınlığa göre görür.
- **Saklama:** yalnız son konum; 7 gün yenilenmezse silinir. Yakındakileri göster kapanınca, telefonun izni geri alınınca (uygulama açılınca fark eder) ve hesap silinmeye alınınca hemen silinir.
- **Yer bulmaya karşı:** alan en çok 15 dakikada bir ve günde 12 kez değişir. Yine de bulunabilecek en iyi şey 5,5 km'lik alandır, kişinin yeri değil.

## Nerede

| Parça | Dosya |
| --- | --- |
| Sayılar ve hesap | `server/api/nearby-rules.mjs` |
| Uç noktalar, liste, silme | `server/api/nearby.mjs`, göç `338_user_nearby.sql` |
| `near` alanı | `server/api/social.mjs`, `moments.mjs` |
| Telefonun konumu | `app/src/lib/phone-place.native.ts` (yalnız burada okunur) |
| Ne zaman okunur, ne zaman silinir | `app/src/lib/live/nearby-core.ts`, `components/nearby-keeper.tsx` |
| Ekran | `app/src/app/(tabs)/kesfet.tsx`, `ayarlar.tsx` |
| Android'de yalnız yaklaşık izin | `app/plugins/with-coarse-location.js` |

## Panel

- **Kullanıcılar › Yakındakiler:** en çok uzaklık (varsayılan 0: sınır yok).
- **Kapalı özellikler › Yakındakiler (telefon konumu):** kapatılınca herkes şehre göre görür, uygulama izin sormaz ve sunucudaki konumu sildirir.

## Mağaza formları

**Google Play › Uygulama içeriği › Veri güvenliği**

1. Konum › **Yaklaşık konum**: işaretle. Tam konum: işaretleme.
2. Toplanıyor mu: **Evet**. Paylaşılıyor mu: **Hayır**.
3. Geçici olarak mı işleniyor: **Hayır** (7 gün saklanır).
4. Zorunlu mu: **Kullanıcılar bu verinin toplanıp toplanmayacağını seçebilir**.
5. Amaç: yalnız **Uygulama işlevselliği**.

**App Store Connect › Uygulama Gizliliği**

1. Veri türü ekle › Konum › **Yaklaşık Konum** (Coarse Location). Kesin Konum: hayır.
2. Amaç: yalnız **Uygulama İşlevselliği**.
3. Kullanıcının kimliğine bağlı mı: **Evet**.
4. İzleme için kullanılıyor mu: **Hayır**.
