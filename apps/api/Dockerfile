# Debian slim вместо Alpine: на NetAngels dl-cdn.alpinelinux.org / unofficial-builds
# часто SSL timeout. glibc + зеркало apt/npm обычно проходят.
FROM node:22.22.3-bookworm-slim AS dependencies

ARG NPM_REGISTRY=https://registry.npmmirror.com
# Yandex часто открыт с RU-VPS; запасной: mirrors.aliyun.com
ARG APT_MIRROR=mirror.yandex.ru

ENV NODE_ENV=development
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
ENV PRISMA_BINARIES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
ENV SHARP_DIST_BASE_URL=https://npmmirror.com/mirrors/sharp-libvips/
ENV npm_config_sharp_binary_host=https://npmmirror.com/mirrors/sharp
ENV npm_config_sharp_libvips_binary_host=https://npmmirror.com/mirrors/sharp-libvips
# headers для node-gyp (не unofficial-builds / не github)
ENV npm_config_disturl=https://cdn.npmmirror.com/binaries/node
ENV NODEJS_ORG_MIRROR=https://cdn.npmmirror.com/binaries/node
ENV npm_config_python=/usr/bin/python3

WORKDIR /app

# Подмена Debian mirror до apt-get (deb.debian.org тоже может висеть)
RUN set -eux; \
  if [ -f /etc/apt/sources.list.d/debian.sources ]; then \
    sed -i "s|deb.debian.org|${APT_MIRROR}|g; s|security.debian.org|${APT_MIRROR}|g" /etc/apt/sources.list.d/debian.sources; \
  fi; \
  if [ -f /etc/apt/sources.list ]; then \
    sed -i "s|deb.debian.org|${APT_MIRROR}|g; s|security.debian.org|${APT_MIRROR}|g" /etc/apt/sources.list; \
  fi; \
  apt-get update; \
  apt-get install -y --no-install-recommends python3 make g++ ca-certificates; \
  rm -rf /var/lib/apt/lists/*

COPY package.json yarn.lock ./
RUN yarn config set registry "${NPM_REGISTRY}" \
  && yarn config set network-timeout 600000 \
  && sed -i \
    -e "s|https://registry.yarnpkg.com|${NPM_REGISTRY}|g" \
    -e "s|https://registry.npmjs.org|${NPM_REGISTRY}|g" \
    yarn.lock \
  && yarn install --ignore-optional --network-concurrency 2

FROM node:22.22.3-bookworm-slim AS build

ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
ENV PRISMA_BINARIES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
ENV npm_config_disturl=https://cdn.npmmirror.com/binaries/node
ENV NODEJS_ORG_MIRROR=https://cdn.npmmirror.com/binaries/node

WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .

RUN DATABASE_URL="postgresql://localhost:5432/build" npx prisma generate
RUN yarn build

FROM node:22.22.3-bookworm-slim AS deploy

WORKDIR /app
ENV NODE_ENV=production

COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/prisma.config.ts ./prisma.config.ts
COPY package.json yarn.lock ./
COPY --from=build /app/dist ./dist

EXPOSE 3001
ENV PORT=3001
CMD [ "node", "dist/src/main.js" ]
