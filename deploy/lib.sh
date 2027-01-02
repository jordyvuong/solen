# Shared by the backup and restore scripts (ADR 0012). Sourced, never run on its own.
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

# --- Restoring -------------------------------------------------------------------------
# The database of the backup is loaded next to the current one and its files put in
# /data/storage/.restore-tmp: nothing is replaced before both have been read.

REPLACING=0

# On exit after a failed restore: Solen starts again, unless the replacement had begun.
restore_failed() {
  if [ "$REPLACING" -eq 1 ]; then
    say 'La restauration s’est arrêtée en cours de remplacement : Solen reste arrêté. Relancez la même commande.'
  else
    start_solen
  fi
}

# $1: the fingerprint written in the backup.
warn_other_secret() {
  if [ "$1" != "$(secret_fingerprint)" ]; then
    say 'Attention : BETTER_AUTH_SECRET n’est pas celui de la sauvegarde. Remettez celui d’origine dans deploy/.env, sinon les secrets de stockage, les jetons Slack et la double authentification seront illisibles.'
  fi
}

# $1: `--yes` to go on without asking.
confirm_restore() {
  if [ "${1:-}" != --yes ]; then
    [ -t 0 ] || fail 'ajoutez --yes pour restaurer sans confirmation.'
    say 'La base et les fichiers actuels seront remplacés par ceux de la sauvegarde.'
    printf 'Tapez « restaurer » pour continuer : ' >&2
    read -r answer
    [ "$answer" = restaurer ] || fail 'restauration abandonnée, rien n’a changé.'
  fi
}

# $1: a dump made by pg_dump -Fc.
load_database() {
  say 'Lecture de la base…'
  in_postgres 'dropdb -U "$POSTGRES_USER" --if-exists --force solen_restore && createdb -U "$POSTGRES_USER" solen_restore' </dev/null
  in_postgres 'pg_restore -U "$POSTGRES_USER" -d solen_restore --no-owner --exit-on-error' <"$1" ||
    fail 'la base de la sauvegarde n’a pas pu être relue, rien n’a changé.'
}

# The loaded database and the files read take the place of the current ones.
replace_with_restored() {
  say 'Remplacement…'
  REPLACING=1
  printf '%s\n' 'DROP DATABASE IF EXISTS :"db" WITH (FORCE);' 'ALTER DATABASE solen_restore RENAME TO :"db";' |
    in_postgres 'psql -U "$POSTGRES_USER" -d postgres -v db="$POSTGRES_DB" -v ON_ERROR_STOP=1 -q'
  # 1000 is the user of the Solen image: it must be able to write what was restored.
  files 'set -e
    cd /data/storage
    find . -mindepth 1 -maxdepth 1 ! -name .restore-tmp -exec rm -rf {} +
    find .restore-tmp -mindepth 1 -maxdepth 1 -exec mv {} . \;
    rmdir .restore-tmp
    chown -R 1000:1000 .' </dev/null
  say 'Restauration terminée. Démarrez Solen :'
  say "  docker compose -f $DEPLOY_DIR/docker-compose.yml up -d"
}
