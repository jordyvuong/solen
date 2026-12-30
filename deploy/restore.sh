#!/bin/sh
# Replaces the database and the project files with those of an archive made by
# backup.sh (ADR 0012).
#   sh deploy/restore.sh <archive.tar> [--yes]     --yes: do not ask for confirmation
# Solen is left stopped: `docker compose up -d` brings the database up to date first.
. "$(dirname "$0")/lib.sh"

archive=${1:-}
[ -f "$archive" ] || fail 'indiquez l’archive à restaurer : sh deploy/restore.sh <archive.tar>'

mkdir -p "$DEPLOY_DIR/backups"
work=$(mktemp -d "$DEPLOY_DIR/backups/.restore.XXXXXX")
replacing=0

cleanup() {
  status=$?
  rm -rf "$work"
  if [ "$status" -eq 0 ]; then
    return
  fi
  if [ "$replacing" -eq 1 ]; then
    say 'La restauration s’est arrêtée en cours de remplacement : Solen reste arrêté. Relancez la même commande.'
  else
    start_solen
  fi
}
trap cleanup EXIT
trap 'exit 1' INT TERM

# Everything is read and checked before anything is touched.
tar -C "$work" -xf "$archive" manifest database.dump files.tar || fail 'archive illisible ou incomplète.'
grep -qx 'format=1' "$work/manifest" || fail 'ce format d’archive n’est pas connu de cette version.'
tar -tf "$work/files.tar" >/dev/null || fail 'les fichiers de l’archive sont illisibles.'

say "Archive du $(sed -n 's/^date=//p' "$work/manifest")."
if [ "$(sed -n 's/^secret=//p' "$work/manifest")" != "$(secret_fingerprint)" ]; then
  say 'Attention : BETTER_AUTH_SECRET n’est pas celui de la sauvegarde. Remettez celui d’origine dans deploy/.env, sinon les secrets de stockage, les jetons Slack et la double authentification seront illisibles.'
fi

if [ "${2:-}" != --yes ]; then
  [ -t 0 ] || fail 'ajoutez --yes pour restaurer sans confirmation.'
  say 'La base et les fichiers actuels seront remplacés par ceux de l’archive.'
  printf 'Tapez « restaurer » pour continuer : ' >&2
  read -r answer
  [ "$answer" = restaurer ] || fail 'restauration abandonnée, rien n’a changé.'
fi

start_postgres

# The archive is first loaded next to the current data, which stays whole if it fails.
say 'Lecture de la base…'
in_postgres 'dropdb -U "$POSTGRES_USER" --if-exists --force solen_restore && createdb -U "$POSTGRES_USER" solen_restore' </dev/null
in_postgres 'pg_restore -U "$POSTGRES_USER" -d solen_restore --no-owner --exit-on-error' <"$work/database.dump" ||
  fail 'la base de l’archive n’a pas pu être relue, rien n’a changé.'

stop_solen
say 'Lecture des fichiers…'
files 'set -e
  cd /data/storage
  rm -rf .restore-tmp
  mkdir .restore-tmp
  tar -C .restore-tmp -xf -' <"$work/files.tar"

say 'Remplacement…'
replacing=1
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
