# Развёртывание ritual-shop

Стек: Nest API (`:3001`, префикс `/api`) · Next.js web (`:3000`) · PostgreSQL 16 · Redis 7 · Caddy (TLS).

| Окружение         | Compose                                                       | Что запускается                                                    |
| ----------------- | ------------------------------------------------------------- | ------------------------------------------------------------------ |
| Локально          | `docker-compose.development.yml` (`--profile infrastructure`) | Только Postgres, Redis, MailHog. API/web — на хосте                |
| VPS / тест / прод | `docker-compose.yml`                                          | Caddy, db, redis, api, web (порты наружу только у Caddy)           |

| Задача                    | Команда                         |
| ------------------------- | ------------------------------- |
| Локальный старт           | `yarn dev:up`                   |
| Локальная остановка инфры | `yarn dev:down`                 |
| Первый деплой на VPS      | `./scripts/deploy-bootstrap.sh` |
| Обновление VPS            | `./scripts/deploy-update.sh`    |

---

## 1. Локально

```bash
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
# заполни POSTGRES_*, JWT_SECRET, S3_*, интеграции, SMTP_*

cd apps/api && yarn install && cd ../..
cd apps/web && yarn install && cd ../..
yarn install

yarn dev:up --migrate
# или: docker compose -f docker-compose.development.yml --profile infrastructure up -d
#      cd apps/api && yarn prisma:deploy && yarn tsx prisma/seed.group.ts
```

Первый админ:

```bash
cd apps/api
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='не_короче_12' yarn tsx prisma/seed-admin.ts
```

---

## 2. Новый сервер (тестовый / прод)

### 2.1. Подготовка

1. DNS A/AAAA → IP сервера (домен совпадает с `PUBLIC_WEB_URL` и первой строкой `Caddyfile`).
2. Firewall: только `22`, `80`, `443` (и SSH через Cloudflare Access, если так настроено).
3. Docker Engine + Compose v2. Если `get.docker.com` недоступен (часто на VPS с фильтром исходящего HTTPS):

```bash
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
```

На 4 ГБ RAM перед первой сборкой полезен swap (2–4 ГБ).

### 2.2. Репозиторий и env

```bash
sudo mkdir -p /opt/ritual-shop
sudo chown "$USER":"$USER" /opt/ritual-shop
git clone git@github.com:Alejandroboy/ritual-shop.git /opt/ritual-shop
cd /opt/ritual-shop

cp .env.example .env
cp apps/web/.env.example apps/web/.env.local
```

В `.env` обязательно: `POSTGRES_*`, `PUBLIC_WEB_URL=https://<домен>`, `JWT_SECRET` (≥32), `ADMIN_EMAIL`, S3, MoySklad, DaData, Telegram, `SMTP_HOST`.

На VPS MailHog нет. Для теста без почтового сервера:

```env
MAIL_MODE=json
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
```

Письма не уходят наружу — nodemailer пишет JSON в логи API. Для реальной почты задай `MAIL_MODE=smtp` и свой SMTP.

`apps/web/.env.local` для Docker:

```env
API_BASE=http://api:3001/api
NEXT_PUBLIC_API_BASE=/api
DOCKER=1
INTERNAL_API_ORIGIN=http://api:3001
```

### 2.3. Caddy

Файл: `/opt/ritual-shop/Caddyfile` (mount в контейнер `caddy`).

- `/api/*` → `api:3001`
- остальное → `web:3000`
- TLS: Let's Encrypt автоматически, если DNS указывает на сервер и открыты 80/443

Домен меняется вручную в первой строке или флагом `--domain` у bootstrap.

### 2.4. Запуск

```bash
chmod +x scripts/deploy-bootstrap.sh scripts/deploy-update.sh scripts/deploy/_common.sh

./scripts/deploy-bootstrap.sh --domain ritual-test.example.org --seed
```

Скрипт: проверит Docker и env → поднимет db/redis → build api/web → `prisma migrate deploy` → опциональный seed → `up -d` → health.

Первый админ:

```bash
docker compose exec api sh -c \
  'ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=... yarn tsx prisma/seed-admin.ts'
```

Наружу с хоста торчат только **80/443** (Caddy). Postgres, Redis, API, web и MailHog — во внутренней сети compose.

---

## 3. Обновление стенда

```bash
cd /opt/ritual-shop
./scripts/deploy-update.sh --ref main --prune
```

Или вручную: `git pull` → `docker compose build api web` → `docker compose run --rm --no-deps api npx prisma migrate deploy` → `docker compose up -d --force-recreate api web caddy`.

---

## 4. Полезные команды

```bash
docker compose ps
docker compose logs -f api web caddy
docker compose exec api wget -qO- http://127.0.0.1:3001/api/health
curl -fsS https://<домен>/api/health
```

---

## 5. Архитектура на VPS

```
Internet → :80/:443 Caddy
              ├─ /api/*  → api:3001
              └─ /*      → web:3000
api → db:5432, redis:6379, S3, MoySklad, DaData, Telegram, SMTP (или MAIL_MODE=json)
```
