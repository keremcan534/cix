# Doğrulamasız Yayıncının Kazancı Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Cinsiyet doğrulaması olmayan yayıncı ajansa bağlanır, kazancı ve komisyonu yazılmaz; kural 18 Ocak 2027'de herkes için başlar (`woman_earn_from`), o güne kadar istisna.

**Architecture:** Kararı tek modül (`earning-rule.mjs`) verir, `giftDiamonds` uygular; yazılmayan tutar `unpaid_earnings`e girer ve onu gören her okuyucu (gelir, komisyon, denetim, rakam) o kazancı saymaz.

**Tech Stack:** Node 22 + Postgres (`server/api`), Expo (`app`), panel Node 24 + Preact.

**Spec:** `docs/superpowers/specs/2026-12-24-yayinci-dogrulama-kazanc-design.md`

## Global Constraints

- Ayar `woman_earn_from` (gün) varsayılan boş; boşken ya da gün gelmeden her cevap ve her kuruş bugünküyle aynı.
- Yazılmış bakiye, kilit, komisyon ve bitmiş haftanın bonusu hiçbir durumda değişmez.
- Eski uygulamaların okuduğu cevapların şekli değişmez, yalnız alan eklenir. Migration 322. Çift/İlişki koduna dokunulmaz.

## Review Focus

- Yönetim yayıncısı 11–18 Ocak arasında: yayıncılığı ve kazancı sürer (Task 4).
- Cevap bekleyen ücretli mesaj kuraldan önce atılır, sonra cevaplanır: cevap anındaki kural geçer, "0 elmas kazandın" çıkmaz (Task 3).
- 4–10 Ocak haftası 11 Ocak'ta (profil kuralının başladığı an) kapanır: yönetim yayıncısının bonusu yine ödenir (Task 4).
- 11–17 Ocak: profil kuralı başladı, kazanç kuralı başlamadı; yayıncı kazanmaya devam eder, haftanın bonusu 18 Ocak'ta ödenir (Task 2, 4).
- Webhook iki kez gelir ya da onay geri alınır: eski kazanç ne geri gelir ne silinir (Task 2).
- Gelir taraması (35 gün) yazılmayan hediyeyi sonradan gelir yapmaz (Task 2).

## Tasks

- [ ] **Task 1 — Migration 322, `syncWoman`.** `unpaid_earnings(id, user_id, payer, amount > 0, ref, income_ref UNIQUE, created_at, UNIQUE(user_id, ref))`, yalnız eklenir; `identity_checks.decided_gender`. Ekip onayı yalnız `decided_gender = 'Kadın'` ise kadın sayar. Test: `verify-gender` yanına Erkek hesabın ekip onayı.
- [ ] **Task 2 — Kural ve para.** `earning-rule.mjs`: `blockedSql(a, now)`, `earnBlocked(c, uid, now)`, `earnStateSql(a, now)` → `active|refused|review|soon|NULL`, `noteUnpaid(c, …)`. `giftDiamonds(…, income)` → `{ locks, written }`; `recordIncome` ve `backfillGiftIncome` `income_ref`i görünce atlar; `money-check` "ya o ya bu". Test: `earning-rule.test.mjs` bütün yollar.
- [ ] **Task 3 — Okuyucular.** `wallet/week`, `wallet/income`, `call-stats`, arama ve mesaj bildirimleri, bağ hediyesi bildirimi, `auto-chat` özeti, `finance-sync` (`coin_spend` / `dogrulamasiz_kazanc`), `my-data`, `reset-data`.
- [ ] **Task 4 — Haftalık bonus.** `eligibleAt` haftanın son anına (`to` − 1 ms) bakar; `heldWomanAtSql(x, at, now)`.
- [ ] **Task 5 — Katılma, bildirim, listeler.** Gün girilmişse `streamerState.womanNeeded` katılmayı engellemez; `earning-notices.mjs` taraması (günü bekleyen / günde bir yazılmayan tutar); `GET /api/wallet/earnings` → `verify`; ajans listesinde `earn`; `GET /api/admin/verify/unverified`.
- [ ] **Task 6 — `money-fuzz`** yeni durumu gezer (doğrulanmamış, incelemede, onaylı alıcılar).
- [ ] **Task 7 — Uygulama** kart, katılma uyarısı, ajans listesi; tr/en/az.
- [ ] **Task 8 — Panel** sekme, ayar yeri, kural metni.
- [ ] **Task 9 — Belgeler, bütün testler, taslak PR'lar.**
