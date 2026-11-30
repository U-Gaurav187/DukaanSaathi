#!/bin/sh
set -eu

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: docker is not installed or not in PATH." >&2
  exit 1
fi

if [ ! -f .env.local ]; then
  cp .env.local.example .env.local
  echo "Created .env.local from .env.local.example (edit .env.local to add live API keys if desired)."
fi

echo "Starting DukaanSaathi local stack on http://localhost:8080 ..."
exec docker compose --env-file .env.local -f docker-compose.local.yml up --build
