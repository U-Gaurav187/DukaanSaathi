#!/usr/bin/env sh
set -eu

BACKUP_FILE="${1:-}"
if [ -z "$BACKUP_FILE" ] || [ ! -f "$BACKUP_FILE" ]; then
  echo 'Usage: CONFIRM_DATABASE_RESTORE=YES ./ops/restore-postgres.sh path/to/backup.dump' >&2
  exit 2
fi
if [ "${CONFIRM_DATABASE_RESTORE:-}" != 'YES' ]; then
  echo 'Refusing restore. Set CONFIRM_DATABASE_RESTORE=YES only after verifying the target database can be overwritten.' >&2
  exit 2
fi
if [ -f "$BACKUP_FILE.sha256" ]; then
  sha256sum -c "$BACKUP_FILE.sha256"
fi
# Validate the archive before stopping the application.
docker compose exec -T db sh -c 'pg_restore --list >/dev/null' < "$BACKUP_FILE"
docker compose stop app
if ! docker compose exec -T db sh -c 'pg_restore --clean --if-exists --no-owner --role="$POSTGRES_USER" -d "$POSTGRES_DB"' < "$BACKUP_FILE"; then
  echo 'Restore failed. Application remains stopped to avoid writes against a partially restored database.' >&2
  exit 1
fi
docker compose start app
printf 'Restore completed from %s\n' "$BACKUP_FILE"
