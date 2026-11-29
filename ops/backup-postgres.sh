#!/usr/bin/env sh
set -eu

BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/dukaansaathi-$STAMP.dump"
TMP="$OUT.tmp"
umask 077

cleanup() { rm -f "$TMP"; }
trap cleanup EXIT HUP INT TERM

docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$TMP"
test -s "$TMP"
mv "$TMP" "$OUT"
chmod 600 "$OUT"
sha256sum "$OUT" > "$OUT.sha256"
chmod 600 "$OUT.sha256"
printf 'Backup created: %s\n' "$OUT"
printf 'Store this dump and its checksum in encrypted, access-controlled off-site storage.\n'
