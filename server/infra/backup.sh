#!/usr/bin/env bash
# Nightly database backup (/etc/cron.d/similar-backup, 03:30 UTC, as root):
#   pg_dump → /opt/similar/backups/similar-YYYY-MM-DD.sql.gz, kept 14 days on the server;
#   the finance panel's database, when it runs → backups/finance-YYYY-MM-DD.db.gz, kept the same way.
# Off the server, set in .env (the deploy writes them from the repository's secrets and variables):
#   BACKUP_S3_BUCKET      a private bucket on the photo storage's service (S3_ENDPOINT), never the public photo
#                         bucket. Its key is BACKUP_S3_KEY / BACKUP_S3_SECRET (else S3_KEY / S3_SECRET); a key that may
#                         only write there is best. This script never deletes there: the bucket's own lifecycle rule
#                         decides how long copies stay, so a stolen server key can't wipe them.
#   BACKUP_AGE_RECIPIENT  an age public key (age1…): copies that leave the server are encrypted to it, and only its
#                         private half, kept off the server, opens them (age -d -i key.txt file.age > file.gz).
#                         Without it they leave as plain gzip.
#   BACKUP_RCLONE_REMOTE  the older way: a remote configured in the server's rclone (e.g. r2:similar-yedek); copies are
#                         kept 60 days there.
# Copies off the server carry the time in their name, so running this more often (hourly) adds copies, never
# overwrites one. BACKUP_PING_URL is called when it worked, and with /fail when it didn't, so a missed
# backup is noticed (healthchecks.io and similar).
set -euo pipefail
cd "$(dirname "$0")"

# .env is in docker's format (values may contain spaces, the deploy quotes them), so read single keys instead of
# sourcing it, without the quotes.
get() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | sed -e "s/^'\(.*\)'\$/\1/" -e 's/^"\(.*\)"$/\1/' || true; }
DB_USER=$(get POSTGRES_USER)
DB_NAME=$(get POSTGRES_DB)
DB_NAME=${DB_NAME:-$DB_USER}
REMOTE=$(get BACKUP_RCLONE_REMOTE)
BUCKET=$(get BACKUP_S3_BUCKET)
AGE_TO=$(get BACKUP_AGE_RECIPIENT)
PING=$(get BACKUP_PING_URL)

ok=0
stage=""
finish() {
  [ -z "$stage" ] || rm -rf "$stage"
  if [ -n "$PING" ]; then
    if [ "$ok" = 1 ]; then curl -fsS -m 10 "$PING" >/dev/null || true; else curl -fsS -m 10 "$PING/fail" >/dev/null || true; fi
  fi
}
trap finish EXIT

mkdir -p backups
out="backups/similar-$(date -u +%F).sql.gz"
docker compose exec -T postgres pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges | gzip -9 > "$out.tmp"
gzip -t "$out.tmp"
mv "$out.tmp" "$out"
find backups -name 'similar-*.sql.gz' -mtime +14 -delete

# The finance panel's database (SQLite in the financedata volume), when the panel runs: its own backup tool
# makes a consistent copy and checks it (integrity + audit chain) before it is taken out of the container.
fin=""
cid=$(docker ps -q --filter label=com.docker.compose.project=similar --filter label=com.docker.compose.service=finance)
if [ -n "$cid" ]; then
  fin="backups/finance-$(date -u +%F).db"
  docker exec "$cid" rm -f /data/backups/nightly.db
  docker exec "$cid" node server/tools/backup.ts /data/backups/nightly.db >/dev/null
  docker cp "$cid:/data/backups/nightly.db" "$fin.tmp"
  docker exec "$cid" rm -f /data/backups/nightly.db
  gzip -9 -f "$fin.tmp"
  mv "$fin.tmp.gz" "$fin.gz"
  fin="$fin.gz"
  find backups -name 'finance-*.db.gz' -mtime +14 -delete
fi

sent=""
if [ -n "$BUCKET$REMOTE" ]; then
  # What leaves the server, in a private folder: the time in the name, encrypted when a recipient is set.
  stage=$(mktemp -d)
  stamp=$(date -u +%Y-%m-%dT%H%MZ)
  if [ -n "$AGE_TO" ]; then
    command -v age >/dev/null || { echo "age kurulu değil (sudo apt-get install -y age): yedek sunucu dışına gönderilmedi"; exit 1; }
  else
    echo "uyarı: BACKUP_AGE_RECIPIENT yok, sunucu dışına şifresiz gidiyor"
  fi
  for f in "$out" $fin; do
    name=$(basename "$f" | sed -E "s/-[0-9]{4}-[0-9]{2}-[0-9]{2}\./-$stamp./")
    if [ -n "$AGE_TO" ]; then age -r "$AGE_TO" -o "$stage/$name.age" "$f"; else cp "$f" "$stage/$name"; fi
  done

  if [ -n "$BUCKET" ]; then
    photos=$(get S3_BUCKET)
    [ "$BUCKET" != "$photos" ] || { echo "BACKUP_S3_BUCKET herkese açık fotoğraf kovası olamaz: ayrı, gizli bir kova açın"; exit 1; }
    endpoint=$(get S3_ENDPOINT)
    endpoint=${endpoint%/}
    [ -z "$photos" ] || endpoint=${endpoint%/"$photos"}
    key=$(get BACKUP_S3_KEY)
    secret=$(get BACKUP_S3_SECRET)
    [ -n "$key" ] || { key=$(get S3_KEY); secret=$(get S3_SECRET); }
    [ -n "$endpoint" ] && [ -n "$key" ] && [ -n "$secret" ] || { echo "BACKUP_S3_BUCKET var ama S3_ENDPOINT veya anahtar yok"; exit 1; }
    region=$(get S3_REGION)
    # The storage settings go to rclone through its environment (never the command line, which other users can read).
    RCLONE_S3_PROVIDER=Other RCLONE_S3_ENDPOINT="$endpoint" RCLONE_S3_REGION="${region:-auto}" \
      RCLONE_S3_ACCESS_KEY_ID="$key" RCLONE_S3_SECRET_ACCESS_KEY="$secret" RCLONE_S3_NO_CHECK_BUCKET=true \
      rclone copy "$stage" ":s3:$BUCKET"
    sent="$BUCKET"
  fi

  if [ -n "$REMOTE" ]; then
    rclone copy "$stage" "$REMOTE"
    rclone delete --min-age 60d "$REMOTE" --include 'similar-*.sql.gz*' --include 'finance-*.db.gz*'
    sent="${sent:+$sent + }$REMOTE"
  fi
fi

ok=1
echo "$(date -u +%FT%TZ) backup $out $(du -h "$out" | cut -f1)${fin:+ + $fin}${sent:+ → $sent}"
