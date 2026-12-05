#!/usr/bin/env bash
# One load-test run on a Linux machine of its own (.github/workflows/load-test.yml; docs/LOAD_TEST_RESULTS.md): a fresh
# database, the API of one source folder and Postgres pinned to the server's cores, the virtual users on the others.
#   ci-run.sh <name> <server/api folder> <server cores> <tester cores> <scenario-load.mjs arguments...>
# PG_CONTAINER: the docker container Postgres runs in (pinned too). Results: $OUT/<name>.json and <name>.log.
set -euo pipefail
NAME=$1; API_DIR=$2; SERVER_CORES=$3; TESTER_CORES=$4; shift 4
HERE=$(cd "$(dirname "$0")" && pwd)
API_DIR=$(cd "$API_DIR" && pwd)
OUT=${OUT:-./load-results}
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
DB="load_${NAME//-/_}"
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGPASSWORD=ci
ulimit -n "$(ulimit -Hn)" || true
docker update --cpuset-cpus "$SERVER_CORES" "$PG_CONTAINER" > /dev/null
# What an earlier run left (its database, dirty pages, autovacuum of its tables) must not slow this one.
for old in $(psql -d postgres -Atqc "SELECT datname FROM pg_database WHERE datname LIKE 'load\_%'"); do psql -q -d postgres -c "DROP DATABASE $old WITH (FORCE)"; done
psql -q -d postgres -c CHECKPOINT
docker restart "$PG_CONTAINER" > /dev/null
for _ in $(seq 1 150); do pg_isready -q && break; sleep 0.2; done
sleep 5
psql -q -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB"
env POSTGRES_USER=postgres POSTGRES_PASSWORD=ci POSTGRES_DB="$DB" API_PORT=7890 \
  LIVEKIT_KEYS="yuk: load-test-only-secret-0123456789abcdef" \
  ALLOW_DEV_AUTH=1 ALLOW_TEST_TOPUP=1 TEST_TOPUP_DAILY=1000000000000 \
  RATE_IP=100000000 RATE_AUTH=100000000 RATE_ALL=100000000 RATE_SEND=100000000 RATE_SEND_IP=100000000 RATE_FILES=100000000 \
  PUSH_ENABLED=0 LOG_REQUESTS=0 ROOM_OPEN_GATE=0 \
  taskset -c "$SERVER_CORES" node "$API_DIR/index.mjs" > "$OUT/$NAME.api.log" 2>&1 &
API=$!
trap 'kill $API 2>/dev/null || true' EXIT
for _ in $(seq 1 300); do
  grep -q 'api on' "$OUT/$NAME.api.log" && break
  sleep 0.2
done
grep -q 'api on' "$OUT/$NAME.api.log" || { echo "API did not start"; tail -20 "$OUT/$NAME.api.log"; exit 1; }
echo "== $NAME: API and Postgres on cores $SERVER_CORES, users on $TESTER_CORES" | tee "$OUT/$NAME.log"
taskset -c "$TESTER_CORES" node "$HERE/scenario-load.mjs" --base http://127.0.0.1:7890 --api-pid "$API" \
  --psql psql --pgport 5432 --pgdb "$DB" --out "$OUT/$NAME.json" "$@" 2>&1 | tee -a "$OUT/$NAME.log"
kill $API 2>/dev/null || true
wait $API 2>/dev/null || true
trap - EXIT
# The money must still add up after every run (money-check.mjs).
(cd "$API_DIR" && PGDATABASE="$DB" node --input-type=module -e "
import pg from 'pg';
import { checkMoney, describeMoney } from './money-check.mjs';
const p = new pg.Pool();
const r = await checkMoney(p);
await p.end();
console.log(r.length ? 'PARA DENETIMI: SORUN ' + describeMoney(r) : 'para denetimi: temiz');
") 2>&1 | tee -a "$OUT/$NAME.log"
