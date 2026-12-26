---
paths:
  - "server/**"
---
# Server

## Tests
- A test file that starts its own HTTP server closes it in `after()`, or the run hangs.
- Every test file ends with the money checks (`money-check.mjs` through `harness.mjs`). A starting balance comes from
  `h.credit` / `h.debit`, never raw SQL on the wallet tables. Money rows a test must write by hand go in one statement: the
  background check opens the breaker if it sees half of one.
- A new money route joins the mix in `test/money-fuzz.test.mjs`.

## Money and locks
- Server-made ledger refs contain `:`; client refs can't, so a client can't take one first.
- Lock accounts before a shared row (bank, round) and in the order the other routes use. Under a shared lock write a row
  once: writing it again re-checks its foreign keys and waits on `users`, which deadlocks.
- Lock people with `lockSendAccounts` (FOR NO KEY UPDATE) or FOR UPDATE, never FOR KEY SHARE: Postgres can lose that one
  when the row is updated at the same moment (`send-locks.mjs`).
- A refund or an account closing also counts money held in escrow (pending bonds).

## Speed
- One room can hold hundreds of people. A per-request sum over a growing table needs a cache or a summary table.
- `core.mjs` sends queries with values as prepared statements with a generic plan. A query on a big table whose best plan
  depends on the person carries `PLAN_PER_CALL` and is listed in `test/plan-per-call.test.mjs`; measure it on skewed data
  with `infra/loadtest/plan-audit/`.
- After changing a hot path (room list, `/api/room`, gifts, rankings, `/token`, `/api/live`) or raising a limit, run
  `infra/loadtest/` (`docs/YUK_TESTI.md`), never against the live server.
- Settings staff change at runtime go in `live-registry.mjs`, not in code.
