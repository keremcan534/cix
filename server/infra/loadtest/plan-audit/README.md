# Plan audit: does a kept (generic) plan get slow on skewed data?

Docs for the owners: `docs/YUK_TESTI.md` › Saklanan planlar. Run it after adding or changing queries on big tables
(gifts, messages, follows, ledger, sanctions, notices), and mark a flagged statement with `PLAN_PER_CALL`
(`server/api/core.mjs`) or give it an index that makes the generic plan good. Never against the live server.

A whole run, on a spare Postgres (16 or 17; ~15 GB of disk):

1. **Statements.** Run the server suite with `PG_STATEMENT_LOG=/path/statements.jsonl` set (`core.mjs` writes every
   distinct text with values and its first values). Any Postgres works for this step.
2. **Skewed data.** `createdb skew`, start the API once with `POSTGRES_DB=skew` so it applies the migrations, stop it,
   then run `gen/*.sql` in name order with `psql -d skew -f` (about an hour; 200k users, hosts with up to 400k gifts,
   accounts with 165k followers; `gen/00_helpers.sql` first, it is dropped at the end). Then `VACUUM ANALYZE`.
   Write `hot.json` (named lists of hot and ordinary ids: see "hot.json" below; the generator scripts say which
   account numbers are hot).
3. **Measure.** `node measure.mjs --db skew --statements /path/statements.jsonl --hot hot.json --out runs/full.jsonl`
   (about 12–25 minutes for ~2400 texts), then read `runs/full.summary.txt`: "FLAGGED, and auto lands on the generic
   plan" are the ones production would run slowly.
4. **Check the marks.** `node check-marks.mjs <statement log>` lists flagged texts seen without the marker.


The API sends every statement that has values as a named prepared statement from its second use on
(`server/api/core.mjs` `PreparingClient`). Postgres then plans it per call (a *custom* plan, which sees the values)
for the first five calls on a connection, and after that keeps a *generic* plan (planned once, values unknown)
whenever that plan does not look dearer than the custom ones did (`plan_cache_mode = auto`). On skewed data the
generic plan can be far slower for the hot values (heartPoints: 17 to 31 ms instead of 0.35 to 0.7 ms for a fan of a
host with 300k gifts). This tool finds such statements:

- for every distinct text in `statements.jsonl` it measures, for the captured values and for hot ids, the custom plan
  and the generic plan (EXPLAIN ANALYZE, median of 3);
- it asks Postgres which plan `auto` would actually settle on with ordinary (cold) values;
- it ranks the statements whose generic plan is at least 3x and 2 ms slower for some value.

Plain Node 22, no dependencies of its own (it imports the API's `pg`: `server/api/node_modules/pg`, so run
`npm ci` in server/api first). Nothing is left in the database (see "What a run does to the database").

## Usage

```sh
cd server/infra/loadtest/plan-audit   # statements.jsonl and hot.json next to the script, or pass their paths

# Everything (defaults: --db skew, 127.0.0.1:5433, postgres/ci, statements.jsonl and hot.json next to the script):
node measure.mjs --out runs/full.jsonl                     # 2381 texts: about 25 minutes, see "Run time" below

# One statement, or a few:
node measure.mjs --out runs/heart.jsonl --only 'sender = $2 AND recipient = $1'
node measure.mjs --out runs/pk.jsonl --only 'SELECT * FROM users WHERE id = $1' --only 'SELECT coins FROM users WHERE id = $1'
node measure.mjs --out runs/again.jsonl --id 1995a56ce04e --id 0cd7bf59baae   # ids from an out file or a summary

# A sample (150 texts spread over the capture, the same ones every time), stopping and continuing:
node measure.mjs --out runs/sample.jsonl --sample 150
node measure.mjs --out runs/full.jsonl --limit 300
node measure.mjs --out runs/full.jsonl --resume            # measures what isn't in runs/full.jsonl yet (Ctrl-C safe)

# The summary again, other thresholds, no measuring:
node measure.mjs --out runs/full.jsonl --summary-only --min-ratio 2 --min-ms 1
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--db` | `skew` | database (`--host 127.0.0.1 --port 5433 --user postgres --password ci`; port 5432 is refused: other test runs use it) |
| `--statements` | `statements.jsonl` | captured texts, one JSON per line `{text, values, from}`; repeated texts: the first line counts; a half-written last line is skipped |
| `--hot` | `hot.json` | hot and typical ids (below) |
| `--out` | `measure-out.jsonl` | one JSON line per statement, appended as each is done |
| `--summary` | `<out>.summary.txt` | the ranked summary (also printed, and `<out>.summary.json`) |
| `--limit n` | all | the first n distinct texts (in capture order, after `--only` / `--id`) |
| `--sample n` | | n texts spread over the capture (those whose ids sort first; the same every run): to estimate a full run |
| `--only s` | | texts containing `s` (repeatable: any) |
| `--id x` | | the text with this id (repeatable) |
| `--lists a,b` | all hot lists | which hot lists of hot.json to use |
| `--workers` | 4 | parallel connections (one statement per connection at a time) |
| `--cap` | 12 | hot value sets per statement (besides the base set) |
| `--reps` | 3 | runs per plan per value set (median kept) |
| `--timeout` | `4s` | `statement_timeout` of one run |
| `--budget` | `60s` | time for one statement; value sets not started by then are skipped |
| `--min-ratio`, `--min-ms` | 3, 2 | flag when generic ≥ ratio × custom and ≥ ms slower |
| `--captured-at` | mtime of statements.jsonl | when the values were captured (for moving timestamps) |
| `--resume` | | keep the out file, measure only texts not in it (and those that failed for connection or tool reasons) |
| `--summary-only` | | summarize `--out` with the thresholds given |
| `--src` | `wt/server/api` | API sources, to name the file and line a flagged text comes from |
| `--quiet` | | no progress on stderr (findings are printed there as they come: `FLAG [id] +ms ×ratio at <set> ...`) |

### hot.json

An object of named lists (the data agent's `gen/hot.sql` writes about 60):

```json
{ "hot_host": ["<uuid>", "..."], "busy_room": ["<uuid>"], "busy_room_livekit": ["oda-<uuid>"],
  "busy_family": [1, 2, 3], "gift_pair_hot": [["<fan uuid>", "<host uuid>", 812]],
  "gift_id": { "most_common": "g1", "rare_expensive": "h2" },
  "cold_user": ["<uuid>", "..."], "ordinary_room": ["<uuid>"], "ordinary_family": [3000],
  "value_skew": { "...": {} }, "_notes": { "...": "..." } }
```

| Entry | How it is used |
| --- | --- |
| list of uuids (also behind a prefix: `oda-<uuid>`) | ids of people, rooms or agencies: which, is looked up in `users`, `rooms`, `agencies` at start (a list found in none is reported and not used) |
| list of whole numbers | ids of the entity its name says: family, moment, device, event, bond, pk, comment, call, gift (gift_events), purchase, ticket, sanction (a name with none of these is reported and not used) |
| list of `[uuid, uuid, ...]` items | pairs of people with much between them, tried together (below) |
| object of name → text or number (`gift_id`) | values for a text parameter compared with the column of that name |
| name starting with `cold` or `ordinary` | typical ids of its kind, for the base set; every other list is hot (`closed_room`, `deleted_user`, `admin` too: unusual values are worth a try) |
| `_...`, objects of objects (`value_skew`), anything else | not used (reported once) |

Without hot.json only the base set runs, with made-up ids that match no row.

## What it does for each statement

1. `PREPARE` the text (two names: one to measure, one to ask `auto`), and read its parameter types from
   `pg_prepared_statements.parameter_types` (the same types Postgres infers for the API's untyped node-pg values).
   A text that does not prepare (a temp table, a dropped object) is recorded with the error and skipped. Texts calling
   something that acts outside the transaction (`pg_sleep`, `pg_terminate_backend`, `pg_advisory_lock`, `dblink`, ...)
   are not run (`skipped_unsafe`).
2. Value sets. First, which parameters are ids, and of what: a `uuid` parameter, a text one holding a uuid (also
   behind a prefix such as `oda-`), a uuid array, and a whole-number parameter (or array) compared with a column of a
   known id kind (`family_id`, `f.id` where `f` is `families`, `moment`, `pk_id`, ...). The column a parameter is
   compared with (`col = $n`, `$n = t.col`, `col IN ($n`, `col = ANY($n)`, or the column at its place in
   `INSERT ... VALUES`) says the kind: a column or table naming a room or an agency, else a person (the `oda-` prefix:
   a room). Positions that held the same captured value are one parameter (`$1` and `$3` that were the same person
   stay the same person, `oda-X` and `X` the same room).
   - **base**: the captured values, written as node-pg would send them (`pg/lib/utils prepareValue`, then a literal
     cast to the parameter's type); each id parameter gets its own typical id of its kind (cold_user, ordinary_room,
     ordinary_family, ...; made-up uuids that match no row when the list runs out; whole numbers without a typical
     list stay as captured); arrays get typical ids element by element; a timestamp or date within 400 days of the
     capture moves by (now - capture time), so "the last 7 days" stays the last 7 days. Everything else (limits,
     offsets, texts, amounts) is kept.
   - **hot sets**, at most `--cap`: each id parameter tries the hot ids of its kind, each id once (many lists share
     their top ids: the top host is also the most called, followed, visited, ... `alsoIn` lists them), the first ids
     of lists before second ids; among those, ids of lists whose name words start the words of the columns and
     tables the parameter is compared with first (`blocked` in `blocks`: heavy_blocker[0], most_blocked[0]; `sender`:
     hot_sender_crowd[0]), then the ids hottest across all lists (sum of 1/(rank+1) over the lists holding them: the
     top host first); the label names the id's best list (`hot_*` first). The parameters take turns, so each gets its
     share of the cap. For heartPoints that gives, per person parameter, hot_sender_crowd[0], hot_host[0],
     moment_author_hot[0], bank[0], and the pairs. A hot id goes in alone, the others stay typical (`$2=hot_host[0]`, `$1=busy_room[0]`,
     `$3=busy_family[1]`); an array gets `[hot]` and `[hot, 3 typical]` (`$3=[hot_host[0]]`,
     `$3=[hot_host[0]+3 typical]`); a text parameter with known values gets each (`$2=gift_id.rare_expensive`); a
     parameter captured as NULL is tried too. With two person parameters, pairs keep up to 4 places: the first two
     person parameters get both people, both ways round (`$1/$2=gift_pair_hot[0]`, `$2/$1=gift_pair_hot[0]`).
3. In one transaction per statement:
   - **auto**: on the second prepared statement, five `EXPLAIN (FORMAT JSON) EXECUTE` with the base values under
     `plan_cache_mode = auto` (EXPLAIN goes through the same plan cache as the protocol's Bind/Execute, so these are
     the five custom plans), a sixth, then `pg_prepared_statements.generic_plans` tells whether the sixth got the
     generic plan. That is Postgres's own decision, not a model of it. The first of the five also has the planner dump
     its plan to this connection only (`debug_print_plan` with `client_min_messages = log` and
     `log_min_messages = panic`: nothing reaches the server log) to count the plan's range table, so the decision can
     be redone from costs and the margin shown (below). Then one `EXPLAIN` under `force_generic_plan` gives the
     generic plan's cost and shape even when running it times out.
   - the measured statement's generic plan is built once (an `EXPLAIN` under `force_generic_plan`) so that generic
     runs time the cached plan, as production runs it, and not its making;
   - **each value set**: `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) EXECUTE`, alternating custom
     (`force_custom_plan`) and generic (`force_generic_plan`), each run in a `SAVEPOINT` with
     `SET LOCAL plan_cache_mode`, `statement_timeout = 4s` and `lock_timeout = 1s`, rolled back after. First one run of
     each: when both plans are the same tree reading the same buffers with the same JIT use, they do the same work,
     the set can't be a finding and stops there (most sets: primary-key lookups and the like; `n: 1`). Otherwise 3
     runs of each in all, median kept. A plan that timed out or failed is not run again. When the generic plan looks
     slower (by the thresholds), 3 more runs of each and the median of all 6, so one stall of a busy machine doesn't
     make a finding. When JIT compiled the generic plan
     and not the custom one (its cost is over `jit_above_cost`), one more generic run with `jit = off` says how much
     of the time was compiling. A write that fails on a foreign key (a user id where a device id belongs) is measured
     again with `session_replication_role = replica` (no FK checks, no triggers) for both plans (`triggersOff`). When
     both plans time out with the base values, the hot sets are skipped (`base_timeout`: slow either way).
   - then `ROLLBACK`, `DEALLOCATE ALL`, `pg_advisory_unlock_all()`.

### How Postgres decides (and the correction)

`plancache.c` (same in 16 and 17): `choose_custom_plan` makes custom plans for the first five executions, then
compares the generic plan's cost with the *average* custom cost and takes the generic plan when
`generic_cost < avg_custom_cost`. A custom plan's cost includes a charge for planning (`cached_plan_cost(plan, true)`):
`1000 * cpu_operator_cost * (nrelations + 1)` where `nrelations = list_length(plannedstmt->rtable)`, the plan's
**range table** (every table, subquery, UNION arm, CTE, function and join entry, subplans included), not the number
of parameters. With the default `cpu_operator_cost` of 0.0025 that is 2.5 per range table entry plus 2.5: heartPoints
has 7 entries (3 tables, 4 subqueries) so 20; a primary-key lookup 1 entry, so 5. Once the generic plan is taken it
stays (no more custom plans are made, so the average never moves again) until the plan is invalidated (ANALYZE,
DDL); while custom plans are taken, every new one moves the average, so an expensive call (a hot value) can tip a
connection over to the generic plan for good. With the other calls like the base, a connection goes generic once the
share `f` of its calls like a given value passes `tipShare = (genericCost - avgCustomCost) / (customCost(value) -
customCost(base))`. For heartPoints on skew: 70.07 / (35482 - 57.7) = 0.2%: one call between the big fan and the top
host (custom cost 35482: the planner knows it is huge) within a connection's first ~505 heartPoints calls is enough,
and from then on every call for a popular host runs the generic plan (95 ms instead of 0.6 ms).

## Output

### Per statement (`--out`, one JSON line each)

| Field | Meaning |
| --- | --- |
| `id` | first 12 hex of sha1(text); stable across runs (use with `--id`, `--resume`) |
| `text`, `from`, `captured` | the text, the capture's `from`, the captured values (long ones shortened) |
| `status` | `ok`; `prepare_error` (+`error`); `no_params` (the text takes no parameters: nothing to compare); `skipped_unsafe`; `base_timeout` (both plans over the timeout with base values; hot sets skipped); `partial_budget` (`skippedSets` not run, budget used up); `connection_error` / `internal_error` (not measured; `--resume` retries them) |
| `types` | parameter types Postgres inferred, e.g. `["uuid","uuid","numeric","numeric","integer","numeric"]` |
| `idParams`, `idArrays`, `valueParams` | the id parameters found (`{at: [positions], kind, type}`: `user`/`room`/`agency` uuids, or `int` with an entity), id arrays, and text parameters with known values (`{at, column}`) |
| `notes` | e.g. more captured values than parameters |
| `writes`, `locks` | the plan has a ModifyTable (INSERT/UPDATE/DELETE, also in a CTE) / LockRows (FOR UPDATE) node |
| `timeoutMs`, `elapsedMs`, `worker`, `at` | the run's timeout, time spent on this statement, which connection, when |
| `auto` | what `plan_cache_mode = auto` does with the base values, see below |
| `sets[]` | one per value set, see below |

`auto`:

| Field | Meaning |
| --- | --- |
| `choice` | `generic` or `custom`: the plan Postgres used at the sixth call, from `counters` |
| `counters` | `pg_prepared_statements` `generic_plans` / `custom_plans` after the six calls (`{generic:1, custom:5}` = generic) |
| `customCost` | average estimated total cost of the five custom plans (they are equal: same values) |
| `rangeTable`, `statements`, `rangeTableExact` | range table entries of the custom plan (from the planner's dump; `rangeTableExact:false` = estimated from the plan's nodes because the user is not a superuser), and plans the text rewrites to (1 unless rules) |
| `planningCost` | `1000 * cpu_operator_cost * (rangeTable + statements)` |
| `avgCustomCost` | `customCost + planningCost`: what the generic plan's cost is compared with |
| `genericCost` | the generic plan's estimated total cost |
| `formula`, `agrees` | the decision redone from these costs (`genericCost < avgCustomCost`), and whether it matches `choice` |
| `marginPct` | `(avgCustomCost - genericCost) / avgCustomCost * 100`: positive = generic chosen, small = close call |
| `basePlan`, `genericPlan` | node lists (estimates, not run) of the base custom plan and of the generic plan |
| `error` | if the six calls failed (e.g. `division by zero` while planning with the values) |

`sets[]`:

| Field | Meaning |
| --- | --- |
| `label` | `base`, `$2=hot_host[0]` (list and rank in hot.json), `$1,$3=big_fan[0]` (positions that held the same captured id), `$4=[busy_room[0]]`, `$4=[busy_room[0]+3 typical]`, `$2=gift_id.most_common`, `$1/$2=gift_pair_hot[0]` (first id in `$1`, second in `$2`) |
| `hot` | `{list, rank, id, at: [positions], array?, pair?, alsoIn?}` for hot sets (a pair's `id` is both ids; `alsoIn`: other lists holding the same id) |
| `values` | the values used (shortened) |
| `custom`, `generic` | per plan, below |
| `comparable` | both plans have a time (a timeout counts as the timeout, a lower bound; errors don't compare) |
| `ratio`, `deltaMs` | generic ms / custom ms, generic ms − custom ms |
| `samePlan` | the two plans have the same tree (node types, relations, indexes, depth) |
| `sameWork` | `samePlan` and the same buffers and the same JIT use: a time gap can then only be noise |
| `flagged` | `ratio ≥ min-ratio` and `deltaMs ≥ min-ms` and not `sameWork` |
| `noise` | over the thresholds but `sameWork` (not flagged) |
| `genericTimedOut` | the generic plan never finished within the timeout |
| `confirmed` | present when a second round ran: the first round's medians and whether it still holds |
| `genericJitOff` | the generic plan once with `jit = off` (`{ok, ms, buffers}` or `{timedOut}`) when JIT may explain the gap |
| `triggersOff` | measured with `session_replication_role = replica` after a foreign-key failure |
| `autoIfFirst5` | `generic` / `custom`: what auto would pick if the first five calls had had *these* values (`genericCost < this set's custom cost + planningCost`) |
| `tipShare` | when auto keeps custom plans with the base values and this value's custom plan costs more: the share of a connection's calls like this value (the rest like the base) at which the running average of custom costs passes the generic cost, so the connection takes the generic plan for good (above 1: it can't) |

`custom` / `generic`:

| Field | Meaning |
| --- | --- |
| `ok`, `n` | at least one run finished; how many (1 when both plans did the same work on the first run) |
| `ms` | median of planning + execution time (what one call costs the server; the generic plan's planning is the cache lookup) |
| `execMs`, `planMs` | medians of each (`Execution Time`, `Planning Time` of EXPLAIN ANALYZE) |
| `runs` | each run's planning + execution, in order (the first one is often cold: disk reads) |
| `cost` | the plan's estimated total cost |
| `rows` | rows the top node returned |
| `buffers`, `read`, `temp` | shared buffers hit + read by the plan (top node; the steady signal on a noisy machine), the most read from disk in one run, temp blocks |
| `jit` | JIT-compiled functions (0 = no JIT) |
| `sig`, `nodes` | plan tree signature; the top three nodes and every scan/join, as `Node Type relation index (rows)`, `(never)` if not executed |
| `writes`, `locks` | as above |
| `timedOut`, `error` | a run hit the timeout; a run failed (`{code, message}`) |

### Summary (`<out>.summary.txt`, `.summary.json`)

- header: database, settings that shape plans (JIT, `random_page_cost`, `work_mem`, ...), input sizes, warnings
  (no hot.json, never-analyzed tables over 10k rows, not a superuser);
- counts: statuses, value sets, run errors, timeouts, "noise only" statements, auto's choices and whether the cost
  formula agreed with Postgres for every statement;
- **FLAGGED, and auto lands on the generic plan with the base values**: production runs the slow plan. Ranked by
  the worst set's `deltaMs`. Each: `+ms (×ratio)`, the worst set, custom vs generic time / buffers / JIT, id and
  source `file:line`, the text, the hot id, every flagged set, both plans' nodes, auto's costs and margin, and
  "if the first five calls had this value";
- **FLAGGED, but auto keeps custom plans with the base values**: latent. Not slow in production as long as the
  running average of a connection's custom plans keeps the generic plan dearer. "if the first five calls had this
  value: generic" means a connection whose first calls were for that hot id would settle on the generic plan (and
  then use it for everyone); "tips to generic for good once 1 in N of a connection's calls is like <set>" is the
  easiest way there (smallest `tipShare`): a small N means a latent finding is close to a real one;
- **not flagged, but the generic plan reads ≥10× the buffers (≥1000 more)**: not slower by the thresholds on this
  data, but doing much more work; the top 15 (all in `.summary.json` `buffersOnly`);
- **slow on both plans** (≥ 100 ms for some value): not a plan cache problem, but worth knowing (top 15; all in
  `.summary.json` `slowBoth`);
- prepare errors and run errors by message.

`.summary.json` has the same lists; each flagged entry also has `tip` and `repro`: a few lines to paste into psql (on
the same database) that prepare the text and EXPLAIN ANALYZE the worst value under both plans.

## Run time

The full capture (2381 texts) on skew (18 GB: users 200k, gift_events 3M, ledger 6.9M, ...) took **12 minutes** with
4 connections on Dec 5 (machine load average around 25 on 4 cores, other agents' tests running): 22689 value sets,
2862 s of measuring in all, 1.2 s per statement on average, the slowest 68 s (the 60 s budget is checked between value
sets). A `--sample 150` took 78 s and predicted it well. Slow statements are bounded by the timeout (4 s per run; a
plan that timed out is not run again) and the budget; `--workers` and `--cap` trade time for coverage.

## Proof (skew, Dec 5)

Full run: `runs/full-skew.jsonl`, `runs/full-skew.summary.txt` (and `.summary.json`) next to this file. Postgres's own
choice and the cost formula agreed for all 2378 statements that could be planned.

- **heartPoints** (`one-on-one.mjs:85`, id `1995a56ce04e`) is flagged. A cold person and the top host (~400k gifts
  received) as `$1=hot_host[0]`: custom 0.64 ms / 22 buffers, generic 98.0 ms / 3559 buffers (×154): the generic plan
  ANDs the sender index with the recipient index (399904 entries) instead of starting from the cold side. Also flagged
  with `$2=hot_host[0]` (79.7 ms), hot_sender_crowd[0], moment_author_hot[0]; not with bank[0] (same plan, same
  buffers). With cold values auto keeps custom plans here (generic cost 147.78 vs 57.71 + planning 20 = 77.71), but a
  connection tips to the generic plan for good once about 1 in 500 of its heartPoints calls is between the big fan and the
  top host (that custom plan costs about 35000; the exact share moves with the statistics), or once 27% are for the
  top host. On a dev database (the API's migrations plus `dev/seed.sql`: users 20k, gift_events 560k; dropped
  since) auto took the generic plan outright (generic cost 51.6 < 36.1 + 20), and node-pg's own named
  statement over the protocol settled on the generic plan after six calls just like the tool's EXPLAIN EXECUTE did
  (`dev/protocol-check.mjs`), as did a catch-all query on custom and a primary-key read on generic.
- **Primary-key lookups are not flagged**: 11 texts (`SELECT * FROM users WHERE id = $1`, `SELECT coins ... FOR
  UPDATE`, `UPDATE users SET coins = coins + $2 WHERE id = $1`, purchases / coin_lots / families by id), 117 value
  sets: the same plan in every set, none flagged, auto generic for all (harmless: same plan).

## What a run does to the database

Nothing stays: every measured run is inside a savepoint rolled back right after, each statement's transaction is
rolled back, prepared statements are deallocated and session advisory locks released after each statement. What
does change: sequences advance (`nextval` is not transactional); rolled-back UPDATEs and INSERTs leave dead row
versions, and a statement that updates many rows (a sweep, a decay job) leaves them on every run (up to 12 per value
set), so a table can bloat until autovacuum cleans it, which slows later reads of it a little; on an empty,
never-analyzed table they can trigger an ANALYZE, which changes later plans. After a full run, `VACUUM ANALYZE` of
the database puts it back as it was for the next one. While a run holds row locks, another connection touching the
same rows waits up to 1 s.

## Known limits

- **Noise.** The timings come from a shared machine (other agents' test runs; load average ~25 on 4 cores while this
  was written). Medians, the second round for anything that looks slower, and the "same plan, same buffers, same
  JIT = noise" rule keep false findings out, but small differences (a few ms) are not reliable: a finding near the
  thresholds can come and go between runs (measure it again with `--id`). `buffers` does not depend on load: compare
  it when in doubt.
- **What is varied.** Ids (uuids; whole numbers only where the compared column names a known entity) and text
  parameters with known values (gift_id). Skew in anything else (a time window, a big OFFSET, a status, a code) is
  measured only at its captured value from the test run, which is often trivial (empty array, OFFSET 0, a test
  name). A parameter's kind comes from the column it is compared with in the text: one used only inside an
  expression (`LEAST($1, $2)`, `coalesce($1, ...)`) counts as a person, and an id compared with nothing gets person
  ids, which for a room or a family just find nothing (a wasted set, not a wrong finding).
- **Cap.** `--cap 12` hot sets per statement: with two person parameters and pairs that is 4 ids per parameter (of
  about 13 distinct first ids across hot.json's 25 lists of people), the matching and most widely hot ones first.
  hot.json's own key order is not used (it comes out sorted by key length). Raise `--cap` for a closer look at one
  statement (`--id`), or narrow the lists with `--lists`.
- **Unique keys.** An INSERT whose captured key (a ref, a pair) already exists in the database fails with a unique
  violation for that set (190 of the 308 run errors in the full run): not compared.
- **Captured values are the first ones seen** in the test run, not typical production values; the base set may be
  less selective or more than production's calls.
- **auto is one connection's view.** `choice` is what a connection does after five calls with the base values.
  Production connections see mixed values; `autoIfFirst5` and `tipShare` per set show how far that is from going
  generic, assuming the other calls are like the base (they are not all cold in production, which makes tipping
  easier still). "For good" means for the connection's life: the API's pool (`core.mjs`, node-pg defaults) closes
  a connection idle for 10 s, so under steady traffic connections, and a generic plan they settled on, live long;
  at quiet times they come and go and start over.
- **Forcing reaches inside functions.** `plan_cache_mode` also applies to SQL run by PL/pgSQL triggers and functions,
  so the generic measurement uses generic plans there too, while production's auto may not.
- **Writes.** Measured for real in rolled-back savepoints. After a foreign-key failure they run without triggers
  (`triggersOff`: no FK checks, no trigger work in the time). Other failures caused by the substituted values (check,
  unique, not-null violations) leave that set uncompared (listed under run errors).
- **Version.** This cluster is PostgreSQL 16; production runs 17 with default settings. The plan cache rule is the
  same in both; planner differences between versions are not covered. `shared_buffers` here is 512MB (production's
  container default is 128MB), so here more data is cached.
- **JIT** is on here as in production (default settings): a generic plan whose cost passes `jit_above_cost` (100000)
  pays compilation on every call, which shows in its time; `genericJitOff` separates the two.
- **Capture time** is the statements file's modification time unless `--captured-at` is given: timestamps can be off
  by the length of the capture run (about 20 minutes).
- **Range table without superuser** is estimated from the plan's nodes (`rangeTableExact: false`), so `formula` may
  then disagree with `choice` on close calls; `choice` is always Postgres's own.
- **Plan signature** compares node types, relations, indexes and depth, not conditions; two plans with the same
  signature can still differ in index conditions (their buffers then differ, so they are not called noise).
