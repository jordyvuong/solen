#!/bin/sh
set -e

case "$1" in
  api)
    cd /app/apps/api && exec node --import tsx src/index.ts ;;
  worker)
    cd /app/apps/worker && exec node --import tsx src/index.ts ;;
  migrate)
    cd /app/apps/api && exec node --import tsx src/migrate.ts ;;
  backup-report)
    shift
    cd /app/apps/worker && exec node --import tsx src/backup-report.ts "$@" ;;
  healthcheck)
    # Only the API container exposes /api/health; other roles report healthy.
    [ "$(readlink /proc/1/cwd)" != /app/apps/api ] && exit 0
    exec wget -qO- "http://127.0.0.1:${API_PORT}/api/health" >/dev/null ;;
  *)
    exec "$@" ;;
esac
