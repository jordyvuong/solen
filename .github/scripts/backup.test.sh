#!/bin/sh
# Proves deploy/backup.sh and deploy/restore.sh on a throwaway installation: a real
# Postgres and a real volume, the api and the worker replaced by containers that wait.
#   sh .github/scripts/backup.test.sh      POSTGRES_IMAGE: another image than the compose file's
set -eu

root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
export COMPOSE_PROJECT_NAME="solen-backup-test"

cp "$root"/deploy/docker-compose.yml "$root"/deploy/lib.sh "$root"/deploy/backup.sh "$root"/deploy/restore.sh "$tmp"
image=${POSTGRES_IMAGE:-$(sed -n 's/^ *image: \(postgres:.*\)$/\1/p' "$tmp/docker-compose.yml" | head -1)}
sed "s|image: postgres:.*|image: $image|" "$tmp/docker-compose.yml" >"$tmp/compose" && mv "$tmp/compose" "$tmp/docker-compose.yml"

write_env() {
  cat >"$tmp/.env" <<EOF
SOLEN_DOMAIN=solen.test
BETTER_AUTH_SECRET=$1
POSTGRES_PASSWORD=backup-test
SMTP_URL=smtp://smtp.test:587
EOF
}
write_env backup-test-secret-backup-test-secret

cat >"$tmp/docker-compose.override.yml" <<EOF
services:
  api:
    image: $image
    entrypoint: ['sh', '-c', 'exec sleep 100000']
    healthcheck:
      disable: true
  worker:
    image: $image
    entrypoint: ['sh', '-c', 'exec sleep 100000']
    healthcheck:
      disable: true
EOF

compose() { docker compose -f "$tmp/docker-compose.yml" -f "$tmp/docker-compose.override.yml" "$@"; }
files() { compose run --rm --no-deps -T files sh -c "$1" </dev/null 2>/dev/null; }
sql() { compose exec -T postgres psql -U solen -d solen -v ON_ERROR_STOP=1 -tA -c "$1" </dev/null; }
running() { compose ps --status running --services | sort | tr '\n' ' '; }

cleanup() {
  compose --profile tools down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

failed=0
check() {
  if [ "$2" = "$3" ]; then
    printf 'ok   %s\n' "$1"
  else
    printf 'FAIL %s\n     attendu : %s\n     obtenu  : %s\n' "$1" "$2" "$3"
    failed=1
  fi
}

# Data as an installation holds it: rows, an external storage, files with spaces and accents.
seed() {
  compose up -d --wait postgres >/dev/null 2>&1
  compose up -d --no-deps api worker >/dev/null 2>&1
  sql "CREATE TABLE note (body text); INSERT INTO note VALUES ('décision gardée');" >/dev/null
  sql "CREATE TABLE organization_storage (driver text); INSERT INTO organization_storage VALUES ('local');" >/dev/null
  files 'mkdir -p "/data/storage/projets/RSW Refonte/Écrans" &&
    echo maquette >"/data/storage/projets/RSW Refonte/Écrans/accueil.txt" &&
    chown -R 1000:1000 /data/storage'
}
state() {
  sql "SELECT string_agg(body, ',' ORDER BY body) FROM note"
  files 'cd /data/storage && find . -type f | sort | while read -r f; do echo "$f=$(cat "$f") $(stat -c %u "$f")"; done'
}

seed
expected=$(state)

archive=$(sh "$tmp/backup.sh" "$tmp/out" 2>"$tmp/log") || {
  cat "$tmp/log"
  exit 1
}
check 'the backup prints the path of one archive' 1 "$(ls "$tmp"/out/*.tar | grep -cx "$archive")"
check 'Solen runs again after the backup' 'api postgres worker ' "$(running)"
check 'the archive is readable by its owner only' '-rw-------' "$(ls -l "$archive" | cut -c1-10)"

# Changes made after the backup must disappear.
sql "INSERT INTO note VALUES ('après la sauvegarde')" >/dev/null
files 'echo nouveau >/data/storage/projets/apres.txt'
changed=$(state)

check 'without --yes and without a terminal, nothing is restored' 1 "$(sh "$tmp/restore.sh" "$archive" </dev/null >/dev/null 2>&1 && echo 0 || echo 1)"

# A damaged database in an otherwise well-formed archive: nothing may change.
mkdir "$tmp/broken"
tar -C "$tmp/broken" -xf "$archive"
echo damaged >"$tmp/broken/database.dump"
tar -C "$tmp/broken" -cf "$tmp/broken.tar" manifest database.dump files.tar
check 'a damaged archive is refused' 1 "$(sh "$tmp/restore.sh" "$tmp/broken.tar" --yes >/dev/null 2>&1 && echo 0 || echo 1)"
check 'the data is untouched after a refused archive' "$changed" "$(state)"
check 'Solen runs again after a refused archive' 'api postgres worker ' "$(running)"

sh "$tmp/restore.sh" "$archive" --yes >"$tmp/log" 2>&1 || cat "$tmp/log"
check 'restoring over an installation brings back the saved state' "$expected" "$(state)"
check 'Solen is left stopped after a restore' 'postgres ' "$(running)"
check 'no warning with the same secret' 0 "$(grep -c 'BETTER_AUTH_SECRET n’est pas celui' "$tmp/log" || true)"

# A new server: no volume, no container, another secret.
compose --profile tools down -v >/dev/null 2>&1
write_env another-secret-another-secret-another
sh "$tmp/restore.sh" "$archive" --yes >"$tmp/log" 2>&1 || cat "$tmp/log"
check 'restoring on an empty server brings back the saved state' "$expected" "$(state)"
check 'a different secret is reported' 1 "$(grep -c 'BETTER_AUTH_SECRET n’est pas celui' "$tmp/log" || true)"

# Files kept elsewhere are said to be missing from the archive.
compose up -d --no-deps api worker >/dev/null 2>&1
sql "INSERT INTO organization_storage VALUES ('s3')" >/dev/null
sh "$tmp/backup.sh" "$tmp/out2" >/dev/null 2>"$tmp/log" || cat "$tmp/log"
check 'an external storage is reported' 1 "$(grep -c 'stockage externe' "$tmp/log" || true)"

exit "$failed"
