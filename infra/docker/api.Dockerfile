# Multi-stage Dockerfile for CivicConnect API
FROM node:26.15.1-alpine AS base
WORKDIR /app

# Install workspace manifests for layer-cached dependency installation
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

# Development target used by local docker-compose.yml
FROM base AS dev
RUN npm ci
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build --workspace=@civicconnect/shared
ENV NODE_ENV=development
EXPOSE 4000
CMD ["npm", "run", "dev:api"]

# Production build stage
FROM base AS builder
RUN npm ci
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build --workspace=@civicconnect/shared && npm run build --workspace=@civicconnect/api

# Hardened production runtime (non-root user)
FROM node:26.15.1-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --omit=dev --workspace=@civicconnect/shared --workspace=@civicconnect/api --ignore-scripts

COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/apps/api/dist apps/api/dist

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/dist/server.js"]
