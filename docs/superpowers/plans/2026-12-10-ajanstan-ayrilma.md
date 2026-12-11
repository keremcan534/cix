# Ajanstan ayrılma (ücretli / ücretsiz) — uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transferi bir ayarla kapatmak ve yerine bağımsız bir "Ajanstan ayrıl" sistemi kurmak: ajans sahibi ücretsiz bırakır ya da elmas ücreti yazar, yayıncı kullanılabilir elmasından öder.

**Architecture:** Yeni tablo `agency_leaves` ve yeni modül `server/api/agency-leave.mjs` (uygulama, ajans ve yönetim uçları, iş adımı). Transfer kodu yerinde kalır; `transfer_policy.enabled=false` ile kapanır. Panel yeni bir "Ayrılma talepleri" sekmesi ve iki ayar formu alır. Uygulamada yayıncı ekranı ve ajans ofisi yeni uçları kullanır.

**Tech Stack:** Node.js (ESM) + Postgres (`server/api`), node:test; panel Preact/htm + TypeScript (`D:\similiar\finance-control`); uygulama Expo/React Native + TypeScript (`app/`).

**Spec:** `docs/superpowers/specs/2026-12-10-ajanstan-ayrilma-design.md`

## Global Constraints

- Dal: `cix-surum` için `ajanstan-ayrilma` (tasarım commit'i zaten üstünde); panel için `ajanstan-ayrilma`. Panel önce birleşir.
- Commit'ler `git -c user.name=Claude -c user.email=noreply@anthropic.com commit`, sonu `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Ücret tam elmas, en az 1, üst sınır yok. Yalnız `spendDiamonds` ile (kilitli elmas ve ceza borcu kuralları aynen).
- 48 saatte en fazla 1 talep (`leave_policy.cooldown_hours = 48`), süre son talebin `created_at`'inden.
- Ajans 7 gün (`leave_policy.decision_days = 7`) karar vermezse ücretsiz tamamlanır ve yönetim listesinde "Süre doldu" olarak öne çıkar.
- Ayrılan yayıncının 3 günü (`streamer_policy.pick_days`) ayrıldığı andan başlar; sonra yönetim yayıncısı.
- Ücret ödendiği andaki komisyon dönemine, yalnız yayıncının kendi ajansına `agency_ledger` `kind='leave_fee'` olarak yazılır; seviye, `direct30`, performans ve asistan hesaplarına girmez.
- Kararı yalnız yayıncının kendi ajansı verir (sahip ya da `leaves.manage`); referans (üst) ajans görmez. Kimse kendi talebine karar veremez.
- Ajans sahibi ayrılma talebi açamaz: "Ajans sahibi ayrılamaz; önce ajansını kapat".
- Transfer kapalıyken `POST /api/agency/transfer` 409: "Transfer şimdilik kapalı. Bir ajansa geçmek için Destek'e yaz; yönetim seni taşır."
- Yeni tablo `my-data-tables.mjs` ve `reset-data.mjs`'e; yeni yönetim uçları `panel.mjs` PANEL_ROUTES ve panel `server/app-admin.ts` listesine.
- Kullanıcıya görünen hiçbir yerde sunucu UUID'i yok; kişiler 12 haneli `public_no` ile.

## Review Focus

1. **Aynı anda ödeme ve yönetim "ücretsiz ayır"ı** — biri kazanır, elmas bir kez düşer ya da hiç düşmez. Test: Task 5.
2. **Talep açıkken yayıncının ajanstan başka yoldan çıkması** (yönetim taşıdı, ajans kapandı, pasiflik) — ödeme reddedilir, talep `cancelled`. Test: Task 4.
3. **Kilitli elmas** — kullanılabilir < ücret ≤ toplam elmas iken ödeme 409 ve hiçbir şey değişmez. Test: Task 2.
4. **Aynı `ref` ile iki kez ödeme** (ağ tekrarı) — ikincisi aynı sonucu döner, elmas ikinci kez düşmez. Test: Task 2.
5. **Eski uygulamadaki "Ayrıl" düğmesi** (`POST /api/agency/transfer` ref'siz kod) transfer kapalıyken yeni mesajı alır, açık talep oluşturmaz. Test: Task 1.

---

### Task 1: Tablo, ayarlar, transferin kapanması

**Files:**
- Create: `server/api/migrations/237_agency_leaves.sql` (+ `migrations/down/237_agency_leaves.sql` mevcut düzene göre)
- Modify: `server/api/agency-lib.mjs` (DEFAULTS ~70-77, `validateSetting` ~137-170, agency perms ~35)
- Modify: `server/api/agency.mjs:427` (`POST /api/agency/transfer`), `:325` (`GET /api/agency/me` streamer bloğu)
- Modify: `server/api/my-data-tables.mjs`, `server/api/reset-data.mjs`
- Test: `server/api/test/agency-leave.test.mjs` (yeni), mevcut transfer testleri

**Interfaces:**
- Produces: tablo `agency_leaves(id uuid pk, streamer_id, agency_id, note text, status text CHECK IN ('pending','awaiting_payment','completed','withdrawn','cancelled'), outcome text CHECK IN ('free','paid','timeout','admin_free') NULL, fee bigint NULL, fee_set_by, fee_set_at, paid_at, decided_by, decided_at, decision_note, reminded_at, created_at, ref text UNIQUE)`; kısmi benzersiz dizin `(streamer_id) WHERE status IN ('pending','awaiting_payment')`; `agency_ledger_kind_check`'e `'leave_fee'`.
- Produces: `DEFAULTS.leave_policy = { enabled: true, cooldown_hours: 48, decision_days: 7 }`; `transfer_policy.enabled` (varsayılan `false`); agency perm `'leaves.manage': 'Ayrılma taleplerine karar verme'`.
- Produces: `GET /api/agency/me` → `streamer.transferEnabled: boolean`, `streamer.leaveEnabled: boolean`.

- [ ] **Step 1: Testleri yaz** — `agency-leave.test.mjs` içinde:
  - `'transfer kapalıyken transfer ve eski ayrıl talebi 409 verir'`: `POST /api/agency/transfer` hem `{toCode}` hem kodsuz → status 409, `error` tam olarak Global Constraints'teki metin; `agency_transfers` satır sayısı değişmez.
  - `'leave_policy doğrulanır'`: `cooldown_hours: -1` → 400; `{ enabled:true, cooldown_hours:48, decision_days:7 }` kabul.
  - `'/api/agency/me transferEnabled=false, leaveEnabled=true döner'`.
- [ ] **Step 2:** `node --test server/api/test/agency-leave.test.mjs` → FAIL.
- [ ] **Step 3: Uygula.** `validateSetting`: `leave_policy` → `enabled` bool, `cooldown_hours` whole 0–720, `decision_days` whole 1–60; `transfer_policy` dönüşüne `enabled: bool(v.enabled, 'Transfer açık')`. Transfer ucu: `if (!x.s.transfer_policy.enabled) throw new HttpError(409, TRANSFER_CLOSED)`, en başta. `agency_leaves`'i `my-data-tables.mjs` EXPORTED ve `reset-data.mjs` WIPE_EXTRA listelerine ekle.
- [ ] **Step 4: Mevcut transfer testlerini koru** — transferi kullanan her test dosyasının (`agency.test.mjs`, `agency-jobs.test.mjs`, `agency-sub-close.test.mjs`, … `grep -l "agency/transfer" server/api/test`) kurulumuna `await setting('transfer_policy', { enabled: true })` ekle. Alt ajans bağımsızlığı / üst değiştirme / kapatma transferleri `enabled`'dan etkilenmez: guard yalnız `POST /api/agency/transfer` (yayıncı) ucunda.
- [ ] **Step 5:** Postgres açık (`pg_ctl … start`), `node --test server/api/test/agency*.test.mjs server/api/test/reset-data.test.mjs` → PASS.
- [ ] **Step 6: Commit** — "Ajanstan ayrılma: tablo, ayarlar; transfer kapatılabilir".

### Task 2: Yayıncı uçları (talep, görme, geri çekme, ödeme)

**Files:**
- Create: `server/api/agency-leave.mjs` (`export const agencyLeaveRoutes`, yardımcılar)
- Modify: `server/api/index.mjs` (`...agencyLeaveRoutes`)
- Test: `server/api/test/agency-leave.test.mjs`

**Interfaces:**
- Consumes: Task 1 tablosu ve ayarları; `spendDiamonds(c, userId, amount, reason, ref)` (`wallet.mjs:265`), `diamondState`, `unlinkStreamer(c, id, 'leave')`, `notice(c, agencyId, kind, title, body)`, `notify(userIds, {title, body, data})` (`push.mjs:200`), `settingsAt`, `periodOf`.
- Produces:
  - `POST /api/agency/leave { note?, ref }` → `{ leave: LeaveView }`
  - `GET /api/agency/leave` → `{ leave: LeaveView | null, withdrawable: number, nextAt: string | null }`
  - `POST /api/agency/leave/withdraw { id }` → `{ leave }`
  - `POST /api/agency/leave/pay { id, ref }` → `{ leave }`
  - `LeaveView = { id, status, outcome, fee, note, createdAt, decidedAt, paidAt, agency: { name, code } }`
  - `export async function finishLeave(c, leave, outcome, actor)` — `unlinkStreamer(c, streamer, 'leave')`, satırı `completed`, denetim, yayıncıya bildirim.

- [ ] **Step 1: Testleri yaz:**
  - `'ajanstaki yayıncı talep açar, ajansa bildirim düşer'` → status `pending`; `agency_notices`'te bir satır.
  - `'48 saatte ikinci talep 409; geri çekilmiş olsa da'` → ilk talep withdraw, ikincisi 409 ve yanıtta `nextAt`; saat `created_at` 49 saat geri alınınca (`UPDATE … created_at = now() - interval '49 hours'`) açılır.
  - `'ajans sahibi talep açamaz'` → 409 metni Global Constraints'teki.
  - `'ajansı olmayan talep açamaz'` → 409.
  - `'ödeme: elmas yetersiz → 409 Bakiye yetersiz, hiçbir şey değişmez'`.
  - `'ödeme: kilitli elmas sayılmaz'` (Review Focus 3).
  - `'ödeme başarılı: elmas düşer, ajans defterine +ücret leave_fee, yayıncı ajanstan çıkar'` → `agency_ledger` `[[agencyId, fee]]`, `end_reason = 'leave'`, durum `completed/paid`.
  - `'aynı ref ile ikinci ödeme ikinci kez düşmez'` (Review Focus 4).
- [ ] **Step 2:** çalıştır → FAIL.
- [ ] **Step 3: Uygula.** Talep: `leave_policy.enabled` değilse 409; açık bağ (`agency_streamers … ended_at IS NULL FOR UPDATE`) zorunlu; ajans `owner_id = me` ise 409; son talep `created_at > now() - cooldown_hours` ise 409 + `nextAt`; ekle (`ref` benzersiz: aynı ref → mevcut satırı dön). Ödeme: satırı `FOR UPDATE`, `status='awaiting_payment'` değilse 409; yayıncının açık bağı hâlâ `agency_id` değilse satırı `cancelled` yap ve 409 "Artık bu ajansta değilsin"; `spendDiamonds(c, me, fee, 'Ajanstan ayrılma ücreti', \`leave:${id}\`)`; `agency_ledger` (`kind='leave_fee'`, `ref='leave:<id>:get'`, `period=periodOf(now, s.commission_period)`, not 'Ayrılma ücreti (alınan)'); `finishLeave(c, l, 'paid', me)`; ajansa notice "X ücreti ödedi ve ayrıldı".
- [ ] **Step 4:** çalıştır → PASS.
- [ ] **Step 5: Commit** — "Ajanstan ayrılma: yayıncı uçları ve ödeme".

### Task 3: Ajans kararı

**Files:**
- Modify: `server/api/agency-leave.mjs`
- Test: `server/api/test/agency-leave.test.mjs`

**Interfaces:**
- Consumes: `agencyFor(c, x, id)`, `actIn(c, x, a, perm)` (bugün `agency.mjs` içinde yerel: ikisini `agency-lib.mjs`'e taşı ya da modülde eşdeğerini yaz; yalnız **kendi** ajans — `permsOn`'ın alt ajans kapsamını kullanma).
- Produces: `GET /api/agency/leaves?id=<agencyId>` → `{ leaves: (LeaveView & { streamer: { name, publicNo } })[] }`; `POST /api/agency/leaves/decide { id, leaveId, mode: 'free'|'paid', fee? }` → `{ leave }`.

- [ ] **Step 1: Testleri yaz:**
  - `'sahip ücretsiz seçer: yayıncı hemen ayrılır, outcome free'`.
  - `'sahip ücret yazar: awaiting_payment, fee kayıtlı, yayıncıya bildirim'`; ikinci decide 409 (ücret değiştirilemez).
  - `'fee 0, kesirli ya da eksi → 400'`.
  - `'leaves.manage olmayan personel 403; olan personel karar verir'`.
  - `'personel kendi talebine karar veremez → 403'`.
  - `'referans (üst) ajans alt ajansın talebini göremez ve karar veremez'` → liste boş / 403.
- [ ] **Step 2:** FAIL. **Step 3:** uygula (satır `FOR UPDATE`, `status='pending'` değilse 409; free → `finishLeave(…,'free',actor)`; paid → fee, `fee_set_by/at`, `status='awaiting_payment'`, push yayıncıya "Ayrılma ücreti: N elmas"). **Step 4:** PASS.
- [ ] **Step 5: Commit** — "Ajanstan ayrılma: ajans kararı".

### Task 4: Zamanlanmış iş ve 3 günlük süre

**Files:**
- Modify: `server/api/agency-leave.mjs` (`export async function leaveJobs(s)`), `server/api/agency-admin.mjs` (iş listesine `await step('leaves', …)`, `timeouts` adımının yanına)
- Modify: `server/api/agency-ops.mjs:73-106` (`streamerState`)
- Test: `server/api/test/agency-leave.test.mjs`

**Interfaces:**
- Produces: `leaveJobs(s) → { leaveTimeouts, leaveReminders, leaveCancelled }`.

- [ ] **Step 1: Testleri yaz:**
  - `'7 gün cevap yok → ücretsiz tamamlanır, outcome timeout'` (`created_at` 7 gün + 1 dk geri).
  - `'6. günde ajansa bir kez hatırlatma'` (iki iş çalışmasında tek notice).
  - `'yayıncı başka yoldan çıktıysa açık talep cancelled'` (yönetim `assign` ile taşı, işi çalıştır) — Review Focus 2.
  - `'ayrılan yayıncı 3 gün içinde kodla katılır; 3 gün sonra held'` — `ended_at` 3 gün + 1 dk geri → `GET /api/agency/me` `held: true`, kodla katılım 409 `HELD_MSG`.
  - `'ayrılan yayıncı eski ajansına kodla dönebilir'`.
- [ ] **Step 2:** FAIL. **Step 3: Uygula.** `streamerState`: sorguya son bağın `ended_at`'ini ekle; `last_reason === 'leave'` iken pencere `ended_at`'ten başlar ve `held = now >= ended_at + pick_days`. İş: zaman aşımı → `finishLeave(c, l, 'timeout', null)` + ajansa notice; hatırlatma → `decision_days - 1` gün geçmiş, bir kez (`reminded_at` dolu değilse; doldur); açık talebi olup açık bağı `agency_id` olmayan → `cancelled`, `decision_note` "Yayıncı artık bu ajansta değil".
- [ ] **Step 4:** PASS (+ `agency-jobs.test.mjs`, `agency-activity.test.mjs`).
- [ ] **Step 5: Commit** — "Ajanstan ayrılma: süre işi ve ayrılınca 3 gün".

### Task 5: Yönetim uçları

**Files:**
- Modify: `server/api/agency-leave.mjs`, `server/api/panel.mjs` (PANEL_ROUTES, `/api/admin/agency/transfers` satırlarının yanına)
- Test: `server/api/test/agency-leave.test.mjs`

**Interfaces:**
- Produces: `GET /api/admin/agency/leaves?status=&attention=1` → `{ leaves: (LeaveView & { streamer: { name, publicNo }, agency: { name, code } })[] }` (attention: `outcome='timeout'` son 30 gün + `awaiting_payment`); `POST /api/admin/agency/leaves/act { leaveId, action: 'lower'|'free'|'close', fee?, reason }` → `{ leave }`. Yetki: `center(c, req, 'agencies.manage')` (mevcut düzen), gerekçe zorunlu, `audit`.

- [ ] **Step 1: Testleri yaz:**
  - `'lower: yeni ücret küçük olmalı, en az 1'` (eşit → 400).
  - `'free: bekleyen ya da ödeme bekleyen talep outcome admin_free ile tamamlanır'`.
  - `'close: cancelled, yayıncı ajansta kalır'`.
  - `'ödeme ile free yarışır: elmas en çok bir kez düşer'` — `Promise.all([pay, act free])`; sonuçta `completed` ve elmas farkı ya 0 ya `fee` (Review Focus 1).
  - `'gerekçesiz act → 400; yetkisiz → 403'`.
- [ ] **Step 2:** FAIL. **Step 3:** uygula. **Step 4:** PASS.
- [ ] **Step 5: Commit** — "Ajanstan ayrılma: yönetim uçları".

### Task 6: Panel (finance-control)

**Files:**
- Modify: `D:\similiar\finance-control\server\context.ts` ve `web\perm-groups.js` (sahipler, 10 Ara: iki yeni panel yetkisi, PERM_TREE'de Ajans › Ajanslar altında: `app.agency_leaves` "Ajans merkezi › Ayrılma talepleri: talepleri görme", `app.agency_leaves_manage` "Ajans merkezi › Ayrılma talepleri: ücreti düşürme, ücretsiz ayırma, kapatma" — kritik)
- Modify: `D:\similiar\finance-control\server\app-admin.ts` (izin listesi: `['GET','/api/admin/agency/leaves',['app.agency_leaves','app.agency_leaves_manage']]`, `['POST','/api/admin/agency/leaves/act','app.agency_leaves_manage']`; sekme bu ikisinden biri olana görünür)
- Modify: `D:\similiar\finance-control\web\pages\app-agencies.js` (sekme `['leaves', 'Ayrılma talepleri']` Transferler'in yanına; `LeaveEditor` formu `leave_policy` için; `TransferEditor`'a "Transfer açık" anahtarı; `ruleText`/`transferText` güncel)
- Test: `D:\similiar\finance-control\tests\ayrilma-talepleri.test.ts` (yeni), `tests/app-admin.test.ts`, `tests/ag-kurallari-sayfasi.test.ts`

- [ ] **Step 1: Testleri yaz:** izin listesi GET'i iki yeni yetkiyle, POST'u yalnız `app.agency_leaves_manage` ile içerir; yetki ağacı iki yeni anahtarı Ajanslar altında gösterir ve `_manage` kritik; yalnız görme yetkisi olan kullanıcıda müdahale düğmeleri yok; sekme listesi "Ayrılma talepleri" içerir; satırda yayıncı `publicNo` görünür, UUID görünmez; "Ücreti düşür", "Ücretsiz ayır", "Kapat" düğmeleri gerekçe alanı dolmadan pasif; `leave_policy` metni "48 saatte 1 talep, 7 gün içinde karar verilmezse ücretsiz ayrılır"; transfer kapalıyken kural metni "Transfer kapalı".
- [ ] **Step 2:** `npm test` → yeni testler FAIL (baz: 3 bilinen Windows hatası).
- [ ] **Step 3:** uygula — panel standartlarına (panel-duzeni) uy: mevcut `Transfers` bileşeninin tablo/süzgeç/gerekçe dili; süzgeç "Yönetim kararı".
- [ ] **Step 4:** `npm test` → yalnız 3 bilinen hata. Sayfayı karalama sunucusunda (`<scratchpad>/tr/serve.mjs`, port 4789) açıp ekran görüntüsüyle kontrol et.
- [ ] **Step 5: Commit** (panel dalı) — "Ajans merkezi: Ayrılma talepleri sekmesi ve ayrılma ayarları".

### Task 7: Uygulama ekranları

**Files:**
- Modify: `app/src/lib/agency-net.ts` (tipler `Leave`, `LeaveStatus`; `agencyNet.leave(note)`, `leaveState()`, `withdrawLeave(id)`, `payLeave(id)`, `agencyLeaves(agencyId)`, `decideLeave(agencyId, leaveId, mode, fee?)`; `streamer.transferEnabled/leaveEnabled`)
- Modify: `app/src/components/agency-net-hub.tsx` (≈185-290: "Başka ajansa geç" ve held metnindeki transfer yolu `transferEnabled` false iken gizli; "Ayrıl" yeni akış; açık talep kartı: bekliyor / "Ayrılma ücreti N elmas · Kullanılabilir M" + "Öde ve ayrıl" (yetmezse pasif, "N elmas daha gerekli") + "Talebi geri çek"; ayrılınca "3 gün içinde bir ajansa katıl" notu; held metni: "Bir ajansa geçmek için Destek'e yaz; yönetim seni taşır.")
- Modify: `app/src/app/ajans/ofis.tsx` (`Requests` içinde yeni "Ayrılma talepleri" bölümü: Ücretsiz bırak / Ücret yaz (tam sayı alanı, onay penceresinde tutar) — Transferler bölümü eski kayıtlar için kalır)

- [ ] **Step 1:** `cd app && npx tsc --noEmit` ve `npx eslint <değişen dosyalar>` → temiz.
- [ ] **Step 2:** Ekranları karalama sunucusunda (preact değil; RN web derlemesi yoksa bileşen ağacını tsc ile doğrula) — telefonda denenmediğini rapora yaz.
- [ ] **Step 3: Commit** — "Uygulama: ajanstan ayrılma ekranları, transfer kapalı".

### Task 8: Bitiriş

- [ ] Tüm sunucu testleri: `node --test server/api/test/` (bilinen Windows hataları dışında PASS).
- [ ] PR'lar: önce panel, sonra cix (GitHub arayüzünden, "Create pull request"); gövde değişikliği, testleri ve "telefonda denenmedi" notunu yazar.
- [ ] Birleştirme sahiplerin "Evet, birleştir"iyle; panel önce. Canlıda `transfer_policy.enabled` varsayılan false olarak gelir: dağıtımdan sonra `GET /api/app/agency/settings` ile doğrula; açık transfer yok (10 Ara'da 0).
- [ ] Sahiplere ad değişikliği: "Transferler (yayıncı transferi) → kapalı; yeni: Ajans merkezi › Ayrılma talepleri".
