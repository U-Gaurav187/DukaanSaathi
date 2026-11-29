#!/bin/sh
set -eu
# Use a URL-safe hex password generated with: openssl rand -hex 32
case "$POSTGRES_APP_PASSWORD" in
  *[!A-Fa-f0-9]*|'') echo 'POSTGRES_APP_PASSWORD must be a non-empty hex string (openssl rand -hex 32).' >&2; exit 1 ;;
esac
case "$POSTGRES_WEBHOOK_PASSWORD" in
  *[!A-Fa-f0-9]*|'') echo 'POSTGRES_WEBHOOK_PASSWORD must be a non-empty hex string (openssl rand -hex 32).' >&2; exit 1 ;;
esac
case "$POSTGRES_WORKER_PASSWORD" in
  *[!A-Fa-f0-9]*|'') echo 'POSTGRES_WORKER_PASSWORD must be a non-empty hex string (openssl rand -hex 32).' >&2; exit 1 ;;
esac
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set=ON_ERROR_STOP=1 \
  --command="CREATE ROLE dukaan_app LOGIN PASSWORD '$POSTGRES_APP_PASSWORD' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;" \
  --command="CREATE ROLE dukaan_webhook LOGIN PASSWORD '$POSTGRES_WEBHOOK_PASSWORD' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;" \
  --command="CREATE ROLE dukaan_worker LOGIN PASSWORD '$POSTGRES_WORKER_PASSWORD' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;"
