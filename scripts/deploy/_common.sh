#!/usr/bin/env bash
# Shared helpers for deploy-bootstrap / deploy-update.
# shellcheck disable=SC2034

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/docker-compose.yml")
ENV_FILE="$ROOT/.env"
WEB_ENV="$ROOT/apps/web/.env.local"
CADDYFILE="$ROOT/Caddyfile"

log() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "command not found: $1"
}

env_get() {
  local file="$1" key="$2" line value
  [[ -f "$file" ]] || return 1
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line#"${line%%[![:space:]]*}"}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    [[ "$line" == export\ * ]] && line="${line#export }"
    [[ "$line" == "$key="* ]] || continue
    value="${line#*=}"
    value="${value%$'\r'}"
    if [[ "$value" == \"*\" ]]; then
      value="${value#\"}"
      value="${value%\"}"
    elif [[ "$value" == \'*\' ]]; then
      value="${value#\'}"
      value="${value%\'}"
    fi
    printf '%s' "$value"
    return 0
  done <"$file"
  return 1
}

env_has_nonempty() {
  local v
  v="$(env_get "$1" "$2" || true)"
  [[ -n "${v:-}" ]]
}

require_env_keys() {
  local file="$1"
  shift
  local missing=() key
  for key in "$@"; do
    if ! env_has_nonempty "$file" "$key"; then
      missing+=("$key")
    fi
  done
  if [[ "${#missing[@]}" -gt 0 ]]; then
    die "missing or blank in $file: ${missing[*]}"
  fi
}

compose() {
  (cd "$ROOT" && "${COMPOSE[@]}" "$@")
}

ensure_docker() {
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    log "  ok  docker"
    return 0
  fi
  if [[ "${INSTALL_DOCKER:-0}" != "1" ]]; then
    die "Docker is not available. Install Docker Engine + Compose v2, or re-run with --install-docker"
  fi
  require_cmd curl
  log "==> installing Docker (get.docker.com)"
  curl -fsSL https://get.docker.com | sh
  if command -v systemctl >/dev/null 2>&1; then
    systemctl enable --now docker || true
  fi
  docker info >/dev/null 2>&1 || die "Docker installed but not usable (sudo usermod -aG docker \$USER && re-login)"
  log "  ok  docker installed"
}

validate_prod_env() {
  [[ -f "$ENV_FILE" ]] || die "missing $ENV_FILE — copy from .env.example and fill values"
  [[ -f "$WEB_ENV" ]] || die "missing $WEB_ENV — copy from apps/web/.env.example"

  require_env_keys "$ENV_FILE" \
    POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD \
    PUBLIC_WEB_URL JWT_SECRET ADMIN_EMAIL \
    S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY \
    MOYSKLAD_TOKEN DADATA_API_KEY \
    TELEGRAM_BOT_TOKEN TELEGRAM_BOT_USERNAME TELEGRAM_WEBHOOK_SECRET \
    SMTP_HOST

  local jwt
  jwt="$(env_get "$ENV_FILE" JWT_SECRET)"
  if [[ "${#jwt}" -lt 32 ]]; then
    die "JWT_SECRET must be at least 32 characters"
  fi

  local node_env
  node_env="$(env_get "$ENV_FILE" NODE_ENV || true)"
  if [[ -n "$node_env" && "$node_env" != "production" ]]; then
    log "warn: NODE_ENV=$node_env (expected production on VPS)"
  fi
}

set_caddy_domain() {
  local domain="$1"
  [[ -n "$domain" ]] || return 0
  [[ -f "$CADDYFILE" ]] || die "missing $CADDYFILE"
  if [[ ! "$domain" =~ ^[A-Za-z0-9.-]+$ ]]; then
    die "invalid domain: $domain"
  fi
  local tmp
  tmp="$(mktemp)"
  awk -v d="$domain" 'NR==1 { print d " {"; next } { print }' "$CADDYFILE" >"$tmp"
  mv "$tmp" "$CADDYFILE"
  log "  ok  Caddyfile domain → $domain"
}

wait_postgres() {
  local user db i
  user="$(env_get "$ENV_FILE" POSTGRES_USER)"
  db="$(env_get "$ENV_FILE" POSTGRES_DB)"
  log "==> waiting for Postgres"
  for ((i = 1; i <= 90; i++)); do
    if compose exec -T db pg_isready -U "$user" -d "$db" >/dev/null 2>&1; then
      log "  ok  pg_isready"
      return 0
    fi
    sleep 1
  done
  die "Postgres not ready after 90s"
}

migrate_db() {
  log "==> prisma migrate deploy"
  compose run --rm --no-deps api npx prisma migrate deploy
}

seed_catalog() {
  log "==> seed catalog (prisma/seed.group.ts)"
  compose run --rm --no-deps api yarn tsx prisma/seed.group.ts
}

health_check() {
  local url
  log "==> health checks"
  require_cmd curl
  # Prefer public URL if set; fall back to in-compose API via published edge is Caddy-only.
  url="$(env_get "$ENV_FILE" PUBLIC_WEB_URL || true)"
  if [[ -n "${url:-}" ]]; then
    local i code
    for ((i = 1; i <= 120; i++)); do
      code="$(curl -ksS -o /dev/null -w '%{http_code}' "$url/api/health" 2>/dev/null || true)"
      if [[ "$code" =~ ^[23][0-9][0-9]$ ]]; then
        log "  ok  $url/api/health  HTTP $code"
        return 0
      fi
      sleep 1
    done
    die "health check failed for $url/api/health (last HTTP ${code:-none})"
  fi

  if compose exec -T api wget -qO- http://127.0.0.1:3001/api/health >/dev/null 2>&1 \
    || compose exec -T api curl -fsS http://127.0.0.1:3001/api/health >/dev/null 2>&1; then
    log "  ok  api /api/health (via container)"
    return 0
  fi
  die "API health check failed"
}
