# Oda seviyeleri: uygulama planı

**Spec:** ../specs/2027-01-01-oda-seviyeleri-design.md

- [x] 1. `server/api/room-level-rules.mjs`: özellikler, varsayılanlar, sınırlar, onaylanan tablo. Test: varsayılanlar bugünkü değerler.
- [x] 2. `server/api/room-levels-admin.mjs` + göç 353: oku, önizle, kaydet, geçmiş, geri al. Test: `test/room-levels-admin.test.mjs`.
- [x] 3. Kuralların okunması: düzen, şifre, tema, arka plan, yetkili, DJ, koltuk rengi, kapak, unvan, kutlama.
- [x] 4. Uygulama: değerler sunucudan; yeni düzenler, çerçeveler, kutlama bandı. Test: `app/tests/room-level-settings.test.ts`.
- [x] 5. Panel: `web/pages/app-room-levels.js` (cixcontrol). Test: `tests/oda-seviyeleri-sayfasi.test.ts`.
- [ ] 6. Sahiplerin onayıyla: önce panel, sonra bu değişiklik birleşir; 1.2.14 çıkar; yeni düzenler açılır.
