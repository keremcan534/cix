#!/usr/bin/env bash
# Restoring a backup (run in /opt/similar as root):
#   ./restore.sh --check backups/similar-2026-10-30.sql.gz   loads it into a scratch database, counts the
#                                                           rows, drops it. The live data is not touched.
#   ./restore.sh backups/similar-2026-10-30.sql.gz           REPLACES the live database with the backup:
#                                                           stops the API, recreates the database, loads
#                                                           the file, starts the API. Asks first.
# Try --check once a month: a backup is only proven when it has been restored.
set -euo pipefail
cd "$(dirname "$0")"

get() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
DB_USER=$(get POSTGRES_USER)
DB_NAME=$(get POSTGRES_DB)
DB_NAME=${DB_NAME:-$DB_USER}
psql() { docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -q -U "$DB_USER" "$@"; }

check=0
if [ "${1:-}" = "--check" ]; then check=1; shift; fi
file=${1:?kullanım: ./restore.sh [--check] backups/similar-YYYY-MM-DD.sql.gz}
[ -f "$file" ] || { echo "dosya yok: $file"; exit 1; }
gzip -t "$file"

if [ "$check" = 1 ]; then
  scratch=restore_check
  psql -d postgres -c "DROP DATABASE IF EXISTS $scratch" -c "CREATE DATABASE $scratch"
  gunzip -c "$file" | psql -d "$scratch" >/dev/null
  psql -d "$scratch" -At -c "SELECT 'kullanıcı ' || count(*) FROM users" -c "SELECT 'işlem kaydı ' || count(*) FROM ledger" -c "SELECT 'son işlem ' || coalesce(max(created_at)::text, '-') FROM ledger"
  psql -d postgres -c "DROP DATABASE $scratch"
  echo "yedek sağlam: $file"
  exit 0
fi

read -r -p "Canlı veritabanı ($DB_NAME) $file ile DEĞİŞTİRİLECEK. Yazarak onayla (evet): " answer
[ "$answer" = "evet" ] || { echo "vazgeçildi"; exit 1; }
# The current state first, under its own name (not today's backup, which may be the file being restored),
# in case the wrong file was chosen.
mkdir -p backups
before="backups/before-restore-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
docker compose exec -T postgres pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges | gzip > "$before"
echo "şimdiki hali saklandı: $before"
docker compose stop api
# The finance panel keys its events by ledger and purchase ids (finance-sync.mjs: ledger-<id>, purchase-<id>,
# refund-<id>). The restored database must never hand out an id the live one already gave, or a new movement takes
# the key of a lost one the panel still holds (refused for good, or a refund reverses someone else's purchase). So
# the highest ids given so far are read first and the restored sequences start after them.
seq_sql="SELECT greatest(coalesce((SELECT max(id) FROM ledger), 0), coalesce(pg_sequence_last_value(pg_get_serial_sequence('ledger', 'id')::regclass), 0))
  || ' ' || greatest(coalesce((SELECT max(id) FROM purchases), 0), coalesce(pg_sequence_last_value(pg_get_serial_sequence('purchases', 'id')::regclass), 0))"
marks=$(psql -d "$DB_NAME" -At -c "$seq_sql" 2>/dev/null) || marks=""
[[ "$marks" =~ ^[0-9]+\ [0-9]+$ ]] || { marks="0 0"; echo "uyarı: canlı veritabanındaki son kayıt numaraları okunamadı"; }
read -r ledger_hi purchases_hi <<< "$marks"
psql -d postgres -c "DROP DATABASE IF EXISTS \"$DB_NAME\" WITH (FORCE)" -c "CREATE DATABASE \"$DB_NAME\" OWNER \"$DB_USER\""
gunzip -c "$file" | psql -d "$DB_NAME" >/dev/null
psql -d "$DB_NAME" -At \
  -c "SELECT setval(pg_get_serial_sequence('ledger', 'id'), greatest((SELECT coalesce(max(id), 0) FROM ledger), ${ledger_hi:-0}, 1))" \
  -c "SELECT setval(pg_get_serial_sequence('purchases', 'id'), greatest((SELECT coalesce(max(id), 0) FROM purchases), ${purchases_hi:-0}, 1))" >/dev/null
echo "yeni işlem ve satın alma numaraları $ledger_hi / $purchases_hi sonrasından başlar"
docker compose start api
echo "geri yüklendi: $file"
echo "Finans paneli kendi veritabanını tutar: bu yedekten sonraki alımlar, hediyeler ve iadeler panelde hâlâ görünür."
echo "Panelin aynı geceki yedeğini (backups/finance-…db.gz) geri yükleyin veya o saatlerin hareketlerini panelde elle düzeltin."
