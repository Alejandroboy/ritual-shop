#!/usr/bin/env bash
# Run ON the VPS: which HTTPS endpoints answer (Docker registries / mirrors).
set -euo pipefail

urls=(
  https://registry-1.docker.io/v2/
  https://public.ecr.aws/v2/
  https://ghcr.io/v2/
  https://quay.io/v2/
  https://mirror.gcr.io/v2/
  https://dockerhub.timeweb.cloud/v2/
  https://mirror.yandex.ru/
  https://registry.npmmirror.com/v2/
  https://docker.m.daocloud.io/v2/
  https://huecker.io/v2/
  https://deb.debian.org/
  https://registry.npmjs.org/
  https://github.com/
)

printf '%-42s %6s %8s\n' 'URL' 'HTTP' 'seconds'
for u in "${urls[@]}"; do
  out="$(curl -sS -o /dev/null -w '%{http_code} %{time_total}' \
    --connect-timeout 8 --max-time 15 -I "$u" 2>/dev/null || echo '000 999')"
  code="$(printf '%s' "$out" | awk '{print $1}')"
  sec="$(printf '%s' "$out" | awk '{print $2}')"
  printf '%-42s %6s %8s\n' "$u" "$code" "$sec"
done

echo
echo "If every registry is 000/timeout, Docker pulls cannot work until the hoster"
echo "allows outbound HTTPS to a registry, or you import images another way."
