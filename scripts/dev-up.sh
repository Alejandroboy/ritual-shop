#!/usr/bin/env bash
# Local: start Postgres/Redis/MailHog, then turbo dev (api + web on the host).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/docker-compose.development.yml" --profile infrastructure)
ENV_FILE="$ROOT/.env"

log() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

DO_MIGRATE=0
SKIP_APPS=0

usage() {
  cat <<'EOF'
Usage: scripts/dev-up.sh [options]

  --migrate    Run prisma migrate deploy in apps/api before starting apps
  --infra-only Start docker infrastructure only (no yarn dev:all)
  -h, --help   Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --migrate) DO_MIGRATE=1 ;;
    --infra-only) SKIP_APPS=1 ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
  shift
done

cd "$ROOT"
[[ -f "$ENV_FILE" ]] || die "missing $ENV_FILE — copy from .env.example"

command -v docker >/dev/null 2>&1 || die "docker not found"
docker info >/dev/null 2>&1 || die "docker daemon not reachable"

log "==> infrastructure (postgres, redis, mailhog)"
"${COMPOSE[@]}" up -d

log "==> waiting for postgres"
user="$(grep -E '^POSTGRES_USER=' "$ENV_FILE" | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'")"
db="$(grep -E '^POSTGRES_DB=' "$ENV_FILE" | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'")"
for i in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T db pg_isready -U "${user:-ritual}" -d "${db:-ritual}" >/dev/null 2>&1; then
    log "  ok  postgres"
    break
  fi
  [[ "$i" -eq 60 ]] && die "postgres not ready"
  sleep 1
done

if [[ "$DO_MIGRATE" -eq 1 ]]; then
  log "==> prisma migrate deploy"
  (cd "$ROOT/apps/api" && yarn prisma:deploy)
fi

if [[ "$SKIP_APPS" -eq 1 ]]; then
  log "Infra only. Apps: yarn dev:all"
  exit 0
fi

log "==> yarn dev:all"
exec yarn dev:all
