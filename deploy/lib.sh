# Shared by backup.sh and restore.sh (ADR 0012). Sourced, never run on its own.
set -eu
# Archives hold the whole database and every project file: readable by their owner only.
umask 077

DEPLOY_DIR=$(cd "$(dirname "$0")" && pwd)

say() { printf '%s\n' "$*" >&2; }
fail() {
  say "Erreur : $*"
  exit 1
}

# The production stack, with the host's own override file when there is one.
compose() {
  if [ -f "$DEPLOY_DIR/docker-compose.override.yml" ]; then
    docker compose -f "$DEPLOY_DIR/docker-compose.yml" -f "$DEPLOY_DIR/docker-compose.override.yml" "$@"
  else
    docker compose -f "$DEPLOY_DIR/docker-compose.yml" "$@"
  fi
}

[ -f "$DEPLOY_DIR/.env" ] || fail "$DEPLOY_DIR/.env est introuvable (docs/installation.md)."

is_running() {
  compose ps --status running --services | grep -qx "$1"
}

# A running database is left as it is: `up` could replace it with a newer image.
start_postgres() {
  is_running postgres || compose up -d --wait postgres >&2
}

# The api and the worker stop while data is copied or replaced: a file renamed or
# deleted in between would no longer match the database.
STOPPED=''
stop_solen() {
  for service in api worker; do
    if is_running "$service"; then
      STOPPED="$STOPPED $service"
    fi
  done
  if [ -n "$STOPPED" ]; then
    say "Arrêt de Solen le temps de l'opération…"
    # shellcheck disable=SC2086 # one argument per service
    compose stop $STOPPED >&2
  fi
}


# The same containers as before, never recreated. Not `compose start`: it waits for every
# dependency, and an antivirus still loading would leave Solen stopped.
start_solen() {
  if [ -n "$STOPPED" ]; then
    # shellcheck disable=SC2086
    compose up -d --no-deps --no-recreate $STOPPED >&2
    STOPPED=''
  fi
}

# Runs a command in the database container, with its own credentials.
in_postgres() {
  compose exec -T postgres sh -c "$1"
}

sql() {
  printf '%s\n' "$1" | in_postgres 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -tA'
}

# Runs a command next to the project files (the `files` service of the compose file).
files() {
  compose run --rm --no-deps -T files sh -c "$1"
}

# Tells two BETTER_AUTH_SECRET apart without writing the key in the archive.
secret_fingerprint() {
  files 'printf %s "$BETTER_AUTH_SECRET" | sha256sum | cut -d" " -f1' </dev/null
}
