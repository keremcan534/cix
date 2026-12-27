# Similar Club

<!-- Türkçe not (Claude'a gönderilmez, yer kaplamaz): Claude'un her oturumda okuduğu rehber. Yalnız her işte gereken
kurallar burada durur; sunucuya ya da uygulamaya özgü olanlar .claude/rules/ içinde, o dosyalara dokunulunca okunur.
200 satırı geçmesin. Koddan ya da belgelerden okunabilen bir şey buraya yazılmaz. -->

A Turkish social voice-room app (rooms, gifts, coins, diamonds, agencies, families, PK, games). It is **live, with real
users and real money**. The owners are not engineers: they rely on you to notice what they would miss.

## Working with the owners

- Answer in Turkish: short, plain words, the outcome first, no jargon or code. User-facing text, `docs/`, commit messages
  and PR text are Turkish; code comments are English.
- Carry a task through to a checked result without stopping for choices you can settle from the code. Ask, with your
  recommendation, only for what is theirs: money rules, accounts, what ships.
- Build what was asked. If it has a consequence they didn't mention (older APKs, money, store policy, moderation, load),
  handle it and say so in one line. Other problems you notice: name them, don't fix them unasked. No legal caveats in
  reports.
- When a page, menu or setting moves or is renamed, tell them `eski ad → yeni yeri`.
- Never print a secret or a server UUID; people go by their app ID, rooms by the owner's ID.

## Done once, not three times

The owners explain well and send pictures; work still came back to them because of these four gaps. Close them each time:

- **Everywhere.** Search for the other places that show or do the same thing (other screens, dark mode, men and women,
  iPhone, the panel) and change them together.
- **Nothing earlier breaks.** Before touching a screen or rule, read `docs/TEKRAR_ETMESIN.md` and the area's git history:
  what the owners asked for there stays. When they say something a second time, add a line to that file.
- **The whole life of it.** Something that can be seen can also be added, edited, removed and undone, by the right staff,
  and existing data is moved in. For more than a small fix, first show one picture and a short list of what it will do and
  what is left out; ask once, then finish.
- **"Düzeldi" only after seeing it.** Reread their message and check it sentence by sentence on the running screen. What
  needs a phone or a store release is "yazıldı, telefonda denenmedi" until someone tried it. Say every gap in the report.

## Needs the owners' yes

Merging to the default branch, any write to the live database (reading is fine), bringing back a feature they had
removed. Store uploads and review submissions are done by the owners. Back up before a change to live data.

## Layout

- `app/`: Expo (React Native, Expo Router). `src/lib/live/*` talks to the server; without `EXPO_PUBLIC_API_URL` it is a
  local demo.
- `server/api/`: Node 22 API, no framework, one module per feature; `index.mjs` routes, `migrations/*.sql` run at start.
- `server/infra/`: compose, Caddy, LiveKit, backup, load test. `website/`: similarclub.online.
- Finance panel: its own repo, `keremcan534/cixcontrol` (Node 24, SQLite, Preact). It calls the admin API through
  `server/api/panel.mjs`.
- `docs/` is large: search it and read the part you need, never a whole file. `DENETIM.md` open risks, `SUNUCU.md` every
  endpoint and migration, `PARA_DENETIMI.md` money, `DURUM_LISTESI.md` what the app really does, `YUK_TESTI.md` load.

## Shipping

- Default branch: `ccr-0c79d9d5-0hfb46`. A merge that touches `server/**` deploys to production after the tests; one that
  touches `app/**` builds a preview APK. `GET https://api.similarclub.online/api/health` shows the live commit.
- Merge the panel first. A deploy takes the panel's `main` only if that commit's own CI passed; a panel-only change needs
  the `Server` workflow run by hand.
- Store builds are run by hand: `play.yml` (AAB), `testflight.yml` (iOS). Phones get app changes only with a store release,
  so say which part is live now and which waits for it.

## Checks

Run the whole suite of every part you changed, not only the new tests: drift, `my-data` and source-text tests catch what a
feature's own test doesn't.

- App: `cd app && npx tsc --noEmit && npx expo lint && npm test`
- Server: `cd server/api && PGHOST=127.0.0.1 PGPORT=5432 POSTGRES_USER=postgres POSTGRES_PASSWORD=… node --test --test-concurrency=4 test/*.test.mjs`
  (a running Postgres; the video tests also need `ffmpeg` and Python with numpy and Pillow)
- Panel: `npm test && npx tsc --noEmit`

For a bug, reproduce it and find the cause before changing code; the fix comes with a test that failed before it. A test
that fails only sometimes has a cause too: find it, don't loosen the test. To call a failure "not ours", show it on the
default branch. After a deploy, check the change on live. Report what failed or wasn't tried.

## Rules for every change

**Money.** The server decides every price and balance; the app sends only what it *showed* (`price`, `usdTry`), and a moved
value is refused (409 `price_changed` / `rate_changed`, `update_required` for an older app) with nothing moved. Every money
write is idempotent on `ref` (`once`, `claimRef`), and checks that can change come after the ref claim. The ledger is
append-only. Amounts are integers through `money-math.mjs`, never float sums. Money leaving the platform goes through
`finance-guard.mjs`; a setting that moves money goes into `CRITICAL` in `live-registry.mjs`.

**Older apps stay in use.** Never change a response an older app parses: add fields, or put new behaviour behind a request
flag or version. Decide what an older app sees, and test it.

**Data on both sides.** Gifts (`catalog.mjs` ↔ `app/src/data/mock.ts`), sticker packs (`stickers.mjs` ↔
`app/src/data/catalog.ts`), shop items, packs and rules modules change together. The panel can override them on live, so
check the live value before quoting a name or price.

**Database.** A new numbered migration, never an edit of an applied one; fetch the default branch and renumber after its
last before merging. A table that references a user goes into `my-data.mjs`, or `my-data-tables.mjs` with the reason. A row
the catalog version depends on (`rev`) is never deleted.

**Admin and panel.** Admin routes check `role = 'admin'` and write `audit_events`. A route the panel calls goes in
`PANEL_ROUTES` here and in the panel's `APP_ROUTES` with a permission. A new upload kind goes in `media.mjs` (`KINDS`,
`FILE_KEY`, `SENT_AS`) and the panel's `UPLOADS`.

**Ekip test hesapları** (`docs/EKIP_TEST.md`). A test account never trades value with a real person, cashes out, or shows in
a ranking, bonus, commission, count or the finance feed. A new list, ranking, reward or money route adds the matching
helper of `crew-rule.mjs` (`notCrew`, `crewSeen`, `sameSide`, `isCrew`).

**User content.** Validate type, size, magic bytes and dimensions on the server; text goes through the contact filter.
Error sentences are Turkish and say what to do.

**Chance features and cash-outs.** 18+ app. Şanslı hediye, Oda roketi and the providers' games are opened and closed by the
owners from the panel: don't widen them, or change a rate or limit, unasked. The app's own old games (Oyun Salonu, Şanslı
çanta) stay deleted. Yörünge (22 Dec 2026, `docs/YORUNGE.md`) and Rüzgâr Gülü (24 Dec 2026, only an icon in the rooms,
`docs/RUZGAR.md`) came back as web games on our site, played through API oyunları: their code, pictures and words stay out
of the APK, their coins move only through the games' wallet, and their pages never state a limit, rate or chance. Gambling
words may not reach the APK or the app's responses outside the places `app/tests/store-words.test.ts` and
`server/api/test/app-words.test.mjs` allow.

## A feature is complete when

It covers the server (validation, limits, audit; tests for refusals, permissions, retries and concurrency), the app (a
malformed answer falls back, never crashes; tr/en/az words), older apps, the panel if staff must see or change it, account
deletion and `my-data`, a missing third-party key, and its docs (`SUNUCU.md` endpoint table, the feature's own page).
