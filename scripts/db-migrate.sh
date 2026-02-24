#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -f ".env" ]]; then
  echo "error: .env not found in $ROOT_DIR"
  echo "hint: cp .env.local.example .env && fill DATABASE_URL"
  exit 1
fi

set -a
# shellcheck disable=SC1091
source ".env"
set +a

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "error: DATABASE_URL is empty in .env"
  exit 1
fi

if ! command -v psql >/dev/null 2>&1; then
  echo "error: psql command not found"
  exit 1
fi

echo "running migrations against DATABASE_URL..."
for file in infra/db/migrations/*.sql; do
  echo "apply $file"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$file" >/dev/null
done

echo "db migrations completed"
