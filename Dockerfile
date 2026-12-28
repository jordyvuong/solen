# syntax=docker/dockerfile:1
# Single image: API (serving the web app), worker and migrations.
#   docker run IMAGE            -> api
#   docker run IMAGE worker     -> BullMQ worker
#   docker run IMAGE migrate    -> apply database migrations
#
# Layer caching: dependencies are installed from the manifests alone, so a
# source change never reinstalls them, and a release (version bump) neither.

FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

# Manifests only (lockfile, workspace, every package.json), found by pruning
# the context so a new package needs no change here. The root version is reset:
# release-please bumps it on every release. This stage reruns on any change,
# but its output only changes with the dependencies, so the next ones stay cached.
FROM base AS manifests
COPY . .
RUN find . -type f ! -name package.json ! -name pnpm-lock.yaml ! -name pnpm-workspace.yaml -delete \
 && find . -mindepth 1 -type d -empty -delete \
 && node -e "const fs = require('fs'), p = JSON.parse(fs.readFileSync('package.json')); \
      p.version = '0.0.0'; fs.writeFileSync('package.json', JSON.stringify(p))"

# Dependencies of the web app, then its build: only its own sources and those
# of the packages it imports (core, ui) invalidate it.
FROM base AS web-deps
COPY --from=manifests /app ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter "@repo/web..."

FROM web-deps AS web
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/ui packages/ui
COPY apps/web apps/web
# Real version, read by vite.config.ts (__APP_VERSION__).
COPY package.json ./
RUN pnpm --filter @repo/web build

# Production dependencies of the API and the worker only.
FROM base AS prod-deps
COPY --from=manifests /app ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --prod --frozen-lockfile --store-dir /pnpm/store \
      --filter "@repo/api..." --filter "@repo/worker..."

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    API_PORT=3000 \
    WEB_DIR=/app/apps/web/dist \
    STORAGE_DIR=/data/storage
WORKDIR /app
# System fixes published since the base image was built. Package managers are only
# needed to build: removed, they are no longer an attack surface (or a scan finding).
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && mkdir -p /data/storage && chown node:node /data/storage
COPY --link docker/entrypoint.sh /usr/local/bin/entrypoint
# --link: each layer below is rebuilt only when its own files change.
# From the least to the most often changed.
COPY --link --from=prod-deps /app ./
COPY --link package.json CHANGELOG.md ./
COPY --link packages/db/drizzle packages/db/drizzle
COPY --link packages/core/src packages/core/src
COPY --link packages/queue/src packages/queue/src
COPY --link packages/storage/src packages/storage/src
COPY --link packages/db/src packages/db/src
COPY --link apps/worker/src apps/worker/src
COPY --link apps/api/src apps/api/src
COPY --link --from=web /app/apps/web/dist apps/web/dist
# Project files (local storage driver): mount a volume here, and back it up.
VOLUME /data/storage
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD ["entrypoint", "healthcheck"]
ENTRYPOINT ["entrypoint"]
CMD ["api"]
