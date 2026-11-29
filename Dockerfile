# Single image: API (serving the web app), worker and migrations.
#   docker run IMAGE            -> api
#   docker run IMAGE worker     -> BullMQ worker
#   docker run IMAGE migrate    -> apply database migrations

FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

# Install every dependency and build the web app.
FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @repo/web build

# Production dependencies of the API and the worker only.
FROM base AS prod-deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/queue/package.json packages/queue/
COPY packages/storage/package.json packages/storage/
RUN pnpm install --prod --frozen-lockfile --filter "@repo/api..." --filter "@repo/worker..."

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    API_PORT=3000 \
    WEB_DIR=/app/apps/web/dist \
    STORAGE_DIR=/data/storage
WORKDIR /app
COPY --from=prod-deps /app ./
COPY apps/api/src apps/api/src
COPY apps/worker/src apps/worker/src
COPY packages/core/src packages/core/src
COPY packages/db/src packages/db/src
COPY packages/queue/src packages/queue/src
COPY packages/storage/src packages/storage/src
COPY packages/db/drizzle packages/db/drizzle
COPY --from=build /app/apps/web/dist apps/web/dist
COPY docker/entrypoint.sh /usr/local/bin/entrypoint
RUN mkdir -p /data/storage && chown node:node /data/storage
# Project files (local storage driver): mount a volume here, and back it up.
VOLUME /data/storage
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD ["entrypoint", "healthcheck"]
ENTRYPOINT ["entrypoint"]
CMD ["api"]
