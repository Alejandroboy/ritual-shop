#!/usr/bin/env bash
# Local: stop development infrastructure containers.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/docker-compose.development.yml" --profile infrastructure)

cd "$ROOT"
"${COMPOSE[@]}" down "$@"
printf 'Infrastructure stopped.\n'
