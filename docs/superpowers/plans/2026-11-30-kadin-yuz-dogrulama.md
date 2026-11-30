# Kadın yüz doğrulaması Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Kadın" shows and women-only features open only for accounts whose live selfie matched their profile photo, whose face is on no other account, and whose photo the AI reads as female (else staff decide).

**Architecture:** One rule module (`woman-rule.mjs`) answers "is this account a woman now" in JS and SQL from three new `users` columns and one Canlı ayar date (`woman_verify_from`, empty = off). Every place that today tests `gender = 'Kadın'` (visibility and women-only rules) asks that module instead. The existing Didit face check (`verify.mjs`) gains duplicate-face rules, a gender estimate (Didit standalone age-estimation on the profile photo) and sets the new columns; staff decide in a new panel page.

**Tech Stack:** Node 22 API (`pg`, no framework), Postgres migrations, Expo SDK 58 app, finance panel (Node 24, Preact, SQLite) in `C:\Users\Önder\Documents\similiar\finance-control`.

**Spec:** `docs/superpowers/specs/2026-11-30-kadin-yuz-dogrulama-design.md` (read it first; the owners' decisions and "Benim kararlarım" there are binding).

## Global Constraints

- Branch: cix `kadin-yuz-dogrulama` (worktree `C:\Users\Önder\Documents\similiar\cix-kadin-dogrulama`); panel: a new worktree on branch `kadin-yuz-dogrulama` from `origin/main`. Never switch branches in the shared checkouts; never stash.
- Commits: `git -c user.name=Claude -c user.email=noreply@anthropic.com commit`, Turkish message, ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Rule off (`woman_verify_from` empty) or before that day: behaviour identical to today, every existing test green unchanged.
- The rule day starts 00:00 Istanbul (`dayStartMs` from `live-registry.mjs`), earliest 30 days after saving (reuse the `family_owner_streamer_ends` pattern: `parse`, `change`, `big`).
- Only `= 'Kadın'` checks move to the rule; `= 'Erkek'` checks (men purge, no-commission, men_no_cashout, Hemen Tanış payer) stay on the raw column.
- Gender estimate never declines by itself: male / no face / error / timeout → `review` with reason `gender_unsure`.
- No face image stored by us; age-estimation call with `save_api_request=false`.
- Older APKs: only add fields; refusals carry a Turkish sentence naming "Ben › Kimlik Doğrulamam" and "uygulamanı güncelle".
- Price for the monthly budget: face 0.15 USD, +0.10 USD when a gender estimate was requested.
- Turkish user-facing text and docs; English code comments. Server-made sentences go through no contact filter (they are ours).
- Public IDs only in staff views of another account: 12-digit `public_no`, never UUIDs.

## Review Focus

- A verified woman changes her profile photo → badge goes, woman status stays (Task 4 test `photo change keeps woman`).
- A woman withdraws consent or staff reset her face check → woman status goes the same moment (Task 4 test `withdraw clears woman`).
- Didit age-estimation unreachable, 5xx, or `entities` empty → check lands in `review`/`gender_unsure`, account not approved, no crash, retry not counted twice (Task 4 test `estimate failure goes to review`).
- An older APK calls a women-only route (Yayıncı ol, Hemen Tanış join, Para Çek) after the day while unverified → 403 with code `woman_verify_needed` and the Turkish sentence (Task 3 tests).
- The duplicate face belongs to a deleted account → still declined as duplicate, staff view shows "silinmiş hesap" instead of a number (Task 5 test `duplicate of deleted account`).

---

### Task 1 (panel repo, merges first): Doğrulamalar page

**Files:**
- Create: `server/migrations/015_app_verify_permission.sql` (pattern: `014_app_ranks_permission.sql`)
- Modify: `server/app-admin.ts` (`APP_ROUTES`), `web/app.js` or the page registry where `app-sanctions.js` is registered, permission list in `server/context.ts` (`PERMISSIONS`)
- Create: `web/pages/app-verify.js`
- Test: `tests/app-admin.test.ts`, `tests/panel-forms.test.ts`

**Interfaces:**
- Consumes (cix, Task 5): `GET /api/admin/verify?status=&kind=&user=` → `{ checks: StaffCheck[], labels: { status, reason } }`; `POST /api/admin/verify/decide` body `{ id, approve: boolean, note?, setGender?: 'Erkek' }`; `POST /api/admin/verify/reset` body `{ user, kind, note? }`. `StaffCheck` adds `womanVerified: boolean`, `staffOnly: boolean`, `genderEstimate: 'female'|'male'|'none'|null`, `duplicateOf: string|null` (12-digit public no, or `'silinmiş hesap'`).
- Produces: permission `app.verify`.

- [ ] **Step 1:** Test in `tests/app-admin.test.ts`: the three routes are in `APP_ROUTES` with `app.verify`; a role without it gets 403. Run `npx -y node@24 --test tests/app-admin.test.ts` → FAIL.
- [ ] **Step 2:** Add the migration (grant `app.verify` to the roles that hold `app.users`), routes, permission. Run → PASS.
- [ ] **Step 3:** Page `app-verify.js` "Doğrulamalar" under the "Kullanıcılar" group: filter by status (default İncelemede), list rows with kind, status label, reason labels, gender estimate ("Yapay zekâ: kadın / erkek / yüz yok"), `duplicateOf`, "Kadın doğrulandı" chip, "Ekip kararı gerekli" chip for `staffOnly`. Buttons: **Onayla** (`approve:true`), **Reddet** (`approve:false`), **Reddet ve cinsiyeti Erkek yap** (`approve:false, setGender:'Erkek'`, second confirm), **Sıfırla** (reset). Every action asks for a note. Form test in `tests/panel-forms.test.ts` for the three decide payloads.
- [ ] **Step 4:** `npm test && npx tsc --noEmit` (Node 24) → all green.
- [ ] **Step 5:** Commit "Panel: Doğrulamalar sayfası (kadın yüz doğrulaması incelemesi)".

### Task 2 (cix): rule module, columns, live setting

**Files:**
- Create: `server/api/migrations/<next free, 181 at plan time>_woman_verify.sql`, `server/api/woman-rule.mjs`, `server/api/test/woman-rule.test.mjs`
- Modify: `server/api/live-registry.mjs` (new `woman_verify_from` entry + DEFAULTS `null`, group 'Kimlik doğrulama'), `server/api/test/live-registry.test.mjs`, `server/api/my-data.mjs` (new columns in the user's data copy)

**Interfaces:**
- Produces:
  - Columns `users.woman_verified_at timestamptz`, `users.woman_check_open boolean NOT NULL DEFAULT false`, `users.woman_staff_only boolean NOT NULL DEFAULT false`; `identity_checks.gender_estimate text CHECK (gender_estimate IN ('female','male','none'))`, `identity_checks.dup_user_id uuid REFERENCES users(id) ON DELETE SET NULL`. Backfill: `woman_verified_at = decided_at` of the latest approved `kind='id'` check with `doc_sex='F'` on `gender='Kadın'` accounts.
  - `womanRuleDay(): string|null`, `womanRuleOn(now = Date.now()): boolean` (day set and begun).
  - `womanOk(u, now?): boolean` — `u.gender === 'Kadın' && (!womanRuleOn(now) || !!u.woman_verified_at || !!u.woman_check_open)`.
  - `womanSql(alias: string, now?): string` — same as SQL over `${alias}.gender`, `.woman_verified_at`, `.woman_check_open`; when the rule is off returns `(${alias}.gender = 'Kadın')` exactly.
  - `shownGender(u, now?): 'Kadın'|'Erkek'|null` — `'Erkek'` if male, `'Kadın'` if `womanOk`, else null (before `gender_hidden`).
  - `shownGenderSql(alias, now?)`: SQL CASE of the same, including `gender_hidden → NULL`.
  - `WOMAN_WHY = 'Profilinde kadın görünmek ve bu özelliği kullanmak için yüzünü doğrula: Ben › Kimlik Doğrulamam. Bu bölümü göremiyorsan uygulamanı güncelle.'`, code `'woman_verify_needed'`, `assertWoman(q, uid)` throwing 403 `{ code: 'woman_verify_needed' }` for a `Kadın` account that isn't `womanOk`.

- [ ] **Step 1:** Pure tests in `woman-rule.test.mjs`: rule off → Kadın unverified ok; day in future → ok; day begun → unverified not ok, verified ok, check open ok; Erkek never ok; `womanSql` off-string equals `(u.gender = 'Kadın')`. Live-registry test: `woman_verify_from` rejects a day < 30 days ahead, accepts '' and a day ≥ 30 days, `big` true. Run → FAIL.
- [ ] **Step 2:** Implement migration, module, registry entry (help text names the 0,25 USD per woman and that the budget doesn't stop women's checks while a day is set). Run both tests → PASS.
- [ ] **Step 3:** Run `test/my-data*.test.mjs` and `test/live-registry.test.mjs` → PASS. Commit "Kadın doğrulaması: kural modülü, sütunlar, Canlı ayar".

### Task 3 (cix): visibility and women-only rules use the module

**Files:**
- Modify: `core.mjs` (`profileOf` uses `shownGender`; `selfUser` adds `womanVerified: !!u.woman_verified_at`, `womanVerifyFrom: womanRuleDay()`), CASE sites in `agency-chat.mjs:56,75,92`, `economy.mjs:333,364`, `families.mjs:169,181`, `family-chat.mjs:48,127`, `moments.mjs:71,133` (→ `shownGenderSql`; make sure their SELECTs read the two new columns);
  `streamer-rule.mjs` (`deviceTakenSql` `o.gender='Kadın'` → `womanSql('o')`; `heldWomanAtSql` → `womanSql('w')`; `cashOutOf`: a `Kadın` account that isn't `womanOk` gets `{ allowed:false, code:'woman_verify_needed', why: WOMAN_WHY }` before the id check), `agency-ops.mjs:97,108`, `agency.mjs:750,775`, `auto-chat.mjs:59,182,206,298,311`, `one-on-one.mjs:404-450,627` (queue gender = shown gender; join refused with `assertWoman` for an unverified Kadın), `messages.mjs:287`, `social.mjs:542-556`, `family-streamer.mjs:42,98`, `verify-rules.mjs` nothing.
- Test: `server/api/test/woman-visibility.test.mjs` (new) plus the existing suites listed below.

**Interfaces:**
- Consumes: Task 2 exports.
- Produces: 403 code `woman_verify_needed` on: Yayıncı ol / agency join (`agency-ops`, `agency`), Hemen Tanış join, Para Çek / Jeton Noktası sell (`cashOutOf`).

- [ ] **Step 1:** Tests (harness, rule day set to a past day via the live-settings test helper; for "before the day" set a future day): 
  - unverified Kadın: others see `gender: null` in profile, room look, moments, family list; own `/api/me` shows `gender:'Kadın', womanVerified:false, womanVerifyFrom:<day>`;
  - verified Kadın (`woman_verified_at` set): others see `'Kadın'`;
  - check open (`woman_check_open=true`): still `'Kadın'`;
  - unverified Kadın: agency join, Hemen Tanış join, Para Çek → 403 `woman_verify_needed`; an existing agency contract row is untouched and the account is not in `streamerSql` lists of new agencies;
  - a withdrawal filed before the day is still approvable by staff after the day;
  - future day: every assertion above behaves as today.
  Run → FAIL.
  - saving a `woman_verify_from` day sends each unverified Kadın account one SimilarClub Sistem notice with the day (pattern: `family-streamer.mjs` notices; once per day value).
- [ ] **Step 2:** Implement the swaps and the notice. Hot paths (`/api/room`, discover) must not add a query: the columns come in the existing SELECT. Run new test → PASS.
- [ ] **Step 3:** Run the full server suite (`node --test --test-concurrency=4 test/*.test.mjs` with Postgres) → all green, especially `streamer-policy`, `agency*`, `one-on-one*`, `auto-chat*`, `family-streamer*`. Commit "Kadın doğrulaması: kadın görünümü ve kadın kuralları doğrulamaya bağlı".

### Task 4 (cix): the face check decides woman status

**Files:**
- Modify: `server/api/verify-rules.mjs` (`CONSENT.face` new version `face-2026-12-01` with the spec's lines; `PRICE_USD.gender = 0.10`; `REASON_LABEL` + `gender_unsure: 'Yapay zekâ kadın diyemedi'`, `staff_only: 'Ekip kararı gerekli'`, `possible_duplicate_face: 'Aynı yüz olabilir'`; `readDecision` adds `duplicateFace` (only `DUPLICATED_FACE` or linked records), `possibleDuplicateFace` (`POSSIBLE_DUPLICATED_FACE`), `duplicateSessionId` (`liveness_checks[].matches[]`/warnings `additional_data.duplicated_session_id`), `readGender(resp): 'female'|'male'|'none'` for the age-estimation response `age_estimation.user_image.entities[0].gender`), `server/api/verify.mjs`.
- Test: `server/api/test/verify.test.mjs` (fake Didit already there: add `/v3/age-estimation/` and decision fixtures).

**Interfaces:**
- Consumes: Task 2 columns and `womanRuleOn`.
- Produces: `estimateGender(avatarUrl, uid): Promise<'female'|'male'|'none'>` in `verify.mjs` (multipart POST `/v3/age-estimation/`, field `user_image` = `portraitOf` bytes, `save_api_request=false`, 15 s timeout; any error → `'none'`).

Behaviour of `refresh` for `kind='face'` (compute the estimate **before** the transaction, only when provider status maps to `approved`, the account is `Kadın`, and `gender_estimate` is still null):
1. `duplicateFace` → `declined`, reasons `['duplicate_face']`, `dup_user_id` = owner of our check with `session_id = duplicateSessionId` (null if unknown).
2. `possibleDuplicateFace` → `review`, `['possible_duplicate_face']`.
3. Account `Kadın` and `woman_staff_only` → `review`, `['staff_only']`.
4. Account `Kadın` and estimate ≠ `'female'` → `review`, `['gender_unsure']`.
5. Else provider status as today. On `approved` and account `Kadın` → `woman_verified_at = now()`.
- `woman_check_open` = true while the account's latest face check is `pending` or `review`, false otherwise (set in `start`, `refresh`, admin routes, sweep expiry).
- `start`: the `already` refusal for face applies only when the badge is valid **and** (account not `Kadın` or `woman_verified_at` set). Budget check skipped for a `Kadın` account while `womanRuleDay()` is set. `spentThisMonth` adds `0.10` per row with `gender_estimate IS NOT NULL`.
- `withdraw`, account erase, admin `reset` of `face`: also `woman_verified_at = NULL`, `woman_check_open = false`.
- `state()`: `on.id = idRequired()` (ID check hidden unless the payout switch is on), new fields `kinds: on.id ? ['id','face'] : ['face']`, `womanVerified`, `womanVerifyFrom`.

- [ ] **Step 1:** Tests: female estimate → approved + woman; male → review `gender_unsure`, not woman; estimate 500/timeout → review, one Didit session only; `DUPLICATED_FACE` → declined + `dup_user_id`; `POSSIBLE_DUPLICATED_FACE` → review; staff_only → review even with female; Erkek account approved without estimate call; `photo change keeps woman`; `withdraw clears woman`; budget 0 with day set: Kadın can start, Erkek can't; `already` lets an unverified Kadın with valid badge start; consent old version → 409. Run → FAIL.
- [ ] **Step 2:** Implement. Run `node --test test/verify.test.mjs` → PASS.
- [ ] **Step 3:** Full server suite → green. Commit "Kadın doğrulaması: yüz doğrulaması aynı yüzü ve cinsiyeti denetler".

### Task 5 (cix): staff decisions

**Files:**
- Modify: `server/api/verify.mjs` (`STAFF_SELECT`/`staffView`, `decide`), `docs/SUNUCU.md` table rows.
- Test: `server/api/test/verify.test.mjs`.

**Interfaces:** produces the `StaffCheck` fields and `decide` body listed in Task 1.

- [ ] **Step 1:** Tests: approve a `gender_unsure` face check of a Kadın → `woman_verified_at` set, `woman_staff_only=false`, badge on, audit before/after; reject → `woman_staff_only=true`; reject with `setGender:'Erkek'` → `users.gender='Erkek'`, audit has before/after gender, `announceLook` called (seat refresh); `setGender` on an `id` check or with `approve:true` → 400; `duplicate of deleted account` shows `duplicateOf: 'silinmiş hesap'`; non-admin → 403. Run → FAIL.
- [ ] **Step 2:** Implement (lock order: user row, then check, as today). Run → PASS; full suite green. Commit "Kadın doğrulaması: yönetim kararları".

### Task 6 (cix app): screens

**Files:**
- Modify: `app/src/lib/verify-core.ts` (parse `kinds`, `womanVerified`, `womanVerifyFrom`, reasons `gender_unsure`/`staff_only`/`possible_duplicate_face` → text "Ekibimiz inceliyor; sonuç burada yazacak."), `app/src/lib/live/verify.ts`, `app/src/app/kimlik-dogrulama.tsx` (draw only `state.kinds`, falling back to both when missing; face card title "Yüz doğrulaması", why-text for a Kadın: "Profilinde kadın görünmen ve kadın hesap özellikleri için gerekir."), `app/src/lib/live/me.ts` or wherever `/api/me` is parsed (two new fields, defensive), `app/src/app/(tabs)/profil.tsx` (strip under the header for a Kadın not verified while `womanVerifyFrom` is set: before the day "<gün> tarihine kadar yüzünü doğrula, yoksa profilinde kadın görünmez"; after: "Profilinde kadın görünmüyor: yüzünü doğrula"; tap → `/kimlik-dogrulama`), `app/src/app/giris/profil.tsx` (one line under the chips when Kadın is picked: "Kadın hesaplar yüz doğrulaması yapar; profil fotoğrafınla eşleşen kısa bir selfie."), the shared error handler that maps `woman_verify_needed` to opening `/kimlik-dogrulama` (same place `id_required` is handled).
- Test: `app/tests/verify-core.test.ts` (new cases), `app/tests/store-words.test.ts` stays green.

- [ ] **Step 1:** Tests in `verify-core.test.ts`: `kinds` missing → both; `['face']` → face only; malformed `womanVerifyFrom` → null; new reasons map to the review sentence. Run `npm test` → FAIL.
- [ ] **Step 2:** Implement. Run `npx tsc --noEmit && npx expo lint && npm test` → clean.
- [ ] **Step 3:** Commit "Kadın doğrulaması: uygulama ekranları".

### Task 7: docs, checks, PRs

**Files:** `docs/YUZ_DOGRULAMA.md` (rewrite "Kısaca" for the woman check; owners' 30 Nov decisions; setup: Didit console duplicate action Review, budget, lawyer), `docs/SUNUCU.md`, `docs/DURUM_LISTESI.md`.

- [ ] **Step 1:** Update docs. Full server suite, app checks, panel checks → green (Windows-only failures known in memory `local-tooling` are noted, not fixed).
- [ ] **Step 2:** Push both branches; open the panel PR (draft) first, then cix PR (draft) via Claude in Chrome, Turkish description: what changes for owners, the setting day, Didit console step, cost, older APKs, ending with the Claude Code line. Do not merge.
