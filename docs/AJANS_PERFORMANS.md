# Ajans ve yayıncı performans analizi

Sahipler, 26 Aralık 2026: seçilen ajansların haftalık, aylık ve serbest tarihli raporu; aynısı ID ile bulunan bir yayıncı
için; ikisi de Excel'e iner. Yalnız yönetim panelinde (Ajans ve yayıncı › Performans). Kod:
`server/api/agency-analysis.mjs`, dönemler `agency-analysis-rules.mjs`, test `test/agency-analysis.test.mjs`. Hiçbir şey
yazmaz, migration'ı yoktur.

| Uç (`agencies.view`; yalnız panel) | Ne |
|---|---|
| `GET /api/admin/agency/analysis/agencies` | Seçilebilecek ajanslar: ID'si (davet kodu), adı, durumu, sahibinin ID'si |
| `GET /api/admin/agency/analysis?period=week\|month\|range&day=&from=&to=&agencies=KOD,KOD&streamers=1` | Ajanslar yan yana: bu dönem, önceki dönem, günler, haftalık seviyeler; `streamers=1` ile yayıncı dökümü. `agencies` yoksa hepsi |
| `GET /api/admin/agency/streamer-analysis?no=&period=…` | Bir yayıncının dönemi: toplamlar, önceki dönem, günler, o dönemdeki ajansları |

## Dönem

- Gün Türkiye günüdür, hafta Pazartesi 00.00'da başlar. Serbest tarihte iki uç da içindedir; en çok 366 gün.
- Karşılaştırma: hafta önceki haftayla, ay önceki takvim ayıyla, serbest tarih hemen önceki aynı sayıda günle. Süren dönem
  öncekinin **aynı süresiyle** karşılaştırılır (Çarşamba öğlen: geçen hafta Çarşamba öğlene kadar).

## Ölçüler ve kaynakları

| Ölçü | Kaynak |
|---|---|
| Elmas (ajans) | `agency_commissions.base_diamonds`: gelir, kazanıldığı andaki ajansa yazılmıştır; yayıncı ajans değiştirse de orada kalır. Ajans seviyeleri ve Ajans merkezi › Rapor ile aynı toplam |
| Ajans payı | Aynı satırların komisyonu, hafta kapanınca eklenen seviye farkıyla. Brüttür; asistan payı ayrı yazılır |
| Elmas (yayıncı) | `income_events`: Kazanç Detayları'nın hediye, şanslı hediye, mesaj, arama satırlarıyla aynı toplam |
| Odada kalma | `presence_log`: aynı anda iki telefon bir sayılır, gece yarısında bölünür, ajanstaki süreyle sınırlıdır; aramalar sayılmaz |
| Katılan / ayrılan | `agency_streamers` |
| Ceza, ihlal | `agency_penalties`, `agency_violations`, `streamer_penalties` (iptal edilenler hariç) |
| Haftalık bonus | `host_bonuses`: elmas toplamına girmez, ayrı yazılır |
| Yeni takipçi | `follows`: yalnız hâlâ takip edenler (bırakanın satırı silinir) |

Ekibin test hesapları ve test ajansları hiçbir sayıya girmez. Cevapta sunucu kimliği (UUID), telefon, e-posta, IBAN yoktur.

## Kayıtlı olmayanlar

Mikrofonda geçen süre kişi başına kaydedilmez; onun yerine odada kalma vardır. Süren haftanın seviye farkı hafta kapanınca
paya eklenir. `firstDay` ilk gelirin günüdür: ondan önceki günler boştur.

## Yük

Bir rapor tek bağlantıda, salt okunur tek bir işlemde, sırayla okunur; aynı anda bir rapor çalışır ve bir sorgu en çok
20 saniye sürer (aşarsa 503 ve "daha kısa aralık seç"). Deneme verisiyle (100 ajans, 2.000 yayıncı, 400.000 gelir,
250.000 oda girişi, bir yıla yayılmış): bir hafta 0,2 sn, bir ay 0,8 sn, bütün yıl bütün ajanslar 3,2 sn, bir ajansın yılı
0,1 sn, bir yayıncının yılı 0,05 sn.
