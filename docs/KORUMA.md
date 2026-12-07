# Koruma

Birinin yanında olduğunu göstermenin yolu. Birine **Koruma Kartı** hediye eden onun koruyucusu olur; sonra ona
gönderdiği hediyeler koruma puanı getirir (İlişki'deki İDP gibi: günün jetonu / 250). En çok puanı olan koruyucu, korunan kişinin profilinde "KORUMA" çerçevesiyle
görünür. Birbirine kart gönderen iki kişi, ikisinin profilinde de birbirini görür.

Sunucu: `server/api/guards.mjs` (yollar ve gece düşüşü), sayılar `guard-rules.mjs`, tablo `090_guards.sql`, puan ölçeği `234_guard_points_scale.sql`.
Uygulama: `app/src/app/koruma/` (Benim Koruma, kurallar), `lib/live/guard.ts`, `lib/guard-core.ts`, profilde ve oda
kişi kartında Koruma alanı (`components/person-showcase.tsx`).

## Kurallar

| Kural | Değer |
| --- | --- |
| Koruma nasıl başlar | Koruma Kartı (`koruma`) hediyesi gidince. Kart sıradan bir hediyedir: jetonu düşer, alana elmas olur. Kartın jetonu da o günün puanına sayılır (2.999 jetonluk kart: 12 puan). |
| Puan | İDP gibi: koruyucunun o kişiye bir Türkiye gününde gönderdiği hediyelerin jetonu toplanır, 250'ye bölünüp yuvarlanır; o günün puanı budur. Gün içindeki her hediye toplamı yeniden yuvarlar. Oda, mesaj, profil, aile, bağ: hepsi sayılır (`gift_events` tetikleyicisi). Başkasının hediyesi saymaz. |
| Gece düşüşü | Her gece 00:00 (Türkiye saati), bir önceki gün en az 6 puanlık (1.500 jeton) hediye yoksa 8 puan düşer. Kartın gönderildiği günün gecesi düşmez. Günde bir kez; sunucu bir geceyi kaçırırsa telafi etmez. |
| Bitirme | Puan 0 olunca koruma kendiliğinden biter, koruyucuya bildirim gider. Ayrıca koruyucu bitirebilir (Benim Koruma › Koruduklarım › uzun bas). Puan sıfırlanır; yeniden kart sıfırdan başlar. Korunan bitiremez. |
| Korumayı kapatmak | Kişi kendi korumasını kapatırsa kimse yeni koruyucusu olamaz (kart 403 döner, jeton düşmez). Olan koruyucular kalır. |
| Profilde görünmek | En çok puanlı koruyucu, puanı 0'dan büyükse ve kişinin eşiğini geçiyorsa. |
| Eşik | Kişinin koyduğu en düşük puan. En çok 200 puan (herkes için aynı; Yankı ile ilgisi yok). Haftada bir değişir. |
| Liste | Benim Koruma'da iki yön ayrı ayrı, puana göre ilk 50. |
| Engel | Engelli kişiler arasında kart gitmez (hediye kuralı). |

Jeton/puan oranı, günlük en az puan, gece düşüşü, eşik ve liste sayıları Canlı ayarlar › **Koruma**'dan değişir ([`ELLE_AYARLAR.md`](ELLE_AYARLAR.md)); tablodakiler varsayılandır.

## Sahiplerin kararı

- **Kartın fiyatı canlıda 2.999 jeton** (koddaki varsayılan 999). Yönetim › Hediyeler'den değiştirilebilir.
- **8 Aralık 2026:** puan İDP gibi hesaplanır: 250 jeton = 1 puan (günün toplamı, yuvarlanır). Günde 6 puanlık hediye
  gönderilmezse 8 puan düşer; 0 olunca koruma kapanır. Korumanın Yankı ile ilişkisi yok: eşik sınırı tek bir sayı.
  Önceki puanlar (jetondu) 250'ye bölünüp yuvarlandı; 0 kalan korumalar bitti.

## Eski APK'lar

Kart eski uygulamalarda sıradan bir hediye olarak "İkili" rafında (bugünkü adıyla Çift) görünür ve gönderilebilir: Koruma yine başlar ve puan
yine sayılır. Eski uygulamada Benim Koruma sayfası, profildeki Koruma alanı ve kurallar yoktur.

## Veri

`guards` (çiftler, biten çiftler `ended_at` ile kalır) ve `guard_settings` (kapalı mı, eşik) kişinin veri kopyasında
(`my-data.mjs` → `guard`). Hesap silinince ikisi de silinir (`ON DELETE CASCADE`).

Eski APK'lar puanları doğru gösterir (sunucudan gelir), ama Koruma kuralları sayfası eski metni ("1 jeton = 1 puan",
yüzde düşüş) ve eşik ayarındaki "Yankı seviyen yükseldikçe artar" cümlesini gösterir; yeni APK ile düzelir.
