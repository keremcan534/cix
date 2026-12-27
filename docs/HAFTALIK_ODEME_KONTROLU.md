# Haftalık ödeme kontrolü

Sahipler, 28 Aralık 2026: hafta dönünce yayıncıların, ajansların ve asistanların hak edişi hesaplarına geçmiş mi, eksik ya
da mükerrer kayıt var mı; önceki bakiye, geçen miktar, sonraki bakiye. Yalnız yönetim panelinde (Ajans ve yayıncı ›
Haftalık kontrol › Haftalık ödeme kontrolü). Kod: `server/api/payday.mjs`, kurallar `payday-rules.mjs`, test
`test/payday.test.mjs`. Hiçbir şey yazmaz, bakiye değiştirmez, migration'ı yoktur.

| Uç (`agencies.ledger`; yalnız panel) | Ne |
|---|---|
| `GET /api/admin/agency/payday?week=YYYY-MM-DD&fresh=1` | Haftanın (Pazartesi günüyle) raporu; `week` yoksa son kapanan hafta. 5 dakika saklanır, `fresh=1` yeniden okur |

## Ne nereden

Yazılmış bir kayıt kendisiyle karşılaştırılmaz: hak edilen tutar kaynaktan yeniden hesaplanır.

| | Hak ettiği | Geçen | Önceki / sonraki bakiye |
|---|---|---|---|
| Yayıncı | Haftalık bonus: haftanın kazancı elmas defterinden (`earnedOf`), hakkı olup olmadığı `eligibleAt`, barem o haftanın kapanışındaki tablo | `ledger`, kanal `yayinci_bonus` | İlk bonus satırından önceki ve son bonus satırından sonraki bakiye |
| Ajans | Haftanın gelirleri (`income_events`) × yeniden bulunan seviye − asistan payı + referans ödülü. Ceza, ücret ve elle düzeltme yazıldığı gibi sayılır | `agency_ledger`, haftanın dönemi | Dönem kapandığı andaki çekilebilir bakiye; üstüne haftanın satırları |
| Asistan | Her gelirde o anki asistan ve payı; seviye farkındaki payı | `ledger`, kanal `asistan` (tam elmas; küsurat birikir) | Haftanın ilk payından önce, son payından sonra; arada başka hareketler ayrı |

- **Sonradan ödenen**: dönem kapandıktan bir sonraki dönem kapanana kadar istenen ajans ödemeleri. Sonraki bakiye − sonradan
  ödenen = gelecek haftanın önceki bakiyesi.
- Bonus, hafta kapandığı andaki kazançla karşılaştırılır; sonradan gelen mağaza iadesi hata sayılmaz.
- Asistan payının haftası, ajanstaki satırınınkidir (13 Aralık'ta dönem aylıktan haftalığa geçince yalnız o taşındı).
- Test hesapları ve onların ajansı sayılmaz.

## Durum

Yattı · Eksik (hak ettiğinden az) · Mükerrer (aynı kaynaktan birden çok kayıt) · Farklı (hak ettiğinden çok) · Bekliyor /
Hesaplanıyor (hafta kapanmadı) · Bonus yok (kural gereği; nedeni yazar).

## Denetimler

Bareme ulaşıp bonus almayan · aynı kaynaktan iki kayıt · kayıt ile hesap defteri · yeniden hesaplanan tutar · komisyonu
yazılmamış gelir · yanlış haftaya yazılmış ödül · bakiye ile defter farkı. Hafta bitip bir saat geçtiği hâlde bonus, seviye ya
da dönem kapanışı bitmediyse `summary.late` gelir ve sonuç sorunlu sayılır.

BD payları bu raporda yoktur.
