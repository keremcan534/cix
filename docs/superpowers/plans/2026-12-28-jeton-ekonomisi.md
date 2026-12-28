# Jeton Ekonomisi ve Satış Tahmini Implementation Plan

**Goal:** Yönetim panelinde 16 metrikli, gerçek kayıtlardan çalışan analiz ve satış tahmini sayfası.

**Architecture:** API salt okunur hesaplar ve biten günleri bellekte tutar; panel tek cevabı çizer.

**Tech Stack:** Node 22 + Postgres (`server/api`); panel Node 24 + Preact.

**Spec:** `docs/superpowers/specs/2026-12-28-jeton-ekonomisi-design.md`

## Global Constraints

- Yalnız okuma; göç, ayar, uygulama değişikliği yok. Cevapta kişi yalnız uygulama ID'siyle.
- Coins Bank, yönetici, test hesapları hiçbir sayıda yok. Bitmeyen gün hiçbir ortalamada yok.
- Yetersiz veride tahmin alanları `null`, sebebi yazılı.

## Review Focus

- Bir alımda hem satın alınan hem hediye jeton tek satırdadır: ikiye ayrılır (Task 1, 3).
- Yeni bir harcama türü eklenir: "Diğer" satırında görünür, kaybolmaz; `money-fuzz` türü bilinmeyeni yakalar (Task 1).
- Net tüketim sıfır ya da eksi (oyunda çok kazanılan gün): oran ve stok süresi "—", sonsuz ya da eksi değil (Task 1).
- Coins Bank hesabı sonradan kullanıcıya çevrilir: yine sayılmaz (Task 3).
- Eski uygulama sunucusu ya da bozuk cevap: sayfa çökmez, ne yapılacağını yazar (Task 4).

## Tasks

- [ ] **Task 1 — Kurallar.** `coin-economy-rules.mjs` + `test/coin-economy-rules.test.mjs`: `KIND_SQL(g)`, `rolling`, `seriesOf`, `activeBalance`, `histogram`, `gapsOf`, `repeatRates`, `topShare`, `askedSpan`.
- [ ] **Task 2 — Tahmin.** `coin-forecast.mjs` + `test/coin-forecast.test.mjs`: `forecast({ now, start, buys, balances, burns })`; sızıntı yok, yetersizse `null`, düzenli alıcıda düz ortalamadan iyi, aralık kapsaması.
- [ ] **Task 3 — Uç.** `coin-economy.mjs` + `test/coin-economy.test.mjs`; `index.mjs`, `panel.mjs`, `money-fuzz` denetimi.
- [ ] **Task 4 — Panel.** rota, `PAGES`, `topics.js`, sayfa, grafikler, `styles.css`, `tests/jeton-ekonomisi.test.ts`.
- [ ] **Task 5 — Çalışan sayfada kontrol** (telefon, masaüstü, açık, koyu), belgeler, bütün testler, taslak PR'lar.
