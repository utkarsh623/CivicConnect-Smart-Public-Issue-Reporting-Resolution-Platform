# Multi-stage Dockerfile for CivicConnect Web (Vite + Caddy static server)
FROM node:24.18.0-alpine AS base
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

# Development target used by local docker-compose.yml
FROM base AS dev
RUN npm ci
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build --workspace=@civicconnect/shared
ENV NODE_ENV=development
EXPOSE 5173
CMD ["npm", "run", "dev:web"]

# Production build stage
FROM base AS builder
RUN npm ci
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build --workspace=@civicconnect/shared && npm run build --workspace=@civicconnect/web

# Hardened production static server
FROM caddy:2.11.9-alpine AS runner
COPY infra/caddy/Caddyfile.static /etc/caddy/Caddyfile
COPY --from=builder /app/apps/web/dist /srv/web

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
