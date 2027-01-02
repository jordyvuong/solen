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

cleanup() {
  status=$?
  rm -rf "$work"
  [ "$status" -eq 0 ] || restore_failed
}
trap cleanup EXIT
trap 'exit 1' INT TERM

# Everything is read and checked before anything is touched.
tar -C "$work" -xf "$archive" manifest database.dump files.tar || fail 'archive illisible ou incomplète.'
grep -qx 'format=1' "$work/manifest" || fail 'ce format d’archive n’est pas connu de cette version.'
tar -tf "$work/files.tar" >/dev/null || fail 'les fichiers de l’archive sont illisibles.'

say "Archive du $(sed -n 's/^date=//p' "$work/manifest")."
warn_other_secret "$(sed -n 's/^secret=//p' "$work/manifest")"
confirm_restore "${2:-}"

start_postgres

load_database "$work/database.dump"

stop_solen
say 'Lecture des fichiers…'
files 'set -e
  cd /data/storage
  rm -rf .restore-tmp
  mkdir .restore-tmp
  tar -C .restore-tmp -xf -' <"$work/files.tar"

replace_with_restored
