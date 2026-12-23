#!/usr/bin/env bash
# Nightly database backup (/etc/cron.d/similar-backup, 03:30 UTC, as root):
#   pg_dump → /opt/similar/backups/similar-YYYY-MM-DD.sql.gz, kept 14 days on the server;
#   the finance panel's database, when it runs → backups/finance-YYYY-MM-DD.db.gz, kept the same way;
#   the evidence files of the panel's Yazılım talepleri → backups/talep-dosyalari/, each copied once and kept for good.
# Off the server, set in .env (the deploy writes them from the repository's secrets and variables):
#   BACKUP_S3_BUCKET      a private bucket on the photo storage's service (S3_ENDPOINT), never the public photo
#                         bucket. Its key is BACKUP_S3_KEY / BACKUP_S3_SECRET (else S3_KEY / S3_SECRET); a key that may
#                         only write there is best. This script never deletes there: the bucket's own lifecycle rule
#                         decides how long copies stay, so a stolen server key can't wipe them. The rule must spare
#                         talep-dosyalari/: an evidence file is sent once, not every night.
#   BACKUP_AGE_RECIPIENT  an age public key (age1…): copies that leave the server are encrypted to it, and only its
#                         private half, kept off the server, opens them (age -d -i key.txt file.age > file.gz).
#                         Without it they leave as plain gzip.
#   BACKUP_FTP_HOST       the site's hosting (GoDaddy cPanel), over encrypted FTP, with BACKUP_FTP_USER and
#                         BACKUP_FTP_PASSWORD: an FTP account of its own whose folder is outside public_html. Only copies
#                         encrypted to BACKUP_AGE_RECIPIENT go there; the databases are kept 30 days, evidence files for good.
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
FTP_HOST=$(get BACKUP_FTP_HOST)
FTP_USER=$(get BACKUP_FTP_USER)
PING=$(get BACKUP_PING_URL)

ok=0
stage=""
files_err=""
ftp_err=""
step="uygulama veritabanının yedeği alınamadı" # what went wrong if the run stops here
# The outcome for the panel's warning (alerts.mjs backup_failed / backup_stale). When Postgres itself can't be reached
# nothing is written, and the age of the last good run says it a day later. Never fails the run.
record() {
  local why=""
  if [ "$ok" != 1 ]; then
    [ -z "$files_err" ] || why="taleplere eklenen dosyalar eksik kaldı: $files_err"
    [ -z "$ftp_err" ] || why="${why:+$why; }yedek sunucu dışına gitmedi: $ftp_err"
    why=${why:-$step}
  fi
  timeout 60 docker compose exec -T postgres psql -q -v ON_ERROR_STOP=1 -v ok="$ok" -v why="$why" -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1 <<'SQL' ||
UPDATE backup_state SET ok_at = CASE WHEN :'ok' = '1' THEN now() ELSE ok_at END,
  failed_at = CASE WHEN :'ok' = '1' THEN NULL ELSE now() END, error = NULLIF(:'why', '') WHERE id = 1;
SQL
    echo "uyarı: sonuç veritabanına yazılamadı, panel bu yedeği bilmiyor"
}
finish() {
  [ -z "$stage" ] || rm -rf "$stage"
  record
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
step="panel veritabanının yedeği alınamadı"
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
step="yedek sunucu dışına gönderilemedi"

# The evidence files of the panel's Yazılım talepleri (pictures, videos; the panel stops at 5 GB together) are on its
# disk, not in its database: /data/talep-dosyalari/<first two letters>/<sha256>, never changed once written. So only
# the ones not here yet are copied, and a copy is kept only when its bytes give the sha256 in its name. Taken after the
# database, so every file that database speaks of is among them. A failure here never stops the databases' backup or
# its way off the server: it is kept in files_err and fails the run at the very end.
files=backups/talep-dosyalari
FILES_KEEP_FREE_KB=$((5 * 1024 * 1024)) # left free on the disk: the next nights' database backups need it, and so does Postgres
files_new=0
# With the hosting as the only place off the server, a file that has left for it isn't kept here as well: the panel's own
# and the hosting's are the two copies. Its bytes only pass through, so less room is enough.
files_pass=""
if [ -n "$FTP_HOST" ] && [ -z "$BUCKET$REMOTE" ]; then
  files_pass=1
  FILES_KEEP_FREE_KB=$((1024 * 1024))
fi
# The evidence files that have left for a place, one per line: one list per place and age key.
sent_list() { echo "$files.gonderilen-$(printf '%s %s' "$1" "$AGE_TO" | sha256sum | cut -c1-12)"; }
FTP_PLACE=":ftp:$FTP_USER@$FTP_HOST"
take_files() {
  local list new left size path free part="$files/.yarim" bad=0
  list=$(docker exec "$cid" sh -c 'if [ -d /data/talep-dosyalari ]; then cd /data/talep-dosyalari && find . -type f -printf "%s %P\n"; fi') ||
    { files_err="panelden dosya listesi alınamadı"; return; }
  # Finished files only (an upload under way is named gelen-…), and no name that could lead out of the folder.
  list=$(grep -E '^[0-9]+ [0-9a-f]{2}/[0-9a-f]{64}$' <<< "$list" || true)
  [ -n "$list" ] || return 0
  mkdir -p "$files" && chmod 700 "$files" || { files_err="$files açılamadı"; return; }
  new=$(grep -vxFf <(cd "$files" && find . -type f -printf '%s %P\n') <<< "$list" || true)
  left=$(sent_list "$FTP_PLACE")
  if [ -n "$files_pass" ] && [ -s "$left" ]; then new=$(awk 'NR == FNR { left[$0]; next } !($2 in left)' "$left" - <<< "$new"); fi
  while read -r size path <&3; do
    [ -n "$path" ] || continue
    free=$(df -Pk "$files" | awk 'NR == 2 { print $4 }')
    if [ $((${free:-0} - size / 1024)) -lt "$FILES_KEEP_FREE_KB" ]; then
      files_err="diskte yer az (boş: $((${free:-0} / 1024)) MB), kalan dosyalar kopyalanmadı"
      break
    fi
    if docker exec "$cid" cat "/data/talep-dosyalari/$path" > "$part" &&
      [ "$(sha256sum < "$part" | cut -d' ' -f1)" = "${path#*/}" ] &&
      chmod 600 "$part" && mkdir -p "$files/${path%/*}" && mv -f "$part" "$files/$path"; then
      files_new=$((files_new + 1))
    else
      echo "uyarı: kanıt dosyası kopyalanamadı ya da içeriği bozuk: $path"
      bad=$((bad + 1))
    fi
  done 3<<< "$new"
  rm -f "$part"
  [ "$bad" = 0 ] || files_err="${files_err:+$files_err; }$bad dosya kopyalanamadı"
}
if [ -n "$cid" ]; then take_files || files_err="${files_err:-kopyalama yarıda kaldı}"; fi

# Sends the evidence files that have not left for this place yet: send_files <rclone command> <place> [name of its list].
# What left is listed on the server (the bucket's key may not be allowed to look); with a new age key every file goes
# again, the old one may be lost.
send_files() {
  local list new path f name
  [ -d "$files" ] || return 0
  list=$(sent_list "${3:-$2}")
  touch "$list" || return 1
  new=$(cd "$files" && find . -type f -path './??/*' -printf '%P\n' | sort)
  new=$(grep -vxFf "$list" <<< "$new" || true)
  while read -r path <&3; do
    [ -n "$path" ] || continue
    f="$files/$path"
    name="talep-dosyalari/$path"
    if [ -n "$AGE_TO" ]; then
      f="$stage/kanit.age"
      name="$name.age"
      rm -f "$f"
      age -r "$AGE_TO" -o "$f" "$files/$path" || return 1
    fi
    "$1" copyto "$f" "$2/$name" || return 1
    echo "$path" >> "$list"
  done 3<<< "$new"
  rm -f "$stage/kanit.age"
}

# The site's hosting. The settings go to rclone through its environment, never the command line; the connection must be
# encrypted and its certificate right (rclone's default). One file at a time: shared hosting allows few connections.
to_ftp() {
  RCLONE_FTP_HOST="$FTP_HOST" RCLONE_FTP_USER="$FTP_USER" RCLONE_FTP_PASS="$ftp_pass" RCLONE_FTP_EXPLICIT_TLS=true \
    RCLONE_TRANSFERS=1 RCLONE_CHECKERS=1 rclone "$@"
}
ftp_pass=""
send_ftp() {
  local look list path
  ftp_pass=$(get BACKUP_FTP_PASSWORD)
  [ -n "$FTP_USER" ] && [ -n "$ftp_pass" ] || { ftp_err="BACKUP_FTP_USER ya da BACKUP_FTP_PASSWORD yok"; return 1; }
  [ -n "$AGE_TO" ] || { ftp_err="BACKUP_AGE_RECIPIENT yok, oraya şifresiz yedek gitmez"; return 1; }
  ftp_pass=$(printf '%s' "$ftp_pass" | rclone obscure -) || { ftp_err="rclone çalışmadı"; return 1; }
  look=$(to_ftp lsf ":ftp:") || { ftp_err="bağlanılamadı (sunucu adı, kullanıcı ya da şifre)"; return 1; }
  # Never where the site's visitors could fetch it, and not the whole hosting account either.
  if grep -qiE '^(public_html/|www/|index\.[a-z]+|\.htaccess)$' <<< "$look"; then
    ftp_err="FTP hesabının klasörü sitenin klasörü; public_html dışında ayrı bir klasör olmalı"
    return 1
  fi
  to_ftp copy "$stage" ":ftp:" || { ftp_err="veritabanı yedekleri gönderilemedi"; return 1; }
  sent="${sent:+$sent + }$FTP_HOST"
  to_ftp delete --min-age 30d ":ftp:" --include '/similar-*.sql.gz.age' --include '/finance-*.db.gz.age' ||
    echo "uyarı: $FTP_HOST üzerindeki 30 günden eski yedekler silinemedi"
  send_files to_ftp ":ftp:" "$FTP_PLACE" || ftp_err="kanıt dosyaları gönderilemedi"
  list=$(sent_list "$FTP_PLACE")
  if [ -n "$files_pass" ] && [ -s "$list" ] && [ -d "$files" ]; then
    while read -r path; do rm -f "$files/$path"; done < <(cd "$files" && find . -type f -path './??/*' -printf '%P\n' | grep -xFf "../${list##*/}")
  fi
  [ -z "$ftp_err" ]
}

sent=""
if [ -n "$BUCKET$REMOTE$FTP_HOST" ]; then
  # What leaves the server, in a private folder: the time in the name, encrypted when a recipient is set.
  stage=$(mktemp -d)
  stamp=$(date -u +%Y-%m-%dT%H%MZ)
  if [ -n "$AGE_TO" ]; then
    command -v age >/dev/null || { echo "age kurulu değil (sudo apt-get install -y age): yedek sunucu dışına gönderilmedi"; exit 1; }
  elif [ -n "$BUCKET$REMOTE" ]; then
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
    to_bucket() {
      RCLONE_S3_PROVIDER=Other RCLONE_S3_ENDPOINT="$endpoint" RCLONE_S3_REGION="${region:-auto}" \
        RCLONE_S3_ACCESS_KEY_ID="$key" RCLONE_S3_SECRET_ACCESS_KEY="$secret" RCLONE_S3_NO_CHECK_BUCKET=true \
        rclone "$@"
    }
    to_bucket copy "$stage" ":s3:$BUCKET"
    sent="$BUCKET"
  fi

  if [ -n "$REMOTE" ]; then
    rclone copy "$stage" "$REMOTE"
    rclone delete --min-age 60d "$REMOTE" --include 'similar-*.sql.gz*' --include 'finance-*.db.gz*'
    sent="${sent:+$sent + }$REMOTE"
  fi

  # Last, so the databases are already safe there.
  [ -z "$BUCKET" ] || send_files to_bucket ":s3:$BUCKET" || files_err="${files_err:+$files_err; }$BUCKET kovasına gönderilemedi"
  [ -z "$REMOTE" ] || send_files rclone "$REMOTE" || files_err="${files_err:+$files_err; }$REMOTE hedefine gönderilemedi"

  if [ -n "$FTP_HOST" ]; then
    rm -f "$stage/kanit.age"
    send_ftp || true
  fi
fi

note=""
[ "$files_new" = 0 ] || note=" + $files_new yeni kanıt dosyası"
echo "$(date -u +%FT%TZ) backup $out $(du -h "$out" | cut -f1)${fin:+ + $fin}$note${sent:+ → $sent}"
[ -z "$files_err" ] || echo "HATA: veritabanı yedeği alındı, ama kanıt dosyaları eksik kaldı: $files_err"
[ -z "$ftp_err" ] || echo "HATA: yedek bu sunucuda alındı, ama $FTP_HOST tarafına tam gitmedi: $ftp_err"
[ -z "$files_err$ftp_err" ] || exit 1
ok=1
