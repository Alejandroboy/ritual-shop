#!/usr/bin/env bash
# Быстрая проверка, какие CDN открыты с VPS (NetAngels и т.п.).
set -euo pipefail

urls=(
  "https://dockerhub.timeweb.cloud/v2/"
  "https://registry.npmmirror.com/"
  "https://cdn.npmmirror.com/binaries/node/v22.22.3/node-v22.22.3-headers.tar.gz"
  "https://npmmirror.com/mirrors/sharp-libvips/"
  "https://registry.npmmirror.com/-/binary/prisma/"
  "https://mirror.yandex.ru/debian/"
  "https://mirrors.aliyun.com/debian/"
  "https://mirrors.aliyun.com/alpine/"
  "https://dl-cdn.alpinelinux.org/alpine/"
  "https://deb.debian.org/debian/"
  "https://github.com/"
  "https://binaries.prisma.sh/"
  "https://unofficial-builds.nodejs.org/"
  "https://registry-1.docker.io/v2/"
)

echo "==> outbound HTTPS probes (10s connect / 20s total)"
for u in "${urls[@]}"; do
  code="$(curl -4 -sS -o /dev/null -w '%{http_code}' --connect-timeout 10 --max-time 20 "$u" 2>/dev/null || echo FAIL)"
  printf '%-70s %s\n' "$u" "$code"
done

echo
echo "Нужны для сборки api (bookworm): npmmirror + mirror.yandex.ru/debian (или aliyun debian)."
echo "Если debian зеркала FAIL — на этой VM собрать образы нельзя, только docker load с другой машины."
