#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
if ! docker compose version >/dev/null 2>&1; then
  echo "Install Docker Engine with Docker Compose v2 first." >&2
  exit 1
fi
if [ ! -f .env ]; then
  domain=${1:-}
  if ! printf '%s\n' "$domain" | grep -Eq '^[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}$'; then
    echo "Usage: sh launch.sh books.example.org" >&2
    exit 1
  fi
  secret=$(openssl rand -hex 48)
  printf 'ATLAS_DOMAIN=%s\nATLAS_SECRET=%s\n' "$domain" "$secret" > .env
fi
docker compose up --build --detach --wait --wait-timeout 180
echo "The reader is running. For a first owner invitation, run this privately over SSH."
echo "docker compose exec -T reader python manage.py invite --owner"
