#!/usr/bin/env bash
# Update an existing VPS deploy: git pull → build → migrate → recreate.
# Run on the server from the repo root.
#
#   cd /opt/ritual-shop && ./scripts/deploy-update.sh
#   ./scripts/deploy-update.sh --ref main --prune
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/_common.sh
source "$SCRIPT_DIR/deploy/_common.sh"

SKIP_PULL=0
SKIP_BUILD=0
SKIP_MIGRATE=0
DO_PRUNE=0
GIT_REF=""

usage() {
  cat <<'EOF'
Usage: scripts/deploy-update.sh [options]

Rolling update on an existing VPS (run inside the repo).

  --skip-pull      Do not git fetch/pull
  --ref REF        checkout REF after fetch (branch/tag/sha)
  --skip-build     Do not rebuild images
  --skip-migrate   Do not run prisma migrate deploy
  --prune          docker image prune -f after success
  -h, --help       Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-pull) SKIP_PULL=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
    --skip-migrate) SKIP_MIGRATE=1 ;;
    --prune) DO_PRUNE=1 ;;
    --ref)
      GIT_REF="${2:?--ref requires a git ref}"
      shift
      ;;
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
log "==> ritual-shop update"
log "  root: $ROOT"

ensure_docker
validate_prod_env

if [[ "$SKIP_PULL" -eq 0 ]]; then
  require_cmd git
  log "==> git fetch"
  git fetch --prune origin
  if [[ -n "$GIT_REF" ]]; then
    log "==> git checkout $GIT_REF"
    git checkout "$GIT_REF"
  fi
  if git rev-parse --abbrev-ref HEAD >/dev/null 2>&1; then
    branch="$(git rev-parse --abbrev-ref HEAD)"
    if [[ "$branch" != "HEAD" ]]; then
      log "==> git pull --ff-only origin $branch"
      git pull --ff-only origin "$branch"
    fi
  fi
fi

compose up -d db redis
wait_postgres

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  log "==> building images (api, web)"
  compose build api web
fi

if [[ "$SKIP_MIGRATE" -eq 0 ]]; then
  migrate_db
fi

log "==> recreate app containers"
compose up -d --force-recreate api web caddy

health_check

if [[ "$DO_PRUNE" -eq 1 ]]; then
  log "==> docker image prune"
  docker image prune -f
fi

log ""
log "Update complete."
log "  Site: $(env_get "$ENV_FILE" PUBLIC_WEB_URL)"
