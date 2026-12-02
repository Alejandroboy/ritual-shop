#!/usr/bin/env bash
# First deploy on a VPS: Docker → build → migrate → up.
# Run on the server from the repo root (after git clone + filled .env files).
#
#   git clone <repo> /opt/ritual-shop && cd /opt/ritual-shop
#   cp .env.example .env && cp apps/web/.env.example apps/web/.env.local
#   $EDITOR .env apps/web/.env.local
#   ./scripts/deploy-bootstrap.sh --domain ritual-test.example.org
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/_common.sh
source "$SCRIPT_DIR/deploy/_common.sh"

INSTALL_DOCKER=0
DOMAIN=""
DO_SEED=0
SKIP_BUILD=0

usage() {
  cat <<'EOF'
Usage: scripts/deploy-bootstrap.sh [options]

Fresh deploy on a VPS (run inside the cloned repo).

  --install-docker   Install Docker via get.docker.com if missing
  --domain HOST      Rewrite first site block in Caddyfile
  --seed             After migrate, run prisma/seed.group.ts
  --skip-build       Assume images already built
  -h, --help         Show this help

Prerequisites:
  .env                 from .env.example
  apps/web/.env.local  from apps/web/.env.example

After success, create the first admin:
  docker compose exec api sh -c \
    'ADMIN_EMAIL=... ADMIN_PASSWORD=... yarn tsx prisma/seed-admin.ts'
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --install-docker) INSTALL_DOCKER=1 ;;
    --domain)
      DOMAIN="${2:?--domain requires a hostname}"
      shift
      ;;
    --seed) DO_SEED=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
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

export INSTALL_DOCKER

cd "$ROOT"
log "==> ritual-shop bootstrap"
log "  root: $ROOT"

ensure_docker
require_cmd curl

if [[ -n "$DOMAIN" ]]; then
  log "==> Caddy domain"
  set_caddy_domain "$DOMAIN"
fi

log "==> validating env"
validate_prod_env

log "==> starting database & redis"
compose up -d db redis
wait_postgres

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  log "==> building images (api, web)"
  compose build api web
fi

migrate_db

if [[ "$DO_SEED" -eq 1 ]]; then
  seed_catalog
fi

log "==> starting full stack"
compose up -d

health_check

log ""
log "Bootstrap complete."
log "  Site:  $(env_get "$ENV_FILE" PUBLIC_WEB_URL)"
log "  Admin: docker compose exec api sh -c 'ADMIN_EMAIL=... ADMIN_PASSWORD=... yarn tsx prisma/seed-admin.ts'"
log "  Later: ./scripts/deploy-update.sh"
