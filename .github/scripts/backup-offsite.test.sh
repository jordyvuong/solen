#!/bin/sh
# Proves deploy/backup-offsite.sh on a throwaway installation and a throwaway SFTP server:
# send, list, restore, what is read again from one run to the next, and what is
# reported when it fails.
#   sh .github/scripts/backup-offsite.test.sh
set -eu

root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
export COMPOSE_PROJECT_NAME="solen-offsite-test"

for file in docker-compose.yml lib.sh backup.sh restore.sh backup-offsite.sh; do
  cp "$root/deploy/$file" "$tmp"
done
image=$(sed -n 's/^ *image: \(postgres:.*\)$/\1/p' "$tmp/docker-compose.yml" | head -1)

# The backup server: its own host key, and ours as the only one it lets in.
mkdir "$tmp/ssh" "$tmp/server" "$tmp/reports"
ssh-keygen -q -t ed25519 -N '' -f "$tmp/ssh/id_ed25519"
ssh-keygen -q -t ed25519 -N '' -f "$tmp/server/host_key"
cp "$tmp/ssh/id_ed25519.pub" "$tmp/server/authorized_keys"
cat >"$tmp/server/Dockerfile" <<'EOF'
FROM alpine:3.22
RUN apk add --no-cache openssh-server openssh-sftp-server \
 && adduser -D backup && echo 'backup:*' | chpasswd -e
COPY host_key /etc/ssh/ssh_host_ed25519_key
COPY --chown=backup:backup authorized_keys /home/backup/.ssh/authorized_keys
RUN chmod 600 /etc/ssh/ssh_host_ed25519_key
CMD ["/usr/sbin/sshd", "-D", "-e", "-h", "/etc/ssh/ssh_host_ed25519_key"]
EOF
known_host="sftp-server $(cut -d' ' -f1,2 "$tmp/server/host_key.pub")"

write_env() {
  cat >"$tmp/.env" <<EOF
SOLEN_DOMAIN=solen.test
BETTER_AUTH_SECRET=offsite-test-secret-offsite-test-secret
POSTGRES_PASSWORD=offsite-test
SMTP_URL=smtp://smtp.test:587
BACKUP_REPOSITORY=sftp:backup@sftp-server:/home/backup/solen
BACKUP_PASSWORD=$1
EOF
}
write_env offsite-test-password

# The worker only writes down what it is asked to report.
cat >"$tmp/docker-compose.override.yml" <<EOF
services:
  api:
    image: $image
    entrypoint: ['sh', '-c', 'exec sleep 100000']
    healthcheck:
      disable: true
  worker:
    image: $image
    entrypoint:
      - sh
      - -c
      - 'if [ "\$\$0" = backup-report ]; then { echo "\$\$*"; cat; } >>/reports/log; else exec sleep 100000; fi'
    volumes:
      - $tmp/reports:/reports
    healthcheck:
      disable: true
  sftp-server:
    build: ./server
    networks: [edge]
    healthcheck:
      test: ['CMD', 'nc', '-z', '127.0.0.1', '22']
      interval: 1s
      retries: 30
EOF

compose() { docker compose -f "$tmp/docker-compose.yml" -f "$tmp/docker-compose.override.yml" "$@"; }
files() { compose run --rm --no-deps -T files sh -c "$1" </dev/null 2>/dev/null; }
sql() { compose exec -T postgres psql -U solen -d solen -v ON_ERROR_STOP=1 -tA -c "$1" </dev/null; }
running() { compose ps --status running --services | grep -v sftp-server | sort | tr '\n' ' '; }
reports() { cat "$tmp/reports/log" 2>/dev/null || true; }
# Removed rather than emptied: on Linux the file belongs to the container's root.
forget_reports() { rm -f "$tmp/reports/log"; }
# Runs the script, keeping what it says in $tmp/log; prints 0 or 1.
offsite() { sh "$tmp/backup-offsite.sh" "$@" >"$tmp/out" 2>"$tmp/log" && echo 0 || echo 1; }

cleanup() {
  compose --profile tools down -v --remove-orphans --rmi local >/dev/null 2>&1 || true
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
    sed 's/^/     | /' "$tmp/log" 2>/dev/null | tail -n 15
    failed=1
  fi
}

seed() {
  compose up -d --wait postgres >/dev/null 2>&1
  compose up -d --no-deps api worker >/dev/null 2>&1
  sql "CREATE TABLE note (body text); INSERT INTO note VALUES ('décision gardée');" >/dev/null
  files 'mkdir -p "/data/storage/projets/RSW Refonte" &&
    echo maquette >"/data/storage/projets/RSW Refonte/accueil.txt" &&
    chown -R 1000:1000 /data/storage'
}
state() {
  sql "SELECT string_agg(body, ',' ORDER BY body) FROM note"
  files 'cd /data/storage && find . -type f | sort | while read -r f; do echo "$f=$(cat "$f")"; done'
}

compose up -d --wait --build sftp-server >/dev/null 2>&1
seed
expected=$(state)

check 'without the fingerprint of the server, nothing is sent' 1 "$(offsite)"
echo "$known_host" >"$tmp/ssh/known_hosts"

check 'the first run creates the repository and sends' 0 "$(offsite)"
check 'Solen runs again' 'api postgres worker ' "$(running)"
check 'the success is recorded with a size' 1 "$(reports | grep -cE '^success [0-9T:-]+Z [1-9][0-9]*$')"
check 'no copy of the data is left on the server' '' "$(ls -A "$tmp/backups")"

check 'a second run sends too' 0 "$(offsite)"
# Neither pass of the second run reads the project file again; the second one only adds the
# database dump and the manifest.
check 'unchanged files are not read again' '0 new 0 changed 1 unmodified, 2 new 0 changed 1 unmodified' \
  "$(sed -n 's/^Files: *//p' "$tmp/log" | tr -d ',' | tr -s ' ' | sed 's/ *$//' | paste -sd, - | sed 's/,/, /')"
offsite >/dev/null
check 'older backups of the same day are pruned' 2 "$(offsite list >/dev/null && grep -c 'data/storage' "$tmp/out")"

sql "INSERT INTO note VALUES ('après la sauvegarde')" >/dev/null
files 'echo nouveau >/data/storage/projets/apres.txt'
changed=$(state)
check 'without --yes and without a terminal, nothing is restored' 1 "$(offsite restore </dev/null)"
check 'the data is untouched' "$changed" "$(state)"
check 'the last backup is restored over an installation' 0 "$(offsite restore --yes)"
check 'it brings back the saved state' "$expected" "$(state)"
check 'Solen is left stopped after a restore' 'postgres ' "$(running)"

# A new server: same .env and key, no volume, no container.
compose rm -sf postgres api worker >/dev/null 2>&1
docker volume rm "${COMPOSE_PROJECT_NAME}_postgres-data" "${COMPOSE_PROJECT_NAME}_storage" >/dev/null
check 'an empty server is restored' 0 "$(offsite restore --yes)"
check 'it holds the saved state' "$expected" "$(state)"
check 'the files belong to the Solen user' '1000' "$(files 'stat -c %u "/data/storage/projets/RSW Refonte/accueil.txt"')"
compose up -d --no-deps api worker >/dev/null 2>&1

# The database cannot be dumped: the run fails while Solen is stopped.
forget_reports
compose exec -T postgres mv /usr/local/bin/pg_dump /usr/local/bin/pg_dump.away </dev/null
check 'a failed database dump fails the run' 1 "$(offsite)"
check 'Solen runs after a failure during the stop' 'api postgres worker ' "$(running)"
check 'that failure is recorded' 1 "$(reports | grep -cE '^failure [0-9T:-]+Z$')"
compose exec -T postgres mv /usr/local/bin/pg_dump.away /usr/local/bin/pg_dump </dev/null

forget_reports
write_env another-password
check 'a wrong password fails' 1 "$(offsite)"
check 'the failure is recorded' 1 "$(reports | grep -cE '^failure [0-9T:-]+Z$')"
check 'what restic said goes with it' 1 "$(reports | grep -c 'wrong password')"
check 'Solen runs after a failure' 'api postgres worker ' "$(running)"

forget_reports
write_env offsite-test-password
compose stop sftp-server >/dev/null 2>&1
check 'an unreachable server fails' 1 "$(offsite)"
check 'that failure is recorded too' 1 "$(reports | grep -cE '^failure ')"
check 'Solen runs after an unreachable server' 'api postgres worker ' "$(running)"

exit "$failed"
