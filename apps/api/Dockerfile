FROM node:22-alpine AS dependencies
ENV NODE_ENV=development

# Native addons (argon2/bcrypt/sharp) when GitHub prebuilds are unreachable
RUN apk add --no-cache python3 make g++

# Mirrors for hosts often blocked on RU VPS (github.com / binaries.prisma via slow paths)
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
ENV npm_config_sharp_binary_host=https://npmmirror.com/mirrors/sharp
ENV npm_config_sharp_libvips_binary_host=https://npmmirror.com/mirrors/sharp-libvips

WORKDIR /app
COPY package.json yarn.lock ./
RUN yarn install --network-timeout 600000

FROM node:22-alpine AS build

RUN apk add --no-cache python3 make g++

ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma

WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .

# prisma.config.ts requires DATABASE_URL; generate does not connect to DB
RUN DATABASE_URL="postgresql://localhost:5432/build" npx prisma generate
RUN yarn global add @nestjs/cli
RUN yarn build

FROM node:22-alpine AS deploy

WORKDIR /app

ENV NODE_ENV=production
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/prisma.config.ts ./prisma.config.ts
COPY package.json yarn.lock  ./

COPY --from=build /app/dist ./dist

EXPOSE 3001

ENV PORT=3001

CMD [ "node", "dist/src/main.js" ]
